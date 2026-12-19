/**
 * field.js — Uydu haritası bahçe sınırı yardımcıları (SAF modül)
 * ------------------------------------------------------------------
 * Coğrafi (lat/lng) köşeleri yerel düzlem metresine çevirir, alan
 * hesaplar ve bahçe sınırı (`field`) yapısını doğrular.
 *
 * Bu modül SAFTIR: DOM, IndexedDB, localStorage, ağ veya başka modül
 * importu YOKTUR.
 *
 * `field` şekli:
 *   { origin: { lat, lng }, corners: [{ lat, lng }, ...],
 *     roads?: [{ corners: [{ lat, lng }, ...] }] }
 *   - origin: güneybatı köşe (en küçük lat, en küçük lng)
 *   - corners: sınır köşeleri (en az 3, en fazla 30)
 *   - roads: isteğe bağlı yol alanları; her yol en az 3 köşeli bir
 *     poligondur. Yol içine ağaç yerleştirilmez. Eski kayıtlarda yoktur.
 * Alan saklanmaz; her seferinde köşelerden hesaplanır.
 *
 * Yerel düzlem yaklaşımı (küçük bahçeler için yeterli):
 *   x (doğu)  = (lng - origin.lng) * 111320 * cos(origin.lat)
 *   y (kuzey) = (lat - origin.lat) * 110540
 */

/** Sınır köşesi sayısı sınırları */
export const FIELD_MIN_KOSE = 3;
export const FIELD_MAX_KOSE = 30;

/** Yerel düzlemde en fazla kapsam (metre) */
export const FIELD_MAX_MESAFE = 10000;

/** Yol alanı sınırları */
export const FIELD_MIN_YOL_KOSE = 3;
export const FIELD_MAX_YOL = 20;
export const FIELD_MAX_YOL_KOSE = 30;

const METRE_KUZEY = 110540;
const METRE_DOGU = 111320;

function sonluSayiMi(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function gecerliNoktaMi(p) {
  return (
    !!p && typeof p === "object" && !Array.isArray(p) &&
    sonluSayiMi(p.lat) && sonluSayiMi(p.lng) &&
    p.lat >= -90 && p.lat <= 90 &&
    p.lng >= -180 && p.lng <= 180
  );
}

/**
 * Coğrafi sınırı yerel düzlem metresine çevirir.
 * origin = köşelerin güneybatısı (en küçük lat, en küçük lng).
 * @param {{origin?:{lat:number,lng:number}, corners:Array<{lat:number,lng:number}>}} field
 * @returns {{origin:{lat:number,lng:number}, corners:Array<{x:number,y:number}>}}
 */
export function fieldToLocal(field) {
  const ham = Array.isArray(field?.corners) ? field.corners : [];
  if (!ham.length) return { origin: { lat: 0, lng: 0 }, corners: [] };

  let enKucukLat = Infinity;
  let enKucukLng = Infinity;
  for (const c of ham) {
    if (!c || !sonluSayiMi(c.lat) || !sonluSayiMi(c.lng)) continue;
    if (c.lat < enKucukLat) enKucukLat = c.lat;
    if (c.lng < enKucukLng) enKucukLng = c.lng;
  }
  if (!Number.isFinite(enKucukLat) || !Number.isFinite(enKucukLng)) {
    return { origin: { lat: 0, lng: 0 }, corners: [] };
  }

  const origin = { lat: enKucukLat, lng: enKucukLng };
  const cosLat = Math.cos((origin.lat * Math.PI) / 180);

  const corners = ham.map((c) => ({
    x: (c.lng - origin.lng) * METRE_DOGU * cosLat,
    y: (c.lat - origin.lat) * METRE_KUZEY
  }));

  return { origin, corners };
}

/**
 * Yerel düzlem koordinatını (metre) coğrafi konuma çevirir.
 * @param {number} x Doğu (m)
 * @param {number} y Kuzey (m)
 * @param {{lat:number, lng:number}} origin
 * @returns {{lat:number, lng:number}}
 */
export function localToField(x, y, origin) {
  const cosLat = Math.cos((origin.lat * Math.PI) / 180);
  return {
    lat: origin.lat + y / METRE_KUZEY,
    lng: origin.lng + x / (METRE_DOGU * cosLat)
  };
}

/**
 * Tek bir coğrafi noktayı yerel düzlem metresine çevirir.
 * `localToField` ile gidiş-dönüş aynıdır.
 * @param {{lat:number, lng:number}} point
 * @param {{lat:number, lng:number}} origin
 * @returns {{x:number, y:number}}
 */
export function fieldPointToLocal(point, origin) {
  const cosLat = Math.cos((origin.lat * Math.PI) / 180);
  return {
    x: (point.lng - origin.lng) * METRE_DOGU * cosLat,
    y: (point.lat - origin.lat) * METRE_KUZEY
  };
}

/**
 * Poligonun alanı (shoelace, m², mutlak değer).
 * Köşeler yerel düzlem koordinatıdır ({x, y} metre).
 * @param {Array<{x:number,y:number}>} corners
 * @returns {number}
 */
export function fieldAreaM2(corners) {
  if (!Array.isArray(corners) || corners.length < 3) return 0;
  let toplam = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    if (
      !a || !b ||
      !sonluSayiMi(a.x) || !sonluSayiMi(a.y) ||
      !sonluSayiMi(b.x) || !sonluSayiMi(b.y)
    ) {
      return 0;
    }
    toplam += a.x * b.y - b.x * a.y;
  }
  const alan = Math.abs(toplam) / 2;
  return Number.isFinite(alan) ? alan : 0;
}

/**
 * Bahçe sınırını doğrular ve temiz bir kopyasını üretir.
 * @param {*} ham
 * @returns {{field?:{origin:{lat:number,lng:number},corners:Array<{lat:number,lng:number}>}, hata?:string}}
 */
export function validateField(ham) {
  if (!ham || typeof ham !== "object" || Array.isArray(ham)) {
    return { hata: "Bahçe sınırı geçersiz." };
  }
  if (!Array.isArray(ham.corners)) {
    return { hata: "Bahçe sınırı geçersiz." };
  }
  if (ham.corners.length < FIELD_MIN_KOSE) {
    return { hata: "Bahçe sınırı en az 3 köşe olmalı." };
  }
  if (ham.corners.length > FIELD_MAX_KOSE) {
    return { hata: "Bahçe sınırı en fazla 30 köşe olmalı." };
  }
  if (!gecerliNoktaMi(ham.origin)) {
    return { hata: "Bahçe sınırı geçersiz." };
  }

  const corners = [];
  for (const c of ham.corners) {
    if (!gecerliNoktaMi(c)) return { hata: "Bahçe sınırı geçersiz." };
    corners.push({ lat: c.lat, lng: c.lng });
  }

  // Yerel kapsam: güneybatı köşeye göre 0–10000 m içinde olmalı.
  const { origin, corners: local } = fieldToLocal({ origin: ham.origin, corners });
  for (const p of local) {
    if (!sonluSayiMi(p.x) || !sonluSayiMi(p.y)) {
      return { hata: "Bahçe sınırı geçersiz." };
    }
    if (
      p.x < -1e-6 || p.y < -1e-6 ||
      p.x > FIELD_MAX_MESAFE + 1e-6 || p.y > FIELD_MAX_MESAFE + 1e-6
    ) {
      return { hata: "Bahçe sınırı çok büyük (en fazla 10 km)." };
    }
  }

  if (!(fieldAreaM2(local) > 0)) {
    return { hata: "Bahçe sınırı geçersiz." };
  }

  // İsteğe bağlı yollar (`roads`): her biri en az 3 köşeli, alanı
  // sıfırdan büyük bir poligondur. Eski kayıtlarda bulunmayabilir.
  let roads;
  if (ham.roads !== undefined && ham.roads !== null) {
    if (!Array.isArray(ham.roads)) return { hata: "Yol sınırları geçersiz." };
    if (ham.roads.length > FIELD_MAX_YOL) {
      return { hata: `En fazla ${FIELD_MAX_YOL} yol işaretlenebilir.` };
    }
    const temizYollar = [];
    for (const yol of ham.roads) {
      const koseHam = Array.isArray(yol) ? yol : (yol && Array.isArray(yol.corners) ? yol.corners : null);
      if (!koseHam) return { hata: "Yol sınırı geçersiz." };
      if (koseHam.length < FIELD_MIN_YOL_KOSE) {
        return { hata: `Yol için en az ${FIELD_MIN_YOL_KOSE} nokta işaretleyin.` };
      }
      if (koseHam.length > FIELD_MAX_YOL_KOSE) {
        return { hata: `Bir yolda en fazla ${FIELD_MAX_YOL_KOSE} nokta olabilir.` };
      }
      const kose = [];
      for (const c of koseHam) {
        if (!gecerliNoktaMi(c)) return { hata: "Yol sınırı geçersiz." };
        kose.push({ lat: c.lat, lng: c.lng });
      }
      const yerelYol = kose.map((c) => fieldPointToLocal(c, origin));
      for (const p of yerelYol) {
        if (!sonluSayiMi(p.x) || !sonluSayiMi(p.y)) return { hata: "Yol sınırı geçersiz." };
        if (Math.abs(p.x) > FIELD_MAX_MESAFE || Math.abs(p.y) > FIELD_MAX_MESAFE) {
          return { hata: "Yol sınırı bahçeden çok uzakta." };
        }
      }
      if (!(fieldAreaM2(yerelYol) > 0)) {
        return { hata: "Yol sınırı geçersiz (alanı sıfır)." };
      }
      temizYollar.push({ corners: kose });
    }
    if (temizYollar.length) roads = temizYollar;
  }

  const field = { origin: { lat: origin.lat, lng: origin.lng }, corners };
  if (roads) field.roads = roads;
  return { field };
}

/**
 * Sınırın yol poligonlarını yerel düzlem koordinatına ({x,y} metre) çevirir.
 * Yol yoksa boş dizi döner.
 * @param {{corners:Array<{lat:number,lng:number}>, roads?:Array<{corners:Array<{lat:number,lng:number}>}>}} field
 * @returns {Array<Array<{x:number,y:number}>>}
 */
export function fieldRoadsLocal(field) {
  const roads = Array.isArray(field?.roads) ? field.roads : [];
  if (!roads.length) return [];
  const { origin } = fieldToLocal(field);
  const sonuc = [];
  for (const yol of roads) {
    const kose = Array.isArray(yol) ? yol : (yol && Array.isArray(yol.corners) ? yol.corners : []);
    if (kose.length < 3) continue;
    if (!kose.every((c) => gecerliNoktaMi(c))) continue;
    sonuc.push(kose.map((c) => fieldPointToLocal(c, origin)));
  }
  return sonuc;
}

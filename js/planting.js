/**
 * planting.js — Ölçeksiz poligondan otomatik ağaç dizilimi (SAF modül)
 * ------------------------------------------------------------------
 * Köşeleri metre cinsinden düzlem koordinatı olan poligon, sıra yönü ve
 * dikim aralıklarından ağaç konumları üretir. Bu modül SAFTIR: DOM, IDB,
 * localStorage, ağ veya layout.js importu YOKTUR; hiçbir modüle bağımlı
 * değildir.
 *
 * Geometri:
 *   - Sıra yönü açısı θ = rowDir ?? 0 (derece). u ekseni sıra yönü
 *     (cos θ, sin θ); v ekseni sıraya diktir (−sin θ, cos θ).
 *   - Poligon köşelerinin u,v izdüşümlerinden sınır kutusu çıkarılır.
 *   - Izgara u = uMin + k·tree, v = vMin + m·row olacak şekilde
 *     kutunun sol-üst köşesinden başlar.
 *   - Nokta yalnızca poligonun içinde (kenar dahil) ve sınır
 *     kenarına en kısa mesafesi margin'den büyük/eşitse kabul edilir.
 *   - Kabul edilen noktalar sıra (v) ve sütun (u) sırasına göre
 *     numaralanır; sıra numarası yalnızca en az bir ağaç kabul eden
 *     v çizgisinde artar.
 *   - Engeller (`engeller`: yol poligonları, yerel metre): içine ya da
 *     `engelPay` kadar yakınına ağaç konmaz. Atlanan nokta sayısı
 *     `engelAtlanan` olarak döner.
 *   - Hizalama (`hizalama`): "kose" (eski davranış), "orta" (ızgarayı
 *     kutuya ortalar) veya "eniyi" (birkaç kaydırmayı deneyip en çok
 *     ağaç sığdıranı seçer).
 */

/** Dikim aralığı ve kenar payı için alt / üst sınır (metre) */
export const BOSLUK_MIN = 0.5;
export const BOSLUK_MAX = 50;

/** Tek dizilimde üretilebilecek en fazla ağaç / satır / sütun */
export const MAX_DIZILIM_NOKTA = 999;

/** Yol/engel çevresinde varsayılan ağaç payı (metre) */
export const ENGE_PAYI_VARSAYILAN = 0.5;

const SIFIR_EPS = 1e-9;

function sonluSayiMi(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function ikiOndalik(n) {
  return Math.round(n * 100) / 100;
}

/** Bir noktanın [a,b] doğru parçasına en kısa mesafesi */
export function noktaParcaMesafesi(nokta, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const uzunlukKare = dx * dx + dy * dy;
  let t = 0;
  if (uzunlukKare > 0) {
    t = ((nokta.x - a.x) * dx + (nokta.y - a.y) * dy) / uzunlukKare;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const px = a.x + t * dx;
  const py = a.y + t * dy;
  return Math.hypot(nokta.x - px, nokta.y - py);
}

/** Noktanın poligon sınırına en kısa mesafesi (kenarlara en yakın olan) */
export function noktaKenarMesafesi(nokta, corners) {
  if (!nokta || !Array.isArray(corners) || corners.length < 2) return Infinity;
  let enAz = Infinity;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const d = noktaParcaMesafesi(nokta, a, b);
    if (d < enAz) enAz = d;
  }
  return enAz;
}

/**
 * Nokta poligonun içinde mi? (kenar ve köşe dahil)
 * Ray-casting + kenar mesafesi sıfır kontrolü.
 */
export function noktaPoligondaMi(nokta, corners) {
  if (!nokta || !Array.isArray(corners) || corners.length < 3) return false;
  if (!sonluSayiMi(nokta.x) || !sonluSayiMi(nokta.y)) return false;
  for (const c of corners) {
    if (!c || !sonluSayiMi(c.x) || !sonluSayiMi(c.y)) return false;
  }
  if (noktaKenarMesafesi(nokta, corners) <= SIFIR_EPS) return true;

  let iceride = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const xi = corners[i].x;
    const yi = corners[i].y;
    const xj = corners[j].x;
    const yj = corners[j].y;
    const keser = ((yi > nokta.y) !== (yj > nokta.y)) &&
      (nokta.x < ((xj - xi) * (nokta.y - yi)) / (yj - yi) + xi);
    if (keser) iceride = !iceride;
  }
  return iceride;
}

/**
 * Nokta engel poligonlarından birinin içinde ya da `pay` kadar
 * yakınında mı? (yerel metre koordinatları)
 * @param {{x:number,y:number}} nokta
 * @param {Array<Array<{x:number,y:number}>|{corners:Array<{x:number,y:number}>}>} engeller
 * @param {number} [pay]
 * @returns {boolean}
 */
export function noktaEngellerdeMi(nokta, engeller, pay = 0) {
  if (!nokta || !Array.isArray(engeller)) return false;
  if (!sonluSayiMi(nokta.x) || !sonluSayiMi(nokta.y)) return false;
  const p = sonluSayiMi(pay) && pay > 0 ? pay : 0;
  for (const engel of engeller) {
    const cs = Array.isArray(engel) ? engel : engel?.corners;
    if (!Array.isArray(cs) || cs.length < 3) continue;
    if (!cs.every((c) => c && sonluSayiMi(c.x) && sonluSayiMi(c.y))) continue;
    if (noktaPoligondaMi(nokta, cs)) return true;
    if (p > 0 && noktaKenarMesafesi(nokta, cs) < p - SIFIR_EPS) return true;
  }
  return false;
}

/**
 * Poligonun en uzun kenarının yönü (derece, 0 = doğu-batı, saat yönünün
 * tersine artar). Sıra yönü için "en uzun kenara göre ayarla" düğmesi,
 * sihirbaz, uydu görünümü ve uyduya geçirme ekranı bu hesabı kullanır.
 * @param {Array<{x:number,y:number}>} corners Yerel düzlem (metre)
 * @returns {number|null} 0–359 arası tam sayı; köşe yoksa null
 */
export function enUzunKenarAcisi(corners) {
  if (!Array.isArray(corners) || corners.length < 2) return null;
  let enUzun = -1;
  let aci = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    if (!a || !b || !sonluSayiMi(a.x) || !sonluSayiMi(a.y) || !sonluSayiMi(b.x) || !sonluSayiMi(b.y)) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const uzunluk = Math.hypot(dx, dy);
    if (uzunluk > enUzun + 1e-9) {
      enUzun = uzunluk;
      aci = (Math.atan2(dy, dx) * 180) / Math.PI;
    }
  }
  if (!(enUzun > 0)) return null;
  let derece = Math.round(aci) % 360;
  if (derece < 0) derece += 360;
  return derece;
}

/**
 * Poligon ve ayarlardan otomatik ağaç konumlarını üretir.
 * @param {object} alan Poligon alanı: { corners, spacing, rowDir }
 *   Köşeler metre cinsinden düzlem koordinatıdır ({x, y}).
 * @param {object} [ayar] İsteğe bağlı ayar kaynağı ({ rowDir, spacing });
 *   verilmezse alan içindeki değerler kullanılır.
 * @returns {{noktalar:Array<{x:number,y:number,sira:number,sutun:number}>}|{hata:string}}
 */
export function dizilimUret(alan, ayar) {
  const corners = alan?.corners;
  if (
    !Array.isArray(corners) || corners.length < 3 ||
    !corners.every((c) => c && sonluSayiMi(c.x) && sonluSayiMi(c.y))
  ) {
    return { hata: "Otomatik dizilim için parsel sınırı en az 3 köşe olmalı." };
  }

  const kaynak = ayar && typeof ayar === "object" ? ayar : alan;
  const spKaynak = kaynak.spacing && typeof kaynak.spacing === "object"
    ? kaynak.spacing
    : (alan.spacing && typeof alan.spacing === "object" ? alan.spacing : {});

  const tree = spKaynak.tree;
  if (!sonluSayiMi(tree)) {
    return { hata: "Otomatik dizilim için ağaç aralığı girilmeli." };
  }
  if (tree < BOSLUK_MIN || tree > BOSLUK_MAX) {
    return { hata: "Dikim aralıkları 0,5 ile 50 metre arasında olmalı." };
  }

  const row = spKaynak.row;
  if (!sonluSayiMi(row)) {
    return { hata: "Otomatik dizilim için sıra aralığı girilmeli." };
  }
  if (row < BOSLUK_MIN || row > BOSLUK_MAX) {
    return { hata: "Dikim aralıkları 0,5 ile 50 metre arasında olmalı." };
  }

  const rowDirHam = kaynak.rowDir !== undefined ? kaynak.rowDir : alan.rowDir;
  let rowDir = 0;
  if (rowDirHam !== null && rowDirHam !== undefined) {
    if (!sonluSayiMi(rowDirHam) || rowDirHam < 0 || rowDirHam >= 360) {
      return { hata: "Sıra yönü geçersiz." };
    }
    rowDir = rowDirHam;
  }

  let margin = 0;
  const marginHam = spKaynak.margin;
  if (marginHam !== null && marginHam !== undefined) {
    if (
      !sonluSayiMi(marginHam) ||
      marginHam < BOSLUK_MIN || marginHam > BOSLUK_MAX
    ) {
      return { hata: "Kenar payı geçersiz." };
    }
    margin = marginHam;
  }

  // Yol / engel alanları (yerel metre poligonları)
  const engeller = [];
  const engelHam = Array.isArray(alan?.engeller)
    ? alan.engeller
    : (Array.isArray(kaynak.engeller) ? kaynak.engeller : []);
  for (const e of engelHam) {
    const cs = Array.isArray(e) ? e : e?.corners;
    if (!Array.isArray(cs) || cs.length < 3) continue;
    if (!cs.every((c) => c && sonluSayiMi(c.x) && sonluSayiMi(c.y))) continue;
    engeller.push(cs);
  }

  let engelPay = ENGE_PAYI_VARSAYILAN;
  const engelPayHam = spKaynak.engelPay !== undefined ? spKaynak.engelPay
    : (kaynak.engelPay !== undefined ? kaynak.engelPay : alan?.engelPay);
  if (engelPayHam !== null && engelPayHam !== undefined) {
    if (!sonluSayiMi(engelPayHam) || engelPayHam < 0 || engelPayHam > 20) {
      return { hata: "Yol payı 0 ile 20 metre arasında olmalı." };
    }
    engelPay = engelPayHam;
  }

  let hizalama = "kose";
  const hizHam = kaynak.hizalama !== undefined ? kaynak.hizalama : alan?.hizalama;
  if (hizHam !== null && hizHam !== undefined) {
    if (!["kose", "orta", "eniyi"].includes(hizHam)) {
      return { hata: "Sıra hizalaması geçersiz." };
    }
    hizalama = hizHam;
  }

  const rad = (rowDir * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const c of corners) {
    const u = c.x * cos + c.y * sin;
    const v = -c.x * sin + c.y * cos;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }

  const genislikU = uMax - uMin;
  const genislikV = vMax - vMin;

  /** Verilen kaydırmayla (u,v) ızgarasını üretir. */
  function izgaraUret(offU, offV) {
    const uAdet = Math.floor((genislikU - offU) / tree + SIFIR_EPS) + 1;
    const vAdet = Math.floor((genislikV - offV) / row + SIFIR_EPS) + 1;
    const satirlar = [];
    let adet = 0;
    let engelAtlanan = 0;
    if (uAdet < 1 || vAdet < 1) return { satirlar, adet, engelAtlanan };

    for (let vi = 0; vi < vAdet; vi++) {
      const v = vMin + offV + vi * row;
      const satir = [];
      for (let ui = 0; ui < uAdet; ui++) {
        const u = uMin + offU + ui * tree;
        const x = u * cos - v * sin;
        const y = u * sin + v * cos;
        const nokta = { x, y };
        if (!noktaPoligondaMi(nokta, corners)) continue;
        if (margin > 0 && noktaKenarMesafesi(nokta, corners) < margin - SIFIR_EPS) continue;
        if (engeller.length && noktaEngellerdeMi(nokta, engeller, engelPay)) {
          engelAtlanan++;
          continue;
        }
        satir.push(nokta);
      }
      if (satir.length) {
        satirlar.push(satir);
        adet += satir.length;
        if (adet > MAX_DIZILIM_NOKTA) break;
      }
    }
    return { satirlar, adet, engelAtlanan };
  }

  // Ortalanmış kaydırma: kutuya sığan tam ızgarayı iki yana eşit dağıtır.
  const ortaU = Math.max(0, (genislikU - Math.floor(genislikU / tree + SIFIR_EPS) * tree) / 2);
  const ortaV = Math.max(0, (genislikV - Math.floor(genislikV / row + SIFIR_EPS) * row) / 2);

  let secim = null;
  if (hizalama === "orta") {
    secim = izgaraUret(ortaU, ortaV);
  } else if (hizalama === "eniyi") {
    // Birkaç kaydırmayı dene, en çok ağaç sığdıranı seç. Eşitlikte
    // ortalanmış olan tercih edilir. Küçük bahçelerde 1/8'lik ince
    // adımlar da denenir; çok büyük bahçelerde süre uzamasın diye
    // adım 1/4'te kalır.
    const buyukMu = (genislikU / tree) * (genislikV / row) > 4000;
    const adimlar = buyukMu ? [0, 0.25, 0.5, 0.75] : [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875];
    const adaylarU = [];
    const adaylarV = [];
    for (const f of [ortaU, ...adimlar.map((k) => k * tree)]) {
      if (!adaylarU.some((x) => Math.abs(x - f) < 1e-6)) adaylarU.push(f);
    }
    for (const f of [ortaV, ...adimlar.map((k) => k * row)]) {
      if (!adaylarV.some((x) => Math.abs(x - f) < 1e-6)) adaylarV.push(f);
    }
    for (const offU of adaylarU) {
      for (const offV of adaylarV) {
        const deneme = izgaraUret(offU, offV);
        if (!secim || deneme.adet > secim.adet) secim = deneme;
      }
    }
  } else {
    secim = izgaraUret(0, 0);
  }

  if (secim.adet > MAX_DIZILIM_NOKTA) {
    return { hata: "Dizilim en fazla 999 ağaç üretebilir; aralıkları büyütün." };
  }

  const noktalar = [];
  let sira = 0;
  for (const satirNoktalari of secim.satirlar) {
    sira++;
    let sutun = 0;
    for (const n of satirNoktalari) {
      sutun++;
      noktalar.push({
        x: ikiOndalik(n.x),
        y: ikiOndalik(n.y),
        sira,
        sutun
      });
    }
  }

  if (!noktalar.length) {
    return {
      hata: "Bu parsel ve ayarlarla dizilim oluşmadı; aralıkları veya kenar payını değiştirin."
    };
  }
  return { noktalar, engelAtlanan: secim.engelAtlanan, hizalama };
}

/**
 * Dizilim noktalarından ağaç kodları üretir.
 * Kod biçimi layout.makeCode ile aynıdır: B1-S01-A01.
 * @param {string} gardenId
 * @param {Array<{x:number,y:number,sira:number,sutun:number}>} noktalar
 * @param {number} baslangicSatiri İlk sıranın alacağı satır numarası (1'den)
 * @returns {{kodlar:Array<{code:string,x:number,y:number}>}|{hata:string}}
 */
export function dizilimKodlari(gardenId, noktalar, baslangicSatiri) {
  if (!Array.isArray(noktalar) || !noktalar.length) return { kodlar: [] };
  if (!Number.isInteger(baslangicSatiri) || baslangicSatiri < 1) {
    return { hata: "Dizilim bahçe sınırlarını aşıyor (en fazla 999 satır/sütun)." };
  }
  const kodlar = [];
  for (const n of noktalar) {
    const satir = baslangicSatiri + Number(n.sira) - 1;
    const sutun = Number(n.sutun);
    if (
      !Number.isInteger(satir) || !Number.isInteger(sutun) ||
      satir < 1 || sutun < 1 ||
      satir > MAX_DIZILIM_NOKTA || sutun > MAX_DIZILIM_NOKTA
    ) {
      return { hata: "Dizilim bahçe sınırlarını aşıyor (en fazla 999 satır/sütun)." };
    }
    const s = String(satir).padStart(2, "0");
    const a = String(sutun).padStart(2, "0");
    kodlar.push({ code: `${gardenId}-S${s}-A${a}`, x: n.x, y: n.y });
  }
  return { kodlar };
}

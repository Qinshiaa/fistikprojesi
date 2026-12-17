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
 */

/** Dikim aralığı ve kenar payı için alt / üst sınır (metre) */
export const BOSLUK_MIN = 0.5;
export const BOSLUK_MAX = 50;

/** Tek dizilimde üretilebilecek en fazla ağaç / satır / sütun */
export const MAX_DIZILIM_NOKTA = 999;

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

  const vAdet = Math.floor((vMax - vMin) / row + SIFIR_EPS) + 1;
  const uAdet = Math.floor((uMax - uMin) / tree + SIFIR_EPS) + 1;

  const noktalar = [];
  let sira = 0;

  for (let vi = 0; vi < vAdet; vi++) {
    const v = vMin + vi * row;
    const satirNoktalari = [];
    for (let ui = 0; ui < uAdet; ui++) {
      const u = uMin + ui * tree;
      const x = u * cos - v * sin;
      const y = u * sin + v * cos;
      const nokta = { x, y };
      if (!noktaPoligondaMi(nokta, corners)) continue;
      if (margin > 0 && noktaKenarMesafesi(nokta, corners) < margin - SIFIR_EPS) continue;
      satirNoktalari.push(nokta);
    }
    if (!satirNoktalari.length) continue;
    sira++;
    let sutun = 0;
    for (const n of satirNoktalari) {
      sutun++;
      if (noktalar.length >= MAX_DIZILIM_NOKTA) {
        return { hata: "Dizilim en fazla 999 ağaç üretebilir; aralıkları büyütün." };
      }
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
  return { noktalar };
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

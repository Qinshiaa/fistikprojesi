/**
 * backup.js — Yedek v6 paketi: hazırlama ve doğrulama
 * ------------------------------------------------------------------
 * Bu modül SAFTIR: IndexedDB'ye, localStorage'a ve DOM'a dokunmaz.
 * Yalnızca veriyi dönüştürür ve doğrular.
 *
 * Yedek v6 dosyası tek JSON'dur:
 *   {
 *     format: "fistik-yedek", schemaVersion: 6, exportedAt, appName,
 *     farmId, source, data: { trees, history, health, activities,
 *     members, invites, gardens },
 *     photos: { kod: [{ id, ts, note, bytes, by,
 *       image: {mime, base64}, thumb: {mime, base64}|null }] }
 *   }
 * Fotoğraf içeriği yalnızca base64 alanındadır; "data:" ön eki ve
 * "dataUrl" alanı dosyada YOKTUR. v6'da parcelImages alanı YOKTUR.
 * gardens içindeki bahçeler `parcel` alanı olmadan kopyalanır; uydu
 * haritası sınırı `field` (origin + corners) isteğe bağlı alanı
 * varsa doğrulanarak korunur, yoksa yazılmaz.
 * Ağaç kayıtlarındaki posX/posY (otomatik dizilim konumu, metre)
 * alanları da korunur; bunlar sistem alanıdır ve yedekten okunurken
 * sanitizeTreePatch(..., { allowSystem: true }) ile kabul edilir.
 * v5, v4, v3, v2 ve prototip yedekleri okunmaya devam eder. v5/v4
 * yedeklerindeki parcelImages alanı (varsa da olmasa da) okunmaz ve
 * geri yüklenmez.
 */

import {
  parseCode, parseCodeFormat, sanitizeTreePatch, validateGardenList,
  MAX_PHOTO_BYTES, MAX_PHOTOS_PER_TREE
} from "./layout.js";
import { dataUrlBytes, isImageDataUrl } from "./photos.js";

/** Yedek dosyası biçim sürümü */
export const YEDEK_SURUM = 6;

/** Yedek dosyası kimliği */
export const YEDEK_FORMAT = "fistik-yedek";

/** Yedekte kabul edilen görsel türleri */
export const IZINLI_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Yedek dosyasına asla yazılmayan / okunmayan anahtarlar */
const YASAK_ANAHTARLAR = new Set(["__proto__", "constructor", "prototype"]);

/** base64 gövdesi: yalnızca base64 harfleri ve sonda 0-2 dolgu */
const BASE64_KALIP = /^[A-Za-z0-9+/]+={0,2}$/;

/** Fotoğraf kimliği kalıbı: hazırlama ve doğrulamada tek yerde */
const FOTO_ID_KALIP = /^[A-Za-z0-9_-]{1,64}$/;

function gecerliFotoIdMi(v) {
  return typeof v === "string" && FOTO_ID_KALIP.test(v);
}

function yeniZaman() {
  return new Date().toISOString();
}

function duzNesneMi(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function yasakAnahtarMi(k) {
  return YASAK_ANAHTARLAR.has(k);
}

/** Güvenli kopya: yasak anahtarları atar (girdi değiştirilmez). */
function kopyala(v) {
  if (Array.isArray(v)) return v.map(kopyala);
  if (duzNesneMi(v)) {
    const o = {};
    for (const [k, deger] of Object.entries(v)) {
      if (yasakAnahtarMi(k)) continue;
      o[k] = kopyala(deger);
    }
    return o;
  }
  return v;
}

/** Kayıt içindeki yasak anahtar sayısını (özyinelemeli) sayar. */
function yasakAnahtarSay(v, derinlik = 0) {
  if (derinlik > 50) return 0;
  if (Array.isArray(v)) {
    let n = 0;
    for (const x of v) n += yasakAnahtarSay(x, derinlik + 1);
    return n;
  }
  if (!duzNesneMi(v)) return 0;
  let n = 0;
  for (const [k, deger] of Object.entries(v)) {
    if (yasakAnahtarMi(k)) { n++; continue; }
    n += yasakAnahtarSay(deger, derinlik + 1);
  }
  return n;
}

/** base64 metninin çözülmüş bayt sayısı (dolgu hariç). */
function base64Bayt(base64) {
  const dolgu = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - dolgu);
}

/** base64 biçimi doğru mu? (data: ön eki, boşluk, yanlış dolgu yok) */
function gecerliBase64Metni(v) {
  if (typeof v !== "string" || !v.length) return false;
  if (v.length % 4 !== 0) return false;
  return BASE64_KALIP.test(v);
}

/** {mime, base64} çifti izinli bir görsel mi? */
function gecerliGorselMi(v) {
  if (!duzNesneMi(v)) return false;
  if (typeof v.mime !== "string" || !IZINLI_MIME.includes(v.mime)) return false;
  return gecerliBase64Metni(v.base64);
}

/** {mime, base64} görselini dataUrl'e çevirir (v3 ve sonrası). */
function gorseldenDataUrl(gorsel) {
  return `data:${gorsel.mime};base64,${gorsel.base64}`;
}

/** dataUrl'i {mime, base64} çiftine böler; uymuyorsa null. */
function dataUrlCoz(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const m = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(dataUrl);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (!IZINLI_MIME.includes(mime)) return null;
  const base64 = m[2].replace(/\s+/g, "");
  if (!gecerliBase64Metni(base64)) return null;
  return { mime, base64 };
}

/**
 * store.exportBackup()'ın ürettiği iç nesneyi v6 yedek paketine
 * çevirir. Girdiyi değiştirmez; yeni bir nesne döndürür.
 * Görsel türü izinli listede olmayan veya içeriği bozuk fotoğraf kaydı
 * atlanır (bozuk paket üretilmez).
 * @param {object} veri
 * @returns {object} v6 yedek paketi
 */
export function yedekPaketiHazirla(veri) {
  const v = duzNesneMi(veri) ? veri : {};
  const photos = {};
  let atlanan = 0;
  const kullanilanIdler = new Set();

  if (duzNesneMi(v.photos)) {
    for (const [code, liste] of Object.entries(v.photos)) {
      if (yasakAnahtarMi(code) || !Array.isArray(liste)) {
        atlanan += Array.isArray(liste) ? liste.length : 1;
        continue;
      }
      const cikti = [];
      for (const p of liste) {
        if (!duzNesneMi(p)) { atlanan++; continue; }
        const image = dataUrlCoz(p.dataUrl);
        if (!image) { atlanan++; continue; }
        let thumb = null;
        if (p.thumb != null) {
          thumb = dataUrlCoz(p.thumb);
          // Küçük resim bozuksa fotoğraf yine de kurtarılır.
        }
        const imageBayt = base64Bayt(image.base64);
        const thumbBayt = thumb ? base64Bayt(thumb.base64) : 0;
        // bytes her zaman içerikten hesaplanır; p.bytes'a güvenilmez.
        const bytes = imageBayt + thumbBayt;
        // Geçersiz ya da yinelenen id: geçerli, tekil id üretilir.
        let id;
        if (gecerliFotoIdMi(p.id) && !kullanilanIdler.has(p.id)) {
          id = p.id;
        } else {
          id = yeniFotoId(kullanilanIdler);
        }
        kullanilanIdler.add(id);
        cikti.push({
          id,
          ts: typeof p.ts === "string" ? p.ts : yeniZaman(),
          note: typeof p.note === "string" ? p.note : null,
          bytes,
          by: typeof p.by === "string" ? p.by : null,
          image: { mime: image.mime, base64: image.base64 },
          thumb: thumb ? { mime: thumb.mime, base64: thumb.base64 } : null
        });
      }
      if (cikti.length) photos[code] = cikti;
    }
  }

  if (atlanan) {
    console.warn(`[backup] ${atlanan} fotoğraf kaydı yedeğe eklenemedi (geçersiz içerik).`);
  }

  // Bahçeler: v6'da parsel alanı taşınmaz; varsa kopyadan atılır.
  // İsteğe bağlı `field` (uydu haritası sınırı) kopyada korunur.
  let gardens = null;
  if (Array.isArray(v.gardens)) {
    gardens = v.gardens.map((g) => {
      const kopya = kopyala(g);
      if (duzNesneMi(kopya)) delete kopya.parcel;
      return kopya;
    });
  }

  return {
    format: YEDEK_FORMAT,
    schemaVersion: YEDEK_SURUM,
    exportedAt: typeof v.exportedAt === "string" ? v.exportedAt : yeniZaman(),
    appName: typeof v.appName === "string" ? v.appName : "Fıstık Bahçesi Takip",
    farmId: v.farmId ?? null,
    source: typeof v.source === "string" ? v.source : "local",
    data: {
      trees: kopyala(duzNesneMi(v.trees) ? v.trees : {}),
      history: kopyala(duzNesneMi(v.history) ? v.history : {}),
      health: kopyala(duzNesneMi(v.health) ? v.health : {}),
      activities: kopyala(Array.isArray(v.activities) ? v.activities : []),
      members: kopyala(Array.isArray(v.members) ? v.members : []),
      invites: kopyala(Array.isArray(v.invites) ? v.invites : []),
      gardens
    },
    photos
  };
}

/** Çakışmayan kısa kimlik üretir (sahte rastgelelik yok). */
function yeniFotoId(kullanilan) {
  for (;;) {
    let id;
    if (globalThis.crypto?.randomUUID) {
      id = globalThis.crypto.randomUUID();
    } else {
      id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    if (!kullanilan.has(id)) return id;
  }
}

/**
 * Yedek nesnesini bütünüyle doğrular. SAFTIR: hiçbir depoya yazmaz.
 *
 * Başarıda: { ozet: {trees, activities, photos, skipped}, veri }
 *   veri = local-backend.importBackup()'ın beklediği v2 şekilli nesne
 *   (fotoğraflar dataUrl'li).
 * v5/v4 yedeklerindeki parcelImages alanı (varsa da olmasa da) okunmaz,
 * veriye konmaz; v5/v4/v6 yedeklerindeki eski `parcel` alanları yok sayılır.
 * Bahçelerdeki isteğe bağlı `field` alanı validateGardenList üzerinden
 * doğrulanır ve korunur; `field` olmayan eski bahçeler aynen geçerlidir.
 * Dosya bütünü geçersizse Türkçe Error fırlatır.
 *
 * @param {*} obj
 * @returns {{ozet:{trees:number, activities:number, photos:number, skipped:number}, veri:object}}
 */
export function yedekDogrula(obj) {
  if (!duzNesneMi(obj)) {
    throw new Error("Yedek dosyası okunamadı.");
  }

  const formatVar = Object.prototype.hasOwnProperty.call(obj, "format");
  if (formatVar && obj.format !== YEDEK_FORMAT) {
    throw new Error("Bu dosya Fıstık Bahçesi yedeği değil.");
  }

  if (formatVar) {
    if (typeof obj.schemaVersion !== "number" || !Number.isFinite(obj.schemaVersion)) {
      throw new Error("Yedek dosyasının sürümü okunamadı.");
    }
  } else if (Object.prototype.hasOwnProperty.call(obj, "schemaVersion")
    && (typeof obj.schemaVersion !== "number" || !Number.isFinite(obj.schemaVersion))) {
    throw new Error("Yedek dosyasının sürümü okunamadı.");
  }

  if (typeof obj.schemaVersion === "number" && obj.schemaVersion > YEDEK_SURUM) {
    throw new Error(
      "Bu yedek daha yeni bir sürümle alınmış. Uygulamayı güncelleyip tekrar deneyin."
    );
  }

  const v6Mu = formatVar && obj.schemaVersion === 6;
  const v5Mu = formatVar && obj.schemaVersion === 5;
  const v4Mu = formatVar && obj.schemaVersion === 4;
  const v3Mu = formatVar && obj.schemaVersion === 3;

  let disari;
  let fotoKaynagi;
  let fotoV3Mu = false;

  if (v6Mu || v5Mu || v4Mu || v3Mu) {
    // v6'da parcelImages yoktur. v5/v4'te varsa da olmasa da hata verilmez;
    // içeriği okunmaz ve geri yüklenmez.
    if (!duzNesneMi(obj.data)
      || !duzNesneMi(obj.data.trees)
      || !duzNesneMi(obj.photos)) {
      throw new Error("Yedek dosyası eksik ya da bozuk.");
    }
    disari = obj.data;
    fotoKaynagi = obj.photos;
    fotoV3Mu = true;
  } else {
    if (!duzNesneMi(obj.trees)) {
      throw new Error("Yedek dosyası eksik ya da bozuk.");
    }
    disari = obj;
    fotoKaynagi = duzNesneMi(obj.photos) ? obj.photos : {};
  }

  const skipped = { n: 0 };
  const veri = {
    schemaVersion: 2,
    exportedAt: typeof obj.exportedAt === "string" ? obj.exportedAt : yeniZaman(),
    source: typeof obj.source === "string" ? obj.source : "local",
    trees: {},
    history: {},
    health: {},
    photos: {},
    activities: [],
    members: [],
    invites: [],
    gardens: null
  };

  /* ---------------- AĞAÇLAR ---------------- */
  // Elle eklenen ağaçlar temel ızgaranın dışında olabilir (ör. +2
  // satır/sütun payı). Yedek doğrulanırken bunların kodu biçim +
  // bahçe varlığıyla kabul edilir; geçmiş/sağlık/fotoğraf anahtarları
  // da aynı elle eklenmiş ağaç kodlarına izin verir.
  const manuelKodlar = new Set();
  for (const [code, ham] of Object.entries(disari.trees)) {
    if (duzNesneMi(ham) && ham.manual === true) manuelKodlar.add(code);
  }
  const gecerliKod = (code) => {
    if (parseCode(code)) return true;
    if (manuelKodlar.has(code)) return !!parseCodeFormat(code);
    return false;
  };

  for (const [code, ham] of Object.entries(disari.trees)) {
    if (yasakAnahtarMi(code)) { skipped.n++; continue; }
    if (!duzNesneMi(ham)) { skipped.n++; continue; }
    const p = parseCode(code)
      || (ham.manual === true ? parseCodeFormat(code) : null);
    if (!p) { skipped.n++; continue; }
    skipped.n += yasakAnahtarSay(ham);
    const temiz = sanitizeTreePatch(ham, { allowSystem: true });
    veri.trees[code] = {
      ...temiz,
      code,
      garden: p.gardenId,
      row: p.row,
      col: p.col
    };
  }

  /* ---------------- GEÇMİŞ ---------------- */
  if (duzNesneMi(disari.history)) {
    for (const [code, liste] of Object.entries(disari.history)) {
      if (yasakAnahtarMi(code) || !gecerliKod(code) || !Array.isArray(liste)) {
        skipped.n++;
        continue;
      }
      const kabul = [];
      for (const h of liste) {
        if (!duzNesneMi(h)) { skipped.n++; continue; }
        skipped.n += yasakAnahtarSay(h);
        kabul.push(kopyala(h));
      }
      if (kabul.length) veri.history[code] = kabul;
    }
  } else if (disari.history != null) {
    skipped.n++;
  }

  /* ---------------- HASTALIK ---------------- */
  if (duzNesneMi(disari.health)) {
    for (const [code, liste] of Object.entries(disari.health)) {
      if (yasakAnahtarMi(code) || !gecerliKod(code) || !Array.isArray(liste)) {
        skipped.n++;
        continue;
      }
      const kabul = [];
      for (const h of liste) {
        if (!duzNesneMi(h)) { skipped.n++; continue; }
        skipped.n += yasakAnahtarSay(h);
        kabul.push(kopyala(h));
      }
      if (kabul.length) veri.health[code] = kabul;
    }
  } else if (disari.health != null) {
    skipped.n++;
  }

  /* ---------------- FAALİYETLER ---------------- */
  if (Array.isArray(disari.activities)) {
    for (const a of disari.activities) {
      if (!duzNesneMi(a)) { skipped.n++; continue; }
      skipped.n += yasakAnahtarSay(a);
      veri.activities.push(kopyala(a));
    }
  } else if (disari.activities != null) {
    skipped.n++;
  }

  /* ---------------- ÜYELER / DAVETLER ---------------- */
  if (Array.isArray(disari.members)) {
    for (const m of disari.members) {
      if (!duzNesneMi(m)) { skipped.n++; continue; }
      skipped.n += yasakAnahtarSay(m);
      veri.members.push(kopyala(m));
    }
  }
  if (Array.isArray(disari.invites)) {
    for (const d of disari.invites) {
      if (!duzNesneMi(d)) { skipped.n++; continue; }
      skipped.n += yasakAnahtarSay(d);
      veri.invites.push(kopyala(d));
    }
  }

  /* ---------------- BAHÇELER ---------------- */
  if (Array.isArray(disari.gardens)) {
    // Bahçeler validateGardenList ile doğrulanır; eski kayıtlardaki
    // `parcel` alanı doğrulamada yok sayılır ve sonuca girmez.
    const sonuc = validateGardenList(disari.gardens);
    if (sonuc.hata) {
      console.warn("[backup] Yedekteki bahçe tanımları geçersiz, atlandı:", sonuc.hata);
    } else {
      veri.gardens = sonuc.liste.map((g) => {
        const { total, ...kalan } = g;
        void total;
        return kalan;
      });
    }
  }

  /* ---------------- FOTOĞRAFLAR ---------------- */
  const kullanilanIdler = new Set();
  let fotoSayisi = 0;

  for (const [code, liste] of Object.entries(fotoKaynagi)) {
    if (yasakAnahtarMi(code)) { skipped.n++; continue; }
    if (!gecerliKod(code)) {
      skipped.n += Array.isArray(liste) ? Math.max(1, liste.length) : 1;
      continue;
    }
    if (!Array.isArray(liste)) { skipped.n++; continue; }

    const kabul = [];
    for (const p of liste) {
      if (!duzNesneMi(p)) { skipped.n++; continue; }
      skipped.n += yasakAnahtarSay(p);

      // Geçersiz kimlik: kayıt atlanır. Geçerli ama yinelenen kimlik:
      // aşağıda yeni kimlik üretilir (kayıt atlanmaz).
      if (!gecerliFotoIdMi(p.id)) {
        skipped.n++;
        continue;
      }

      let dataUrl;
      let thumbUrl = null;
      let bytes;

      if (fotoV3Mu) {
        if (!gecerliGorselMi(p.image)) { skipped.n++; continue; }
        let thumb = null;
        if (p.thumb != null) {
          // Bozuk küçük resim fotoğrafı düşürmez; null olur.
          if (gecerliGorselMi(p.thumb)) thumb = p.thumb;
        }
        bytes = base64Bayt(p.image.base64) + (thumb ? base64Bayt(thumb.base64) : 0);
        if (bytes > MAX_PHOTO_BYTES) { skipped.n++; continue; }
        if (kabul.length >= MAX_PHOTOS_PER_TREE) { skipped.n++; continue; }
        dataUrl = gorseldenDataUrl(p.image);
        thumbUrl = thumb ? gorseldenDataUrl(thumb) : null;
      } else {
        if (!isImageDataUrl(p.dataUrl)) { skipped.n++; continue; }
        const gecerliThumb = isImageDataUrl(p.thumb) ? p.thumb : null;
        bytes = dataUrlBytes(p.dataUrl) + (gecerliThumb ? dataUrlBytes(gecerliThumb) : 0);
        if (bytes > MAX_PHOTO_BYTES) { skipped.n++; continue; }
        if (kabul.length >= MAX_PHOTOS_PER_TREE) { skipped.n++; continue; }
        dataUrl = p.dataUrl;
        thumbUrl = gecerliThumb;
      }

      let id = p.id;
      if (kullanilanIdler.has(id)) {
        id = yeniFotoId(kullanilanIdler);
      }
      kullanilanIdler.add(id);

      kabul.push({
        id,
        ts: typeof p.ts === "string" ? p.ts : yeniZaman(),
        dataUrl,
        thumb: thumbUrl,
        note: typeof p.note === "string" ? p.note : null,
        bytes,
        by: typeof p.by === "string" ? p.by : null
      });
      fotoSayisi++;
    }
    if (kabul.length) veri.photos[code] = kabul;
  }

  return {
    ozet: {
      trees: Object.keys(veri.trees).length,
      activities: veri.activities.length,
      photos: fotoSayisi,
      skipped: skipped.n
    },
    veri
  };
}

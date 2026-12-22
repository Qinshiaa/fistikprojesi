/**
 * local-backend.js — Yerel (cihaz içi) veri arka ucu
 * ------------------------------------------------------------------
 * Uygulamanın tek veri arka ucudur; bütün kayıtlar bu cihazda tutulur.
 * store.js bu arka uca delege eder.
 *
 * VERİ NEREDE DURUYOR?
 *   - Ağaçlar, geçmiş, hastalık, faaliyetler ve ayarlar
 *     (meta / user / gardens) → IndexedDB
 *     ("fistik" veritabanı, js/db.js).
 *   - Fotoğraflar → IndexedDB "photos" deposu, Blob olarak.
 *     Ekranlara yine dataUrl'li nesne ({id, ts, dataUrl, thumb, note,
 *     bytes, by}) gider; bu dosya dönüşümü kendi içinde yapar.
 *     Eski localStorage anahtarları ("fistik.v2.photo.<kod>")
 *     start() içinde bir kez taşınır; taşınamayanlar yerinde kalır.
 *   - IndexedDB kullanılamıyorsa (çok eski tarayıcı / kısıtlı gizli
 *     kip) her şey eskisi gibi localStorage'da tutulur.
 *
 * ESKİ VERİDEN GÖÇ:
 *   Bu sürümden önce her şey localStorage'da "fistik.v2.*"
 *   anahtarlarındaydı. start() ilk açılışta bu veriyi IndexedDB'ye
 *   kopyalar. Göç İDEMPOTENTTİR: "settings/meta" içindeki
 *   migratedToIdb bayrağı bir kez yazılır, listeler ikiye katlanmaz.
 *   Yazma sonrası IndexedDB'den GERİ OKUNUR; sayılar tutmuyorsa
 *   hiçbir localStorage anahtarı silinmez ve uygulama eskisi gibi
 *   localStorage'dan çalışmaya devam eder.
 *
 * NEDEN ANLATIM: tüm dosya localStorage'dan bağımsız değildir; göç
 * sırasında okunan eski anahtarlar ve IndexedDB yoksa çalışan yedek
 * yol burada kalır.
 *
 * DAYANIKLILIK:
 *   - Okuma: JSON bozuksa uygulama çökmez; bozuk ham veri
 *     "<anahtar>.bozuk.<zaman>" olarak yedeklenir.
 *   - Yazma: hata sessizce yutulmaz; anlaşılır Türkçe hata fırlatılır
 *     ve bildirim gösterilir.
 */

import { nowIso, todayLocalIso, toast } from "../util.js";
import {
  parseCode, emptyTree, sanitizeTreePatch, allCodesGlobal, allCodes, isAddableCell,
  isManual, isStatic, validateGardenDef, BAHCE_SINIRI,
  HISTORY_ACTIONS, HISTORY_PAGE, HISTORY_KEEP,
  MAX_PHOTO_BYTES, MAX_PHOTOS_PER_TREE, fieldLabel
} from "../layout.js";
import { dataUrlBytes } from "../photos.js";
import { localToField, validateField } from "../field.js";
import * as db from "../db.js";

/* ==================================================================
 * ANAHTARLAR
 * ================================================================ */

/** localStorage anahtar ön eki (fotoğraflar ve göç kaynağı) */
const ON_EK = "fistik.v2.";
const K = {
  meta:       ON_EK + "meta",
  trees:      ON_EK + "trees",
  history:    ON_EK + "history",
  health:     ON_EK + "health",
  activities: ON_EK + "activities",
  user:       ON_EK + "user",
  gardens:    ON_EK + "gardens"
};
const FOTO_ON_EK = ON_EK + "photo.";
const fotoAnahtari = (code) => FOTO_ON_EK + code;

const SEMA_SURUMU = 2;

/** IndexedDB depo adları (js/db.js şemasıyla aynı) */
const D = {
  trees: "trees",
  history: "history",
  health: "health",
  activities: "activities",
  settings: "settings",
  photos: "photos",
  parcelImages: "parcelImages"
};

/** Göç bayrağı — settings/meta içinde tutulur */
const GOC_BAYRAK = "migratedToIdb";

/** settings deposundaki anahtarların localStorage karşılıkları (yedek yol) */
const AYAR_ANAHTARLARI = {
  meta: K.meta,
  user: K.user,
  gardens: K.gardens
};

/** Hangi depo kullanılıyor? "idb" ya da (IndexedDB yoksa) "local" */
let depoTuru = "local";

/* ==================================================================
 * DÜŞÜK SEVİYE OKUMA / YAZMA (localStorage — fotoğraflar + yedek yol)
 * ================================================================ */

/** Kota hatası mı? (tarayıcıya göre ad/kod değişir) */
function kotaHatasiMi(err) {
  if (!err) return false;
  return (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err.code === 22 ||
    err.code === 1014
  );
}

/**
 * Anahtarı okur ve JSON'a çevirir.
 * Bozuksa: ham veriyi yedekler, varsayılanı döndürür, uyarır.
 */
function oku(anahtar, varsayilan) {
  let ham = null;
  try {
    ham = localStorage.getItem(anahtar);
  } catch (err) {
    console.error(`[local] "${anahtar}" okunamadı:`, err);
    return varsayilan;
  }
  if (ham === null || ham === "") return varsayilan;

  try {
    const v = JSON.parse(ham);

    // Beklenen tipte mi? Değilse bozuk say ve varsayılana dön.
    const diziBekleniyor = Array.isArray(varsayilan);
    const uygun =
      v !== null &&
      typeof v === typeof varsayilan &&
      Array.isArray(v) === diziBekleniyor;

    if (!uygun) throw new Error("Beklenmeyen veri tipi");

    return v;
  } catch (err) {
    console.error(`[local] "${anahtar}" içindeki veri bozuk:`, err);
    // Bozuk veriyi SİLMEDEN kenara al ki elle kurtarılabilsin
    try {
      localStorage.setItem(`${anahtar}.bozuk.${Date.now()}`, ham);
      localStorage.removeItem(anahtar);
    } catch { /* kota doluysa yedekleyemeyiz, yapacak bir şey yok */ }
    toast(
      "Kayıtlı verinin bir bölümü okunamadı ve kenara alındı. " +
      "Uygulama çalışmaya devam ediyor.",
      "warn"
    );
    return varsayilan;
  }
}

/**
 * localStorage anahtarına yazar. Kota dolarsa anlaşılır Türkçe hata
 * fırlatır. ASLA sessizce başarısız olmaz.
 */
function yaz(anahtar, deger) {
  let metin;
  try {
    metin = JSON.stringify(deger);
  } catch (err) {
    console.error(`[local] "${anahtar}" JSON'a çevrilemedi:`, err);
    throw new Error("Veri kaydedilemedi: beklenmeyen bir içerik var.");
  }

  try {
    localStorage.setItem(anahtar, metin);
  } catch (err) {
    console.error(`[local] "${anahtar}" yazılamadı:`, err);
    if (kotaHatasiMi(err)) {
      const mesaj =
        "Cihaz hafızası doldu, kayıt yapılamadı. " +
        "Ayarlar > Yedek Al ile verinizi dışa aktarıp eski fotoğrafları silin.";
      toast(mesaj, "err");
      const e = new Error(mesaj);
      e.name = "KotaDoldu";
      throw e;
    }
    throw new Error("Kayıt yapılamadı: " + (err?.message || "bilinmeyen hata"));
  }
}

/** Anahtarı siler (hata yutulur; silme kritik değildir) */
function sil(anahtar) {
  try { localStorage.removeItem(anahtar); } catch { /* önemsiz */ }
}

/* ==================================================================
 * KALICI YAZMA YARDIMCILARI
 * ================================================================ */

/**
 * Kalıcı yazmayı bekler; hata olursa kullanıcıya bildirir ve fırlatır.
 * @param {Promise<*>} vaat
 * @param {string} ne kullanıcıya gösterilecek iş adı (ör. "Ağaç kaydı")
 */
async function kaliciYaz(vaat, ne) {
  try {
    return await vaat;
  } catch (err) {
    console.error(`[local] ${ne} kaydedilemedi:`, err);
    const mesaj = `${ne} kaydedilemedi: ` + (err?.message || "bilinmeyen hata");
    toast(mesaj, "err");
    throw new Error(mesaj);
  }
}

/** Arka planda yapılan yazma: hata bildirilir, akış durmaz */
function arkaPlandaYaz(vaat, ne) {
  Promise.resolve(vaat).catch((err) => {
    console.error(`[local] ${ne} kaydedilemedi:`, err);
    toast(
      `${ne} kaydedilemedi: ` + (err?.message || "bilinmeyen hata"),
      "err"
    );
  });
}

/** settings deposundan bir ayarı okur */
async function ayarOku(anahtar, varsayilan) {
  if (depoTuru !== "idb") {
    const anahtarAdi = AYAR_ANAHTARLARI[anahtar];
    return anahtarAdi ? oku(anahtarAdi, varsayilan) : varsayilan;
  }
  const kayit = await db.get(D.settings, anahtar);
  if (!kayit || typeof kayit !== "object" || !("value" in kayit)) return varsayilan;
  return kayit.value ?? varsayilan;
}

/** settings deposuna bir ayar yazar */
async function ayarYaz(anahtar, deger) {
  if (depoTuru !== "idb") {
    const anahtarAdi = AYAR_ANAHTARLARI[anahtar];
    if (anahtarAdi) yaz(anahtarAdi, deger);
    return;
  }
  await db.put(D.settings, { key: anahtar, value: deger });
}

/* ==================================================================
 * BASİT YAYIN / ABONE SİSTEMİ (pub-sub)
 * ================================================================ */

const aboneler = new Map();   // konu → Set<fn>

function abone(konu, fn) {
  if (!aboneler.has(konu)) aboneler.set(konu, new Set());
  aboneler.get(konu).add(fn);
  return () => {
    aboneler.get(konu)?.delete(fn);
  };
}

function yayinla(konu, veri) {
  const set = aboneler.get(konu);
  if (!set) return;
  for (const fn of Array.from(set)) {
    try { fn(veri); }
    catch (err) { console.error(`[local] "${konu}" dinleyicisi hata verdi:`, err); }
  }
}

/* ==================================================================
 * BELLEK İÇİ DURUM
 * (treesSnapshot() senkron çalışmak zorunda olduğu için ağaçlar
 *  bellekte Map olarak tutulur. Diğer listeler de ekranlara senkron
 *  cevap verebilsin diye bellekte önbelleklenir; IndexedDB yalnızca
 *  kalıcı katmandır.)
 * ================================================================ */

let agaclar = new Map();          // kod → ağaç belgesi
let gecmisOnbellek = null;        // kod → [geçmiş kaydı]
let saglikOnbellek = null;        // kod → [hastalık kaydı]
let faaliyetOnbellek = null;      // [faaliyet]
let bahceTanimi = null;           // bahçe ölçüleri
let fotoOnbellek = new Map();    // kod → ekran şekli fotoğraf listesi (IDB modu)
let eskiFotoKodlari = new Set(); // göçü taşınamayan, localStorage'da kalan kodlar
let gocEdilenFotoKodlari = new Set(); // bu açılışta taşınan kodlar (photoCount eşitleme)
let metaKayit = {};
let kullanici = null;
let baslatildi = false;

/* --- Ağaçlar --- */

/** Tek ağacı kalıcı depoya yazar */
async function agacYaz(agac) {
  if (depoTuru !== "idb") {
    yaz(K.trees, Object.fromEntries(agaclar));
    return;
  }
  await db.put(D.trees, agac);
}

/** Bellekteki bütün ağaçları yazar (toplu işlemler / göç) */
async function agaclariKaydet() {
  if (depoTuru !== "idb") {
    yaz(K.trees, Object.fromEntries(agaclar));
    return;
  }
  await db.bulkPut(D.trees, Array.from(agaclar.values()));
}

/** Bir ağacı kalıcı depodan siler */
async function agacSil(code) {
  if (depoTuru !== "idb") {
    yaz(K.trees, Object.fromEntries(agaclar));
    return;
  }
  await db.remove(D.trees, code);
}

/** Ağaç değişikliğini dinleyicilere duyurur */
function agaclariDuyur() {
  yayinla("trees", new Map(agaclar));
}

/* ==================================================================
 * BAŞLATMA
 * ================================================================ */

/**
 * Arka ucu hazırlar. store.js tarafından çağrılır.
 * @returns {Promise<{mode:string}>}
 */
export async function start() {
  if (baslatildi) return { mode: "local" };

  // 1) Hangi depo kullanılacak?
  depoTuru = db.available() ? "idb" : "local";
  if (depoTuru === "idb") {
    try {
      await db.openDb();
    } catch (err) {
      console.warn("[local] IndexedDB açılamadı, localStorage kullanılacak:", err);
      toast(
        "Cihaz veritabanı açılamadı, kayıtlar eski yöntemle tutulacak: " +
        (err?.message || "bilinmeyen hata"),
        "warn"
      );
      depoTuru = "local";
    }
  }

  // 2) localStorage'daki eski veriyi BİR KEZ taşı
  if (depoTuru === "idb") {
    try {
      await gocuYap();
    } catch (err) {
      console.warn("[local] Göç yapılamadı, localStorage'dan devam ediliyor:", err);
      toast(
        "Kayıtlar yeni veri deposuna taşınamadı. Veriler eski yerinde korunuyor.",
        "warn"
      );
      depoTuru = "local";
    }
  }

  // 2b) Eski fotoğraf anahtarlarını taşı (kendi başına idempotent,
  // başarısızlığı uygulamayı durdurmaz)
  if (depoTuru === "idb") {
    try {
      await fotoGocuYap();
    } catch (err) {
      console.warn("[local] Fotoğraf göçü yapılamadı:", err);
      toast(
        "Bazı eski fotoğraflar taşınamadı; eski kayıt yerinde duruyor.",
        "warn"
      );
    }
  }

  // 3) Belleğe al
  await veriyiYukle();

  // 3b) Göç eden fotoğrafların sayısını ağaç belgesindeki photoCount
  // alanına işle (harita rozeti doğru görünsün)
  for (const code of gocEdilenFotoKodlari) {
    if (!agaclar.has(code)) continue;
    try {
      await fotoSayisiniGuncelle(code, fotoListesi(code).length);
    } catch (err) {
      console.warn(`[local] ${code} fotoğraf sayacı güncellenemedi:`, err);
    }
  }
  gocEdilenFotoKodlari.clear();

  // 4) Şema sürümü
  metaKayit = metaKayit && typeof metaKayit === "object" ? metaKayit : {};
  if (metaKayit.schemaVersion !== SEMA_SURUMU) {
    metaKayit = { ...metaKayit, schemaVersion: SEMA_SURUMU, updatedAt: nowIso() };
    arkaPlandaYaz(ayarYaz("meta", metaKayit), "Şema bilgisi");
  }

  // 5) Yerel kullanıcı
  kullanici = kullanici || {
    uid: "yerel",
    email: "",
    displayName: "Yerel Kullanıcı",
    photoURL: ""
  };

  baslatildi = true;
  depolamaTahmininiTazele();
  return { mode: "local" };
}

/** Kalıcı depodaki (ya da localStorage'daki) veriyi belleğe okur */
async function veriyiYukle() {
  if (depoTuru === "idb") {
    const agacListe = await db.getAll(D.trees);
    agaclar = new Map(
      agacListe
        .filter((t) => t && typeof t.code === "string")
        .map((t) => [t.code, t])
    );

    gecmisOnbellek = kodaGoreGrupla(await db.getAll(D.history));
    saglikOnbellek = kodaGoreGrupla(await db.getAll(D.health));

    const faaliyetler = await db.getAll(D.activities);
    faaliyetOnbellek = faaliyetler.filter((a) => a && a.id);

    metaKayit = await ayarOku("meta", {});
    kullanici = await ayarOku("user", null);
    bahceTanimi = await ayarOku("gardens", null);

    // Fotoğraflar: Blob → dataUrl, koda göre grupla, ts'ye göre azalan
    fotoOnbellek = new Map();
    const fotoKayitlari = await db.getAll(D.photos);
    for (const kayit of fotoKayitlari) {
      try {
        if (!kayit || typeof kayit.code !== "string" || !kayit.code) {
          console.warn("[local] Kod alanı olmayan fotoğraf kaydı atlandı:", kayit);
          continue;
        }
        if (!(kayit.blob instanceof Blob)) {
          console.warn(`[local] ${kayit.code} fotoğrafının verisi bozuk, atlandı.`);
          continue;
        }
        const dataUrl = await blobToDataUrl(kayit.blob);
        if (!dataUrl) {
          console.warn(`[local] ${kayit.code} fotoğrafı okunamadı, atlandı.`);
          continue;
        }
        const thumb = kayit.thumb instanceof Blob
          ? await blobToDataUrl(kayit.thumb)
          : null;
        const liste = fotoOnbellek.get(kayit.code) || [];
        liste.push({
          id: kayit.id,
          ts: typeof kayit.ts === "string" ? kayit.ts : "",
          dataUrl,
          thumb: thumb || null,
          note: typeof kayit.note === "string" ? kayit.note : null,
          bytes: Number(kayit.bytes) || dataUrlBytes(dataUrl) + dataUrlBytes(thumb || ""),
          by: typeof kayit.by === "string" ? kayit.by : null
        });
        fotoOnbellek.set(kayit.code, liste);
      } catch (err) {
        console.warn("[local] Bir fotoğraf kaydı okunamadı, atlandı:", err);
      }
    }
    for (const [code, liste] of fotoOnbellek) {
      fotoOnbellek.set(code, fotoSirala(liste));
    }
    return;
  }

  // Yedek yol: her şey localStorage'da
  const ham = oku(K.trees, {});
  agaclar = new Map(Object.entries(ham || {}));
  gecmisOnbellek = oku(K.history, {});
  saglikOnbellek = oku(K.health, {});
  faaliyetOnbellek = oku(K.activities, []);
  metaKayit = oku(K.meta, {});
  kullanici = oku(K.user, null);
  bahceTanimi = oku(K.gardens, null);
}

/** Diskteki kayıtları "kod → liste" biçimine çevirir */
function kodaGoreGrupla(kayitlar) {
  const harita = {};
  for (const kayit of kayitlar) {
    if (!kayit || typeof kayit !== "object") continue;
    const { code, ...govde } = kayit;
    if (typeof code !== "string" || !code) continue;
    if (!harita[code]) harita[code] = [];
    harita[code].push(govde);
  }
  return harita;
}

/** "kod → liste" biçimindeki kayıt sayısını toplar */
function kayitSayisi(harita) {
  let toplam = 0;
  for (const liste of Object.values(harita || {})) {
    if (Array.isArray(liste)) toplam += liste.length;
  }
  return toplam;
}

/* ==================================================================
 * TEK SEFERLİK GÖÇ: localStorage ("fistik.v2.*") → IndexedDB
 * ================================================================ */

/**
 * Eski localStorage verisini IndexedDB'ye kopyalar.
 *
 * KURALLAR:
 *   - Bayrak (settings/meta → migratedToIdb) varsa hiçbir şey yapılmaz.
 *   - Yazdıktan sonra IndexedDB'den GERİ OKUNUR; sayılar tutmuyorsa
 *     hiçbir localStorage anahtarı SİLİNMEZ ve uygulama localStorage
 *     ile çalışmaya devam eder.
 *   - Fotoğraf anahtarlarına ("fistik.v2.photo.*") ve eski prototip
 *     "fistikDB" anahtarına DOKUNULMAZ.
 */
async function gocuYap() {
  const meta = await ayarOku("meta", {});
  if (meta && typeof meta === "object" && meta[GOC_BAYRAK]) return;

  const agacHam = oku(K.trees, {});
  const gecmisHam = oku(K.history, {});
  const saglikHam = oku(K.health, {});
  const faaliyetHam = oku(K.activities, []);
  const bahceHam = oku(K.gardens, null);

  const agacSayisi = Object.keys(agacHam || {}).length;
  const gecmisSayisi = kayitSayisi(gecmisHam);
  const saglikSayisi = kayitSayisi(saglikHam);
  const faaliyetSayisi = Array.isArray(faaliyetHam) ? faaliyetHam.length : 0;

  const tasinacakVar =
    agacSayisi + gecmisSayisi + saglikSayisi + faaliyetSayisi > 0 ||
    bahceHam !== null ||
    Boolean(localStorage.getItem(K.user));

  const yeniMeta = { ...(meta && typeof meta === "object" ? meta : {}), [GOC_BAYRAK]: nowIso() };

  // Taşınacak bir şey yok: hiçbir şey yazılmaz, bayrak da konmaz.
  // Böylece (ör. sonradan geri yüklenen) eski veri ilk kez görüldüğünde
  // göç yine çalışır. Maliyeti açılışta birkaç localStorage okumasıdır.
  if (!tasinacakVar) return;

  // --- Yazma: IndexedDB'de ANLAMLI kimlik ve kod olmalı ---
  const agacKayitlari = Object.values(agacHam || {})
    .filter((t) => t && typeof t.code === "string");

  const gecmisKayitlari = [];
  for (const [code, liste] of Object.entries(gecmisHam || {})) {
    if (!Array.isArray(liste)) continue;
    for (const k of liste) {
      if (!k || typeof k !== "object") continue;
      gecmisKayitlari.push({ ...k, code, id: gecerliId(k.id) });
    }
  }

  const saglikKayitlari = [];
  for (const [code, liste] of Object.entries(saglikHam || {})) {
    if (!Array.isArray(liste)) continue;
    for (const k of liste) {
      if (!k || typeof k !== "object") continue;
      saglikKayitlari.push({ ...k, code, id: gecerliId(k.id) });
    }
  }

  const faaliyetKayitlari = (Array.isArray(faaliyetHam) ? faaliyetHam : [])
    .filter((a) => a && typeof a === "object")
    .map((a) => ({ ...a, id: gecerliId(a.id) }));

  await db.bulkPut(D.trees, agacKayitlari);
  await db.bulkPut(D.history, gecmisKayitlari);
  await db.bulkPut(D.health, saglikKayitlari);
  await db.bulkPut(D.activities, faaliyetKayitlari);

  const kullaniciHam = oku(K.user, null);
  if (kullaniciHam) await ayarYaz("user", kullaniciHam);
  if (bahceHam !== null) await ayarYaz("gardens", bahceHam);

  // --- Doğrulama: geri oku ve say ---
  const [agacGeri, gecmisGeri, saglikGeri, faaliyetGeri] = await Promise.all([
    db.getAll(D.trees),
    db.getAll(D.history),
    db.getAll(D.health),
    db.getAll(D.activities)
  ]);
  const bahceGeri = await ayarOku("gardens", null);

  const dogru =
    agacGeri.length === agacSayisi &&
    gecmisGeri.length === gecmisSayisi &&
    saglikGeri.length === saglikSayisi &&
    faaliyetGeri.length === faaliyetSayisi &&
    JSON.stringify(bahceGeri ?? null) === JSON.stringify(bahceHam ?? null);

  if (!dogru) {
    console.warn(
      "[local] Göç doğrulanamadı, localStorage'dan devam ediliyor.",
      {
        agac: [agacSayisi, agacGeri.length],
        gecmis: [gecmisSayisi, gecmisGeri.length],
        saglik: [saglikSayisi, saglikGeri.length],
        faaliyet: [faaliyetSayisi, faaliyetGeri.length]
      }
    );
    toast(
      "Kayıtlar yeni veri deposuna taşınamadı. Veriler eski yerinde korunuyor.",
      "warn"
    );
    depoTuru = "local";
    return;   // HİÇBİR localStorage anahtarı silinmedi
  }

  // --- Doğrulandı: bayrağı yaz, eski JSON anahtarlarını sil ---
  await ayarYaz("meta", yeniMeta);

  // Fotoğraf anahtarları (fistik.v2.photo.*) ve "fistikDB" bu listede YOK.
  for (const anahtar of [
    K.meta, K.trees, K.history, K.health, K.activities,
    K.user, K.gardens, K.members, K.invites
  ]) {
    sil(anahtar);
  }

  toast("Kayıtlar bu cihazın yeni veri deposuna taşındı.", "info");
}

/* ==================================================================
 * FOTOĞRAF GÖÇÜ: localStorage ("fistik.v2.photo.<kod>") → IndexedDB
 * ================================================================ */

/** dataUrl → Blob (varsayılan image/jpeg; istenirse tür verilir) */
async function dataUrlToBlob(dataUrl, tur = "image/jpeg") {
  try {
    const cevap = await fetch(dataUrl);
    const blob = await cevap.blob();
    if (blob.type === tur) return blob;
    return new Blob([blob], { type: tur });
  } catch {
    const virgul = String(dataUrl).indexOf(",");
    if (virgul < 0) throw new Error("Fotoğraf verisi okunamadı.");
    const ikili = atob(String(dataUrl).slice(virgul + 1));
    const dizi = new Uint8Array(ikili.length);
    for (let i = 0; i < ikili.length; i++) dizi[i] = ikili.charCodeAt(i);
    return new Blob([dizi], { type: tur });
  }
}

/** Blob → dataUrl ("data:image/jpeg;base64,...") */
function blobToDataUrl(blob) {
  return new Promise((cozumle, reddet) => {
    try {
      const okuyucu = new FileReader();
      okuyucu.onload = () => cozumle(typeof okuyucu.result === "string" ? okuyucu.result : "");
      okuyucu.onerror = () => reddet(okuyucu.error || new Error("Fotoğraf okunamadı."));
      okuyucu.readAsDataURL(blob);
    } catch (err) {
      reddet(err);
    }
  });
}

/** Ekran şeklindeki listeyi ts'ye göre azalan sıralar */
function fotoSirala(liste) {
  return liste.slice().sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
}

/**
 * Eski fotoğraf anahtarlarını IndexedDB'ye taşır.
 *
 * HER KOD İÇİN TEK KARAR:
 *   - Bütün kayıtlar geçerliyse hepsi tek işlemde yazılır, geri okunur,
 *     doğrulanırsa localStorage anahtarı silinir.
 *   - Tek bir kayıt bile geçersizse/fazlaysa o kod için HİÇBİR ŞEY
 *     yazılmaz, anahtar silinmez; kod bu oturumda "eski" işaretlenir
 *     ve okuma/yazma eskisi gibi localStorage'dan yapılır.
 *
 * İdempotenttir: ana güç bayrağına (migratedToIdb) dokunmaz; başarıda
 * anahtar silinir, ikinci açılışta yapılacak bir şey kalmaz.
 */
async function fotoGocuYap() {
  if (depoTuru !== "idb") return;

  const anahtarlar = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(FOTO_ON_EK)) anahtarlar.push(k);
    }
  } catch (err) {
    console.warn("[local] Fotoğraf anahtarları taranamadı:", err);
    return;
  }
  if (!anahtarlar.length) return;

  let kullanilanIdler;
  try {
    const mevcutlar = await db.getAll(D.photos);
    kullanilanIdler = new Set(mevcutlar.map((k) => k && k.id).filter(Boolean));
  } catch (err) {
    console.warn("[local] Fotoğraf deposu okunamadı, göç yapılmadı:", err);
    toast("Bazı eski fotoğraflar taşınamadı; eski kayıt yerinde duruyor.", "warn");
    return;
  }

  let tasinan = 0;
  let kalan = 0;

  for (const anahtar of anahtarlar) {
    const code = anahtar.slice(FOTO_ON_EK.length);
    if (!parseCode(code)) {
      console.warn(`[local] Geçersiz ağaç kodlu fotoğraf anahtarına dokunulmadı: ${anahtar}`);
      kalan++;
      continue;
    }

    // Ham değer doğrudan okunur: oku() bozuk veriyi kenara alır; göçte
    // eski anahtara dokunmuyoruz.
    let ham = null;
    try { ham = localStorage.getItem(anahtar); } catch { ham = null; }
    if (ham === null || ham === "") continue;

    let liste;
    try {
      liste = JSON.parse(ham);
    } catch (err) {
      console.warn(`[local] ${anahtar} bozuk JSON, yerinde bırakıldı:`, err);
      eskiFotoKodlari.add(code);
      kalan++;
      continue;
    }

    const gecerliMi =
      Array.isArray(liste) &&
      liste.length <= MAX_PHOTOS_PER_TREE &&
      liste.every((f) => {
        if (!f || typeof f !== "object") return false;
        if (!isImageDataUrl(f.dataUrl)) return false;
        const thumbGecerli = isImageDataUrl(f.thumb) ? f.thumb : "";
        const gercek = dataUrlBytes(f.dataUrl) + dataUrlBytes(thumbGecerli);
        if (gercek > MAX_PHOTO_BYTES) return false;
        if (typeof f.bytes === "number" && f.bytes > MAX_PHOTO_BYTES) return false;
        return true;
      });

    if (!gecerliMi) {
      console.warn(`[local] ${anahtar} içindeki kayıtlar geçersiz ya da sınır aşılmış; yerinde bırakıldı.`);
      eskiFotoKodlari.add(code);
      kalan++;
      continue;
    }

    if (!liste.length) {
      sil(anahtar);
      continue;
    }

    try {
      const kayitlar = [];
      const simdi = nowIso();
      for (const f of liste) {
        let id = (typeof f.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(f.id)) ? f.id : null;
        if (!id || kullanilanIdler.has(id)) {
          do { id = yeniId(); } while (kullanilanIdler.has(id));
        }
        kullanilanIdler.add(id);

        const thumbGecerli = isImageDataUrl(f.thumb) ? f.thumb : null;
        const bytes = (typeof f.bytes === "number" && f.bytes > 0)
          ? f.bytes
          : dataUrlBytes(f.dataUrl) + dataUrlBytes(thumbGecerli || "");

        kayitlar.push({
          id,
          code,
          ts: typeof f.ts === "string" ? f.ts : simdi,
          note: typeof f.note === "string" ? f.note : null,
          bytes,
          by: typeof f.by === "string" ? f.by : null,
          blob: await dataUrlToBlob(f.dataUrl),
          thumb: thumbGecerli ? await dataUrlToBlob(thumbGecerli) : null
        });
      }

      // TEK işlemde yaz
      await db.bulkPut(D.photos, kayitlar);

      // Index'ten geri oku ve doğrula
      const geri = await db.getAllByIndex(D.photos, "code", code);
      const geriIdler = new Set(geri.map((k) => k && k.id));
      if (!kayitlar.every((k) => geriIdler.has(k.id))) {
        // Doğrulanamadı: yazılanları geri al, anahtarı bırak
        try {
          await db.transaction(D.photos, "readwrite", (tx) => {
            const s = tx.objectStore(D.photos);
            for (const k of kayitlar) s.delete(k.id);
          });
        } catch { /* önemsiz */ }
        throw new Error("Geri okuma doğrulanamadı");
      }

      sil(anahtar);
      gocEdilenFotoKodlari.add(code);
      tasinan++;
    } catch (err) {
      console.warn(`[local] ${code} fotoğrafları taşınamadı, eski kayıt yerinde:`, err);
      eskiFotoKodlari.add(code);
      kalan++;
    }
  }

  // Tek toast: kısmen başarısızsa yalnız uyarı, tamamen başarılıysa bilgi
  if (kalan > 0) {
    toast("Bazı eski fotoğraflar taşınamadı; eski kayıt yerinde duruyor.", "warn");
  } else if (tasinan > 0) {
    toast("Fotoğraflar bu cihazın yeni veri deposuna taşındı.", "info");
  }
}

/** Kaydeden kişinin adı (geçmiş kayıtlarında görünür) */
function kimYapti() {
  return kullanici?.displayName || kullanici?.email || "Yerel Kullanıcı";
}

/* ==================================================================
 * KİMLİK (yerel modda gerçek hesap yoktur)
 * ================================================================ */

/**
 * Kullanıcı değişimini dinler. Yerel modda hemen sahte bir
 * yerel kullanıcı verilir; giriş ekranı beklemeye gerek kalmaz.
 */
export function onAuth(cb) {
  const cikis = abone("auth", cb);
  queueMicrotask(() => {
    try { cb(kullanici); } catch (err) { console.error("[local] onAuth hatası:", err); }
  });
  return cikis;
}

export function currentUser() {
  return kullanici;
}

/** Yerel kullanıcının adını/e-postasını günceller (kim kaydetti bilgisi için) */
async function kullaniciyiGuncelle(patch) {
  kullanici = { ...kullanici, ...patch };
  await kaliciYaz(ayarYaz("user", kullanici), "Kullanıcı bilgisi");
  yayinla("auth", kullanici);
  return kullanici;
}

export async function registerEmail(email, _pw, displayName) {
  await kullaniciyiGuncelle({
    email: String(email || "").trim(),
    displayName: String(displayName || "").trim() || "Yerel Kullanıcı"
  });
  return kullanici;
}

export async function signOutUser() {
  await kullaniciyiGuncelle({ uid: "yerel", email: "", displayName: "Yerel Kullanıcı", photoURL: "" });
}

/** Yerel modda cihazın sahibi her yetkiye sahiptir */
export function isOwner() {
  return true;
}

/* ==================================================================
 * AĞAÇLAR
 * ================================================================ */

export function subscribeTrees(cb) {
  const cikis = abone("trees", cb);
  queueMicrotask(() => {
    try { cb(new Map(agaclar)); } catch (err) { console.error("[local] subscribeTrees hatası:", err); }
  });
  return cikis;
}

export function treesSnapshot() {
  return new Map(agaclar);
}

/** Yerel veri her zaman hazırdır */
export function treesLoaded() {
  return true;
}

export function getTree(code) {
  return agaclar.get(code) || null;
}

/**
 * Ağacı kaydeder (birleştirerek).
 * Şemada olmayan alanlar atılır, boş girişler null olur;
 * uydurma varsayılan ASLA yazılmaz.
 */
export async function saveTree(code, patch) {
  const p = parseCode(code);
  if (!p) throw new Error(`Geçersiz ağaç kodu: ${code}`);

  const mevcut = agaclar.get(code) || emptyTree(code);
  const temiz = sanitizeTreePatch(patch);

  const yeni = {
    ...mevcut,
    ...temiz,
    code,
    garden: p.gardenId,
    row: p.row,
    col: p.col,
    updatedAt: nowIso(),
    updatedBy: kimYapti()
  };

  agaclar.set(code, yeni);
  await kaliciYaz(agacYaz(yeni), "Ağaç kaydı");
  agaclariDuyur();
  return yeni;
}

/**
 * Tek bir alanı günceller ve geçmişe kayıt düşer.
 * Değer GERÇEKTEN değişmediyse ne yazar ne de geçmiş üretir
 * (gereksiz şişmeyi önler).
 */
export async function setTreeField(code, field, value) {
  const p = parseCode(code);
  if (!p) throw new Error(`Geçersiz ağaç kodu: ${code}`);

  const mevcut = agaclar.get(code) || emptyTree(code);
  const temiz = sanitizeTreePatch({ [field]: value });

  // Alan şemada yoksa sanitize onu atmıştır
  if (!(field in temiz)) {
    throw new Error(`Bilinmeyen alan: ${field}`);
  }

  const eski = mevcut[field] ?? null;
  const yeniDeger = temiz[field] ?? null;

  // DEĞİŞMEDİYSE HİÇBİR ŞEY YAPMA
  if (eski === yeniDeger) return mevcut;

  const yeni = {
    ...mevcut,
    [field]: yeniDeger,
    code,
    garden: p.gardenId,
    row: p.row,
    col: p.col,
    updatedAt: nowIso(),
    updatedBy: kimYapti()
  };

  agaclar.set(code, yeni);
  await kaliciYaz(agacYaz(yeni), "Ağaç kaydı");

  await addHistory(code, {
    action: HISTORY_ACTIONS.QUICK,
    field,
    from: eski,
    to: yeniDeger,
    note: `${fieldLabel(field)}: ${eski ?? "—"} → ${yeniDeger ?? "—"}`
  });

  agaclariDuyur();
  return yeni;
}

/** Birden çok ağacın aynı alanını topluca günceller */
export async function bulkSetField(codes, field, value) {
  const liste = Array.isArray(codes) ? codes : [];
  const temiz = sanitizeTreePatch({ [field]: value });
  if (!(field in temiz)) throw new Error(`Bilinmeyen alan: ${field}`);
  const yeniDeger = temiz[field] ?? null;

  const zaman = nowIso();
  const kim = kimYapti();
  let degisen = 0;
  const yazilacakGecmis = [];

  for (const code of liste) {
    const p = parseCode(code);
    if (!p) continue;

    const mevcut = agaclar.get(code) || emptyTree(code);
    const eski = mevcut[field] ?? null;
    if (eski === yeniDeger) continue;      // değişmeyeni atla

    agaclar.set(code, {
      ...mevcut,
      [field]: yeniDeger,
      code, garden: p.gardenId, row: p.row, col: p.col,
      updatedAt: zaman, updatedBy: kim
    });

    const sonuc = gecmisEkleHam(code, {
      action: HISTORY_ACTIONS.BULK,
      field,
      from: eski,
      to: yeniDeger,
      note: `Toplu güncelleme — ${fieldLabel(field)}: ${eski ?? "—"} → ${yeniDeger ?? "—"}`
    });
    yazilacakGecmis.push({ code, sonuc });
    degisen++;
  }

  if (degisen) {
    const yazmalar = [agaclariKaydet(), ...yazilacakGecmis.map((y) => gecmisYaz(y.code, y.sonuc))];
    await kaliciYaz(Promise.all(yazmalar), "Toplu güncelleme");
    agaclariDuyur();
  }
  return { changed: degisen, total: liste.length };
}

/**
 * Haritaya ELLE yeni ağaç ekler (boş bir hücreye fidan dikimi).
 *
 * DURUM ATANMAZ — yeni ağaç "Kayıtsız" görünür, durumunu kullanıcı girer.
 *
 * @param {string} code
 * @param {{x:number,y:number}} [konum] İsteğe bağlı düzlem koordinatı (metre, 0–10000)
 * @returns {Promise<{code:string, queued:boolean}>}
 */
export async function addManualTree(code, konum) {
  if (agaclar.has(code)) {
    throw new Error("Bu konumda zaten bir ağaç var.");
  }
  if (!isAddableCell(code)) {
    throw new Error("Bu konuma ağaç eklenemez (harita sınırlarının dışında ya da dolu).");
  }

  let nokta = null;
  if (konum !== null && konum !== undefined) {
    if (
      typeof konum !== "object" ||
      !Number.isFinite(konum.x) || !Number.isFinite(konum.y) ||
      konum.x < 0 || konum.x > 10000 || konum.y < 0 || konum.y > 10000
    ) {
      throw new Error("Ağaç konumu geçersiz: koordinatlar 0 ile 10000 metre arasında olmalı.");
    }
    nokta = {
      x: Math.round(konum.x * 100) / 100,
      y: Math.round(konum.y * 100) / 100
    };
  }

  const p = parseCode(code, { ekleme: true });
  const zaman = nowIso();

  const govde = {
    code,
    garden: p.gardenId,
    row: p.row,
    col: p.col,
    manual: true,
    addedAt: zaman,
    addedBy: kimYapti(),
    updatedAt: zaman,
    updatedBy: kimYapti()
  };
  if (nokta) {
    govde.posX = nokta.x;
    govde.posY = nokta.y;
  }

  agaclar.set(code, govde);
  try {
    await kaliciYaz(agacYaz(govde), "Ağaç kaydı");
  } catch (err) {
    // Kalıcı yazma başarısızsa bellekte hayalet kayıt bırakma
    agaclar.delete(code);
    throw err;
  }

  const sonuc = gecmisEkleHam(code, {
    ts: zaman,
    action: HISTORY_ACTIONS.ADD,
    note: nokta ? "Ağaç otomatik dizilimle eklendi" : "Ağaç haritaya elle eklendi"
  });
  await kaliciYaz(gecmisYaz(code, sonuc), "Ağaç geçmişi");

  yayinla("history:" + code, gecmisListesi(code));
  agaclariDuyur();
  return { code, queued: false };
}

/**
 * Bir ağacı alt kayıtlarıyla (geçmiş / hastalık / fotoğraf) birlikte siler.
 *
 *  - Haritaya ELLE eklenmiş ağaç: belgesi tümden kaldırılır.
 *  - Sabit yerleşimdeki ağaç: belgesi `removed:true` mezar taşına dönüşür.
 *    Böylece ağaç haritadan, ızgaradan, raporlardan ve toplamlardan çıkar;
 *    yeni bir ağaç eklenirken o hücre boş sayılmaz.
 *
 * Kural arayüzde değil BURADA da uygulanır.
 *
 * @param {string} code
 * @returns {Promise<{deleted:number}>}
 */
export async function deleteTree(code) {
  const mevcut = agaclar.get(code);
  const p = parseCode(code);
  if (!p) throw new Error("Bu ağaç kaydı bulunamadı.");
  if (mevcut && mevcut.removed === true) throw new Error("Bu ağaç kaydı bulunamadı.");
  const sabit = isStatic(code);
  if (!mevcut && !sabit) throw new Error("Bu ağaç kaydı bulunamadı.");

  // Önce alt kayıtlar: ağaç silinip geçmiş/fotoğraf kalırsa bunlar
  // hiçbir ekranda görünmez ama cihaz hafızasını doldurmaya devam eder.
  const gecmis = gecmisHepsi();
  if (code in gecmis) {
    delete gecmis[code];
    await kaliciYaz(gecmisiKodlaSil(code), "Ağaç geçmişi");
  }

  const saglik = saglikHepsi();
  if (code in saglik) {
    delete saglik[code];
    await kaliciYaz(sagligiKodlaSil(code), "Hastalık kayıtları");
  }

  if (depoTuru === "idb" && !eskiFotoKodlari.has(code)) {
    await kaliciYaz(db.removeByIndex(D.photos, "code", code), "Ağaç fotoğrafları");
  } else {
    sil(fotoAnahtari(code));
  }
  fotoOnbellek.delete(code);
  eskiFotoKodlari.delete(code);

  if (sabit) {
    const anit = { ...emptyTree(code), removed: true };
    agaclar.set(code, anit);
    await kaliciYaz(agacYaz(anit), "Ağaç silme");
  } else {
    agaclar.delete(code);
    await kaliciYaz(agacSil(code), "Ağaç silme");
  }

  yayinla("history:" + code, []);
  yayinla("health:" + code, []);
  yayinla("photos:" + code, []);
  agaclariDuyur();
  return { deleted: 1 };
}

/**
 * Bir ağacın harita konumunu (`posX`/`posY`) günceller ve geçmişe
 * "Harita konumu güncellendi" kaydı düşer.
 *
 * Belge yoksa `emptyTree` üzerinden yeni belge üretilir; `manual` veya
 * durum alanı yazılmaz. Önce ağaç belgesi, sonra geçmiş kalıcı yazılır.
 * Herhangi bir yazma başarısız olursa hem bellek hem depo eski hâline
 * döndürülür ve yarım kayıt bırakılmaz.
 *
 * @param {string} code
 * @param {{x:number,y:number}} konum Düzlem koordinatı (metre, 0–10000)
 * @returns {Promise<object>} güncel ağaç belgesi
 */
export async function setTreePosition(code, konum) {
  const p = parseCode(code);
  if (!p) throw new Error(`Geçersiz ağaç kodu: ${code}`);

  if (
    !konum || typeof konum !== "object" ||
    !Number.isFinite(konum.x) || !Number.isFinite(konum.y) ||
    konum.x < 0 || konum.x > 10000 || konum.y < 0 || konum.y > 10000
  ) {
    throw new Error("Ağaç konumu geçersiz: koordinatlar 0 ile 10000 metre arasında olmalı.");
  }

  const x = Math.round(konum.x * 100) / 100;
  const y = Math.round(konum.y * 100) / 100;

  const eski = agaclar.get(code) || null;
  const mevcut = eski ? { ...eski } : emptyTree(code);
  const zaman = nowIso();
  const kim = kimYapti();
  const yeni = {
    ...mevcut,
    code,
    garden: p.gardenId,
    row: p.row,
    col: p.col,
    posX: x,
    posY: y,
    updatedAt: zaman,
    updatedBy: kim
  };

  const gecmis = gecmisHepsi();
  const eskiGecmisVardi = Object.prototype.hasOwnProperty.call(gecmis, code);
  const eskiGecmisListe = eskiGecmisVardi && Array.isArray(gecmis[code])
    ? gecmis[code].slice()
    : [];

  const sonuc = gecmisEkleHam(code, {
    ts: zaman,
    action: HISTORY_ACTIONS.FIELD,
    field: "posX",
    from: eski && Number.isFinite(eski.posX) && Number.isFinite(eski.posY)
      ? `${eski.posX}, ${eski.posY}`
      : null,
    to: `${x}, ${y}`,
    note: "Harita konumu güncellendi"
  });

  const eskiHam = depoTuru === "idb" ? null : {
    trees: localStorage.getItem(K.trees),
    history: localStorage.getItem(K.history)
  };

  agaclar.set(code, yeni);
  try {
    await kaliciYaz(agacYaz(yeni), "Ağaç kaydı");
    await kaliciYaz(gecmisYaz(code, sonuc), "Ağaç geçmişi");
  } catch (err) {
    // --- Belleği eski hâline döndür ---
    if (eski) agaclar.set(code, eski);
    else agaclar.delete(code);
    if (eskiGecmisVardi) gecmis[code] = eskiGecmisListe;
    else delete gecmis[code];

    // --- Kalıcı depoyu da geri al (en iyi çaba) ---
    try {
      if (depoTuru === "idb") {
        if (eski) await db.put(D.trees, eski).catch(() => {});
        else await db.remove(D.trees, code).catch(() => {});
        await db.remove(D.history, sonuc.kayit.id).catch(() => {});
        for (const eskiKayit of eskiGecmisListe) {
          await db.put(D.history, { ...eskiKayit, code }).catch(() => {});
        }
      } else {
        const geriYaz = (anahtar, deger) => {
          try {
            if (localStorage.getItem(anahtar) === deger) return;
            if (deger === null) localStorage.removeItem(anahtar);
            else localStorage.setItem(anahtar, deger);
          } catch (e) {
            console.error(`[local] "${anahtar}" geri yazılamadı:`, e);
          }
        };
        geriYaz(K.trees, eskiHam.trees);
        geriYaz(K.history, eskiHam.history);
      }
    } catch (geriErr) {
      console.error("[local] Ağaç konumu geri alınamadı:", geriErr);
    }

    console.error("[local] Ağaç konumu kaydedilemedi:", err);
    throw new Error("Ağaç konumu kaydedilemedi: " + (err?.message || "bilinmeyen hata"));
  }

  yayinla("history:" + code, gecmisListesi(code));
  agaclariDuyur();
  return yeni;
}

/* ==================================================================
 * GEÇMİŞ
 * ================================================================ */

/** Kod → liste haritası (bellek) */
function gecmisHepsi() {
  if (!gecmisOnbellek) gecmisOnbellek = {};
  return gecmisOnbellek;
}

/** Geçmiş kayıtlarını kalıcı depoya yazar */
async function gecmisYaz(code, sonuc) {
  const { kayit, kirpilan } = sonuc;
  if (depoTuru !== "idb") {
    yaz(K.history, gecmisHepsi());
    return;
  }
  const vaatler = [db.put(D.history, { ...kayit, code })];
  // Sınırı aşan eski kayıtlar diskte kalmasın
  for (const eski of kirpilan) vaatler.push(db.remove(D.history, eski.id));
  await Promise.all(vaatler);
}

/** Bellekteki TÜM geçmişi yazar (göç / yedekten yükleme) */
async function gecmisiKaydet() {
  if (depoTuru !== "idb") {
    yaz(K.history, gecmisHepsi());
    return;
  }
  const kayitlar = [];
  for (const [code, liste] of Object.entries(gecmisHepsi())) {
    for (const k of liste) kayitlar.push({ ...k, code });
  }
  await db.bulkPut(D.history, kayitlar);
}

/** Bir ağacın bütün geçmiş kayıtlarını diskten siler */
async function gecmisiKodlaSil(code) {
  if (depoTuru !== "idb") return;
  const kayitlar = await db.getAllByIndex(D.history, "code", code);
  await Promise.all(kayitlar.map((k) => db.remove(D.history, k.id)));
}

/**
 * Geçmişe kayıt ekler (diske YAZMAZ; çağıran gecmisYaz'ı kullanır).
 * @returns {{kayit:object, kirpilan:object[]}}
 */
function gecmisEkleHam(code, entry) {
  const hepsi = gecmisHepsi();
  const liste = hepsi[code] || [];
  const kayit = {
    id: yeniId(),
    ts: entry.ts || nowIso(),
    action: entry.action || HISTORY_ACTIONS.FIELD,
    field: entry.field ?? null,
    from: entry.from ?? null,
    to: entry.to ?? null,
    note: entry.note ?? null,
    by: entry.by || kimYapti()
  };
  liste.push(kayit);
  // Sınırsız büyümesin
  const kirpilan = liste.length > HISTORY_KEEP ? liste.slice(0, liste.length - HISTORY_KEEP) : [];
  hepsi[code] = kirpilan.length ? liste.slice(-HISTORY_KEEP) : liste;
  return { kayit, kirpilan };
}

export function subscribeHistory(code, cb) {
  const konu = "history:" + code;
  const cikis = abone(konu, cb);
  queueMicrotask(() => {
    try { cb(gecmisListesi(code)); } catch (err) { console.error(err); }
  });
  return cikis;
}

/** Tarihe göre azalan (en yeni önce), ilk HISTORY_PAGE kayıt */
function gecmisListesi(code) {
  const liste = gecmisHepsi()[code] || [];
  return liste
    .slice()
    .sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")))
    .slice(0, HISTORY_PAGE);
}

export async function addHistory(code, entry) {
  const sonuc = gecmisEkleHam(code, entry || {});
  await kaliciYaz(gecmisYaz(code, sonuc), "Ağaç geçmişi");
  yayinla("history:" + code, gecmisListesi(code));
}

/* ==================================================================
 * HASTALIK / KURUMA
 * ================================================================ */

function saglikHepsi() {
  if (!saglikOnbellek) saglikOnbellek = {};
  return saglikOnbellek;
}

/** Tek hastalık kaydını yazar */
async function saglikYaz(code, kayit) {
  if (depoTuru !== "idb") {
    yaz(K.health, saglikHepsi());
    return;
  }
  await db.put(D.health, { ...kayit, code });
}

/** Bellekteki TÜM hastalık kayıtlarını yazar (göç / yedekten yükleme) */
async function saglikKaydet() {
  if (depoTuru !== "idb") {
    yaz(K.health, saglikHepsi());
    return;
  }
  const kayitlar = [];
  for (const [code, liste] of Object.entries(saglikHepsi())) {
    for (const k of liste) kayitlar.push({ ...k, code });
  }
  await db.bulkPut(D.health, kayitlar);
}

/** Bir ağacın bütün hastalık kayıtlarını diskten siler */
async function sagligiKodlaSil(code) {
  if (depoTuru !== "idb") return;
  const kayitlar = await db.getAllByIndex(D.health, "code", code);
  await Promise.all(kayitlar.map((k) => db.remove(D.health, k.id)));
}

function saglikListesi(code) {
  const liste = saglikHepsi()[code] || [];
  return liste.slice().sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
}

export function subscribeHealth(code, cb) {
  const konu = "health:" + code;
  const cikis = abone(konu, cb);
  queueMicrotask(() => {
    try { cb(saglikListesi(code)); } catch (err) { console.error(err); }
  });
  return cikis;
}

export async function addHealth(code, rec) {
  const hepsi = saglikHepsi();
  const liste = hepsi[code] || [];
  const kayit = {
    id: yeniId(),
    ts: rec?.ts || nowIso(),
    type: rec?.type ?? null,
    status: rec?.status ?? null,
    reason: rec?.reason ?? null,
    action: rec?.action ?? null,
    note: rec?.note ?? null,
    photoId: rec?.photoId ?? null,     // fotoğraf ayrı koleksiyonda durur
    by: rec?.by || kimYapti()
  };
  liste.push(kayit);
  hepsi[code] = liste;
  await kaliciYaz(saglikYaz(code, kayit), "Hastalık kaydı");
  yayinla("health:" + code, saglikListesi(code));
  return kayit;
}

export async function deleteHealth(code, id) {
  const hepsi = saglikHepsi();
  const liste = hepsi[code] || [];
  hepsi[code] = liste.filter((x) => x.id !== id);
  await kaliciYaz(saglikSil(id), "Hastalık kaydı");
  yayinla("health:" + code, saglikListesi(code));
}

/** Tek hastalık kaydını diskten siler */
async function saglikSil(id) {
  if (depoTuru !== "idb") {
    yaz(K.health, saglikHepsi());
    return;
  }
  await db.remove(D.health, id);
}

/* ==================================================================
 * FOTOĞRAFLAR  (IndexedDB "photos" deposu — Blob olarak)
 * Ekranlara giden şekil DEĞİŞMEZ: {id, ts, dataUrl, thumb, note, bytes, by}
 * ================================================================ */

/** Bu kodun fotoğrafları eski localStorage anahtarında mı duruyor? */
function eskiFotoYoluMu(code) {
  return depoTuru !== "idb" || eskiFotoKodlari.has(code);
}

function fotoListesi(code) {
  if (!eskiFotoYoluMu(code)) {
    return fotoSirala(fotoOnbellek.get(code) || []);
  }
  const liste = oku(fotoAnahtari(code), []);
  return Array.isArray(liste) ? fotoSirala(liste) : [];
}

export function subscribePhotos(code, cb) {
  const konu = "photos:" + code;
  const cikis = abone(konu, cb);
  queueMicrotask(() => {
    try { cb(fotoListesi(code)); } catch (err) { console.error(err); }
  });
  return cikis;
}

export async function addPhoto(code, { dataUrl, thumb, note } = {}) {
  if (!dataUrl) throw new Error("Kaydedilecek fotoğraf bulunamadı.");

  const bytes = dataUrlBytes(dataUrl) + dataUrlBytes(thumb || "");
  if (bytes > MAX_PHOTO_BYTES) {
    throw new Error(
      `Fotoğraf çok büyük (${Math.round(bytes / 1024)} KB). ` +
      `Sınır ${Math.round(MAX_PHOTO_BYTES / 1024)} KB. Lütfen tekrar çekmeyi deneyin.`
    );
  }

  // --- Yedek yol / eski kod: localStorage ---
  if (eskiFotoYoluMu(code)) {
    const liste = oku(fotoAnahtari(code), []);
    if (liste.length >= MAX_PHOTOS_PER_TREE) {
      throw new Error(
        `Bu ağaçta en fazla ${MAX_PHOTOS_PER_TREE} fotoğraf saklanabilir. ` +
        `Yeni fotoğraf eklemek için eskilerden birini silin.`
      );
    }

    const foto = {
      id: yeniId(),
      ts: nowIso(),
      dataUrl,
      thumb: thumb || null,
      note: note ?? null,
      bytes,
      by: kimYapti()
    };

    liste.push(foto);
    yaz(fotoAnahtari(code), liste);       // kota dolarsa buradan hata gelir

    try {
      await fotoSayisiniGuncelle(code, liste.length);
    } catch (err) {
      console.warn("[local] Fotoğraf sayacı güncellenemedi (fotoğraf kaydedildi):", err);
    }

    yayinla("photos:" + code, fotoListesi(code));
    return foto;
  }

  // --- IndexedDB yolu ---
  const mevcut = fotoListesi(code);
  if (mevcut.length >= MAX_PHOTOS_PER_TREE) {
    throw new Error(
      `Bu ağaçta en fazla ${MAX_PHOTOS_PER_TREE} fotoğraf saklanabilir. ` +
      `Yeni fotoğraf eklemek için eskilerden birini silin.`
    );
  }

  const foto = {
    id: yeniId(),
    ts: nowIso(),
    dataUrl,
    thumb: thumb || null,
    note: note ?? null,
    bytes,
    by: kimYapti()
  };

  const kayit = {
    id: foto.id,
    code,
    ts: foto.ts,
    note: foto.note,
    bytes,
    by: foto.by,
    blob: await dataUrlToBlob(dataUrl),
    thumb: foto.thumb ? await dataUrlToBlob(foto.thumb) : null
  };

  // Kalıcı yazma başarılı OLMADAN önbellek ve photoCount değişmez.
  await kaliciYaz(db.put(D.photos, kayit), "Fotoğraf");

  const yeniListe = fotoSirala([...mevcut, foto]);
  fotoOnbellek.set(code, yeniListe);

  // Fotoğraf DİSKE YAZILDI. Sayaç güncellemesi (ağaç belgesini yazar)
  // patlarsa kullanıcıya "eklenemedi" demek YANLIŞ olur: fotoğraf duruyor.
  try {
    await fotoSayisiniGuncelle(code, yeniListe.length);
  } catch (err) {
    console.warn("[local] Fotoğraf sayacı güncellenemedi (fotoğraf kaydedildi):", err);
  }

  yayinla("photos:" + code, fotoListesi(code));
  depolamaTahmininiTazele();
  return foto;
}

export async function deletePhoto(code, id) {
  if (eskiFotoYoluMu(code)) {
    const liste = oku(fotoAnahtari(code), []);
    const kalan = liste.filter((x) => x.id !== id);

    if (kalan.length) yaz(fotoAnahtari(code), kalan);
    else sil(fotoAnahtari(code));

    await fotoSayisiniGuncelle(code, kalan.length);
    yayinla("photos:" + code, fotoListesi(code));
    return;
  }

  await kaliciYaz(db.remove(D.photos, id), "Fotoğraf silme");

  const kalan = (fotoOnbellek.get(code) || []).filter((x) => x.id !== id);
  if (kalan.length) fotoOnbellek.set(code, kalan);
  else fotoOnbellek.delete(code);

  await fotoSayisiniGuncelle(code, kalan.length);
  yayinla("photos:" + code, fotoListesi(code));
  depolamaTahmininiTazele();
}

/** Ağaç belgesindeki photoCount alanını güncel tutar (harita rozeti için) */
async function fotoSayisiniGuncelle(code, adet) {
  const p = parseCode(code);
  if (!p) return;
  const mevcut = agaclar.get(code) || emptyTree(code);
  if (mevcut.photoCount === adet) return;
  const yeni = { ...mevcut, photoCount: adet, updatedAt: nowIso(), updatedBy: kimYapti() };
  agaclar.set(code, yeni);
  await agacYaz(yeni);
  agaclariDuyur();
}

/* ==================================================================
 * FAALİYETLER
 * ================================================================ */

function faaliyetler() {
  if (!faaliyetOnbellek) faaliyetOnbellek = [];
  return faaliyetOnbellek;
}

/** Tek faaliyeti yazar */
async function faaliyetYaz(kayit) {
  if (depoTuru !== "idb") {
    yaz(K.activities, faaliyetler());
    return;
  }
  await db.put(D.activities, kayit);
}

/** Bellekteki TÜM faaliyetleri yazar (göç / yedekten yükleme) */
async function faaliyetKaydet() {
  if (depoTuru !== "idb") {
    yaz(K.activities, faaliyetler());
    return;
  }
  await db.bulkPut(D.activities, faaliyetler());
}

/** Tek faaliyeti diskten siler */
async function faaliyetSil(id) {
  if (depoTuru !== "idb") {
    yaz(K.activities, faaliyetler());
    return;
  }
  await db.remove(D.activities, id);
}

function faaliyetListesi() {
  return faaliyetler()
    .slice()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) ||
                    String(b.ts || "").localeCompare(String(a.ts || "")));
}

export function subscribeActivities(cb, { limit } = {}) {
  // Yerel modda okuma ücretsizdir; sınır yalnızca istenen kadar kayıt
  // vermek için uygulanır (ana sayfa son 5 kaydı ister).
  const kes = (liste) => (Number.isInteger(limit) && limit > 0 ? liste.slice(0, limit) : liste);
  const bilgi = { fromCache: false, error: false };
  const cikis = abone("activities", (liste) => cb(kes(liste), bilgi));
  queueMicrotask(() => {
    try { cb(kes(faaliyetListesi()), bilgi); } catch (err) { console.error(err); }
  });
  return cikis;
}

export async function addActivity(a) {
  const kayit = {
    id: yeniId(),
    ts: nowIso(),
    // YEREL gün kullanılır: nowIso().slice(0,10) UTC'ye göre çalıştığı
    // için Türkiye'de gece 00:00-03:00 arası BİR GÜN GERİ tarih yazardı.
    date: a?.date || todayLocalIso(),
    garden: a?.garden ?? null,
    type: a?.type ?? null,
    scope: a?.scope ?? null,
    scopeDetail: a?.scopeDetail ?? null,
    codes: Array.isArray(a?.codes) ? a.codes : null,
    rows: Array.isArray(a?.rows) ? a.rows : null,
    detail: a?.detail ?? null,
    amount: a?.amount ?? null,
    by: kimYapti()
  };
  faaliyetler().push(kayit);
  await kaliciYaz(faaliyetYaz(kayit), "Faaliyet kaydı");
  yayinla("activities", faaliyetListesi());
  return kayit;
}

export async function updateActivity(id, patch) {
  const liste = faaliyetler();
  const i = liste.findIndex((x) => x.id === id);
  if (i === -1) throw new Error("Faaliyet kaydı bulunamadı.");
  liste[i] = { ...liste[i], ...(patch || {}), id, updatedAt: nowIso() };
  await kaliciYaz(faaliyetYaz(liste[i]), "Faaliyet kaydı");
  yayinla("activities", faaliyetListesi());
  return liste[i];
}

export async function deleteActivity(id) {
  faaliyetOnbellek = faaliyetler().filter((x) => x.id !== id);
  await kaliciYaz(faaliyetSil(id), "Faaliyet kaydı");
  yayinla("activities", faaliyetListesi());
}

/* ==================================================================
 * BAHÇE TANIMI
 * ================================================================ */

export function subscribeGardens(cb) {
  const cikis = abone("gardens", cb);
  queueMicrotask(() => {
    const liste = bahceTanimi;
    try { cb(Array.isArray(liste) ? liste : null); } catch (err) { console.error(err); }
  });
  return cikis;
}

export async function saveGardens(liste) {
  bahceTanimi = liste;
  await kaliciYaz(ayarYaz("gardens", liste), "Bahçe tanımı");
  yayinla("gardens", liste);
}

/**
 * Uydu haritası sihirbazından yeni bahçe ve otomatik dizilim ağaçlarını
 * birlikte oluşturur.
 *
 * Yazma sırası: önce bahçe listesi, sonra her ağaç belgesi ve geçmiş
 * kaydı. Herhangi bir yazma başarısız olursa o ana kadar yazılanlar geri
 * alınır (en iyi çaba) ve hata fırlatılır; bellek ancak tüm yazmalar
 * başarılıysa güncellenir.
 *
 * @param {object} def Bahçe tanımı: {id,name,rows,cols,rowCounts,rowStarts,dir,roadAfterRow,field}
 * @param {Array<{code:string,x:number,y:number}>} noktalar Dizilim kodları
 * @returns {Promise<{garden:object, trees:number}>}
 */
/**
 * Otomatik dizilim noktalarını bahçe tanımına göre denetler.
 * @param {object} tanim validateGardenDef çıktısı
 * @param {Array<{code:string,x:number,y:number}>} noktalar
 * @returns {Array<{code:string,row:number,col:number,x:number,y:number}>}
 */
function dizilimNoktalariniDogrula(tanim, noktalar) {
  if (!Array.isArray(noktalar)) {
    throw new Error("Ağaç dizilimi okunamadı.");
  }
  if (noktalar.length !== tanim.total) {
    throw new Error(
      `Ağaç dizilimi bahçe tanımıyla uyuşmuyor: ${noktalar.length} nokta var, ` +
      `tanımda ${tanim.total} ağaç bekleniyor.`
    );
  }

  const kacisliId = tanim.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const kodKalibi = new RegExp(`^${kacisliId}-S(\\d{2,3})-A(\\d{2,3})$`);
  const gorulen = new Set();
  const temizNoktalar = [];

  for (const n of noktalar) {
    if (!n || typeof n !== "object") {
      throw new Error("Ağaç dizilimi geçersiz.");
    }
    const code = typeof n.code === "string" ? n.code : "";
    const m = kodKalibi.exec(code);
    if (!m) {
      throw new Error(`Geçersiz ağaç kodu: \"${code}\".`);
    }
    if (gorulen.has(code)) {
      throw new Error(`Ağaç kodu iki kez kullanılmış: \"${code}\".`);
    }
    gorulen.add(code);

    const row = Number(m[1]);
    const col = Number(m[2]);
    if (row < 1 || row > tanim.rows || col < 1 || col > tanim.cols) {
      throw new Error(`Ağaç kodu bahçe sınırlarının dışında: \"${code}\".`);
    }
    const bas = tanim.rowStarts[row - 1];
    const adet = tanim.rowCounts[row - 1] || 0;
    if (col < bas || col > bas + adet - 1) {
      throw new Error(`Ağaç kodu bahçe tanımıyla uyuşmuyor: \"${code}\".`);
    }

    if (
      !Number.isFinite(n.x) || !Number.isFinite(n.y) ||
      n.x < 0 || n.x > 10000 || n.y < 0 || n.y > 10000
    ) {
      throw new Error(`Ağaç konumu geçersiz: \"${code}\".`);
    }

    temizNoktalar.push({
      code,
      row,
      col,
      x: Math.round(n.x * 100) / 100,
      y: Math.round(n.y * 100) / 100
    });
  }
  return temizNoktalar;
}

export async function createGarden(def, noktalar) {
  const { tanim, hata } = validateGardenDef(def);
  if (hata) throw new Error(hata);
  if (!tanim.field) {
    throw new Error("Bu bahçe için uydu haritası sınırı gerekli.");
  }

  const mevcutListe = Array.isArray(bahceTanimi) ? bahceTanimi : [];
  if (mevcutListe.some((g) => g && g.id === tanim.id)) {
    throw new Error("Bu bahçe kodu zaten kullanılıyor.");
  }
  if (mevcutListe.length >= BAHCE_SINIRI) {
    throw new Error(`En fazla ${BAHCE_SINIRI} bahçe tanımlanabilir.`);
  }

  const temizNoktalar = dizilimNoktalariniDogrula(tanim, noktalar);

  const { total, ...bahceKaydi } = tanim;
  void total;
  const yeniListe = [...mevcutListe, bahceKaydi];
  const zaman = nowIso();
  const kim = kimYapti();

  // Ağaç belgeleri: manual YOK, durum YOK; yalnızca sistem alanları +
  // posX/posY (otomatik dizilim konumu).
  const agacDoclari = temizNoktalar.map((n) => ({
    code: n.code,
    garden: tanim.id,
    row: n.row,
    col: n.col,
    posX: n.x,
    posY: n.y,
    updatedAt: zaman,
    updatedBy: kim
  }));

  // Geçmiş kayıtları bellekte HENÜZ değiştirilmeden hazırlanır.
  const gecmis = gecmisHepsi();
  const gecmisIsleri = [];
  for (const t of agacDoclari) {
    const eskiListe = Array.isArray(gecmis[t.code]) ? gecmis[t.code].slice() : [];
    const kayit = {
      id: yeniId(),
      ts: zaman,
      action: HISTORY_ACTIONS.ADD,
      field: null,
      from: null,
      to: null,
      note: "Ağaç otomatik dizilimle eklendi",
      by: kim
    };
    const liste = [...eskiListe, kayit];
    const kirpilan = liste.length > HISTORY_KEEP ? liste.slice(0, liste.length - HISTORY_KEEP) : [];
    gecmisIsleri.push({
      code: t.code,
      kayit,
      kirpilan,
      yeniListe: kirpilan.length ? liste.slice(-HISTORY_KEEP) : liste
    });
  }

  const eskiBahce = bahceTanimi;
  const eskiHam = depoTuru === "idb" ? null : {
    gardens: localStorage.getItem(K.gardens),
    trees: localStorage.getItem(K.trees),
    history: localStorage.getItem(K.history)
  };
  const yazilanAgac = [];
  const yazilanGecmis = [];

  try {
    if (depoTuru === "idb") {
      await ayarYaz("gardens", yeniListe);
      for (const t of agacDoclari) {
        await db.put(D.trees, t);
        yazilanAgac.push(t.code);
      }
      for (const is of gecmisIsleri) {
        await db.put(D.history, { ...is.kayit, code: is.code });
        yazilanGecmis.push(is.kayit.id);
        for (const eski of is.kirpilan) {
          await db.remove(D.history, eski.id);
        }
      }
    } else {
      yaz(K.gardens, yeniListe);
      const yeniMap = new Map(agaclar);
      for (const t of agacDoclari) yeniMap.set(t.code, t);
      yaz(K.trees, Object.fromEntries(yeniMap));
      const yeniGecmis = { ...gecmis };
      for (const is of gecmisIsleri) yeniGecmis[is.code] = is.yeniListe;
      yaz(K.history, yeniGecmis);
    }
  } catch (err) {
    // --- Geri alma (en iyi çaba) ---
    try {
      if (depoTuru === "idb") {
        for (const id of yazilanGecmis) {
          await db.remove(D.history, id).catch(() => {});
        }
        for (const is of gecmisIsleri) {
          for (const eski of is.kirpilan) {
            await db.put(D.history, { ...eski, code: is.code }).catch(() => {});
          }
        }
        for (const code of yazilanAgac) {
          await db.remove(D.trees, code).catch(() => {});
        }
        await ayarYaz("gardens", Array.isArray(eskiBahce) ? eskiBahce : null).catch(() => {});
      } else {
        const geriYaz = (anahtar, deger) => {
          try {
            if (localStorage.getItem(anahtar) === deger) return;
            if (deger === null) localStorage.removeItem(anahtar);
            else localStorage.setItem(anahtar, deger);
          } catch (e) {
            console.error(`[local] "${anahtar}" geri yazılamadı:`, e);
          }
        };
        geriYaz(K.gardens, eskiHam.gardens);
        geriYaz(K.trees, eskiHam.trees);
        geriYaz(K.history, eskiHam.history);
      }
    } catch (geriErr) {
      console.error("[local] Bahçe oluşturma geri alınamadı:", geriErr);
    }
    console.error("[local] Bahçe oluşturulamadı:", err);
    throw new Error("Bahçe oluşturulamadı: " + (err?.message || "bilinmeyen hata"));
  }

  // --- Tüm yazmalar başarılı: belleği güncelle ve duyur ---
  for (const t of agacDoclari) agaclar.set(t.code, t);
  for (const is of gecmisIsleri) gecmis[is.code] = is.yeniListe;
  bahceTanimi = yeniListe;

  yayinla("gardens", yeniListe);
  for (const is of gecmisIsleri) yayinla("history:" + is.code, gecmisListesi(is.code));
  agaclariDuyur();
  depolamaTahmininiTazele();

  return { garden: bahceKaydi, trees: agacDoclari.length };
}

/**
 * Haritasız (ızgara) eklenmiş bir bahçeyi uydu sınırına geçirir.
 *
 * Yeni bahçe tanımı (sınır, sıralar, dikim ölçüleri) ve otomatik dizilim
 * noktaları birlikte yazılır. Kurallar:
 *   - Yeni dizilimde aynı kodu taşıyan ağaçların kayıtları KORUNUR; yalnız
 *     harita konumları (`posX`/`posY`) yeni dizilime göre güncellenir.
 *   - Yeni kodlarda kaydı olmayan ağaçlar boş belge olarak oluşturulur.
 *   - Yeni dizilimde yeri olmayan sabit kodların kayıtları ve alt
 *     kayıtları (geçmiş, hastalık, fotoğraf) temizlenir.
 *   - Elle eklenen ağaçlar ve silinmiş ağaçların mezar taşları korunur.
 *   - Herhangi bir yazma başarısız olursa yazılanlar geri alınır.
 *
 * @param {string} gardenId
 * @param {object} defHam Yeni bahçe tanımı (field zorunlu; info/dir korunur)
 * @param {Array<{code:string,x:number,y:number}>} noktalar Otomatik dizilim
 * @returns {Promise<{garden:object, trees:number, removed:number}>}
 */
export async function convertGardenToSatellite(gardenId, defHam, noktalar) {
  const { tanim, hata } = validateGardenDef(defHam);
  if (hata) throw new Error(hata);
  if (tanim.id !== gardenId) throw new Error("Bahçe kodu uyuşmuyor.");
  if (!tanim.field) throw new Error("Bu bahçe için uydu haritası sınırı gerekli.");

  const mevcutListe = Array.isArray(bahceTanimi) ? bahceTanimi : [];
  const eskiBahce = mevcutListe.find((g) => g && g.id === gardenId);
  if (!eskiBahce) throw new Error("Bahçe bulunamadı.");

  const temizNoktalar = dizilimNoktalariniDogrula(tanim, noktalar);
  const yeniKodlar = new Set(temizNoktalar.map((n) => n.code));

  // Yeni dizilimde yeri olmayan sabit kodların dolu kayıtları
  const silinecek = [];
  for (const code of allCodes(gardenId)) {
    if (isManual(code)) continue;              // elle eklenen ağaç korunur
    if (yeniKodlar.has(code)) continue;
    if (agaclar.has(code)) silinecek.push(code);
  }

  const zaman = nowIso();
  const kim = kimYapti();
  const yeniDokler = [];
  for (const n of temizNoktalar) {
    const eski = agaclar.get(n.code);
    if (eski && eski.removed === true) {
      yeniDokler.push({ ...eski });            // silinmiş ağaç silinmiş kalır
    } else if (eski) {
      yeniDokler.push({
        ...eski,
        code: n.code, garden: gardenId, row: n.row, col: n.col,
        posX: n.x, posY: n.y
      });
    } else {
      yeniDokler.push({
        code: n.code, garden: gardenId, row: n.row, col: n.col,
        posX: n.x, posY: n.y, updatedAt: zaman, updatedBy: kim
      });
    }
  }

  const { total, ...bahceKaydi } = tanim;
  void total;
  const yeniListe = mevcutListe.map((g) => (g && g.id === gardenId ? bahceKaydi : g));
  const eskiHam = depoTuru === "idb" ? null : {
    gardens: localStorage.getItem(K.gardens),
    trees: localStorage.getItem(K.trees)
  };
  const yeniDokMap = new Map(yeniDokler.map((t) => [t.code, t]));

  try {
    if (depoTuru === "idb") {
      await ayarYaz("gardens", yeniListe);
      await db.bulkPut(D.trees, yeniDokler);
    } else {
      const yeniMap = new Map(agaclar);
      for (const t of yeniDokler) yeniMap.set(t.code, t);
      for (const code of silinecek) yeniMap.delete(code);
      yaz(K.gardens, yeniListe);
      yaz(K.trees, Object.fromEntries(yeniMap));
    }
  } catch (err) {
    // --- Yazılanları geri al (en iyi çaba) ---
    try {
      if (depoTuru === "idb") {
        await ayarYaz("gardens", mevcutListe).catch(() => {});
        for (const t of yeniDokler) {
          const eski = agaclar.get(t.code);
          if (eski) await db.put(D.trees, eski).catch(() => {});
          else await db.remove(D.trees, t.code).catch(() => {});
        }
      } else {
        const geriYaz = (anahtar, deger) => {
          try {
            if (localStorage.getItem(anahtar) === deger) return;
            if (deger === null) localStorage.removeItem(anahtar);
            else localStorage.setItem(anahtar, deger);
          } catch (e) {
            console.error(`[local] "${anahtar}" geri yazılamadı:`, e);
          }
        };
        geriYaz(K.gardens, eskiHam.gardens);
        geriYaz(K.trees, eskiHam.trees);
      }
    } catch (geriErr) {
      console.error("[local] Uyduya geçirme geri alınamadı:", geriErr);
    }
    console.error("[local] Bahçe uyduya geçirilemedi:", err);
    throw new Error("Bahçe uyduya geçirilemedi: " + (err?.message || "bilinmeyen hata"));
  }

  // --- Yazmalar tamam: belleği güncelle ---
  for (const [code, t] of yeniDokMap) agaclar.set(code, t);
  for (const code of silinecek) agaclar.delete(code);
  bahceTanimi = yeniListe;

  // Yeni dizilimde yeri olmayan ağaçların alt kayıtlarını temizle
  for (const code of silinecek) {
    try {
      const gecmis = gecmisHepsi();
      if (code in gecmis) {
        delete gecmis[code];
        await kaliciYaz(gecmisiKodlaSil(code), "Ağaç geçmişi");
      }
      const saglik = saglikHepsi();
      if (code in saglik) {
        delete saglik[code];
        await kaliciYaz(sagligiKodlaSil(code), "Hastalık kayıtları");
      }
      if (depoTuru === "idb" && !eskiFotoKodlari.has(code)) {
        await db.removeByIndex(D.photos, "code", code);
      } else {
        sil(fotoAnahtari(code));
      }
      fotoOnbellek.delete(code);
      eskiFotoKodlari.delete(code);
      yayinla("history:" + code, []);
      yayinla("health:" + code, []);
      yayinla("photos:" + code, []);
    } catch (temizErr) {
      console.warn(`[local] ${code} alt kayıtları temizlenemedi:`, temizErr);
    }
  }

  yayinla("gardens", yeniListe);
  agaclariDuyur();
  depolamaTahmininiTazele();

  return { garden: bahceKaydi, trees: temizNoktalar.length, removed: silinecek.length };
}

/**
 * Bir bahçenin uydu haritası sınırını (`field`) günceller.
 *
 * Ağaçlar yeniden dizilmez. Yalnız `posX`/`posY` değeri sonlu olan
 * belgeler, coğrafi konumları korunarak yeni `origin`e göre kaydırılır.
 * Yeni sınır 10 km dışında ağaç bırakıyorsa hiçbir şey yazılmaz.
 * Yazma sırası: bahçe listesi, sonra ağaç belgeleri. Hata olursa
 * yazılanlar geri alınır; bellek ancak tüm yazmalar başarılıysa güncellenir.
 * Geçmişe kayıt yazılmaz.
 *
 * @param {string} gardenId
 * @param {object} yeniField {origin:{lat,lng}, corners:[{lat,lng}], roads?:[{corners:[{lat,lng}]}]}
 * @returns {Promise<{garden:object, trees:number}>}
 */
export async function saveField(gardenId, yeniField) {
  const dog = validateField(yeniField);
  if (dog.hata) throw new Error(dog.hata);
  const alanField = dog.field;

  const mevcutListe = Array.isArray(bahceTanimi) ? bahceTanimi : [];
  const bahce = mevcutListe.find((g) => g && g.id === gardenId);
  if (!bahce) throw new Error("Bahçe bulunamadı.");
  const eskiField = bahce.field;
  const yeniOrigin = alanField.origin;
  const cosYeni = Math.cos((yeniOrigin.lat * Math.PI) / 180);

  const guncellenecek = [];
  // Haritasız eklenen bahçeye İLK KEZ uydu sınırı ekleniyorsa mevcut
  // ağaçların konumu değişmez; `posX`/`posY` yoksa haritada ızgara
  // sırasına göre sınır içinde gösterilirler.
  if (eskiField) {
    const eskiOrigin = eskiField.origin;
    for (const [code, belge] of agaclar) {
      if (!belge || belge.garden !== gardenId) continue;
      if (!Number.isFinite(belge.posX) || !Number.isFinite(belge.posY)) continue;

      const geo = localToField(belge.posX, belge.posY, eskiOrigin);
      const yeniX = Math.round(((geo.lng - yeniOrigin.lng) * 111320 * cosYeni) * 100) / 100;
      const yeniY = Math.round(((geo.lat - yeniOrigin.lat) * 110540) * 100) / 100;
      if (yeniX < 0 || yeniX > 10000 || yeniY < 0 || yeniY > 10000) {
        throw new Error(
          "Yeni sınır mevcut ağaçları kapsamıyor; ağaçlar 10 km sınırının dışında kalıyor."
        );
      }
      guncellenecek.push({
        code,
        eski: belge,
        yeni: { ...belge, posX: yeniX, posY: yeniY }
      });
    }
  }

  const yeniFieldTemiz = {
    origin: { ...alanField.origin },
    corners: alanField.corners.map((c) => ({ ...c }))
  };
  if (Array.isArray(alanField.roads) && alanField.roads.length) {
    yeniFieldTemiz.roads = alanField.roads.map((yol) => ({
      corners: (yol.corners || []).map((c) => ({ ...c }))
    }));
  }
  const yeniBahce = {
    ...bahce,
    field: yeniFieldTemiz
  };
  const yeniListe = mevcutListe.map((g) =>
    g && g.id === gardenId ? yeniBahce : g
  );

  const yeniAgacMap = new Map(agaclar);
  for (const g of guncellenecek) yeniAgacMap.set(g.code, g.yeni);

  const eskiHam = depoTuru === "idb" ? null : {
    gardens: localStorage.getItem(K.gardens),
    trees: localStorage.getItem(K.trees)
  };

  try {
    if (depoTuru === "idb") {
      await ayarYaz("gardens", yeniListe);
      for (const g of guncellenecek) {
        await db.put(D.trees, g.yeni);
      }
    } else {
      yaz(K.gardens, yeniListe);
      yaz(K.trees, Object.fromEntries(yeniAgacMap));
    }
  } catch (err) {
    // --- Yazılanları geri al (en iyi çaba) ---
    try {
      if (depoTuru === "idb") {
        await ayarYaz("gardens", mevcutListe).catch(() => {});
        for (const g of guncellenecek) {
          await db.put(D.trees, g.eski).catch(() => {});
        }
      } else {
        const geriYaz = (anahtar, deger) => {
          try {
            if (localStorage.getItem(anahtar) === deger) return;
            if (deger === null) localStorage.removeItem(anahtar);
            else localStorage.setItem(anahtar, deger);
          } catch (e) {
            console.error(`[local] "${anahtar}" geri yazılamadı:`, e);
          }
        };
        geriYaz(K.gardens, eskiHam.gardens);
        geriYaz(K.trees, eskiHam.trees);
      }
    } catch (geriErr) {
      console.error("[local] Sınır kaydetme geri alınamadı:", geriErr);
    }
    console.error("[local] Sınır kaydedilemedi:", err);
    throw new Error("Sınır kaydedilemedi: " + (err?.message || "bilinmeyen hata"));
  }

  // --- Tüm yazmalar başarılı: belleği güncelle ve duyur ---
  bahceTanimi = yeniListe;
  for (const g of guncellenecek) agaclar.set(g.code, g.yeni);

  yayinla("gardens", yeniListe);
  agaclariDuyur();
  depolamaTahmininiTazele();

  return { garden: yeniBahce, trees: guncellenecek.length };
}

/**
 * Bir bahçenin eski parsel görüntülerini siler (IDB yoksa sessizce döner).
 * Yalnız geriye dönük temizlik içindir; yeni kayıt yazılmaz.
 * @param {string} gardenId
 */
async function parselGoruntuleriniSil(gardenId) {
  if (depoTuru !== "idb") return;
  if (typeof gardenId !== "string" || !gardenId) return;
  await kaliciYaz(
    db.removeByIndex(D.parcelImages, "gardenId", gardenId),
    "Parsel görüntüleri"
  );
}

/**
 * Bir bahçeyi ağaçları, geçmişi, sağlık kayıtları, fotoğrafları,
 * faaliyetleri, bahçe tanımı ve eski parsel görüntüleriyle birlikte
 * siler. Başka bahçenin verisine dokunmaz.
 *
 * Önce kalıcı depodan silinir; yazma başarısız olursa hata fırlar ve
 * bellek değiştirilmez. Hata sessizce yutulmaz.
 *
 * @param {string} gardenId
 * @returns {Promise<{trees:number, activities:number, photos:number}>}
 */
export async function deleteGarden(gardenId) {
  if (typeof gardenId !== "string" || !gardenId) {
    throw new Error("Bahçe bulunamadı.");
  }
  const liste = Array.isArray(bahceTanimi) ? bahceTanimi : [];
  if (!liste.some((g) => g && g.id === gardenId)) {
    throw new Error("Bahçe bulunamadı.");
  }

  const onek = gardenId + "-";
  const agacKodlari = Array.from(agaclar.keys()).filter((code) => code.startsWith(onek));
  const agacKumesi = new Set(agacKodlari);

  // --- Ağaçların alt kayıtları: geçmiş / sağlık ---
  const gecmis = gecmisHepsi();
  const gecmisKodlari = agacKodlari.filter((code) => code in gecmis);
  const saglik = saglikHepsi();
  const saglikKodlari = agacKodlari.filter((code) => code in saglik);

  if (gecmisKodlari.length) {
    if (depoTuru === "idb") {
      await kaliciYaz(
        Promise.all(gecmisKodlari.map((code) => gecmisiKodlaSil(code))),
        "Ağaç geçmişi"
      );
    } else {
      const kalan = { ...gecmis };
      for (const code of gecmisKodlari) delete kalan[code];
      await kaliciYaz((async () => { yaz(K.history, kalan); })(), "Ağaç geçmişi");
    }
  }

  if (saglikKodlari.length) {
    if (depoTuru === "idb") {
      await kaliciYaz(
        Promise.all(saglikKodlari.map((code) => sagligiKodlaSil(code))),
        "Hastalık kayıtları"
      );
    } else {
      const kalan = { ...saglik };
      for (const code of saglikKodlari) delete kalan[code];
      await kaliciYaz((async () => { yaz(K.health, kalan); })(), "Hastalık kayıtları");
    }
  }

  // --- Fotoğraflar (IDB ve bellek önbelleği) ---
  let silinenFoto = 0;
  for (const code of agacKodlari) silinenFoto += fotoListesi(code).length;
  if (depoTuru === "idb") {
    const idbKodlari = agacKodlari.filter((code) => !eskiFotoKodlari.has(code));
    if (idbKodlari.length) {
      await kaliciYaz(
        Promise.all(idbKodlari.map((code) => db.removeByIndex(D.photos, "code", code))),
        "Ağaç fotoğrafları"
      );
    }
  }
  for (const code of agacKodlari) {
    if (depoTuru !== "idb" || eskiFotoKodlari.has(code)) {
      sil(fotoAnahtari(code));
    }
  }

  // --- Ağaç belgeleri ---
  if (agacKodlari.length) {
    if (depoTuru === "idb") {
      await kaliciYaz(
        Promise.all(agacKodlari.map((code) => db.remove(D.trees, code))),
        "Ağaçlar"
      );
    } else {
      const kalan = Object.fromEntries(
        Array.from(agaclar.entries()).filter(([code]) => !agacKumesi.has(code))
      );
      await kaliciYaz((async () => { yaz(K.trees, kalan); })(), "Ağaçlar");
    }
  }

  // --- Faaliyetler ---
  const silinecekFaaliyetler = faaliyetler().filter((a) => a && a.garden === gardenId);
  if (silinecekFaaliyetler.length) {
    if (depoTuru === "idb") {
      await kaliciYaz(
        Promise.all(silinecekFaaliyetler.map((a) => db.remove(D.activities, a.id))),
        "Faaliyetler"
      );
    } else {
      const kalan = faaliyetler().filter((a) => !silinecekFaaliyetler.includes(a));
      await kaliciYaz((async () => { yaz(K.activities, kalan); })(), "Faaliyetler");
    }
  }

  // --- Bahçe tanımı ---
  const yeniListe = liste.filter((g) => !(g && g.id === gardenId));
  await kaliciYaz(ayarYaz("gardens", yeniListe), "Bahçe tanımı");

  // --- Eski parsel görüntüleri (varsa) ---
  await parselGoruntuleriniSil(gardenId);

  // --- Belleği güncelle ---
  for (const code of gecmisKodlari) delete gecmis[code];
  for (const code of saglikKodlari) delete saglik[code];
  for (const code of agacKodlari) {
    fotoOnbellek.delete(code);
    eskiFotoKodlari.delete(code);
    agaclar.delete(code);
  }
  if (silinecekFaaliyetler.length) {
    const silinecekSet = new Set(silinecekFaaliyetler.map((a) => a.id));
    faaliyetOnbellek = faaliyetler().filter((a) => !silinecekSet.has(a.id));
  }
  bahceTanimi = yeniListe;

  // --- Aboneliklere haber ver ---
  for (const code of gecmisKodlari) yayinla("history:" + code, []);
  for (const code of saglikKodlari) yayinla("health:" + code, []);
  for (const code of agacKodlari) yayinla("photos:" + code, []);
  agaclariDuyur();
  if (silinecekFaaliyetler.length) yayinla("activities", faaliyetListesi());
  yayinla("gardens", yeniListe);
  depolamaTahmininiTazele();

  return {
    trees: agacKodlari.length,
    activities: silinecekFaaliyetler.length,
    photos: silinenFoto
  };
}

/* ==================================================================
 * YEDEK AL / YEDEKTEN YÜKLE
 * ================================================================ */

/** Tüm veriyi tek bir JSON nesnesine toplar */
export async function exportBackup() {
  // Fotoğraflar bellekteki önbellekten (ekran şekli: dataUrl'li) alınır.
  const fotograflar = {};
  for (const code of agaclar.keys()) {
    const liste = fotoListesi(code);
    if (liste.length) fotograflar[code] = liste;
  }

  return {
    schemaVersion: SEMA_SURUMU,
    exportedAt: nowIso(),
    source: "local",
    trees: Object.fromEntries(agaclar),
    history: gecmisHepsi(),
    health: saglikHepsi(),
    photos: fotograflar,
    activities: faaliyetler(),
    // Paylaşım yoktur; yedek biçimi (v4) alanları korur, değerler boştur.
    members: [],
    invites: []
  };
}

/**
 * Yedekten geri yükler (mevcut verinin ÜZERİNE birleştirir).
 * @returns {Promise<{trees:number, activities:number, photos:number, skipped:number}>}
 */
export async function importBackup(obj) {
  if (!obj || typeof obj !== "object") {
    throw new Error("Yedek dosyası okunamadı.");
  }

  let agacSayisi = 0;
  let faaliyetSayisi = 0;
  let fotoSayisi = 0;
  let atlanan = 0;

  // --- Ağaçlar ---
  for (const [code, t] of Object.entries(obj.trees || {})) {
    const p = parseCode(code);
    if (!p) { atlanan++; continue; }
    const temiz = sanitizeTreePatch(t, { allowSystem: true });
    const yeniBelge = {
      ...(agaclar.get(code) || emptyTree(code)),
      ...temiz,
      code, garden: p.gardenId, row: p.row, col: p.col
    };
    // Yedekte silinmiş işareti yoksa mevcut mezar taşı canlanmasın:
    // ağaç yedekteki hâline döner.
    if (temiz.removed === true) yeniBelge.removed = true;
    else delete yeniBelge.removed;
    agaclar.set(code, yeniBelge);
    agacSayisi++;
  }
  if (agacSayisi) await kaliciYaz(agaclariKaydet(), "Ağaçlar");

  // --- Geçmiş ---
  // Ağaç kodu BURADA da doğrulanır: haritada karşılığı olmayan bir kod,
  // hiçbir ekranda görünmeyen ama kotayı dolduran kayıtlar üretirdi.
  const gecmis = gecmisHepsi();
  for (const [code, liste] of Object.entries(obj.history || {})) {
    if (!parseCode(code) || !Array.isArray(liste)) { atlanan++; continue; }
    const birlesik = [...(gecmis[code] || []), ...liste.map(gecmisiDuzelt)];
    gecmis[code] = birlesik.slice(-HISTORY_KEEP);
  }
  await kaliciYaz(gecmisiKaydet(), "Geçmiş");

  // --- Hastalık ---
  const saglik = saglikHepsi();
  for (const [code, liste] of Object.entries(obj.health || {})) {
    if (!parseCode(code) || !Array.isArray(liste)) { atlanan++; continue; }
    saglik[code] = [...(saglik[code] || []), ...liste.map(saglikiDuzelt)];
  }
  await kaliciYaz(saglikKaydet(), "Hastalık kayıtları");

  // --- Fotoğraflar (yazma başarısız olursa o kod atlanır, iş durmaz) ---
  const kullanilanFotoIdler = fotoIdKumesi();
  const guncellenenKodlar = new Set();

  for (const [code, liste] of Object.entries(obj.photos || {})) {
    if (!parseCode(code) || !Array.isArray(liste) || !liste.length) continue;
    const mevcut = fotoListesi(code);
    const eklenecek = [];
    for (const f of liste) {
      // "data:image/...;base64," olduğu GERÇEKTEN doğrulanır. Şu an
      // görüntüleme tarafındaki tek bir süzgeç (photos.js) koruyor;
      // depoya bozuk içerik hiç girmemeli.
      if (!f?.dataUrl || !isImageDataUrl(f.dataUrl)) { atlanan++; continue; }
      const bytes = f.bytes || dataUrlBytes(f.dataUrl) + dataUrlBytes(f.thumb || "");
      if (bytes > MAX_PHOTO_BYTES) { atlanan++; continue; }
      if (mevcut.length + eklenecek.length >= MAX_PHOTOS_PER_TREE) { atlanan++; continue; }
      // Kimlik korunur; geçersizse veya başka kayıtta varsa yeni üretilir.
      let id = gecerliId(f.id);
      if (kullanilanFotoIdler.has(id)) {
        do { id = yeniId(); } while (kullanilanFotoIdler.has(id));
      }
      kullanilanFotoIdler.add(id);
      // ALANLAR TEK TEK YAZILIR. Önce "...f" yayıp sonra id/ts vermek
      // yerine böyle yapılır; aksi halde dış dosyadaki her anahtar
      // (ör. "__proto__", devasa metinler) olduğu gibi depoya girerdi.
      eklenecek.push({
        id,
        ts: typeof f.ts === "string" ? f.ts : nowIso(),
        dataUrl: f.dataUrl,
        thumb: isImageDataUrl(f.thumb) ? f.thumb : null,
        note: typeof f.note === "string" ? f.note : null,
        bytes,
        by: typeof f.by === "string" ? f.by : null
      });
    }
    if (!eklenecek.length) continue;

    // --- Yedek yol / eski kod: localStorage ---
    if (eskiFotoYoluMu(code)) {
      try {
        const tam = [...mevcut, ...eklenecek];
        yaz(fotoAnahtari(code), tam);
        fotoSayisi += eklenecek.length;
        await fotoSayisiniGuncelle(code, tam.length);
        guncellenenKodlar.add(code);
      } catch (err) {
        // Kota doldu: kalan fotoğrafları atla ama diğer verileri kaybetme
        console.error(`[local] ${code} fotoğrafları yüklenemedi:`, err);
        atlanan += eklenecek.length;
      }
      continue;
    }

    // --- IndexedDB: Blob olarak tek işlemde yaz ---
    try {
      const kayitlar = [];
      for (const f of eklenecek) {
        kayitlar.push({
          id: f.id,
          code,
          ts: f.ts,
          note: f.note,
          bytes: f.bytes,
          by: f.by,
          blob: await dataUrlToBlob(f.dataUrl),
          thumb: f.thumb ? await dataUrlToBlob(f.thumb) : null
        });
      }
      await db.bulkPut(D.photos, kayitlar);
      fotoOnbellek.set(code, fotoSirala([...mevcut, ...eklenecek]));
      fotoSayisi += eklenecek.length;
      guncellenenKodlar.add(code);
      try {
        await fotoSayisiniGuncelle(code, mevcut.length + eklenecek.length);
      } catch (err) {
        console.warn("[local] Fotoğraf sayacı güncellenemedi (fotoğraflar kaydedildi):", err);
      }
    } catch (err) {
      console.error(`[local] ${code} fotoğrafları yüklenemedi:`, err);
      atlanan += eklenecek.length;
    }
  }

  for (const code of guncellenenKodlar) {
    yayinla("photos:" + code, fotoListesi(code));
  }
  if (guncellenenKodlar.size) depolamaTahmininiTazele();

  // --- Faaliyetler ---
  if (Array.isArray(obj.activities) && obj.activities.length) {
    const mevcut = faaliyetler();
    const varOlanIdler = new Set(mevcut.map((x) => x.id));
    for (const a of obj.activities) {
      if (!a || typeof a !== "object") { atlanan++; continue; }
      // Alanlar tek tek alınır (bkz. fotoğraf açıklaması)
      const kayit = {
        id: gecerliId(a.id),
        ts: typeof a.ts === "string" ? a.ts : nowIso(),
        date: (typeof a.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.date))
          ? a.date
          : todayLocalIso(),
        garden: a.garden ?? null,
        type: a.type ?? null,
        scope: a.scope ?? null,
        scopeDetail: a.scopeDetail ?? null,
        codes: Array.isArray(a.codes) ? a.codes : null,
        rows: Array.isArray(a.rows) ? a.rows : null,
        detail: a.detail ?? null,
        amount: a.amount ?? null,
        by: a.by ?? null
      };
      if (varOlanIdler.has(kayit.id)) continue;
      varOlanIdler.add(kayit.id);
      mevcut.push(kayit);
      faaliyetSayisi++;
    }
    await kaliciYaz(faaliyetKaydet(), "Faaliyetler");
  }

  // Herkese haber ver
  agaclariDuyur();
  yayinla("activities", faaliyetListesi());

  return {
    trees: agacSayisi,
    activities: faaliyetSayisi,
    photos: fotoSayisi,
    skipped: atlanan
  };
}

/** Yedekten gelen geçmiş kaydını bugünkü şemaya uydurur */
function gecmisiDuzelt(h) {
  return {
    id: gecerliId(h?.id),
    ts: typeof h?.ts === "string" ? h.ts : nowIso(),
    action: h?.action || HISTORY_ACTIONS.IMPORT,
    field: h?.field ?? null,
    from: h?.from ?? null,
    to: h?.to ?? null,
    note: h?.note ?? null,
    by: h?.by ?? null
  };
}

/** Yedekten gelen hastalık kaydını bugünkü şemaya uydurur */
function saglikiDuzelt(h) {
  return {
    id: gecerliId(h?.id),
    ts: typeof h?.ts === "string" ? h.ts : nowIso(),
    type: h?.type ?? null,
    status: h?.status ?? null,
    reason: h?.reason ?? null,
    action: h?.action ?? null,
    note: h?.note ?? null,
    photoId: h?.photoId ?? null,
    by: h?.by ?? null
  };
}

/* ==================================================================
 * YARDIMCI
 * ================================================================ */

/** Çakışmayan kısa kimlik üretir */
function yeniId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/**
 * Dış kaynaklı (yedek dosyasından gelen) bir kimliği güvenli hâle
 * getirir; uygun değilse yenisini üretir. Kimlikler listelerde
 * eşleştirme ve silme için kullanıldığından beklenmedik tipler
 * (nesne, dizi, çok uzun metin) buraya kadar gelmemelidir.
 * @param {*} v
 * @returns {string}
 */
function gecerliId(v) {
  return (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v)) ? v : yeniId();
}

/** data:URL gerçekten bir görsel mi? (yedekten gelen içerik için) */
function isImageDataUrl(v) {
  return typeof v === "string" && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v);
}

/** Düz nesne mi? (dizi veya null değil) */
function duzNesneMi(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** Bilinen bütün fotoğraf kimlikleri (yedekten yüklemede çakışma kontrolü) */
function fotoIdKumesi() {
  const kume = new Set();
  for (const liste of fotoOnbellek.values()) {
    for (const f of liste) if (f?.id) kume.add(f.id);
  }
  if (depoTuru !== "idb") {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const anahtar = localStorage.key(i);
        if (!anahtar || !anahtar.startsWith(FOTO_ON_EK)) continue;
        const liste = oku(anahtar, []);
        if (Array.isArray(liste)) for (const f of liste) if (f?.id) kume.add(f.id);
      }
    } catch { /* önemsiz */ }
  } else {
    for (const code of eskiFotoKodlari) {
      const liste = oku(fotoAnahtari(code), []);
      if (Array.isArray(liste)) for (const f of liste) if (f?.id) kume.add(f.id);
    }
  }
  return kume;
}

/* ==================================================================
 * DEPOLAMA TAHMİNİ VE UYARI
 *
 * Gerçek kullanım navigator.storage.estimate() ile okunur.
 * Desteklenmiyorsa sessizce geçilir; sayı uydurulmaz.
 * ================================================================ */

/** Bu orandan sonra kullanıcı uyarılır */
const UYARI_ESIGI = 0.8;

/** Aynı uyarıyı arka arkaya göstermemek için (60 sn) */
let sonYerUyarisi = 0;

/** Son tahmin (null = henüz alınamadı ya da desteklenmiyor) */
let sonTahmin = { usage: null, quota: null };
let sonTahminZamani = 0;
let tahminSozu = null;
let tahminZamanAsimi = null;

function sayiVeyaNull(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

/** Bellekteki (ve eski yolda kalan) fotoğraf kayıtlarının bayt toplamı */
function fotoBaytToplami() {
  let toplam = 0;
  if (depoTuru === "idb") {
    for (const liste of fotoOnbellek.values()) {
      for (const f of liste) toplam += Number(f?.bytes) || 0;
    }
    for (const code of eskiFotoKodlari) {
      const liste = oku(fotoAnahtari(code), []);
      if (Array.isArray(liste)) for (const f of liste) toplam += Number(f?.bytes) || 0;
    }
    return toplam;
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const anahtar = localStorage.key(i);
      if (!anahtar || !anahtar.startsWith(FOTO_ON_EK)) continue;
      const liste = oku(anahtar, []);
      if (Array.isArray(liste)) for (const f of liste) toplam += Number(f?.bytes) || 0;
    }
  } catch { /* önemsiz */ }
  return toplam;
}

/** Tahmin oranı eşiği aştıysa (60 sn'de bir) uyarır */
function yerUyarisiVer(oran) {
  if (oran < UYARI_ESIGI) return;
  const simdi = Date.now();
  if (simdi - sonYerUyarisi < 60_000) return;
  sonYerUyarisi = simdi;

  toast(
    `Cihaz hafızası dolmaya yaklaşıyor (%${Math.min(99, Math.round(oran * 100))}). ` +
    `Ayarlar > Yedek Al ile verinizi dışa aktarın ve eski fotoğrafları silin.`,
    "warn"
  );
}

/**
 * navigator.storage.estimate() çağrısını yapar, sonTahmin'i günceller ve
 * eşik uyarısını verir. Aynı anda tek çağrı sürer; süren çağrı varsa
 * onun Promise'i döner.
 */
function tahminAl() {
  if (!tahminSozu) {
    tahminSozu = Promise.resolve()
      .then(() => navigator.storage.estimate())
      .then((t) => {
        sonTahmin = {
          usage: sayiVeyaNull(t?.usage),
          quota: sayiVeyaNull(t?.quota)
        };
        if (sonTahmin.usage !== null && sonTahmin.quota && sonTahmin.quota > 0) {
          yerUyarisiVer(sonTahmin.usage / sonTahmin.quota);
        }
        return sonTahmin;
      })
      .finally(() => { tahminSozu = null; });
  }
  return tahminSozu;
}

/**
 * navigator.storage.estimate() ile kullanım tahminini arka planda tazeler.
 * 1 saniyeden sık çağırmaz; estimator yoksa sessizce döner.
 */
function depolamaTahmininiTazele() {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return;

  const simdi = Date.now();
  const gecen = simdi - sonTahminZamani;
  if (gecen < 1000) {
    if (!tahminZamanAsimi) {
      tahminZamanAsimi = setTimeout(() => {
        tahminZamanAsimi = null;
        depolamaTahmininiTazele();
      }, 1000 - gecen);
    }
    return;
  }
  if (tahminSozu) return;

  sonTahminZamani = simdi;
  tahminAl().catch((err) => {
    console.warn("[local] Depolama tahmini alınamadı:", err);
  });
}

/**
 * Depolama tahminini hemen tazeler ve güncel storageInfo() sonucuyla
 * çözülür. Tahmin desteklenmiyorsa ya da çağrı reddedilirse hata
 * fırlatmaz; mevcut storageInfo() sonucunu döndürür.
 * @returns {Promise<object>}
 */
export async function refreshStorageInfo() {
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      sonTahminZamani = Date.now();
      await tahminAl();
    }
  } catch (err) {
    console.warn("[local] Depolama tahmini alınamadı:", err);
  }
  return storageInfo();
}

/** Yerel depolama bilgisi (Ayarlar ekranında gösterilir); senkrondur */
export function storageInfo() {
  const photoBytes = fotoBaytToplami();
  const usage = sonTahmin.usage;
  const quota = sonTahmin.quota;
  return {
    usedBytes: usage !== null ? usage : photoBytes,
    photoBytes,
    deviceUsedBytes: usage,
    quotaBytes: quota,
    usedRatio:
      usage !== null && quota && quota > 0
        ? Math.min(1, Math.max(0, usage / quota))
        : 0,
    treeCount: agaclar.size,
    totalTrees: allCodesGlobal().length
  };
}

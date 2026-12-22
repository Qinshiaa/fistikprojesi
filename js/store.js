/**
 * store.js — TEK veri erişim noktası
 * ------------------------------------------------------------------
 * Uygulamanın hiçbir ekranı veriye doğrudan erişmez; her şey buradan
 * geçer. Tek arka uç js/backends/local-backend.js'tir: bütün kayıtlar
 * yalnızca bu cihazda (IndexedDB, gerekirse localStorage) tutulur.
 *
 * Ayrıca eski prototipten ("fistikDB" anahtarı) veri taşıma,
 * yedek alma ve yedekten yükleme işleri burada toplanmıştır.
 */

import { nowIso, toast, toDate, todayLocalIso } from "./util.js";
import {
  parseCode, allCodesGlobal, GARDENS, setManualCodes, setRemovedCodes,
  setGardens, gardenDefs, legacyGardenDefs, validateGardenList,
  STATUSES, GENDERS, GRAFTS, PRODUCTS,
  HISTORY_ACTIONS, MAX_PHOTO_BYTES, MAX_PHOTOS_PER_TREE
} from "./layout.js";
import { dataUrlBytes } from "./photos.js";
import { yedekPaketiHazirla, yedekDogrula } from "./backup.js";

/* ==================================================================
 * VERİ KATMANI (tek mod: bu cihaz)
 * ================================================================ */

const FARM_ID = "fistik-bahcesi";
const ESKI_ANAHTAR = "fistikDB";        // eski prototipin verisi
/** Eski sürümden kalan mod anahtarı; artık kullanılmıyor, init siler. */
const ESKI_MOD_ANAHTARI = "fistik.mode";

let backend = null;
let mod = "local";
let baslatmaSozu = null;

/**
 * Veri katmanını başlatır. Uygulama açılışında BİR KEZ çağrılır.
 * @returns {Promise<{mode:'local'}>}
 */
export function init() {
  if (baslatmaSozu) return baslatmaSozu;

  baslatmaSozu = (async () => {
    // Eski sürümden kalan mod seçimi artık kullanılmıyor; temizle.
    try { localStorage.removeItem(ESKI_MOD_ANAHTARI); } catch { /* önemsiz */ }

    if (!backend) {
      const m = await import("./backends/local-backend.js");
      await m.start();
      backend = m;
      mod = "local";
    }

    return { mode: "local" };
  })();

  return baslatmaSozu;
}

/** @returns {'local'} */
export function getMode() {
  return mod;
}

/** Arka uç hazır mı? Değilse anlaşılır hata verir. */
function be() {
  if (!backend) {
    throw new Error("Veri katmanı henüz hazır değil. Lütfen bir saniye bekleyip tekrar deneyin.");
  }
  return backend;
}

/* ==================================================================
 * KİMLİK
 * ================================================================ */

/**
 * Oturum değişimini dinler.
 * @param {(user:{uid:string,email:string,displayName:string,photoURL:string}|null)=>void} cb
 * @returns {()=>void} aboneliği bitiren fonksiyon
 */
export function onAuth(cb) {
  // init() bitmeden çağrılabilir; hazır olunca bağlanırız
  let icCikis = null;
  let iptal = false;

  init().then(() => {
    if (iptal) return;
    icCikis = backend.onAuth(cb);
  }).catch((err) => {
    console.error("[store] onAuth bağlanamadı:", err);
    try { cb(null); } catch { /* önemsiz */ }
  });

  return () => { iptal = true; icCikis?.(); };
}

export function currentUser() { return backend?.currentUser() ?? null; }
export function registerEmail(email, pw, displayName) { return be().registerEmail(email, pw, displayName); }
export function signOutUser() { return be().signOutUser(); }
export function isOwner() { return backend?.isOwner() ?? false; }

/* ==================================================================
 * AĞAÇLAR
 * ================================================================ */

/**
 * Tüm ağaçları canlı dinler.
 * @param {(trees:Map<string,object>)=>void} cb
 * @returns {()=>void}
 */
export function subscribeTrees(cb) {
  let icCikis = null;
  let iptal = false;

  init().then(() => {
    if (iptal) return;
    icCikis = backend.subscribeTrees((harita) => {
      // Elle eklenen ve silinmiş ağaçlar yerleşimin bir parçasıdır:
      // layout.js bunları bilmeden hasTree/allCodes/neighborCode/gardenTotal
      // yanlış cevap verir. Bu yüzden veriyi ekranlara vermeden ÖNCE
      // yerleşim katmanını güncelliyoruz; silinmiş ağaçlar ekranlara
      // hiç verilmez.
      cb(agacDurumunuUygula(harita));
    });
  }).catch((err) => {
    console.error("[store] subscribeTrees bağlanamadı:", err);
    try { cb(new Map()); } catch { /* önemsiz */ }
  });

  return () => { iptal = true; icCikis?.(); };
}

/**
 * Ham ağaç haritasından yerleşim katmanını besler ve ekranlara
 * gösterilecek haritayı döndürür.
 *
 *  - `manual:true` → elle eklenen ağaç kodları
 *  - `removed:true` → silinmiş (mezar taşı) sabit yerleşim ağacı kodları;
 *    bu kayıtlar ekranlara verilmez.
 * @param {Map<string,object>} harita
 * @returns {Map<string,object>}
 */
function agacDurumunuUygula(harita) {
  const ham = harita instanceof Map ? harita : new Map();
  const manuel = new Set();
  const silinen = new Set();
  const gorunur = new Map();
  for (const [code, t] of ham) {
    if (!t || typeof t !== "object") continue;
    if (t.removed === true) {
      silinen.add(code);
      continue;
    }
    if (t.manual === true) manuel.add(code);
    gorunur.set(code, t);
  }
  setManualCodes(manuel);
  setRemovedCodes(silinen);
  return gorunur;
}

/** Son bilinen ağaç listesi (senkron); silinmiş ağaçlar dahil değildir */
export function treesSnapshot() {
  const harita = backend?.treesSnapshot() ?? new Map();
  return agacDurumunuUygula(harita);
}

/** Ağaç verisi en az bir kez geldi mi? (gelmeden "kayıt yok" denmesin) */
export function treesLoaded() {
  return backend?.treesLoaded?.() ?? false;
}

/** Tek ağaç (kayıt yoksa ya da silinmişse null) */
export function getTree(code) {
  const t = backend?.getTree(code) ?? null;
  return t && t.removed === true ? null : t;
}

/** Ağacı birleştirerek kaydeder (updatedAt/updatedBy otomatik) */
export function saveTree(code, patch) {
  return be().saveTree(code, patch);
}

/**
 * Son yazma kuyruğa mı alındı?
 * Tek modda kayıt her zaman doğrudan cihaza yazılır; bu yüzden false döner.
 * @returns {boolean}
 */
export function lastWriteQueued() {
  return backend?.lastWriteQueued?.() ?? false;
}

/** Tek alanı günceller; değişmediyse yazmaz, geçmiş de üretmez */
export function setTreeField(code, field, value) {
  return be().setTreeField(code, field, value);
}

/** Çok sayıda ağacın aynı alanını günceller */
export function bulkSetField(codes, field, value) {
  return be().bulkSetField(codes, field, value);
}

/**
 * Haritaya ELLE yeni ağaç ekler (boş hücreye fidan dikimi).
 *
 * Yeni ağaca DURUM ATANMAZ; "Kayıtsız" olarak görünür ve durumunu
 * kullanıcı kendisi girer. Uydurma varsayılan ("Sağlıklı") yazmak,
 * gözlenmemiş bilgiyi gerçek gözlem gibi kaydetmek olurdu.
 *
 * @param {string} code ör. "B1-S26-A03"
 * @param {{x:number,y:number}} [konum] İsteğe bağlı düzlem koordinatı (metre)
 * @returns {Promise<{code:string, queued:boolean}>}
 */
export async function addManualTree(code, konum) {
  const sonuc = await be().addManualTree(code, konum);
  // Yerleşim katmanı (maxRows/isAddableCell) abonelik olmadan da tazelensin.
  treesSnapshot();
  return sonuc;
}

/**
 * Bir ağacın harita konumunu (`posX`/`posY`) günceller.
 * @param {string} code
 * @param {{x:number,y:number}} konum Düzlem koordinatı (metre, 0–10000)
 * @returns {Promise<object>} güncel ağaç belgesi
 */
export async function setTreePosition(code, konum) {
  await init();
  const sonuc = await be().setTreePosition(code, konum);
  treesSnapshot();
  return sonuc;
}

/**
 * Bir ağacı siler.
 *
 * Haritaya elle eklenmiş ağaç belgesi tümden kaldırılır. Sabit
 * yerleşimdeki ağaç ise `removed:true` mezar taşına dönüşür: haritadan,
 * ızgaradan ve raporlardan çıkar, bir daha görünmez. Her iki durumda da
 * ağacın alt kayıtları (geçmiş / hastalık / fotoğraf) temizlenir; aksi
 * halde yetim kayıtlar depoda birikir.
 *
 * @param {string} code
 * @returns {Promise<{deleted:number}>}
 */
export async function deleteTree(code) {
  const sonuc = await be().deleteTree(code);
  treesSnapshot();
  return sonuc;
}

/* ==================================================================
 * ALT KOLEKSİYONLAR
 * ================================================================ */

/** Ağaç geçmişi: tarihe göre azalan, ilk 50 kayıt */
export function subscribeHistory(code, cb) { return abonelikSar((b) => b.subscribeHistory(code, cb), cb, []); }
export function addHistory(code, entry) { return be().addHistory(code, entry); }

export function subscribeHealth(code, cb) { return abonelikSar((b) => b.subscribeHealth(code, cb), cb, []); }
export function addHealth(code, rec) { return be().addHealth(code, rec); }
export function deleteHealth(code, id) { return be().deleteHealth(code, id); }

export function subscribePhotos(code, cb) { return abonelikSar((b) => b.subscribePhotos(code, cb), cb, []); }
export function addPhoto(code, foto) { return be().addPhoto(code, foto); }
export function deletePhoto(code, id) { return be().deletePhoto(code, id); }

export function subscribeActivities(cb, secenek) { return abonelikSar((b) => b.subscribeActivities(cb, secenek), cb, []); }
export function addActivity(a) { return be().addActivity(a); }
export function updateActivity(id, patch) { return be().updateActivity(id, patch); }
export function deleteActivity(id) { return be().deleteActivity(id); }

/* ==================================================================
 * BAHÇE TANIMI (ölçüler)
 * ================================================================ */

/**
 * Kayıtlı bahçe tanımını dinler ve layout.js'e uygular.
 * cb(degisti) — bahçeler gerçekten değiştiyse true gelir; ekran
 * yeniden çizilmelidir.
 * @param {(degisti:boolean)=>void} cb
 * @returns {()=>void}
 */
export function subscribeGardens(cb) {
  return abonelikSar(
    (b) => (typeof b.subscribeGardens === "function"
      ?         b.subscribeGardens((liste) => {
          // Arka uçtan null veya boş gelirse "bahçe yok" durumuna geç.
          const degisti = setGardens(liste == null ? [] : liste);
          // Ağaç listesi zaten geldiyse elle eklenenler yeni ölçülere göre
          // yeniden hesaplanır (setGardens bunu kendi içinde yapar).
          try { cb(degisti); } catch (err) { console.error(err); }
        })
      : null),
    () => {},
    false
  );
}

/**
 * Bahçe tanımını kaydeder (yalnızca bahçe sahibi).
 * @param {object[]} liste
 */
export async function saveGardens(liste) {
  await init();
  const { liste: temiz, hata } = validateGardenList(liste);
  if (hata) throw new Error(hata);
  // "total" saklanmaz; her açılışta rowCounts'tan hesaplanır.
  const saklanacak = temiz.map(({ total, ...g }) => g);
  await be().saveGardens(saklanacak);
  setGardens(saklanacak);
}

/**
 * Bir bahçenin uydu haritası sınırını (`field`) günceller; konumu
 * `posX`/`posY` olan ağaç belgelerini yeni başlangıç noktasına göre
 * kaydırır. Arka uç yayını bahçe listesini subscribeGardens üzerinden
 * zaten tazeler; burada ayrıca setGardens çağrılmaz.
 * @param {string} gardenId
 * @param {object} field {origin:{lat,lng}, corners:[{lat,lng}]}
 * @returns {Promise<{garden:object, trees:number}>}
 */
export async function saveField(gardenId, field) {
  await init();
  const sonuc = await be().saveField(gardenId, field);
  treesSnapshot();
  return sonuc;
}

/**
 * Uydu haritası sihirbazından yeni bahçe oluşturur: bahçe tanımını ve
 * otomatik dizilim ağaç belgelerini (`posX`/`posY`) birlikte yazar.
 * @param {object} def Bahçe tanımı (field dahil)
 * @param {Array<{code:string,x:number,y:number}>} noktalar Dizilim kodları
 * @returns {Promise<{garden:object, trees:number}>}
 */
export async function createGarden(def, noktalar) {
  await init();
  const sonuc = await be().createGarden(def, noktalar);
  // Arka uç yayınladığı için bahçe zaten yansımış olabilir; aynı kimliği
  // iki kez eklememek için listeyi kimliğe göre süzüp ekliyoruz.
  const mevcut = gardenDefs().filter((g) => g.id !== sonuc.garden.id);
  setGardens(mevcut.concat([sonuc.garden]));
  treesSnapshot();
  return sonuc;
}

/**
 * Haritasız eklenmiş bir bahçeyi uydu sınırına geçirir: bahçe tanımını
 * (sınır + otomatik dizilimden çıkan sıralar + dikim ölçüleri) yazar,
 * ağaç konumlarını yeni dizilime göre taşır. Aynı kodlu ağaçların
 * kayıtları korunur.
 *
 * @param {string} gardenId
 * @param {object} def Yeni bahçe tanımı (field zorunlu)
 * @param {Array<{code:string,x:number,y:number}>} noktalar Otomatik dizilim
 * @returns {Promise<{garden:object, trees:number, removed:number}>}
 */
export async function convertGardenToSatellite(gardenId, def, noktalar) {
  await init();
  const sonuc = await be().convertGardenToSatellite(gardenId, def, noktalar);
  treesSnapshot();
  return sonuc;
}

/**
 * Bir bahçeyi ağaçları, kayıtları, fotoğrafları ve faaliyetleriyle
 * birlikte siler. Arka uçtaki tüm ilgili verileri kaldırır; yerleşim
 * katmanı ve ağaç anlık görüntüsü hemen tazelenir.
 * @param {string} id
 * @returns {Promise<{trees:number, activities:number, photos:number}>}
 */
export async function deleteGarden(id) {
  await init();
  const sonuc = await be().deleteGarden(id);
  setGardens(gardenDefs().filter((g) => g.id !== id));
  treesSnapshot();
  return sonuc;
}

/**
 * init() bitmeden çağrılan abonelikleri güvenle bağlar.
 * Arka uç hazır olmadan çağrılırsa boş veriyle başlar, hazır olunca
 * gerçek akışa geçer.
 */
function abonelikSar(baglayici, cb, bosDeger) {
  let icCikis = null;
  let iptal = false;

  init().then(() => {
    if (iptal) return;
    icCikis = baglayici(backend);
  }).catch((err) => {
    console.error("[store] Abonelik bağlanamadı:", err);
    try { cb(bosDeger); } catch { /* önemsiz */ }
  });

  return () => { iptal = true; icCikis?.(); };
}

/* ==================================================================
 * YEDEK AL / YEDEKTEN YÜKLE
 * ================================================================ */

/**
 * Tüm veriyi tek JSON nesnesi olarak verir.
 * @param {(yuzde:number, bilgi:string)=>void} [ilerleme] Yedek ilerlemesi bilgisi
 * @returns {Promise<object>}
 */
export async function exportBackup(ilerleme) {
  await init();
  const veri = await be().exportBackup(ilerleme);
  const paket = {
    ...veri,
    // Bahçe ölçüleri de yedeğe girer; başka bir cihaza yüklenince
    // ağaç kodları doğru bahçeye oturabilsin. Bahçe yoksa boş dizi yazılır.
    gardens: gardenDefs(),
    appName: "Fıstık Bahçesi Takip",
    farmId: FARM_ID
  };
  return yedekPaketiHazirla(paket);
}

/** Yedekteki ham bahçe dizisini bulur (v4/v3: data.gardens, v2: gardens). */
function yedekBahceleri(veri) {
  if (!veri || typeof veri !== "object") return null;
  if (veri.data && typeof veri.data === "object" && Array.isArray(veri.data.gardens)) {
    return veri.data.gardens;
  }
  if (Array.isArray(veri.gardens)) return veri.gardens;
  return null;
}

/** Yedekte B1/B2 kodlu ağaç, geçmiş, hastalık veya fotoğraf var mı? */
function eskiBahceKoduVarMi(veri) {
  const kalip = /^B[12]-/;
  if (!veri || typeof veri !== "object") return false;
  const disari = veri.data && typeof veri.data === "object" ? veri.data : veri;

  for (const alan of ["trees", "history", "health"]) {
    const o = disari[alan];
    if (o && typeof o === "object" && !Array.isArray(o)) {
      if (Object.keys(o).some((k) => kalip.test(k))) return true;
    }
  }
  for (const kaynak of [veri.photos, disari.photos]) {
    if (kaynak && typeof kaynak === "object" && !Array.isArray(kaynak)) {
      if (Object.keys(kaynak).some((k) => kalip.test(k))) return true;
    }
  }
  return false;
}

/**
 * Yedek nesnesini doğrular (hiçbir veri yazmaz).
 * Eski prototip dosyası önce bugünkü şekle çevrilir.
 * @param {object} obj
 * @returns {{ozet:{trees:number, activities:number, photos:number, skipped:number}, veri:object}}
 */
export function dogrulaYedek(obj) {
  const eskiMi = eskiFormatMi(obj);
  const hamBahceler = eskiMi ? null : yedekBahceleri(obj);
  const gecerliBahce = Array.isArray(hamBahceler)
    && !validateGardenList(hamBahceler).hata;
  // Bahçe tanımı olmayan eski yedekte B1/B2 kodu varsa eski yerleşim
  // doğrulama süresince geçici olarak uygulanır; sonra eski hâle dönülür.
  const legacyGerekli = !gecerliBahce && eskiBahceKoduVarMi(obj);
  const eskiTanims = gardenDefs();
  let geciciUygulandi = false;

  try {
    if (gecerliBahce) {
      setGardens(hamBahceler);
      geciciUygulandi = true;
    } else if (legacyGerekli) {
      setGardens(legacyGardenDefs());
      geciciUygulandi = true;
    }
    const veri = eskiMi ? eskiyiCevir(obj).bundle : obj;
    return yedekDogrula(veri);
  } finally {
    if (geciciUygulandi) setGardens(eskiTanims);
  }
}

/**
 * Yedekten geri yükler.
 * Dönen "skipped" iki ayrı sayının toplamıdır: doğrulayıcının atladığı
 * kayıtlar (ozet.skipped) + yazım sırasında arka ucun atladığı kayıtlar.
 * @param {object} obj
 * @returns {Promise<{trees:number, activities:number, photos:number, skipped:number}>}
 */
export async function importBackup(obj) {
  // ÖNCE bütün dosyayı doğrula; geçersizse hiçbir şey yazılmaz.
  const { ozet, veri } = dogrulaYedek(obj);
  await init();

  // Yedekteki bahçe tanımı belirlenir:
  //  - geçerli bir gardens dizisi varsa (boş dizi dahil) o kullanılır,
  //  - gardens yok/null ve B1/B2 kodu varsa eski B1/B2 tanımları kurulur,
  //  - ikisi de yoksa hiçbir bahçe kurulmaz.
  const hamBahceler = yedekBahceleri(obj);
  let hedefBahceler = null;
  if (Array.isArray(hamBahceler)) {
    const { liste, hata } = validateGardenList(hamBahceler);
    if (hata) {
      console.warn("[store] Yedekteki bahçe ölçüleri geçersiz, atlandı:", hata);
    } else {
      hedefBahceler = liste;
    }
  } else if (eskiBahceKoduVarMi(obj)) {
    const { liste, hata } = validateGardenList(legacyGardenDefs());
    if (hata) {
      console.warn("[store] Eski bahçe tanımları geçersiz, atlandı:", hata);
    } else {
      hedefBahceler = liste;
    }
  }

  // Tanımlar ÖNCE kurulur ve kalıcı olarak kaydedilir: yoksa yedekteki
  // "B1-S01-A01" gibi kodlar tanınmaz ve atlanırdı.
  if (hedefBahceler !== null) {
    if (isOwner()) {
      await saveGardens(hedefBahceler);
    } else {
      setGardens(hedefBahceler);
    }
  }

  // Gelen ve mevcut elle eklenen ağaç kodlarını yerleşim katmanına bildir:
  // temel ızgaranın dışındaki manual ağaçların kodu arka uç yazımında da
  // kabul edilsin (aksi halde sessizce atlanırlardı).
  const manuel = new Set();
  for (const t of treesSnapshot().values()) {
    if (t && t.manual === true) manuel.add(t.code);
  }
  for (const [code, t] of Object.entries(veri.trees || {})) {
    if (t && t.manual === true) manuel.add(code);
  }
  setManualCodes(manuel);

  const sonuc = await be().importBackup(veri);
  treesSnapshot();
  const dogrulamaAtlanan = Number(ozet?.skipped) || 0;
  const yazimAtlanan = Number(sonuc?.skipped) || 0;
  return {
    trees: Number(sonuc?.trees) || 0,
    activities: Number(sonuc?.activities) || 0,
    photos: Number(sonuc?.photos) || 0,
    skipped: dogrulamaAtlanan + yazimAtlanan
  };
}

/* ==================================================================
 * ESKİ SÜRÜMDEN VERİ TAŞIMA
 *
 * Eski prototip her şeyi tek bir "fistikDB" anahtarına yazıyordu:
 *   { trees: { kod: {..., photos:[dataUrl], history:[], health:[]} },
 *     activities: [...] }
 * Burada o yapıyı bugünkü şemaya çeviriyoruz.
 * ================================================================ */

/** Eski verinin ham metnini güvenle okur (bozuksa null) */
function eskiVeriyiOku() {
  let ham = null;
  try {
    ham = localStorage.getItem(ESKI_ANAHTAR);
  } catch {
    return null;
  }
  if (!ham) return null;

  try {
    const v = JSON.parse(ham);
    if (!v || typeof v !== "object") return null;
    // Şema onarımı: eksik alanlar yüzünden çökmeyelim
    return {
      trees: (v.trees && typeof v.trees === "object") ? v.trees : {},
      activities: Array.isArray(v.activities) ? v.activities : []
    };
  } catch (err) {
    console.error("[store] Eski veri bozuk:", err);
    // Bozuk veriyi kaybetmeden kenara al
    try { localStorage.setItem(ESKI_ANAHTAR + "_bozuk_" + Date.now(), ham); } catch { /* önemsiz */ }
    return null;
  }
}

/**
 * Eski prototip verisi var mı?
 * @returns {boolean}
 */
export function hasLegacyData() {
  const v = eskiVeriyiOku();
  if (!v) return false;
  return Object.keys(v.trees).length > 0 || v.activities.length > 0;
}

/** Verilen nesne eski formatta mı? */
function eskiFormatMi(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (obj.schemaVersion) return false;             // yeni yedek
  if (!obj.trees || typeof obj.trees !== "object") return false;
  // Eski ağaçlarda photos/history dizisi ağacın İÇİNDE olur
  return Object.values(obj.trees).some(
    (t) => Array.isArray(t?.photos) || Array.isArray(t?.history) || Array.isArray(t?.health)
  );
}

/** Eski tarih metinlerini ISO'ya çevirir (çevrilemezse şimdi) */
function eskiTarih(v) {
  const d = toDate(v);
  return d ? d.toISOString() : nowIso();
}

/**
 * Bir tarihin YEREL takvim gününü "2026-08-14" biçiminde verir.
 *
 * DİKKAT: eskiTarih(v).slice(0,10) KULLANILMAZ. toISOString() UTC'ye
 * göre çalışır; Türkiye UTC+3 olduğu için "14.08.2026" gibi yerel gece
 * yarısı olarak okunan her tarih bir gün geriye ("2026-08-13") kayardı.
 * Faaliyet listesi de raporlar da günü gün olarak karşılaştırdığı için
 * bu kayma doğrudan yanlış veri demektir.
 *
 * @param {*} v
 * @returns {string} "YYYY-AA-GG"
 */
function gunIso(v) {
  const d = toDate(v);
  if (!d) return todayLocalIso();
  return (
    d.getFullYear() +
    "-" + String(d.getMonth() + 1).padStart(2, "0") +
    "-" + String(d.getDate()).padStart(2, "0")
  );
}

/** Çakışmayan kısa kimlik üretir (eski prototip fotoğrafları için) */
function yeniKimlik() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** Eski bir değeri listeye uyuyorsa alır, uymuyorsa null yapar */
function listedenAl(deger, liste) {
  const s = String(deger ?? "").trim();
  return liste.includes(s) ? s : null;
}

/**
 * Eski yapıyı bugünkü yedek paketine çevirir.
 * Fotoğraflar ağaç belgesinden ÇIKARILIP photos koleksiyonuna taşınır.
 */
function eskiyiCevir(eski) {
  const bundle = {
    schemaVersion: 2,
    exportedAt: nowIso(),
    source: "legacy",
    trees: {},
    history: {},
    health: {},
    photos: {},
    activities: []
  };

  let atlananAgac = 0;
  let atlananFoto = 0;

  for (const [code, t] of Object.entries(eski.trees || {})) {
    const p = parseCode(code);
    if (!p) { atlananAgac++; continue; }          // haritada olmayan kod
    if (!t || typeof t !== "object") { atlananAgac++; continue; }

    // --- Ağaç belgesi (küçük tutulur, fotoğraf içermez) ---
    bundle.trees[code] = {
      code,
      garden: p.gardenId,
      row: p.row,
      col: p.col,
      // Liste dışı değerler null olur; UYDURMA VARSAYILAN üretilmez
      status: listedenAl(t.status, STATUSES),
      gender: listedenAl(t.gender, GENDERS),
      grafted: listedenAl(t.grafted, GRAFTS),
      product: listedenAl(t.product, PRODUCTS),
      plantYear: t.plantYear || null,
      rootstock: t.rootstock || null,
      variety: t.variety || null,
      spacing: t.spacing || null,
      height: t.height || null,
      trunk: t.trunk || null,
      crown: t.crown || null,
      gps: t.gps || null,
      score: t.score || null,
      notes: t.notes || null,
      harvestKg: t.harvestKg || null,
      photoCount: 0,
      favorite: false,
      updatedAt: nowIso(),
      updatedBy: "İçe aktarma"
    };

    // --- Geçmiş ---
    if (Array.isArray(t.history) && t.history.length) {
      bundle.history[code] = t.history.map((h) => ({
        ts: eskiTarih(h?.date),
        action: HISTORY_ACTIONS.IMPORT,
        field: null,
        from: null,
        to: null,
        note: [
          h?.notes,
          h?.status ? `Durum: ${h.status}` : "",
          h?.gender ? `Cinsiyet: ${h.gender}` : "",
          h?.grafted ? `Aşı: ${h.grafted}` : "",
          h?.product ? `Ürün: ${h.product}` : "",
          (h?.harvestKg !== "" && h?.harvestKg != null) ? `Hasat: ${h.harvestKg} kg` : ""
        ].filter(Boolean).join(" · ") || null,
        by: "Eski kayıt"
      }));
    }

    // --- Hastalık / kuruma ---
    if (Array.isArray(t.health) && t.health.length) {
      bundle.health[code] = t.health.map((h) => ({
        ts: eskiTarih(h?.date),
        type: h?.type || null,
        status: h?.status || null,
        reason: h?.reason || null,
        action: h?.action || null,
        note: h?.note || null,
        photoId: null,
        by: "Eski kayıt"
      }));
    }

    // --- Fotoğraflar: ağaç belgesinden ayrı koleksiyona taşınır ---
    const fotolar = [];
    const eskiFotolar = [
      ...(Array.isArray(t.photos) ? t.photos : []),
      // Hastalık kayıtlarının içine gömülmüş fotoğraflar da kurtarılır
      ...(Array.isArray(t.health) ? t.health.map((h) => h?.photo).filter(Boolean) : [])
    ];

    for (const foto of eskiFotolar) {
      if (typeof foto !== "string" || !foto.startsWith("data:image/")) { atlananFoto++; continue; }
      const bytes = dataUrlBytes(foto);
      // Eski fotoğraflar sıkıştırılmamış olabilir; sınırı aşanı alamayız
      if (bytes > MAX_PHOTO_BYTES) { atlananFoto++; continue; }
      if (fotolar.length >= MAX_PHOTOS_PER_TREE) { atlananFoto++; continue; }
      fotolar.push({
        id: yeniKimlik(),
        ts: nowIso(),
        dataUrl: foto,
        thumb: null,
        note: "Eski sürümden aktarıldı",
        bytes,
        by: "İçe aktarma"
      });
    }

    if (fotolar.length) {
      bundle.photos[code] = fotolar;
      bundle.trees[code].photoCount = fotolar.length;
    }
  }

  // --- Faaliyetler ---
  for (const a of eski.activities || []) {
    if (!a || typeof a !== "object") continue;
    bundle.activities.push({
      ts: nowIso(),
      // Gün YEREL takvime göre üretilir (bkz. gunIso): UTC dilimlemesi
      // faaliyeti bir gün geriye kaydırıyordu.
      date: (typeof a.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.date))
        ? a.date
        : gunIso(a.date),
      garden: GARDENS[a.garden] ? a.garden : null,
      type: a.type || null,
      scope: a.scope || null,
      scopeDetail: null,
      codes: null,
      rows: null,
      detail: a.detail || null,
      amount: null,
      by: "Eski kayıt"
    });
  }

  return { bundle, atlananAgac, atlananFoto };
}

/**
 * Eski prototip verisini bugünkü depoya taşır.
 * Eski anahtar SİLİNMEZ; taşıma sonrası da yerinde durur ki
 * bir sorun çıkarsa geri dönülebilsin.
 * @returns {Promise<{trees:number, activities:number}>}
 */
export async function importLegacy() {
  await init();

  const eski = eskiVeriyiOku();
  if (!eski) {
    throw new Error("Aktarılacak eski veri bulunamadı.");
  }

  // Eski prototip verisi B1/B2 kodlarını kullanır. Yeni kurulum boş
  // başladığı için bu kodların tanımlı olması gerekir; yoksa B1/B2
  // yerleşimi kurulur ve kalıcı olarak kaydedilir.
  if (eskiBahceKoduVarMi(eski)) {
    const mevcut = gardenDefs();
    const eksik = legacyGardenDefs().filter((g) => !mevcut.some((m) => m.id === g.id));
    let hedef = null;
    if (!mevcut.length) {
      hedef = legacyGardenDefs();
    } else if (eksik.length) {
      const birlesik = [...mevcut, ...eksik];
      if (!validateGardenList(birlesik).hata) hedef = birlesik;
    }
    if (hedef) {
      const { liste, hata } = validateGardenList(hedef);
      if (!hata) {
        if (isOwner()) await saveGardens(liste);
        else setGardens(liste);
      }
    }
  }

  const { bundle, atlananAgac, atlananFoto } = eskiyiCevir(eski);
  const sonuc = await be().importBackup(bundle);

  if (atlananAgac) {
    console.warn(`[store] ${atlananAgac} eski ağaç kaydı haritaya uymadığı için atlandı.`);
  }
  if (atlananFoto) {
    toast(
      `${atlananFoto} eski fotoğraf çok büyük olduğu için aktarılamadı. ` +
      `Diğer bilgiler aktarıldı.`,
      "warn"
    );
  }

  // Taşındığına dair iz bırak (tekrar tekrar sormamak için)
  try {
    localStorage.setItem(ESKI_ANAHTAR + "_aktarildi", nowIso());
  } catch { /* önemsiz */ }

  return { trees: sonuc.trees, activities: sonuc.activities };
}

/** Eski veri daha önce aktarıldı mı? */
export function legacyImported() {
  try {
    return !!localStorage.getItem(ESKI_ANAHTAR + "_aktarildi");
  } catch {
    return false;
  }
}

/* ==================================================================
 * ÖZET / DURUM BİLGİSİ
 * ================================================================ */

/**
 * Ayarlar ve raporlar için özet bilgi.
 * @returns {object}
 */
export function storageInfo() {
  const temel = backend?.storageInfo?.() ?? {};
  return { mode: mod, totalTrees: allCodesGlobal().length, ...temel };
}

/**
 * Cihaz depolama bilgisini (tahmini dahil) tazeler ve güncel
 * storageInfo() sonucunu döndürür. Arka uç desteklemiyorsa ya da
 * tazeleme başarısızsa hata fırlatmaz; mevcut bilgiyi döndürür.
 * @returns {Promise<object>}
 */
export async function refreshStorageInfo() {
  await init();
  const b = be();
  if (typeof b.refreshStorageInfo === "function") {
    try {
      await b.refreshStorageInfo();
    } catch (err) {
      console.warn("[store] Depolama bilgisi tazelenemedi:", err);
    }
  }
  return storageInfo();
}

/**
 * Bu kullanıcı kayıt yapabilir mi?
 * Tek modda cihazın sahibi her şeyi yapar; her zaman true döner.
 * @returns {boolean}
 */
export function canWrite() {
  try {
    const b = storageInfo() || {};
    return b.mode === "local" || b.role === "owner" || b.role === "editor";
  } catch {
    return false;
  }
}

/**
 * db.js — IndexedDB veri katmanı
 * ------------------------------------------------------------------
 * Yerel veriyi localStorage'ın ~5 MB sınırından kurtarmak için
 * yazılmış ince bir katman. Uygulamanın ekranları bu dosyayı GÖRMEZ;
 * yalnızca yerel arka uç (js/backends/local-backend.js) kullanır.
 *
 * VERİTABANI: "fistik", sürüm 3
 *
 * Depolar (object store):
 *   trees      → keyPath "code"
 *   history    → keyPath "id",  index "code"
 *   health     → keyPath "id",  index "code"
 *   activities → keyPath "id"
 *   settings   → keyPath "key"   (meta / user / gardens / members / invites)
 *   photos     → keyPath "id",  index "code"
 *                kayıt: { id, code, ts, note, bytes, by, blob, thumb }
 *                blob/thumb: Blob (image/jpeg); dataUrl metni YAZILMAZ.
 *   parcelImages → keyPath "id", index "gardenId"
 *                kayıt: { id, gardenId, ts, mime, bytes, width, height, blob }
 *                blob: Blob (image/jpeg|png|webp); dataUrl metni YAZILMAZ.
 *
 * Sürüm yükseltmesinde var olan depolar SİLİNMEZ; yalnızca eksik
 * depo/index eklenir (aşağıdaki onupgradeneeded).
 *
 * HATA KURALI: hiçbir hata sessizce yutulmaz. Kullanıcının anlayacağı
 * Türkçe Error fırlatılır (ör. "Cihaz veritabanı açılamadı: ...").
 * IndexedDB yoksa (çok eski tarayıcı, kısıtlı gizli kip) available()
 * null döner; çağıran taraf localStorage'a düşebilir.
 */

/** Veritabanı adı ve ortak ön ek */
const VERITABANI_ADI = "fistik";

/** Veritabanı adıyla aynı ön ek (depo/anahtar adlarında karışmasın diye sabit) */
export const DB_ONEK = "fistik";

/** Şema sürümü */
const SURUM = 3;

/**
 * Depo tanımları. onupgradeneeded burada tek tek dolaşılır; yeni bir
 * depo eklenince sürüm yükseltilip bu listeye yazılacak.
 */
const STORELAR = [
  { ad: "trees", keyPath: "code", indexler: [] },
  {
    ad: "history",
    keyPath: "id",
    indexler: [{ ad: "code", keyPath: "code" }]
  },
  {
    ad: "health",
    keyPath: "id",
    indexler: [{ ad: "code", keyPath: "code" }]
  },
  { ad: "activities", keyPath: "id", indexler: [] },
  { ad: "settings", keyPath: "key", indexler: [] },
  {
    ad: "photos",
    keyPath: "id",
    indexler: [{ ad: "code", keyPath: "code" }]
  },
  {
    ad: "parcelImages",
    keyPath: "id",
    indexler: [{ ad: "gardenId", keyPath: "gardenId" }]
  }
];

/** Açık bağlantı (önbellek) ve yarım kalmış açma işlemi */
let vt = null;
let acmaSozu = null;

/** Anlaşılır Türkçe hata üretir */
function hata(ne, err) {
  return new Error(`${ne}: ${err?.message || "bilinmeyen hata"}`);
}

/**
 * IndexedDB bu ortamda kullanılabilir mi?
 * @returns {IDBFactory|null} kullanılabiliyorsa indexedDB nesnesi, yoksa null
 */
export function available() {
  try {
    return globalThis.indexedDB || null;
  } catch {
    return null;
  }
}

/**
 * Veritabanını açar (ilk çağrıda depoları kurar).
 * @returns {Promise<IDBDatabase>}
 */
export function openDb() {
  if (vt) return Promise.resolve(vt);
  if (acmaSozu) return acmaSozu;

  const idb = available();
  if (!idb) {
    return Promise.reject(
      new Error("Cihaz veritabanı açılamadı: bu tarayıcıda IndexedDB kullanılamıyor.")
    );
  }

  acmaSozu = new Promise((cozumle, reddet) => {
    let istek;
    try {
      istek = idb.open(VERITABANI_ADI, SURUM);
    } catch (err) {
      reddet(hata("Cihaz veritabanı açılamadı", err));
      return;
    }

    istek.onupgradeneeded = () => {
      const db = istek.result;
      const tx = istek.transaction;

      for (const tanim of STORELAR) {
        let store;
        try {
          store = db.objectStoreNames.contains(tanim.ad)
            ? tx.objectStore(tanim.ad)
            : db.createObjectStore(tanim.ad, { keyPath: tanim.keyPath });
        } catch (err) {
          console.error(`[db] "${tanim.ad}" deposu kurulamadı:`, err);
          continue;
        }
        for (const ix of tanim.indexler) {
          if (!store.indexNames.contains(ix.ad)) {
            store.createIndex(ix.ad, ix.keyPath, { unique: false });
          }
        }
      }
    };

    istek.onsuccess = () => {
      vt = istek.result;
      // Başka bir sekme sürümü yükseltmek isterse bağlantıyı bırak.
      vt.onversionchange = () => {
        try { vt.close(); } catch { /* önemsiz */ }
        vt = null;
        acmaSozu = null;
      };
      cozumle(vt);
    };

    istek.onerror = () => {
      reddet(hata("Cihaz veritabanı açılamadı", istek.error));
    };

    istek.onblocked = () => {
      reddet(
        new Error(
          "Cihaz veritabanı açılamadı: veritabanı başka bir sekmede açık. " +
          "Diğer sekmeyi kapatıp tekrar deneyin."
        )
      );
    };
  }).catch((err) => {
    acmaSozu = null;
    throw err;
  });

  return acmaSozu;
}

/** IDBRequest'i Promise'e çevirir */
function istekSozu(istek, ne) {
  return new Promise((cozumle, reddet) => {
    istek.onsuccess = () => cozumle(istek.result);
    istek.onerror = () => reddet(hata(ne, istek.error));
  });
}

/** Tek depolu işlem açar */
async function depoAl(store, mod) {
  const db = await openDb();
  let tx;
  try {
    tx = db.transaction(store, mod);
  } catch (err) {
    throw hata(`Veri deposu açılamadı (${store})`, err);
  }
  return { tx, s: tx.objectStore(store) };
}

/**
 * Tek kaydı okur.
 * @returns {Promise<object|undefined>}
 */
export async function get(store, key) {
  const { s } = await depoAl(store, "readonly");
  const sonuc = await istekSozu(s.get(key), `Kayıt okunamadı (${store})`);
  return sonuc ?? null;
}

/** Depodaki bütün kayıtları okur */
export async function getAll(store) {
  const { s } = await depoAl(store, "readonly");
  const sonuc = await istekSozu(s.getAll(), `Kayıtlar okunamadı (${store})`);
  return Array.isArray(sonuc) ? sonuc : [];
}

/** İndekse göre kayıtları okur */
export async function getAllByIndex(store, index, value) {
  const { s } = await depoAl(store, "readonly");
  let ix;
  try {
    ix = s.index(index);
  } catch (err) {
    throw hata(`İndeks bulunamadı (${store}.${index})`, err);
  }
  const sonuc = await istekSozu(
    ix.getAll(value),
    `Kayıtlar okunamadı (${store}.${index})`
  );
  return Array.isArray(sonuc) ? sonuc : [];
}

/** Kaydı yazar (varsa üzerine) */
export async function put(store, value) {
  const { s } = await depoAl(store, "readwrite");
  await istekSozu(s.put(value), `Kayıt yazılamadı (${store})`);
  return value;
}

/**
 * Kaydı siler. ("delete" JS'te ayrılmış sözcük olduğu için adı remove.)
 */
export async function remove(store, key) {
  const { s } = await depoAl(store, "readwrite");
  await istekSozu(s.delete(key), `Kayıt silinemedi (${store})`);
}

/**
 * İndekse uyan BÜTÜN kayıtları tek readwrite işlemde siler.
 * @param {string} store
 * @param {string} index
 * @param {*} deger
 * @returns {Promise<number>} silinen kayıt sayısı
 */
export async function removeByIndex(store, index, deger) {
  const db = await openDb();
  return new Promise((cozumle, reddet) => {
    let tx;
    try {
      tx = db.transaction(store, "readwrite");
    } catch (err) {
      reddet(hata(`Veri deposu açılamadı (${store})`, err));
      return;
    }

    let silinen = 0;
    let bitti = false;
    const bitir = (fn, deger) => {
      if (bitti) return;
      bitti = true;
      fn(deger);
    };

    tx.oncomplete = () => bitir(cozumle, silinen);
    tx.onerror = () => bitir(reddet, hata(`Kayıtlar silinemedi (${store}.${index})`, tx.error));
    tx.onabort = () => bitir(reddet, hata("Veritabanı işlemi iptal edildi", tx.error));

    try {
      const s = tx.objectStore(store);
      let ix;
      try {
        ix = s.index(index);
      } catch (err) {
        throw new Error(`İndeks bulunamadı (${store}.${index}): ${err?.message || "bilinmeyen hata"}`);
      }
      const istek = ix.getAllKeys(deger);
      istek.onsuccess = () => {
        const anahtarlar = Array.isArray(istek.result) ? istek.result : [];
        for (const k of anahtarlar) {
          try { s.delete(k); silinen++; } catch (err) {
            console.error(`[db] Kayıt silinemedi (${store}):`, err);
          }
        }
      };
    } catch (err) {
      try { tx.abort(); } catch { /* önemsiz */ }
      bitir(reddet, hata("Kayıtlar silinemedi", err));
    }
  });
}

/** Depoyu boşaltır */
export async function clear(store) {
  const { s } = await depoAl(store, "readwrite");
  await istekSozu(s.clear(), `Depo temizlenemedi (${store})`);
}

/**
 * Birden çok kaydı TEK işlemde yazar; ya hepsi yazılır ya hiçbiri.
 * @returns {Promise<number>} yazılan kayıt sayısı
 */
export async function bulkPut(store, values) {
  const liste = Array.isArray(values) ? values : [];
  if (!liste.length) return 0;

  await transaction(store, "readwrite", (tx) => {
    const s = tx.objectStore(store);
    for (const v of liste) s.put(v);
  });

  return liste.length;
}

/**
 * Genel işlem yardımcısı: işlem başarıyla bitince iscinin dönüşüyle
 * birlikte çözülür, hata/iptal durumunda Türkçe hata fırlatır.
 *
 * @param {string|string[]} storeAdlari
 * @param {'readonly'|'readwrite'} mod
 * @param {(tx:IDBTransaction)=>*} isci
 * @returns {Promise<*>}
 */
export async function transaction(storeAdlari, mod, isci) {
  const db = await openDb();
  const adlar = Array.isArray(storeAdlari) ? storeAdlari : [storeAdlari];

  return new Promise((cozumle, reddet) => {
    let tx;
    try {
      tx = db.transaction(adlar, mod);
    } catch (err) {
      reddet(hata("Veritabanı işlemi başlatılamadı", err));
      return;
    }

    let sonuc;
    tx.oncomplete = () => cozumle(sonuc);
    tx.onerror = () => reddet(hata("Veritabanı işlemi başarısız oldu", tx.error));
    tx.onabort = () => reddet(hata("Veritabanı işlemi iptal edildi", tx.error));

    try {
      sonuc = isci(tx);
    } catch (err) {
      try { tx.abort(); } catch { /* önemsiz */ }
      reddet(hata("Veritabanı işlemi başarısız oldu", err));
    }
  });
}

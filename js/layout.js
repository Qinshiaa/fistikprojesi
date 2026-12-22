/**
 * layout.js — Bahçe yerleşimi, sabit listeler ve ağaç veri şeması
 * ------------------------------------------------------------------
 * Bu dosya uygulamanın "gerçeği"dir: hangi bahçe var, hangi sırada kaç
 * ağaç var, hangi hücrede ağaç var hangisinde yok, durum/cinsiyet
 * listeleri neler. Harita da, raporlar da, ağaç kartı da buradan
 * beslenir.
 *
 * YENİ KURULUM BOŞ BAŞLAR: hiç bahçe ve hiç ağaç yoktur (GARDENS boş,
 * GARDEN_IDS boş). Kullanıcı kendi bahçesini "Bahçeler" ekranından
 * tanımlar; tanımlar veritabanında (settings/gardens) saklanır ve
 * açılışta setGardens() ile buraya yazılır.
 *
 * ESKİ B1/B2 YERLEŞİMİ yalnızca eski yedeklerin içe aktarılması için
 * legacyGardenDefs() fonksiyonunda korunur. Normal açılışta otomatik
 * uygulanmaz.
 *
 * TEMEL YERLEŞİM + ELLE EKLENEN AĞAÇLAR
 * ------------------------------------------------------------------
 * Kullanıcı haritada boş bir hücreye dokunarak yeni ağaç dikebilir
 * (ölen ağacın yerine fidan, kenardan büyüme). Bu ağaçlar veritabanında
 * manual:true ile durur; uygulama açılışında store.js bunları toplayıp
 * setManualCodes() ile buraya bildirir. Ondan sonra hasTree/allCodes/
 * gardenTotal/rowRange gibi HER fonksiyon birleşik listeyi kullanır.
 *
 * Ayrıca ağaç belgesinin şeması (hangi alanlar var, hangi tipte)
 * burada tanımlıdır; tek veri arka ucu (local-backend.js) bu şemayı
 * kullanır.
 */

import { slug } from "./util.js";
import { validateField } from "./field.js";
import { HASTALIK_IDLERI } from "./diseases.js";

/* ==================================================================
 * 1) SABİT LİSTELER
 *    Bu değerler kullanıcıya aynen gösterilir ve veritabanına aynen
 *    yazılır. Sırası ekrandaki buton sırasıdır.
 * ================================================================ */

/** Ağaç durumları (haritada renklendirmeyi belirler) */
export const STATUSES = [
  "Sağlıklı",
  "Zayıf",
  "Hastalıklı",
  "Kuruma Başladı",
  "Kurudu",
  "Söküldü"
];

/**
 * Haritada henüz hiç kayıt girilmemiş ağaçlar için kullanılan
 * SANAL durum. Veritabanına asla yazılmaz; sadece gösterim ve
 * raporlarda "kaç ağaç henüz taranmadı" sorusunu yanıtlamak için.
 */
export const STATUS_NONE = "Kayıtsız";

/** Durum listesi + sanal "Kayıtsız" (rapor filtreleri bunu kullanır) */
export const STATUSES_WITH_NONE = [...STATUSES, STATUS_NONE];

export const GENDERS = ["Dişi", "Erkek", "Belirlenmedi"];

export const GRAFTS = ["Aşılı", "Aşısız", "Yeni Aşılandı"];

export const PRODUCTS = ["Ürün yok", "Az", "Orta", "İyi", "Çok iyi"];

export const ACTIVITY_TYPES = [
  "Sulama",
  "Gübreleme",
  "İlaçlama",
  "Budama",
  "Sürüm / Toprak İşleme",
  "Ot Mücadelesi",
  "Hasat",
  "Aşılama",
  "Diğer"
];

export const ACTIVITY_SCOPES = [
  "Tüm bahçe",
  "Belirli sıralar",
  "Belirli bölge",
  "Seçilen ağaçlar"
];

export const HEALTH_TYPES = ["Hastalık", "Zararlı", "Besin Eksikliği", "Kuruma"];

export const HEALTH_STATUSES = [
  "Belirti görüldü",
  "Hafif",
  "Orta",
  "Şiddetli",
  "Kuruma başladı",
  "İlerliyor",
  "Tamamen kurudu",
  "İyileşti"
];

/**
 * Her durumun görsel karşılığı.
 *  cssKey → CSS sınıfı eki (.tree-cell.st-healthy gibi)
 *  color  → base.css'te tanımlı token (asla ham renk kodu değil)
 *  icon   → haritada ve butonlarda görünen simge
 */
export const STATUS_META = {
  "Sağlıklı":       { cssKey: "healthy", color: "var(--st-healthy)", icon: "🌳", label: "Sağlıklı" },
  "Zayıf":          { cssKey: "weak",    color: "var(--st-weak)",    icon: "🌿", label: "Zayıf" },
  "Hastalıklı":     { cssKey: "sick",    color: "var(--st-sick)",    icon: "🐛", label: "Hastalıklı" },
  "Kuruma Başladı": { cssKey: "drying",  color: "var(--st-drying)",  icon: "🍂", label: "Kuruma Başladı" },
  "Kurudu":         { cssKey: "dry",     color: "var(--st-dry)",     icon: "🪵", label: "Kurudu" },
  "Söküldü":        { cssKey: "removed", color: "var(--st-removed)", icon: "⛔", label: "Söküldü" },
  "Kayıtsız":       { cssKey: "none",    color: "var(--st-none)",    icon: "⬜", label: "Kayıtsız" }
};

/** Bilinmeyen bir durum gelirse bile çökmeyecek güvenli okuma. */
export function statusMeta(status) {
  return STATUS_META[status] || STATUS_META[STATUS_NONE];
}

/** Cinsiyetin görsel karşılığı */
export const GENDER_META = {
  "Dişi":         { cssKey: "female",  color: "var(--female)", icon: "♀" },
  "Erkek":        { cssKey: "male",    color: "var(--male)",   icon: "♂" },
  "Belirlenmedi": { cssKey: "unknown", color: "var(--text-dim)", icon: "?" }
};

/* ==================================================================
 * 2) BAHÇE YERLEŞİMİ
 *
 *  rowCounts[i] → (i+1). sırada kaç ağaç var
 *  rowStarts[i] → (i+1). sıra kaçıncı sütundan başlıyor
 *
 *  Yani bir sıradaki ağaçlar şu sütunları kaplar:
 *      rowStarts[i]  ...  rowStarts[i] + rowCounts[i] - 1
 *
 *  Tüm bahçeler TEK bir veri modeliyle çizilir; harita kodunda
 *  "if B1 ... else ..." ayrımı yoktur.
 * ================================================================ */

/** Bir dizinin toplamı */
const topla = (arr) => arr.reduce((a, b) => a + b, 0);

/** Hepsi 1 olan, uzunluğu n olan başlangıç dizisi üretir */
const birlerle = (n) => Array.from({ length: n }, () => 1);

const B1_ROW_COUNTS = [
  23, 23, 22, 22, 21, 21, 20, 19, 19, 18, 18, 17, 17,
  17, 15, 14, 14, 14, 13, 13, 12, 11, 11, 10, 9
];

const B2_ROW_COUNTS = [
  16, 16, 16, 16, 10, 2, 16, 16, 16, 16, 16, 16, 16, 15, 15, 15
];

const B2_ROW_STARTS = [1, 1, 1, 1, 7, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];

/**
 * ESKİ B1/B2 YERLEŞİMİ — yalnızca eski yedek içe aktarımı için saklanır.
 *
 * Yeni kurulumda hiçbir bahçe yoktur. Bu tanımlar normal açılışta,
 * setGardens() içinde veya başka bir yerde OTOMATİK UYGULANMAZ.
 * Yalnızca gardens alanı olmayan eski bir yedekte B1/B2 kodu varsa
 * store.js tarafından geçici olarak uygulanır.
 */
export function legacyGardenDefs() {
  return [
    {
      id: "B1",
      name: "Bahçe 1",
      rows: 25,
      cols: 23,
      rowCounts: [...B1_ROW_COUNTS],
      rowStarts: birlerle(B1_ROW_COUNTS.length),
      dir: { top: "DOĞU", bottom: "BATI", left: "KUZEY", right: "GÜNEY" },
      roadAfterRow: 0
    },
    {
      id: "B2",
      name: "Bahçe 2",
      rows: 16,
      cols: 16,
      rowCounts: [...B2_ROW_COUNTS],
      rowStarts: [...B2_ROW_STARTS],
      dir: { top: "KUZEY", bottom: "GÜNEY", left: "BATI", right: "DOĞU" },
      roadAfterRow: 5
    }
  ];
}

/**
 * ŞU AN GEÇERLİ bahçeler. Diğer dosyalar bu nesneyi içe aktarır.
 * Yeni kurulumda BOŞ başlar; kullanıcı bahçe tanımladıkça setGardens()
 * ile doldurulur.
 *
 * DİKKAT: Nesnenin kendisi hiç değiştirilmez, yalnızca İÇERİĞİ
 * değişir (setGardens). Böylece onu daha önce içe aktarmış her ekran
 * yeni tanımı kendiliğinden görür.
 */
export const GARDENS = {};

/** Bahçe kimlikleri, ekranda gösterilecek sırayla (içeriği değişir) */
export const GARDEN_IDS = [];

/* ==================================================================
 * 2b) BAHÇE TANIMINI DEĞİŞTİRME
 *
 * Uygulama başka bir çiftçi tarafından da kullanılabilsin diye bahçe
 * ölçüleri "Bahçeler" ekranından tanımlanabilir. Tanım veritabanında
 * saklanır (store.js), açılışta ve her değişiklikte setGardens() ile
 * buraya yazılır.
 *
 * Saklanan biçim (bir dizi, ekrandaki sırayla):
 *   [{ id:"B1", name:"Bahçe 1", rows:25, cols:23,
 *      rowCounts:[23,23,...], rowStarts:[1,1,...],
 *      dir:{top:"DOĞU",bottom:"BATI",left:"KUZEY",right:"GÜNEY"},
 *      roadAfterRow:0,
 *      field:{ origin:{lat,lng}, corners:[{lat,lng}, ...] } }, ...]
 *
 * `field` İSTEĞE BAĞLIDIR: uydu haritası sihirbazıyla oluşturulan
 * bahçelerde bulunur; eski bahçelerde yoktur.
 * ================================================================ */

/** Yön seçenekleri (haritanın kenarlarında yazar) */
export const YONLER = [
  "KUZEY", "GÜNEY", "DOĞU", "BATI",
  "KUZEYDOĞU", "KUZEYBATI", "GÜNEYDOĞU", "GÜNEYBATI"
];

/** Tanımlanabilecek en fazla bahçe / sıra / sütun */
export const BAHCE_SINIRI = 20;
export const SIRA_SINIRI = 99;
export const SUTUN_SINIRI = 99;

/** Bahçe bilgisi seçenekleri (isteğe bağlı bilgi alanı) */
export const SULAMA_SECENEKLERI = ["Belirlenmedi", "Sulu", "Kuru"];
export const TOPRAK_SECENEKLERI = ["Belirlenmedi", "Killi", "Tınlı", "Kumlu", "Kayalı", "Diğer"];

/**
 * Bahçe bilgisini (`info`) temizler. İsteğe bağlıdır; eski kayıtlarda
 * yoktur. Boş / anlamsız değerler atılır, hepsi boşsa undefined döner.
 */
function temizGardenInfo(ham) {
  if (!ham || typeof ham !== "object" || Array.isArray(ham)) return undefined;
  const sulama = SULAMA_SECENEKLERI.includes(ham.sulama) ? ham.sulama : "Belirlenmedi";
  const toprak = TOPRAK_SECENEKLERI.includes(ham.toprak) ? ham.toprak : "Belirlenmedi";
  const cesit = typeof ham.cesit === "string" ? ham.cesit.trim().slice(0, 40) : "";
  const yilHam = Number(ham.yil);
  const yil = Number.isInteger(yilHam) && yilHam >= 1900 && yilHam <= 2100 ? yilHam : null;
  const not = typeof ham.not === "string" ? ham.not.trim().slice(0, 300) : "";
  if (
    sulama === "Belirlenmedi" && toprak === "Belirlenmedi" &&
    !cesit && yil === null && !not
  ) {
    return undefined;
  }
  return { sulama, toprak, cesit, yil, not };
}

const BAHCE_KIMLIK_KALIBI = /^B[1-9]\d{0,2}$/;

/**
 * Tek bir bahçe tanımını denetler ve temiz bir kopyasını üretir.
 * @param {object} ham
 * @returns {{tanim?:object, hata?:string}}
 */
export function validateGardenDef(ham) {
  if (!ham || typeof ham !== "object") return { hata: "Bahçe bilgisi okunamadı." };

  const id = String(ham.id ?? "").trim().toUpperCase();
  if (!BAHCE_KIMLIK_KALIBI.test(id)) return { hata: `Geçersiz bahçe kodu: "${id}".` };

  const name = String(ham.name ?? "").trim().slice(0, 40);
  if (!name) return { hata: `${id}: bahçe adı boş olamaz.` };

  const rows = Number(ham.rows);
  const cols = Number(ham.cols);
  if (!Number.isInteger(rows) || rows < 1 || rows > SIRA_SINIRI) {
    return { hata: `${name}: sıra sayısı 1 ile ${SIRA_SINIRI} arasında olmalı.` };
  }
  if (!Number.isInteger(cols) || cols < 1 || cols > SUTUN_SINIRI) {
    return { hata: `${name}: sıradaki en fazla ağaç sayısı 1 ile ${SUTUN_SINIRI} arasında olmalı.` };
  }

  const rowCounts = Array.isArray(ham.rowCounts) ? ham.rowCounts.map(Number) : [];
  const rowStarts = Array.isArray(ham.rowStarts) ? ham.rowStarts.map(Number) : [];
  if (rowCounts.length !== rows) {
    return { hata: `${name}: ${rows} sıra var ama ${rowCounts.length} sıranın ağaç sayısı yazılmış.` };
  }
  if (rowStarts.length !== rows) {
    return { hata: `${name}: sıra başlangıçları eksik.` };
  }

  for (let i = 0; i < rows; i++) {
    const adet = rowCounts[i];
    const bas = rowStarts[i];
    if (!Number.isInteger(adet) || adet < 0 || adet > cols) {
      return { hata: `${name}: ${i + 1}. sıradaki ağaç sayısı 0 ile ${cols} arasında olmalı.` };
    }
    if (!Number.isInteger(bas) || bas < 1 || bas > cols) {
      return { hata: `${name}: ${i + 1}. sıranın başladığı yer 1 ile ${cols} arasında olmalı.` };
    }
    if (adet > 0 && bas + adet - 1 > cols) {
      return {
        hata: `${name}: ${i + 1}. sıra ${bas}. yerden başlayıp ${adet} ağaç sürerse ` +
              `${bas + adet - 1}. yere kadar uzanır; bahçe ${cols} genişliğinde.`
      };
    }
  }

  const d = ham.dir || {};
  const dir = {
    top: YONLER.includes(d.top) ? d.top : "KUZEY",
    bottom: YONLER.includes(d.bottom) ? d.bottom : "GÜNEY",
    left: YONLER.includes(d.left) ? d.left : "BATI",
    right: YONLER.includes(d.right) ? d.right : "DOĞU"
  };

  let roadAfterRow = Number(ham.roadAfterRow || 0);
  if (!Number.isInteger(roadAfterRow) || roadAfterRow < 0 || roadAfterRow >= rows) roadAfterRow = 0;

  const total = topla(rowCounts);
  if (total < 1) return { hata: `${name}: bahçede en az bir ağaç olmalı.` };

  // İsteğe bağlı uydu haritası sınırı (`field`): varsa doğrulanır ve
  // temiz kopyası tanıma eklenir; yoksa tanımda `field` alanı bulunmaz.
  let field;
  if (ham.field !== undefined && ham.field !== null) {
    const sonuc = validateField(ham.field);
    if (sonuc.hata) return { hata: sonuc.hata };
    field = sonuc.field;
  }

  // İsteğe bağlı dikim ölçüleri (`spacing`): haritasız eklenen bahçede
  // sorulan ağaç aralığı, sıra aralığı ve kenar boşluğudur. Bahçe
  // uyduya geçirilirken bu değerler hazır gelir. Eski kayıtlarda yoktur.
  let spacing;
  if (ham.spacing !== undefined && ham.spacing !== null) {
    if (typeof ham.spacing !== "object" || Array.isArray(ham.spacing)) {
      return { hata: `${name}: dikim ölçüleri geçersiz.` };
    }
    const agac = Number(ham.spacing.tree);
    const sira = Number(ham.spacing.row);
    const kenar = Number(ham.spacing.margin);
    if (!Number.isFinite(agac) || agac < 0.5 || agac > 50) {
      return { hata: `${name}: ağaç aralığı 0,5 ile 50 metre arasında olmalı.` };
    }
    if (!Number.isFinite(sira) || sira < 0.5 || sira > 50) {
      return { hata: `${name}: sıra aralığı 0,5 ile 50 metre arasında olmalı.` };
    }
    if (!Number.isFinite(kenar) || kenar < 0.5 || kenar > 50) {
      return { hata: `${name}: kenar boşluğu 0,5 ile 50 metre arasında olmalı.` };
    }
    spacing = {
      tree: Math.round(agac * 100) / 100,
      row: Math.round(sira * 100) / 100,
      margin: Math.round(kenar * 100) / 100
    };
  }

  // Eski kayıtlardaki `parcel` alanı yok sayılır; bahçe tanımı artık
  // parsel taşımaz. Hata verilmez, diğer alanlar korunur.
  const tanim = { id, name, rows, cols, total, rowCounts, rowStarts, dir, roadAfterRow };
  if (field) tanim.field = field;
  if (spacing) tanim.spacing = spacing;

  // İsteğe bağlı bahçe bilgisi (sulama, toprak, çeşit, dikim yılı, not).
  const info = temizGardenInfo(ham.info);
  if (info) tanim.info = info;
  return { tanim };
}

/**
 * Bahçe listesini denetler (kimlikler tekrar etmemeli).
 * @param {object[]} liste
 * @returns {{liste?:object[], hata?:string}}
 */
export function validateGardenList(liste) {
  if (!Array.isArray(liste)) return { hata: "Bahçe listesi okunamadı." };
  if (liste.length > BAHCE_SINIRI) return { hata: `En fazla ${BAHCE_SINIRI} bahçe tanımlanabilir.` };
  if (!liste.length) return { liste: [] };

  const temiz = [];
  const gorulen = new Set();
  for (const ham of liste) {
    const { tanim, hata } = validateGardenDef(ham);
    if (hata) return { hata };
    if (gorulen.has(tanim.id)) return { hata: `${tanim.id} kodu iki kez kullanılmış.` };
    gorulen.add(tanim.id);
    temiz.push(tanim);
  }
  return { liste: temiz };
}

/**
 * Şu anki bahçelerin saklanabilir kopyası (düzenleme ekranı için).
 * @returns {object[]}
 */
export function gardenDefs() {
  return GARDEN_IDS.map((id) => {
    const g = GARDENS[id];
    const tanim = {
      id: g.id, name: g.name, rows: g.rows, cols: g.cols,
      rowCounts: [...g.rowCounts], rowStarts: [...g.rowStarts],
      dir: { ...g.dir }, roadAfterRow: g.roadAfterRow || 0
    };
    if (g.field) {
      const f = {
        origin: { ...g.field.origin },
        corners: g.field.corners.map((c) => ({ ...c }))
      };
      if (Array.isArray(g.field.roads) && g.field.roads.length) {
        f.roads = g.field.roads.map((y) => ({
          corners: (y.corners || []).map((c) => ({ ...c }))
        }));
      }
      tanim.field = f;
    }
    if (g.spacing) tanim.spacing = { ...g.spacing };
    if (g.info) tanim.info = { ...g.info };
    return tanim;
  });
}

/** Sıradaki boş bahçe kodu ("B1" gibi) */
export function nextGardenId(liste = gardenDefs()) {
  const kullanilan = new Set(liste.map((g) => g.id));
  for (let n = 1; n <= 999; n++) {
    if (!kullanilan.has("B" + n)) return "B" + n;
  }
  return null;
}

/**
 * Geçerli bahçeleri değiştirir.
 *
 * liste null veya boş ise hiç bahçe olmayan duruma geçilir (yeni kurulum
 * ya da son bahçenin silinmesi). Geçersiz bir liste gelirse hiçbir şey
 * değişmez ve konsola uyarı basılır — bozuk bir kayıt haritayı yok etmesin.
 *
 * @param {object[]|null} liste
 * @returns {boolean} bahçeler gerçekten değiştiyse true
 */
export function setGardens(liste) {
  let yeni;
  if (liste === null || liste === undefined) {
    yeni = [];
  } else if (Array.isArray(liste) && !liste.length) {
    yeni = [];
  } else {
    const sonuc = validateGardenList(liste);
    if (sonuc.hata) {
      console.warn("[layout] Kayıtlı bahçe tanımı geçersiz, yok sayıldı:", sonuc.hata);
      return false;
    }
    yeni = sonuc.liste;
  }

  const imza = (g) => {
    const o = {
      id: g.id, name: g.name, rows: g.rows, cols: g.cols,
      rowCounts: g.rowCounts, rowStarts: g.rowStarts,
      dir: g.dir, roadAfterRow: g.roadAfterRow || 0
    };
    if (g.field) {
      const f = {
        origin: g.field.origin,
        corners: g.field.corners.map((c) => ({ ...c }))
      };
      if (Array.isArray(g.field.roads) && g.field.roads.length) {
        f.roads = g.field.roads.map((y) => ({
          corners: (y.corners || []).map((c) => ({ ...c }))
        }));
      }
      o.field = f;
    }
    if (g.spacing) o.spacing = { ...g.spacing };
    if (g.info) o.info = { ...g.info };
    return o;
  };
  const eskiImza = JSON.stringify(gardenDefs());
  const yeniImza = JSON.stringify(yeni.map(imza));
  if (eskiImza === yeniImza) return false;

  for (const k of Object.keys(GARDENS)) delete GARDENS[k];
  GARDEN_IDS.length = 0;
  for (const g of yeni) {
    GARDENS[g.id] = { ...g, total: topla(g.rowCounts) };
    GARDEN_IDS.push(g.id);
  }

  // Elle eklenen ve silinen ağaçlar yeni ölçülere göre yeniden
  // değerlendirilir; kod önbelleği de bu sırada tamamen temizlenir.
  setManualCodes(sonManuelHam, { zorla: true });
  setRemovedCodes(sonSilinenHam, { zorla: true });
  kodOnbellek.clear();
  return true;
}

/**
 * Taslak bir bahçe tanımındaki ağaç kodlarını üretir (temel yerleşim).
 * Düzenleme ekranı, "bu değişiklikle hangi kayıtlar dışarıda kalır?"
 * sorusunu yanıtlamak için kullanır.
 * @param {object} tanim
 * @returns {Set<string>}
 */
export function codesOfDef(tanim) {
  const kume = new Set();
  if (!tanim) return kume;
  for (let r = 1; r <= tanim.rows; r++) {
    const bas = tanim.rowStarts[r - 1];
    const adet = tanim.rowCounts[r - 1] || 0;
    for (let i = 0; i < adet; i++) kume.add(makeCode(tanim.id, r, bas + i));
  }
  return kume;
}

/* ==================================================================
 * 3) AĞAÇ KODU İŞLEMLERİ   ("B1-S01-A01")
 * ================================================================ */

const KOD_KALIBI = /^(B\d+)-S(\d{1,3})-A(\d{1,3})$/;

/* ------------------------------------------------------------------
 * 3a) ELLE EKLENEN AĞAÇ KATMANI
 *
 * Buradaki küme, veritabanındaki manual:true ağaçların kodlarıdır ve
 * TEK YERDEN beslenir: store.js her ağaç anlık görüntüsünde
 * setManualCodes() çağırır. Görünümler kendi başlarına çağırmaz;
 * yoksa hangi ekranın önce açıldığına göre farklı sayılar görünürdü.
 * ---------------------------------------------------------------- */

/** Sıra/sütun numarası için mutlak üst sınır (TREE_FIELDS ile aynı) */
const MUTLAK_SINIR = 999;

/** Ekleme modunda ızgaranın kenardan büyüme payı (satır ve sütun) */
export const EKLEME_PAYI = 2;

/** Tüm elle eklenmiş kodlar (normalleştirilmiş: "B1-S02-A04") */
let manuelKodlar = new Set();

/** setManualCodes'a en son verilen ham kod listesi */
let sonManuelHam = [];

/** bahçe → Set(kod) */
let manuelBahce = new Map();

/** bahçe → Map(satır → Set(sütun)) */
let manuelSatir = new Map();

/** bahçe → { rows, cols }  elle eklenen ağaçların ulaştığı en uzak nokta */
let manuelSinir = new Map();

/**
 * Kodun yalnızca BİÇİMİNİ çözer; bahçe sınırlarına bakmaz.
 * Elle eklenen bir ağaç sınırın dışına düşmüş olabilir — sınırlar zaten
 * bu kodlardan türetildiği için önce biçimi çözmek zorundayız.
 * @param {string} code
 * @returns {{gardenId:string,row:number,col:number}|null}
 */
function bicimiCoz(code) {
  if (typeof code !== "string") return null;
  const m = code.trim().match(KOD_KALIBI);
  if (!m) return null;

  const gardenId = m[1];
  const row = Number(m[2]);
  const col = Number(m[3]);

  if (!GARDENS[gardenId]) return null;
  if (!Number.isInteger(row) || row < 1 || row > MUTLAK_SINIR) return null;
  if (!Number.isInteger(col) || col < 1 || col > MUTLAK_SINIR) return null;

  return { gardenId, row, col };
}

/** TEMEL yerleşimde bu hücrede ağaç var mı? (elle eklenenler hariç) */
function temelAgacVar(gardenId, row, col) {
  const g = GARDENS[gardenId];
  if (!g) return false;
  if (!Number.isInteger(row) || row < 1 || row > g.rows) return false;
  if (!Number.isInteger(col) || col < 1 || col > g.cols) return false;

  const bas = g.rowStarts[row - 1];
  const adet = g.rowCounts[row - 1];
  if (!adet) return false;

  return col >= bas && col <= bas + adet - 1;
}

/** TEMEL yerleşimdeki ağaç ve silinmemiş mi? */
function sabitAgacVar(gardenId, row, col) {
  if (!temelAgacVar(gardenId, row, col)) return false;
  return !silinenKodlar.has(makeCode(gardenId, row, col));
}

/** İki kümenin içeriği aynı mı? (gereksiz önbellek temizliğini önler) */
function kumelerAyniMi(a, b) {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

/**
 * Elle eklenmiş ağaçların kod listesini bildirir.
 *
 * Bu fonksiyon çağrılmadığı sürece dosya yalnızca temel yerleşimi kullanır.
 *
 * Kod listesi değiştiyse kod önbelleği TAMAMEN temizlenir; aksi halde
 * harita yeni ağacı çizer ama raporlar görmez.
 *
 * @param {Iterable<string>} kodlar
 * @returns {boolean} liste gerçekten değiştiyse true
 */
export function setManualCodes(kodlar, ayar = {}) {
  const yeni = new Set();
  // Ham liste saklanır: bahçe ölçüleri değişince (setGardens) aynı liste
  // yeni ölçülere göre baştan değerlendirilir.
  sonManuelHam = kodlar && typeof kodlar[Symbol.iterator] === "function"
    ? Array.from(kodlar)
    : [];

  if (kodlar && typeof kodlar[Symbol.iterator] === "function") {
    for (const ham of kodlar) {
      const p = bicimiCoz(ham);
      if (!p) continue;
      // TEMEL yerleşimdeki bir hücre "elle eklenmiş" sayılmaz: böyle bir
      // kayıt silinebilir hâle gelirdi. (Arka uç da bu kuralı uygular.)
      if (temelAgacVar(p.gardenId, p.row, p.col)) continue;
      yeni.add(makeCode(p.gardenId, p.row, p.col));
    }
  }

  if (!ayar.zorla && kumelerAyniMi(yeni, manuelKodlar)) return false;

  manuelKodlar = yeni;
  manuelBahce = new Map();
  manuelSatir = new Map();
  manuelSinir = new Map();

  for (const kod of manuelKodlar) {
    const p = bicimiCoz(kod);
    if (!p) continue;

    if (!manuelBahce.has(p.gardenId)) manuelBahce.set(p.gardenId, new Set());
    manuelBahce.get(p.gardenId).add(kod);

    if (!manuelSatir.has(p.gardenId)) manuelSatir.set(p.gardenId, new Map());
    const satirlar = manuelSatir.get(p.gardenId);
    if (!satirlar.has(p.row)) satirlar.set(p.row, new Set());
    satirlar.get(p.row).add(p.col);

    const s = manuelSinir.get(p.gardenId) || { rows: 0, cols: 0 };
    if (p.row > s.rows) s.rows = p.row;
    if (p.col > s.cols) s.cols = p.col;
    manuelSinir.set(p.gardenId, s);
  }

  // ÖNBELLEK ZEHİRLENMESİNİ ÖNLE: hem bahçe anahtarları hem "__hepsi__"
  kodOnbellek.clear();
  return true;
}

/* ------------------------------------------------------------------
 * 3a-2) SİLİNEN AĞAÇ KATMANI
 *
 * Sabit yerleşimdeki bir ağaç silindiğinde ağaç belgesi `removed:true`
 * mezar taşına dönüşür. store.js her ağaç anlık görüntüsünde bu
 * kodları setRemovedCodes() ile buraya bildirir; ağaç haritadan, ızgara
 * ve raporlardan çıkar, toplamlara sayılmaz. Kod listesi temizlenince
 * (ör. yedekten geri yükleme) ağaç yeniden görünür.
 * ---------------------------------------------------------------- */

/** Silinmiş ağaç kodları (normalleştirilmiş: "B1-S02-A04") */
let silinenKodlar = new Set();

/** setRemovedCodes'a en son verilen ham kod listesi */
let sonSilinenHam = [];

/** Ham listeden, geçerli temel yerleşim hücrelerine düşen silinmiş kodlar */
function silinenKumeHesapla() {
  const yeni = new Set();
  for (const ham of sonSilinenHam) {
    const p = bicimiCoz(ham);
    if (!p) continue;
    if (!temelAgacVar(p.gardenId, p.row, p.col)) continue;
    yeni.add(makeCode(p.gardenId, p.row, p.col));
  }
  return yeni;
}

/**
 * Silinmiş ağaçların kod listesini bildirir.
 * Kod önbelleği ve türetilmiş listeler temizlenir.
 * @param {Iterable<string>} kodlar
 * @returns {boolean} liste gerçekten değiştiyse true
 */
export function setRemovedCodes(kodlar, ayar = {}) {
  sonSilinenHam = kodlar && typeof kodlar[Symbol.iterator] === "function"
    ? Array.from(kodlar)
    : [];
  const yeni = silinenKumeHesapla();
  if (!ayar.zorla && kumelerAyniMi(yeni, silinenKodlar)) return false;
  silinenKodlar = yeni;
  kodOnbellek.clear();
  return true;
}

/** Bu kod elle mi eklendi? */
export function isManual(code) {
  const p = bicimiCoz(code);
  if (!p) return false;
  return manuelKodlar.has(makeCode(p.gardenId, p.row, p.col));
}

/** Bu kod TEMEL yerleşimin ağacı mı? (silinmişler hariç) */
export function isStatic(code) {
  const p = bicimiCoz(code);
  if (!p) return false;
  return sabitAgacVar(p.gardenId, p.row, p.col);
}

/**
 * Bahçenin GÖSTERİLECEK satır sayısı.
 *  - normal modda: temel satır sayısı ile en uzak gerçek ağacın büyüğü
 *  - ekleme modunda: bunun +2 fazlası (yeni sıralar işaretlenebilsin)
 * @param {string} gardenId
 * @param {{ekleme?:boolean}} [ayar]
 * @returns {number}
 */
export function maxRows(gardenId, ayar = {}) {
  const g = GARDENS[gardenId];
  if (!g) return 0;
  const n = Math.max(g.rows, manuelSinir.get(gardenId)?.rows || 0);
  return ayar.ekleme ? Math.min(MUTLAK_SINIR, n + EKLEME_PAYI) : n;
}

/**
 * Bahçenin GÖSTERİLECEK sütun sayısı (bkz. maxRows).
 * @param {string} gardenId
 * @param {{ekleme?:boolean}} [ayar]
 * @returns {number}
 */
export function maxCols(gardenId, ayar = {}) {
  const g = GARDENS[gardenId];
  if (!g) return 0;
  const n = Math.max(g.cols, manuelSinir.get(gardenId)?.cols || 0);
  return ayar.ekleme ? Math.min(MUTLAK_SINIR, n + EKLEME_PAYI) : n;
}

/**
 * Bahçedeki CANLI toplam ağaç sayısı (temel yerleşim + elle eklenenler).
 *
 * Ana sayfa kartları, bahçe listesi, harita özeti ve raporlardaki
 * yüzde hesapları GARDENS[id].total yerine bunu kullanmalıdır; yoksa
 * "harita 414 çiziyor ama ana sayfa 413 diyor" çelişkisi çıkar.
 * @param {string} gardenId
 * @returns {number}
 */
export function gardenTotal(gardenId) {
  if (!GARDENS[gardenId]) return 0;
  // Silinmiş ağaçlar allCodes'ta yer almaz; toplam da onunla tutarlıdır.
  return allCodes(gardenId).length;
}

/** Tüm bahçelerdeki CANLI toplam ağaç sayısı */
export function totalTrees() {
  return GARDEN_IDS.reduce((t, id) => t + gardenTotal(id), 0);
}

/**
 * Bahçe + sıra + sütundan ağaç kodu üretir.
 * @param {string} gardenId  "B1" | "B2"
 * @param {number} row       1'den başlar
 * @param {number} col       1'den başlar
 * @returns {string} "B1-S01-A01"
 */
export function makeCode(gardenId, row, col) {
  const r = String(Number(row)).padStart(2, "0");
  const c = String(Number(col)).padStart(2, "0");
  return `${gardenId}-S${r}-A${c}`;
}

/**
 * Ağaç kodunu parçalarına ayırır. Geçersizse null döner.
 * Sadece biçimi değil, bahçenin gerçekten var olduğunu ve
 * sıra/sütunun sınırlar içinde kaldığını da doğrular.
 *
 * SINIR ARTIK DİNAMİKTİR: temel yerleşim ile elle eklenen en uzak
 * ağacın büyüğü kadardır. 26. sıraya bir ağaç dikilmişse "B1-S26-A01"
 * artık geçerli bir koddur (yoksa o ağaç her ekrandan kaybolurdu).
 *
 * @param {string} code
 * @param {{ekleme?:boolean}} [ayar] ekleme modunda +2 satır/sütunluk
 *   büyüme alanı da geçerli sayılır (yeni ağaç oraya dikilebilsin).
 * @returns {{gardenId:string,row:number,col:number}|null}
 */
export function parseCode(code, ayar = {}) {
  const p = bicimiCoz(code);
  if (!p) return null;
  if (p.row > maxRows(p.gardenId, ayar)) return null;
  if (p.col > maxCols(p.gardenId, ayar)) return null;
  return p;
}

/**
 * Kodun YALNIZCA biçimini ve bahçe varlığını doğrular; sıra/sütun
 * sınırlarına bakmaz. Yedek doğrulamada temel ızgaranın dışına elle
 * eklenmiş (`manual:true`) ağaçların kodu kabul edilsin diye kullanılır.
 * @param {string} code
 * @returns {{gardenId:string,row:number,col:number}|null}
 */
export function parseCodeFormat(code) {
  return bicimiCoz(code);
}

/**
 * Bu hücrede gerçekten ağaç var mı?
 * Harita boşlukları (arazi şekli, yol) burada belirlenir.
 * TEMEL yerleşim VEYA elle eklenmiş ağaç → true.
 * @param {string} gardenId
 * @param {number} row
 * @param {number} col
 * @returns {boolean}
 */
export function hasTree(gardenId, row, col) {
  if (sabitAgacVar(gardenId, row, col)) return true;

  if (!GARDENS[gardenId]) return false;
  if (!Number.isInteger(row) || row < 1 || row > MUTLAK_SINIR) return false;
  if (!Number.isInteger(col) || col < 1 || col > MUTLAK_SINIR) return false;

  return manuelSatir.get(gardenId)?.get(row)?.has(col) === true;
}

/**
 * Bir sıradaki GERÇEK ağaçların sütun numaraları (artan sırada).
 * Temel yerleşim + o sıraya elle eklenenler.
 * @param {string} gardenId
 * @param {number} row
 * @returns {number[]}
 */
export function rowColumns(gardenId, row) {
  const g = GARDENS[gardenId];
  if (!g || !Number.isInteger(row) || row < 1) return [];

  const sutunlar = new Set();

  if (row <= g.rows) {
    const bas = g.rowStarts[row - 1];
    const adet = g.rowCounts[row - 1] || 0;
    for (let i = 0; i < adet; i++) {
      const c = bas + i;
      if (c > g.cols) continue;
      if (silinenKodlar.has(makeCode(gardenId, row, c))) continue;
      sutunlar.add(c);
    }
  }

  const elle = manuelSatir.get(gardenId)?.get(row);
  if (elle) for (const c of elle) sutunlar.add(c);

  return Array.from(sutunlar).sort((a, b) => a - b);
}

/** Bir sıradaki gerçek ağaçların kodları (soldan sağa) */
export function rowCodes(gardenId, row) {
  return rowColumns(gardenId, row).map((c) => makeCode(gardenId, row, c));
}

/**
 * Bir sıranın kapladığı sütun aralığı (elle eklenenler dahil).
 *
 * count = o sıradaki GERÇEK ağaç sayısıdır; start ile end arasındaki
 * her hücrede ağaç olmayabilir (elle eklenen ağaç sıranın dışına
 * düşmüş olabilir).
 * @param {string} gardenId
 * @param {number} row
 * @returns {{start:number,end:number,count:number}|null}
 */
export function rowRange(gardenId, row) {
  const g = GARDENS[gardenId];
  if (!g || !Number.isInteger(row) || row < 1 || row > maxRows(gardenId)) return null;

  const sutunlar = rowColumns(gardenId, row);
  if (!sutunlar.length) return { start: 1, end: 0, count: 0 };

  return {
    start: sutunlar[0],
    end: sutunlar[sutunlar.length - 1],
    count: sutunlar.length
  };
}

/**
 * Bir ağacın KENDİ SIRASINDA kaçıncı ağaç olduğunu verir.
 * Bahçe 2'nin 5. sırası 7. sütundan başlar; oradaki ilk ağaç
 * ızgarada 7. sütundadır ama sahada "1. ağaç"tır. Harita bu iki
 * numarayı da göstermeli ki kullanıcı yanlış ağaca kayıt girmesin.
 * @param {string} gardenId
 * @param {number} row
 * @param {number} col
 * @returns {number} sıra içi numara (1'den başlar), ağaç yoksa 0
 */
export function ordinalInRow(gardenId, row, col) {
  if (!hasTree(gardenId, row, col)) return 0;
  // Elle eklenen ağaç sıranın soluna düşebilir; bu yüzden sabit
  // rowStarts'tan çıkarma yapılmaz, gerçek listedeki yeri sayılır.
  return rowColumns(gardenId, row).indexOf(col) + 1;
}

/* --- Kod listeleri (ağır iş; bir kez hesaplanıp saklanır) ---------
 *
 * ÖNBELLEK KURALI: setManualCodes() bu Map'i TAMAMEN temizler.
 * (Hem bahçe anahtarları hem "__hepsi__" anahtarı.) Temizlenmezse
 * harita yeni ağacı çizer, raporlar görmez.
 * ---------------------------------------------------------------- */

const kodOnbellek = new Map();

/**
 * Bir bahçedeki GERÇEK ağaçların kod listesi (temel + elle eklenenler).
 * Sıralama: sıra artan, sıra içinde sütun artan.
 * Boş hücreler listede yer almaz.
 * @param {string} gardenId
 * @returns {string[]}
 */
export function allCodes(gardenId) {
  if (kodOnbellek.has(gardenId)) return kodOnbellek.get(gardenId);

  const g = GARDENS[gardenId];
  if (!g) return [];

  const liste = [];
  const sonSatir = maxRows(gardenId);
  for (let r = 1; r <= sonSatir; r++) {
    for (const c of rowColumns(gardenId, r)) liste.push(makeCode(gardenId, r, c));
  }

  Object.freeze(liste);
  kodOnbellek.set(gardenId, liste);
  return liste;
}

/**
 * Tüm bahçelerin sıralı kod listesi (önce B1, sonra B2).
 * @returns {string[]}
 */
export function allCodesGlobal() {
  if (kodOnbellek.has("__hepsi__")) return kodOnbellek.get("__hepsi__");
  const liste = GARDEN_IDS.flatMap((id) => allCodes(id));
  Object.freeze(liste);
  kodOnbellek.set("__hepsi__", liste);
  return liste;
}

/**
 * Yerleşim sırasına göre önceki/sonraki ağacın kodu.
 * Sadece kayıtlı ağaçlar arasında değil, haritadaki TÜM gerçek
 * ağaçlar arasında gezinir. Bahçe sınırında durur (B1'in son
 * ağacından B2'nin ilk ağacına atlamaz).
 * @param {string} code
 * @param {number} step  +1 sonraki, -1 önceki
 * @returns {string|null}
 */
export function neighborCode(code, step = 1) {
  const p = parseCode(code);
  if (!p) return null;

  const liste = allCodes(p.gardenId);
  // Kod "B1-S2-A4" gibi kısa yazılmış olabilir: listedeki biçime çevir
  const i = liste.indexOf(makeCode(p.gardenId, p.row, p.col));
  if (i === -1) return null;               // boş hücrenin komşusu olmaz

  const hedef = i + Number(step || 0);
  if (hedef < 0 || hedef >= liste.length) return null;
  return liste[hedef];
}

/**
 * Koddan bahçe kimliği. Geçersizse null.
 * @param {string} code
 * @returns {string|null}
 */
export function gardenIdOf(code) {
  const p = parseCode(code);
  return p ? p.gardenId : null;
}

/**
 * Koddan bahçe adı ("Bahçe 1"). Geçersizse "".
 * @param {string} code
 * @returns {string}
 */
export function gardenNameOf(code) {
  const id = gardenIdOf(code);
  return id ? GARDENS[id].name : "";
}

/** Kod geçerli VE o hücrede ağaç var mı? (elle eklenenler dahil) */
export function isRealTree(code) {
  const p = parseCode(code);
  return !!p && hasTree(p.gardenId, p.row, p.col);
}

/**
 * Bu hücreye ELLE yeni ağaç eklenebilir mi?
 * Ekleme modunun büyüme alanı (+2 satır/sütun) içinde ve BOŞ olmalı.
 * @param {string} code
 * @returns {boolean}
 */
export function isAddableCell(code) {
  const p = parseCode(code, { ekleme: true });
  if (!p) return false;
  // Silinmiş ağacın hücresi yeniden ağaç ekilebilir sayılmaz.
  if (silinenKodlar.has(makeCode(p.gardenId, p.row, p.col))) return false;
  return !hasTree(p.gardenId, p.row, p.col);
}

/* ==================================================================
 * 4) AĞAÇ BELGESİ ŞEMASI
 *
 * Harita tüm belgeleri aynı anda dinlediği için ağaç belgesi KÜÇÜK
 * kalmalıdır. Fotoğrafların data:URL içeriği ağaç belgesine ASLA
 * yazılmaz; ayrı "photos" alt koleksiyonunda durur.
 *
 * Boş bırakılan alanlar null olarak saklanır. Hiçbir zaman
 * "Sağlıklı", "Platinum", "7 × 6 m" gibi uydurma varsayılan
 * YAZILMAZ — böyle değerler yalnızca ekranda ipucu (placeholder)
 * olarak gösterilebilir.
 * ================================================================ */

/** Not alanının üst sınırı (hem ekran hem kayıt bu değeri kullanır) */
export const NOTE_MAX = 250;

/** Kısa metin alanlarının üst sınırı */
const METIN_MAX = 120;

/* ------------------------------------------------------------------
 * SAKLAMA SINIRLARI — veri arka ucu (local-backend.js) ve yedek
 * doğrulayıcı (backup.js) aynı sınırları uygular.
 * ---------------------------------------------------------------- */

/**
 * Tek bir fotoğrafın üst sınırı (bayt).
 * Cihaz depolaması sınırlıdır; alan adları, küçük resim ve diğer
 * bilgiler için pay bırakarak 900 KB'de kesiyoruz.
 */
export const MAX_PHOTO_BYTES = 900000;

/** Bir ağaca eklenebilecek en fazla fotoğraf sayısı */
export const MAX_PHOTOS_PER_TREE = 12;

/** Ağaç kartında gösterilecek geçmiş kaydı sayısı */
export const HISTORY_PAGE = 50;

/** Yerel modda ağaç başına saklanacak en fazla geçmiş kaydı */
export const HISTORY_KEEP = 200;

/**
 * Ağaç belgesindeki alanlar ve tipleri.
 *  type: 'str' | 'num' | 'int' | 'bool' | 'enum'
 *  list: enum ise izin verilen değerler
 *  min/max: sayısal sınırlar
 */
export const TREE_FIELDS = {
  code:       { type: "str",  max: 20,  sistem: true },
  garden:     { type: "str",  max: 8,   sistem: true },
  row:        { type: "int",  min: 1,   max: 999, sistem: true },
  col:        { type: "int",  min: 1,   max: 999, sistem: true },

  status:     { type: "enum", list: STATUSES },
  gender:     { type: "enum", list: GENDERS },
  grafted:    { type: "enum", list: GRAFTS },
  product:    { type: "enum", list: PRODUCTS },
  /* Seçilen hastalık / zararlı / besin eksikliği (diseases.js kimliği).
   * Boşsa kayıt yoktur. "Hastalık giderildi" bu alanı temizler. */
  disease:    { type: "enum", list: HASTALIK_IDLERI },

  plantYear:  { type: "int",  min: 1900, max: 2200 },
  rootstock:  { type: "str",  max: METIN_MAX },
  variety:    { type: "str",  max: METIN_MAX },
  spacing:    { type: "str",  max: METIN_MAX },

  height:     { type: "num",  min: 0, max: 100 },     // metre
  trunk:      { type: "num",  min: 0, max: 500 },     // santimetre
  crown:      { type: "num",  min: 0, max: 100 },     // metre
  gps:        { type: "str",  max: 80 },
  score:      { type: "int",  min: 0, max: 100 },

  notes:      { type: "str",  max: NOTE_MAX },
  harvestKg:  { type: "num",  min: 0, max: 10000 },

  photoCount: { type: "int",  min: 0, max: 9999, sistem: true },
  favorite:   { type: "bool" },

  updatedAt:  { type: "str",  max: 40, sistem: true },
  updatedBy:  { type: "str",  max: METIN_MAX, sistem: true },

  /* --- Haritaya ELLE eklenen ağaç (fidan dikimi) ---
   * Üçü de SİSTEM alanıdır: normal kayıt yolu (saveTree / setTreeField)
   * bunları yazamaz, yalnızca ağacı oluşturan yol yazar. Arka uç da
   * güncellemede bu üç alanı korur: sabit yerleşimdeki bir ağaca
   * sonradan manual:true yazılıp silinebilir hâle getirilemez. */
  manual:     { type: "bool", sistem: true },
  addedAt:    { type: "str",  max: 40,  sistem: true },
  addedBy:    { type: "str",  max: 128, sistem: true },

  /* --- Otomatik dizilim ağacı konumu (düzlem koordinatı, metre) ---
   * İkisi de SİSTEM alanıdır: yalnızca otomatik dizilimle ağaç
   * oluşturan yol (addManualTree konum parametresi) yazar. Normal kayıt
   * yolu (saveTree / setTreeField / bulkSetField) yazamaz. emptyTree bu
   * alanları üretmez. */
  posX:       { type: "num",  min: 0, max: 10000, sistem: true },
  posY:       { type: "num",  min: 0, max: 10000, sistem: true },

  /* --- Silinmiş ağaç (mezar taşı) ---
   * Sabit yerleşimdeki bir ağaç silinince belgesi tümden kaldırılmaz;
   * alanları boşaltılmış bu işaretle saklanır. Böylece ağaç haritadan,
   * ızgaradan, raporlardan ve toplamlardan kalıcı olarak çıkar.
   * Yalnızca deleteTree yazar; normal kayıt yolu değiştiremez. */
  removed:    { type: "bool", sistem: true }
};

/** Kullanıcının doğrudan düzenleyebildiği alanlar */
export const EDITABLE_TREE_FIELDS = Object.keys(TREE_FIELDS).filter(
  (k) => !TREE_FIELDS[k].sistem
);

/** Tek bir alanı şemaya göre temizler. Geçersizse null döner. */
function alaniTemizle(ad, deger, tanim) {
  // Boş sayılan her şey → null ("kayıt yok" demektir)
  if (deger === null || deger === undefined || deger === "") return null;

  switch (tanim.type) {
    case "bool":
      return !!deger;

    case "int":
    case "num": {
      // "3,8" gibi virgüllü girişleri de kabul et (Türkçe klavye)
      const ham = typeof deger === "string" ? deger.trim().replace(",", ".") : deger;
      let n = Number(ham);
      if (!Number.isFinite(n)) return null;
      if (tanim.type === "int") n = Math.round(n);
      if (tanim.min !== undefined && n < tanim.min) return null;
      if (tanim.max !== undefined && n > tanim.max) return null;
      return n;
    }

    case "enum": {
      const s = String(deger).trim();
      if (!tanim.list.includes(s)) {
        console.warn(`[layout] "${ad}" alanına tanımsız değer verildi: "${s}" — yok sayıldı.`);
        return null;
      }
      return s;
    }

    case "str":
    default: {
      const s = String(deger).trim();
      if (!s) return null;
      // Şemada max yazılmamışsa bile sınırsız metin kabul etmeyiz
      const max = Number.isFinite(tanim.max) ? tanim.max : METIN_MAX;
      return s.length > max ? s.slice(0, max) : s;
    }
  }
}

/**
 * Kaydedilmeden önce ağaç verisini şemaya uydurur.
 *  - Şemada olmayan alanları atar (çöp veri birikmesin)
 *  - Sayıları gerçekten sayıya çevirir
 *  - Liste dışı durum/cinsiyet değerlerini reddeder
 *  - Boş girişleri null yapar; UYDURMA VARSAYILAN ÜRETMEZ
 *
 * @param {object} patch
 * @param {{allowSystem?:boolean}} [ayar]
 * @returns {object} temizlenmiş nesne
 */
export function sanitizeTreePatch(patch, ayar = {}) {
  // Prototipsiz nesne: "__proto__" gibi anahtarlar sonuca sızmasın
  const sonuc = Object.create(null);
  if (!patch || typeof patch !== "object") return { ...sonuc };

  for (const [ad, deger] of Object.entries(patch)) {
    // DİKKAT: "TREE_FIELDS[ad]" araması kalıtım zincirini de tarar;
    // ad = "toString" | "constructor" | "valueOf" gibi bir değer
    // Object.prototype üzerinden truthy döner ve şema dışı, sınırsız
    // uzunlukta alanlar veritabanına sızardı. Yalnızca ŞEMANIN KENDİ
    // alanlarını kabul ediyoruz.
    if (!Object.prototype.hasOwnProperty.call(TREE_FIELDS, ad)) continue;

    const tanim = TREE_FIELDS[ad];
    if (!tanim) continue;                                   // bilinmeyen alan
    if (tanim.sistem && !ayar.allowSystem) continue;        // sistem alanı dışarıdan yazılamaz
    sonuc[ad] = alaniTemizle(ad, deger, tanim);
  }

  // Düz nesne olarak döndür (çağıranlar { ...temiz } yapabilsin)
  return { ...sonuc };
}

/**
 * Boş bir ağaç belgesi üretir (koddan türetilen alanlar dolu).
 * Durum/cinsiyet gibi gözlem alanları BİLEREK boş bırakılır.
 * @param {string} code
 * @returns {object|null}
 */
export function emptyTree(code) {
  const p = parseCode(code);
  if (!p) return null;
  return {
    code,
    garden: p.gardenId,
    row: p.row,
    col: p.col,
    status: null,
    gender: null,
    grafted: null,
    product: null,
    photoCount: 0,
    favorite: false
  };
}

/**
 * Bir ağacın gösterilecek durumu. Kaydı yoksa "Kayıtsız" döner.
 * Harita da ağaç kartı da BU fonksiyonu kullanmalıdır; aksi halde
 * iki ekran aynı ağaç için farklı şey söyler.
 * @param {object|null} tree
 * @returns {string}
 */
export function statusOf(tree) {
  const s = tree?.status;
  return s && STATUSES.includes(s) ? s : STATUS_NONE;
}

/** Ağacın gösterilecek cinsiyeti (kayıt yoksa "Belirlenmedi") */
export function genderOf(tree) {
  const g = tree?.gender;
  return g && GENDERS.includes(g) ? g : "Belirlenmedi";
}

/**
 * Ağaç için hiç gözlem girilmiş mi? (kapsama oranı raporu için)
 *
 * ŞEMADAN TÜRETİLİR: elle yazılmış bir alan listesi kullanılmaz, çünkü
 * şemaya yeni alan eklendiğinde burası unutulursa "50 ağaca Dikim Yılı
 * girdim ama harita hâlâ 'Kayıtlı ağaç: 0' diyor" durumu oluşur.
 *
 * Not: harvestKg = 0 ("bu ağaçtan hasat alınmadı") BİLİNÇLİ bir kayıttır;
 * bu yüzden falsy kontrolü değil, "boş mu?" kontrolü yapılır.
 */
export function isRecorded(tree) {
  if (!tree || typeof tree !== "object") return false;

  for (const k of EDITABLE_TREE_FIELDS) {
    const v = tree[k];
    if (v === null || v === undefined || v === "") continue;
    if (v === false) continue;                 // favori değil = kayıt değil
    return true;
  }

  return Number(tree.photoCount) > 0;
}

/** Durum için CSS sınıfı eki üretir. */
export function statusCssKey(status) {
  return statusMeta(status).cssKey || slug(status);
}

/* ==================================================================
 * 5) GEÇMİŞ KAYDI İŞLEM ETİKETLERİ
 *    Geçmiş tablosundaki "İşlem" sütunu bu değerleri gösterir.
 * ================================================================ */
export const HISTORY_ACTIONS = {
  ADD: "Ağaç eklendi",
  QUICK: "Hızlı durum",
  FIELD: "Alan güncellemesi",
  DETAIL: "Detay kaydı",
  HEALTH: "Hastalık kaydı",
  PHOTO: "Fotoğraf",
  BULK: "Toplu güncelleme",
  IMPORT: "İçe aktarma"
};

/** Alan adlarının Türkçe karşılığı (geçmiş ve raporlarda gösterim) */
export const FIELD_LABELS = {
  status: "Durum",
  gender: "Cinsiyet",
  grafted: "Aşı durumu",
  product: "Ürün durumu",
  disease: "Hastalık",
  plantYear: "Dikim yılı",
  rootstock: "Anaç",
  variety: "Aşı çeşidi",
  spacing: "Dikim mesafesi",
  height: "Boy (m)",
  trunk: "Gövde çapı (cm)",
  crown: "Taç genişliği (m)",
  gps: "GPS konumu",
  score: "Durum puanı",
  notes: "Not",
  harvestKg: "Hasat (kg)",
  favorite: "Favori",
  posX: "Harita konumu"
};

/** Bir alan adının okunaklı Türkçe adı */
export function fieldLabel(field) {
  return FIELD_LABELS[field] || field;
}

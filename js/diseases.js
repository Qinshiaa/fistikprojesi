/**
 * diseases.js — Antep fıstığı hastalıkları, zararlıları ve teşhis (SAF modül)
 * ------------------------------------------------------------------
 * Bu modül SAFTIR: DOM, IndexedDB, ağ veya başka modül importu YOKTUR.
 * Hem ağaç kartındaki Sağlık formu (hastalık / zararlı ve belirti seçimi)
 * hem de "Hastalık Teşhisi" sayfası buradaki tek listeden beslenir.
 *
 * İçerik:
 *   BELIRTI_GRUPLARI → belirti grupları (Yaprak, Dal / Gövde, ...)
 *   BELIRTILER       → sahadan gözlenebilen belirtiler (id, grup, ad)
 *   HASTALIKLAR      → hastalık / zararlı / besin eksikliği kayıtları
 *   teshisEt(ids)    → seçilen belirtilere uyan tanıları puanla sıralar
 *
 * Bilgi notu: Buradaki metinler saha gözlemi ve genel bitki koruma
 * bilgisidir; kesin teşhis için il/ilçe tarım müdürlüğü veya uzmana
 * danışılmalıdır. İlaç adı/dozu bilerek yazılmaz (ruhsat değişebilir).
 */

export const HASTALIK_GRUPLARI = ["Hastalık", "Zararlı", "Besin Eksikliği"];

/** Belirti gruplarının ekrandaki sırası */
export const BELIRTI_GRUPLARI = [
  "Yaprak",
  "Sürgün / Tomurcuk",
  "Dal / Gövde",
  "Meyve",
  "Kök / Toprak"
];

/** Gözlenebilen belirtiler (saha diliyle, kısa ve ayırt edici) */
export const BELIRTILER = [
  /* --- Yaprak --- */
  { id: "y-sari-nokta",    grup: "Yaprak", ad: "Yapraklarda sarı noktalar / beneklenme" },
  { id: "y-kahve-leke",    grup: "Yaprak", ad: "Yapraklarda kahverengi, köşeli lekeler" },
  { id: "y-siyah-nokta",   grup: "Yaprak", ad: "Lekelerin içinde iğne başı gibi siyah noktalar" },
  { id: "y-unlu-tabaka",   grup: "Yaprak", ad: "Yaprağın altında unumsu, beyaz-gri tabaka" },
  { id: "y-yapiskan",      grup: "Yaprak", ad: "Yapraklar yapış yapış (tatlımsı salgı)" },
  { id: "y-damar-arasi",   grup: "Yaprak", ad: "Genç yapraklarda damarlar yeşil, araları sarı" },
  { id: "y-solma",         grup: "Yaprak", ad: "Yapraklarda solgunluk, canlılık kaybı" },
  { id: "y-dokum",         grup: "Yaprak", ad: "Yapraklar zamansız dökülüyor" },
  { id: "y-kucuk",         grup: "Yaprak", ad: "Yapraklar küçülmüş, demet gibi görünüyor" },
  { id: "y-bronz",         grup: "Yaprak", ad: "Yapraklarda kiremit rengi / bronzlaşma" },
  { id: "y-kivrik",        grup: "Yaprak", ad: "Genç yapraklar kıvrık veya şekli bozuk" },
  { id: "y-isli",          grup: "Yaprak", ad: "Yaprak ve dallarda isli, siyah tabaka" },

  /* --- Sürgün / Tomurcuk --- */
  { id: "s-uc-kuruma",     grup: "Sürgün / Tomurcuk", ad: "Sürgün uçları kuruyor, yanmış gibi" },
  { id: "s-galeri",        grup: "Sürgün / Tomurcuk", ad: "Sürgünü kesince içi boş, larva izi var" },
  { id: "s-bogum-kisa",    grup: "Sürgün / Tomurcuk", ad: "Boğum araları kısalıyor, sürgün bodur" },
  { id: "s-tomurcuk-gec",  grup: "Sürgün / Tomurcuk", ad: "Tomurcuklar geç açıyor, sürgün zayıf" },
  { id: "s-uc-tomurcuk",   grup: "Sürgün / Tomurcuk", ad: "Uç tomurcuk gelişmiyor / kuruyor" },
  { id: "s-salkim-yanik",  grup: "Sürgün / Tomurcuk", ad: "Çiçek salkımı ve salkım uçları yanmış" },

  /* --- Dal / Gövde --- */
  { id: "d-kanser",        grup: "Dal / Gövde", ad: "Dallarda çökük, kanserli yaralar" },
  { id: "d-zamk",          grup: "Dal / Gövde", ad: "Dal veya gövdede zamk akıntısı" },
  { id: "d-aniden-solma",  grup: "Dal / Gövde", ad: "Tek bir dal / taç kolu aniden soluyor" },
  { id: "d-iletim-koyu",   grup: "Dal / Gövde", ad: "Kesilen dalda iletim demetleri koyulaşmış" },
  { id: "d-kabuk-curuk",   grup: "Dal / Gövde", ad: "Kök boğazında kabuk çürümüş, soyuluyor" },
  { id: "d-kabuk-alti",    grup: "Dal / Gövde", ad: "Dal ve sürgünde kabuk altında küme emgi / beyaz kabuklular" },
  { id: "d-surugun-bozuk", grup: "Dal / Gövde", ad: "Sürgünler kısalmış, şekli bozulmuş" },

  /* --- Meyve --- */
  { id: "m-gri-leke",      grup: "Meyve", ad: "Meyvede gri-kahverengi, kenarı kırmızımsı lekeler" },
  { id: "m-kucuk",         grup: "Meyve", ad: "Meyve küçük / içi boş kalıyor" },
  { id: "m-tutum-zayif",   grup: "Meyve", ad: "Çiçek dökümü çok, meyve tutumu zayıf" },
  { id: "m-kararma",       grup: "Meyve", ad: "Salkımda taneler kuruyup kararıyor" },

  /* --- Kök / Toprak --- */
  { id: "k-curume",        grup: "Kök / Toprak", ad: "Kök ve kök boğazı çürümüş, ağaç zayıflıyor" },
  { id: "k-su-birikimi",   grup: "Kök / Toprak", ad: "Ağaç çevresinde su birikiyor, toprak hep ıslak" },
  { id: "k-geriye-kuruma", grup: "Kök / Toprak", ad: "Ağaçta genel zayıflama ve geriye doğru kuruma" },
  { id: "k-alti-beyaz",    grup: "Kök / Toprak", ad: "Ağacın altı veya yaprakları beyazımsı toz gibi" }
];

/**
 * Hastalık / zararlı / besin eksikliği kayıtları.
 *  belirtiler → BELIRTILER içindeki id'ler
 *  bakim      → kısa, uygulanabilir öneriler (ilaç adı/dozu yok)
 */
export const HASTALIKLAR = [
  {
    id: "psillid",
    ad: "Antep fıstığı psillidi",
    grup: "Zararlı",
    etken: "Agonoscena pistaciae",
    ikon: "🐛",
    kisa: "Fıstığın en önemli zararlısıdır. Yaprak özsuyunu emen nimfler yapışkan salgı bırakır; yapraklar sararır, erken dökülür.",
    belirtiler: ["y-yapiskan", "y-sari-nokta", "y-dokum", "k-alti-beyaz", "y-isli", "m-kucuk"],
    bakim: [
      "Faydalı böcekleri (avcı böcek ve arıları) koruyun; gereksiz ilaçlamadan kaçının.",
      "Bulaşık genç ağaçları güçlü su ile yıkamak zararlı yoğunluğunu azaltır.",
      "İlaçlama kararını sayım ve zarar eşiğine göre verin; il/ilçe müdürlüğünün güncel önerisini alın."
    ]
  },
  {
    id: "karazenk",
    ad: "Karazenk (septorya yaprak lekesi)",
    grup: "Hastalık",
    etken: "Pseudocercospora pistacina (Septoria pistacina)",
    ikon: "🍂",
    kisa: "Yaprak ve meyvede lekeler yapan mantari bir hastalıktır. Erken yaprak dökümü sonraki yılın verimini düşürür.",
    belirtiler: ["y-kahve-leke", "y-siyah-nokta", "y-dokum", "m-gri-leke", "s-uc-kuruma"],
    bakim: [
      "Dökülen yaprakları sonbahar ve erken ilkbaharda toplayıp bahçeden uzaklaştırın.",
      "Budamayla taç içine hava girmesini sağlayın; aşırı azotlu gübreden kaçının.",
      "Koruyucu uygulamayı ilk enfeksiyondan önce planlayın; ürün seçimini güncel ruhsat ve il müdürlüğü önerisiyle yapın."
    ]
  },
  {
    id: "salkim-yanikligi",
    ad: "Salkım ve sürgün yanıklığı",
    grup: "Hastalık",
    etken: "Camarosporium pistaciae",
    ikon: "🔥",
    kisa: "Salkım ve genç sürgünlerde yanıklık yapan mantari hastalıktır; meyveler kuruyup kararabilir.",
    belirtiler: ["s-salkim-yanik", "s-uc-kuruma", "m-kararma", "m-kucuk"],
    bakim: [
      "Kuruyan salkım ve sürgünleri sağlıklı dokudan itibaren budayıp bahçeden çıkarın.",
      "Yağışlı dönemde taç havalanmasını artırın; sık dikimden kaçının.",
      "Kesin teşhis için etkeni laboratuvarda doğrulatın."
    ]
  },
  {
    id: "kulleme",
    ad: "Külleme",
    grup: "Hastalık",
    etken: "Phyllactinia guttata",
    ikon: "☁️",
    kisa: "Yaz sonuna doğru yaprağın alt yüzünde unumsu beyaz-gri lekeler yapan mantari hastalıktır.",
    belirtiler: ["y-unlu-tabaka", "y-dokum", "y-solma"],
    bakim: [
      "Taç havalanmasını artırın, bulaşık yaprak artıklarını temizleyin.",
      "Doğru tanıyı teyit edip yalnız ruhsatlı ürünleri kullanın."
    ]
  },
  {
    id: "verticillium",
    ad: "Verticillium solgunluğu",
    grup: "Hastalık",
    etken: "Verticillium dahliae",
    ikon: "🥀",
    kisa: "Toprak kaynaklı bir mantardır; iletim demetlerini tıkayarak bir dalı ya da tacın bir kolunu aniden soldurur.",
    belirtiler: ["d-aniden-solma", "y-damar-arasi", "y-solma", "y-dokum", "d-iletim-koyu", "k-geriye-kuruma"],
    bakim: [
      "Drenajı düzeltin, kök sağlığını koruyun; bulaşık toprağı başka yere taşımayın.",
      "Solmuş dalı sağlıklı dokuya kadar kesip bahçeden çıkarın.",
      "Kesin tanı için odun ve toprak analizi yaptırın; yeni dikimde dayanıklı anaç tercih edin."
    ]
  },
  {
    id: "kok-curuklugu",
    ad: "Kök ve kök boğazı çürüklüğü",
    grup: "Hastalık",
    etken: "Phytophthora spp.",
    ikon: "🪵",
    kisa: "Suyu seven toprakta kök ve kök boğazını çürüten mantari hastalıktır. Ağaç zayıflar, geriye doğru kurur.",
    belirtiler: ["k-curume", "d-kabuk-curuk", "k-su-birikimi", "y-solma", "k-geriye-kuruma", "y-kucuk"],
    bakim: [
      "Ağaç dibinde su birikmesini önleyin; kök boğazını sulama suyuyla sürekli ıslak bırakmayın.",
      "Sulama sıklığını toprağın kurumasına göre ayarlayın, drenaj kanalı açın.",
      "Ağır hastalıklı ağaçta kök bölgesinden örnek alıp uzmana analiz ettirin."
    ]
  },
  {
    id: "dal-kanseri",
    ad: "Dal kanseri ve geriye ölüm",
    grup: "Hastalık",
    etken: "Cytospora, Eutypa ve Botryosphaeria türleri",
    ikon: "🩹",
    kisa: "Dallarda kanserli yaralar, zamk akıntısı ve uçtan geriye doğru kuruma yapan mantari hastalıklar topluluğudur.",
    belirtiler: ["d-kanser", "d-zamk", "s-uc-kuruma", "k-geriye-kuruma", "y-solma"],
    bakim: [
      "Kuru havada, sağlıklı dokuya kadar budayın; budama aletlerini her ağaçta temizleyin.",
      "Budama artıklarını bahçeden çıkarın; ağacın su ve besin stresini azaltın.",
      "Kesin etkeni laboratuvarla ayırt ettirin."
    ]
  },
  {
    id: "dal-guvesi",
    ad: "Antep fıstığı dal güvesi",
    grup: "Zararlı",
    etken: "Kermania pistaciella",
    ikon: "🦋",
    kisa: "Larvası sürgün içinde galeri açar; sürgün zayıflar, yaprak ve meyve gözleri dökülür, meyve küçük kalır.",
    belirtiler: ["s-galeri", "s-uc-kuruma", "y-dokum", "m-kucuk", "d-surugun-bozuk"],
    bakim: [
      "Kış sonunda pupalı sürgünleri kesip bahçeden uzaklaştırın.",
      "Ergin uçuşunu feromon tuzakla izleyin; ilaçlama zamanını yerel teknik talimata göre belirleyin."
    ]
  },
  {
    id: "kabuklu-bit",
    ad: "Kabuklu bit ve koşniller",
    grup: "Zararlı",
    etken: "Sturaspis pistaciae, Eulecanium spp., Anapulvinaria pistaciae",
    ikon: "🐞",
    kisa: "Dal, sürgün ve yaprak altında emgi yapar; tatlımsı salgı bırakır, isli mantar oluşur, sürgünler bodurlaşır.",
    belirtiler: ["d-kabuk-alti", "d-surugun-bozuk", "y-yapiskan", "y-isli", "y-sari-nokta"],
    bakim: [
      "Az ve sınırlı bulaşmada bulaşık sürgünleri budayıp bahçeden çıkarın.",
      "Kışın dal sayımı yapın; doğal düşmanları koruyun.",
      "İlaç gerekiyorsa hareketli nimf dönemini ve ruhsat etiketini esas alın."
    ]
  },
  {
    id: "kirmizi-orumcek",
    ad: "Kırmızı örümcek",
    grup: "Zararlı",
    etken: "Tetranychus spp.",
    ikon: "🕷️",
    kisa: "Yaprak altında özsuyu emen küçük bir akardır. Yapraklar önce beneklenir, sonra bronzlaşıp dökülür.",
    belirtiler: ["y-sari-nokta", "y-bronz", "y-dokum", "y-solma"],
    bakim: [
      "Yaprak altını büyüteçle düzenli kontrol edin; sıcak ve kuru havada artar.",
      "Geniş etkili insektisitlerden kaçının, avcı akarları koruyun.",
      "Yalnız yoğunluk ve teşhis uygunsa ruhsatlı akarisit kullanın."
    ]
  },
  {
    id: "bor-eksikligi",
    ad: "Bor eksikliği",
    grup: "Besin Eksikliği",
    etken: "Toprakta alınabilir bor azlığı",
    ikon: "🌱",
    kisa: "Uç tomurcuk gelişmez, boğum araları kısalır, genç yapraklar şekilsizleşir; çiçek dökümü artar.",
    belirtiler: ["s-uc-tomurcuk", "s-bogum-kisa", "y-kivrik", "s-salkim-yanik", "m-tutum-zayif"],
    bakim: [
      "Bor aralığı dardır: fazlası da zararlıdır. Toprak ve yaprak analizi yaptırmadan bor uygulamayın.",
      "Analiz sonucuna göre uzman önerisiyle damla sulama veya yapraktan uygulama planlayın."
    ]
  },
  {
    id: "cinko-eksikligi",
    ad: "Çinko eksikliği",
    grup: "Besin Eksikliği",
    etken: "Toprakta alınabilir çinko azlığı",
    ikon: "🍃",
    kisa: "Tomurcuklar geç açar; uç yapraklar küçülüp demet görünümü alır, boğum araları kısalır.",
    belirtiler: ["y-kucuk", "s-tomurcuk-gec", "s-bogum-kisa", "m-kucuk", "y-sari-nokta"],
    bakim: [
      "Önce toprak ve yaprak analizi yaptırın; noksanlık doğrulanmadan uygulama yapmayın.",
      "Doğrulanırsa erken gelişme döneminde uygun çinko uygulaması için yerel öneriyi izleyin."
    ]
  },
  {
    id: "demir-eksikligi",
    ad: "Demir eksikliği",
    grup: "Besin Eksikliği",
    etken: "Kireçli toprakta alınabilir demir azlığı",
    ikon: "🌿",
    kisa: "Önce genç yapraklarda damarlar yeşil kalırken damar araları sararır; ilerlerse sürgün ucu sararır.",
    belirtiler: ["y-damar-arasi", "s-uc-kuruma", "y-sari-nokta", "y-kucuk"],
    bakim: [
      "Yaprak ve toprak analiziyle doğrulayın; toprağın pH ve kireç durumuna bakın.",
      "Demir uygulamasını toprak ve yaprak için uzman önerisine göre planlayın."
    ]
  }
];

/** Hastalık kayıtlarının hızlı arama tablosu */
const HASTALIK_TABLOSU = new Map(HASTALIKLAR.map((h) => [h.id, h]));
const BELIRTI_TABLOSU = new Map(BELIRTILER.map((b) => [b.id, b]));

/** Ağaç belgesine yazılabilecek hastalık kimlikleri */
export const HASTALIK_IDLERI = HASTALIKLAR.map((h) => h.id);

/** @param {string} id @returns {object|null} */
export function hastalikBul(id) {
  return HASTALIK_TABLOSU.get(id) || null;
}

/** @param {string} id @returns {string} */
export function hastalikAdi(id) {
  return HASTALIK_TABLOSU.get(id)?.ad || "";
}

/** @param {string} id @returns {string} */
export function belirtiAdi(id) {
  return BELIRTI_TABLOSU.get(id)?.ad || "";
}

/** Bir hastalığın belirtilerini (adlarıyla) döndürür */
export function hastalikBelirtileri(hastalik) {
  return (hastalik?.belirtiler || []).map((id) => ({
    id,
    ad: belirtiAdi(id),
    grup: BELIRTI_TABLOSU.get(id)?.grup || ""
  }));
}

/**
 * Seçilen belirtilere uyan hastalık / zararlıları puanlar.
 * Puan: eşleşen belirti sayısı ağırlıklıdır; eşitlikte hastalığın
 * belirti listesini ne kadar kapladığına (kapsama oranına) bakılır.
 *
 * @param {string[]} secilen Belirti id'leri
 * @returns {Array<{hastalik:object, eslesen:number, oran:number, puan:number,
 *   eslesenBelirtiler:string[], digerBelirtiler:string[]}>}
 */
export function teshisEt(secilen) {
  const kume = new Set(Array.isArray(secilen) ? secilen : []);
  if (!kume.size) return [];

  const sonuc = [];
  for (const h of HASTALIKLAR) {
    const eslesen = (h.belirtiler || []).filter((b) => kume.has(b));
    if (!eslesen.length) continue;
    const diger = (h.belirtiler || []).filter((b) => !kume.has(b));
    const oran = eslesen.length / Math.max(1, (h.belirtiler || []).length);
    // Ağırlık: her eşleşen belirti 10 puan; kapsama oranı en fazla 5 puan
    // (kapsama, kalan belirtilerin ne kadarının hastalıkla uyumlu olduğunu
    // gösterir; seçilen fazla belirti cezalandırmaz, sıralamayı belirler).
    const puan = eslesen.length * 10 + oran * 5;
    sonuc.push({
      hastalik: h,
      eslesen: eslesen.length,
      oran,
      puan,
      eslesenBelirtiler: eslesen,
      digerBelirtiler: diger
    });
  }
  sonuc.sort((a, b) =>
    b.puan - a.puan ||
    b.eslesen - a.eslesen ||
    a.hastalik.ad.localeCompare(b.hastalik.ad, "tr")
  );
  return sonuc;
}

/** Grup rozeti için kısa etiket ve simge */
export function grupMeta(grup) {
  switch (grup) {
    case "Hastalık": return { ikon: "🦠", css: "hastalik" };
    case "Zararlı": return { ikon: "🐛", css: "zararli" };
    case "Besin Eksikliği": return { ikon: "🍃", css: "besin" };
    default: return { ikon: "•", css: "diger" };
  }
}

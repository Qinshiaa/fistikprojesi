/**
 * views/treeCard.js — AĞAÇ KARTI
 * ==================================================================
 * Tek bir ağacın bütün bilgilerinin görüldüğü ve düzenlendiği ekran.
 * Rota: #/agac/B1-S01-A01
 *
 * ESKİ SÜRÜMÜN EN BÜYÜK HATASI VE BURADAKİ ÇÖZÜMÜ
 * --------------------------------------------------------------
 * Eskiden kullanıcı "Dikim Yılı", "Anaç", "Not" gibi alanları
 * doldurup bir durum düğmesine bastığında kart baştan çiziliyor ve
 * yazdıkları uyarısız siliniyordu. Burada bu KÖKTEN çözülmüştür:
 *
 *   1. Kart YALNIZCA BİR KEZ kurulur. Hiçbir kullanıcı işlemi
 *      "innerHTML = ..." ile kartı yeniden çizmez.
 *   2. Hızlı düğmeler sadece kendi grubunun seçili işaretini
 *      değiştirir; başka hiçbir alana dokunmaz.
 *   3. Metin alanları "kirli" (kaydedilmemiş) olarak izlenir.
 *      Veritabanından gelen canlı güncelleme, kirli olan ya da o
 *      an yazılmakta olan bir alanın üzerine ASLA yazmaz.
 *   4. Metin alanları 800 ms sonra kendiliğinden kaydedilir;
 *      durum göstergesi "Kaydediliyor… / Kaydedildi ✓" der.
 *      Alandan çıkınca (blur) beklemeden hemen kaydedilir.
 *   5. Karttan ayrılırken kaydedilmemiş bir şey kaldıysa önce
 *      kaydedilir, kullanıcı uyarılır; sayfa kapatılmak istenirse
 *      tarayıcının "ayrılmak istediğinize emin misiniz" uyarısı çıkar.
 *
 * DİĞER DÜZELTİLEN ESKİ HATALAR
 * --------------------------------------------------------------
 *  • "Söküldü" durumu artık karttan seçilebiliyor (eskiden yalnızca
 *    raporda vardı, atanamıyordu).
 *  • Önceki/Sonraki ağaç, kayıtlı ağaçlar arasında değil bahçenin
 *    GERÇEK yerleşimi üzerinden gezinir (layout.neighborCode).
 *    Bahçe sonunda diğer bahçeye atlamaz, düğme pasifleşir.
 *  • Kamera ve galeri için AYRI dosya girdileri vardır; "Galeriden
 *    Seç" artık kamerayı açmaz.
 *  • Bütün fotoğraflar galeride görünür, büyütülebilir ve silinebilir
 *    (eskiden sadece sonuncusu görünür, hiçbiri silinemezdi).
 *  • Hastalık kaydı ağacın durumunu habersiz değiştirmez; önce
 *    kullanıcıya sorar ve değişikliği geçmişe yazar.
 *  • Kayıtsız ağaçta hiçbir düğme seçili görünmez (eskiden boş
 *    ağaç "Sağlıklı" gibi görünüyordu).
 *  • Boş alanlara uydurma varsayılan yazılmaz; ipuçları yalnızca
 *    placeholder'dır.
 *  • Tüm kullanıcı metinleri util.esc()/textContent ile basılır (XSS yok).
 *
 * NOT (bilinçli sapma): Görevde not alanı için 500 karakter isteniyordu.
 * Ancak veri şeması layout.js içinde NOTE_MAX = 250 olarak tanımlı ve
 * store bu sınırın üstünü SESSİZCE kırpar. Kullanıcının yazdığı metni
 * sessizce kaybetmemek için ekran da şemanın sınırını (NOTE_MAX)
 * kullanır. Sınır büyütülecekse layout.js'teki NOTE_MAX değiştirilmeli;
 * bu ekran otomatik uyar.
 */

import {
  esc, attr, fmtDateTime, relTime, toast, confirmDialog,
  debounce, htmlToEl, qs, qsa, sayfayaBol, sayfalamaHtml
} from "../util.js";

/** Ağaç kartındaki listelerde bir sayfadaki kayıt sayısı */
const SAGLIK_SAYFA = 5;
const GECMIS_SAYFA = 10;

/**
 * Yeni fotoğrafların hedef boyutu (bayt). Eskiden 700 KB'tı: ücretsiz
 * planın 1 GB'lık alanı ~1.100 fotoğrafta doluyor, kart açmak da çok
 * veri harcıyordu. 1280 piksel genişlikte 250 KB tarlada ağacı
 * tanımaya yeter. (Daha önce eklenen fotoğraflar olduğu gibi kalır.)
 */
const FOTO_HEDEF_BAYT = 250000;

/**
 * Liste altına "1–10 / 37 kayıt" yazısı ve sayfa düğmeleri koyar.
 * Tek sayfa varsa hiçbir şey eklemez. Düğmeye basılınca sec(n) çağrılır.
 */
function sayfaAltligi(sb, toplam, birim, sec) {
  if (sb.toplamSayfa <= 1) return null;
  const alt = document.createElement("div");
  alt.className = "rp-liste-alt";
  alt.dataset.noprint = "";
  alt.innerHTML =
    `<p class="dim">${sb.bas}–${sb.bit} / ${toplam} ${esc(birim)}</p>` +
    sayfalamaHtml(sb.sayfa, sb.toplamSayfa);
  alt.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest("[data-sayfa]") : null;
    if (btn) sec(Number(btn.dataset.sayfa) || 1);
  });
  return alt;
}

import * as store from "../store.js";

import { compressImage, makeThumb, safeImageSrc, fmtBytes } from "../photos.js";

import {
  GARDENS, GARDEN_IDS, STATUSES, GENDERS, GRAFTS, PRODUCTS,
  HEALTH_TYPES, HEALTH_STATUSES,
  GENDER_META, statusMeta, statusOf,
  TREE_FIELDS, NOTE_MAX, MAX_PHOTOS_PER_TREE,
  HISTORY_ACTIONS, fieldLabel,
  parseCode, makeCode, neighborCode, isRealTree, ordinalInRow, rowRange,
  isManual
} from "../layout.js";

import { navigate } from "../app.js";
import {
  HASTALIKLAR, HASTALIK_GRUPLARI, BELIRTILER, BELIRTI_GRUPLARI,
  hastalikAdi, hastalikBul, belirtiAdi, grupMeta
} from "../diseases.js";

/* ==================================================================
 * 1) EKRAN TANIMLARI
 * ================================================================ */

/** Tek dokunuşla kaydeden düğme grupları */
const HIZLI_GRUPLAR = [
  {
    field: "gender",
    baslik: "Cinsiyet",
    liste: GENDERS,
    ikon: (v) => GENDER_META[v]?.icon || "•"
  },
  {
    field: "status",
    baslik: "Hızlı Durum",
    liste: STATUSES,                 // "Söküldü" dahil — eski sürümde eksikti
    ikon: (v) => statusMeta(v).icon,
    renkli: true
  },
  {
    field: "grafted",
    baslik: "Aşı Durumu",
    liste: GRAFTS,
    ikon: () => "🪄"
  },
  {
    field: "product",
    baslik: "Ürün Durumu (Hasat Potansiyeli)",
    liste: PRODUCTS,
    ikon: () => "🌰"
  }
];

/**
 * Otomatik kaydeden bilgi alanları.
 * ipucu = placeholder; ASLA hazır değer olarak yazılmaz.
 */
const BILGI_ALANLARI = [
  { field: "plantYear", label: "Dikim Yılı",         ipucu: "örn. 2015",      mod: "numeric" },
  { field: "rootstock", label: "Anaç",               ipucu: "örn. Platinum" },
  { field: "variety",   label: "Aşı Çeşidi",         ipucu: "örn. Siirt" },
  { field: "spacing",   label: "Dikim Mesafesi",     ipucu: "örn. 7 × 6 m" },
  { field: "height",    label: "Boy (m)",            ipucu: "örn. 3,5",       mod: "decimal" },
  { field: "trunk",     label: "Gövde Çapı (cm)",    ipucu: "örn. 24",        mod: "decimal" },
  { field: "crown",     label: "Taç Genişliği (m)",  ipucu: "örn. 4,2",       mod: "decimal" },
  { field: "score",     label: "Durum Puanı (0-100)", ipucu: "örn. 80",       mod: "numeric" },
  { field: "harvestKg", label: "Hasat (kg)",         ipucu: "örn. 12,5",      mod: "decimal" },
  { field: "gps",       label: "GPS Konumu",         ipucu: "örn. 37.061234, 37.378901", gps: true }
];

/** Metin/sayı alanlarının tamamı (not dahil) */
const TUM_ALANLAR = [...BILGI_ALANLARI.map((a) => a.field), "notes"];

/** Sağlık kaydına göre ağacın genel durumu ne olmalı? */
function saglikDurumKurali(tur, durum) {
  if (HASTALIK_GRUPLARI.includes(tur)) {
    return durum === "İyileşti" ? "Sağlıklı" : "Hastalıklı";
  }
  if (tur === "Kuruma") {
    if (durum === "Tamamen kurudu") return "Kurudu";
    if (durum === "Kuruma başladı" || durum === "İlerliyor") return "Kuruma Başladı";
    if (durum === "İyileşti") return "Sağlıklı";
  }
  return null;                                  // eşleşme yok → durum değişmez
}

/** Müdahale alanında hızlı seçim önerileri (yazmak zorunda kalmamak için) */
const MUDAHALE_ONERILERI = [
  "İlaçlama yapıldı",
  "Budama yapıldı",
  "Bulaşık kısım kesildi",
  "Sulama düzenlendi",
  "Drenaj açıldı",
  "Gübreleme yapıldı",
  "Toprak / yaprak analizi yapıldı",
  "Uzman çağrıldı",
  "Takip ediliyor"
];

/* ==================================================================
 * 2) KÜÇÜK YARDIMCILAR
 * ================================================================ */

/**
 * Rota parametresinden (veya adres çubuğundan) ağaç kodunu bulur.
 *
 * KANONİKLEŞTİRME ŞART: parseCode "B1-S1-A1" gibi dolgusuz yazımı da kabul
 * eder. Kanonikleştirilmezse store.getTree("B1-S1-A1") null döner (kayıtlar
 * "B1-S01-A01" anahtarındadır), kullanıcı boş sanıp yeniden doldurur ve
 * HAYALET bir ikinci ağaç belgesi yazılır: haritada/raporda hiç görünmez ama
 * sayaçları şişirir. Ayrıca neighborCode o kodu listede bulamadığı için
 * Önceki/Sonraki Ağaç düğmeleri sebepsizce pasifleşir.
 */
function kodBul(params) {
  let aday = "";
  if (typeof params === "string") aday = params;
  else if (params && typeof params === "object") {
    aday = params.code || params.kod || params.id || params.agac ||
           params[0] || params["1"] || "";
  }
  if (!aday) {
    const m = String(location.hash || "").match(/#\/agac\/([^/?#]+)/i);
    if (m) aday = decodeURIComponent(m[1]);
  }

  const ham = String(aday || "").trim().toUpperCase();
  const p = parseCode(ham);
  return p ? makeCode(p.gardenId, p.row, p.col) : ham;
}

/** Değerin ekranda görünecek hali ("—" boş demektir). */
function degerMetni(v) {
  if (v === null || v === undefined || v === "") return "—";
  if (v === true) return "Evet";
  if (v === false) return "Hayır";
  return String(v);
}

/** Ondalık sayıyı Türkçe yazımla gösterir: 3.5 → "3,5" */
function sayiGoster(field, v) {
  if (v === null || v === undefined || v === "") return "";
  if (TREE_FIELDS[field]?.type === "num") return String(v).replace(".", ",");
  return String(v);
}

/**
 * Türkçe yazılmış sayıdaki binlik/ondalık ayıraçlarını çözer.
 *
 * NEDEN: Türk kullanıcı hasadı "1.500" diye yazar. Nokta ondalık sanılırsa
 * Number("1.500") = 1.5 çıkar ve 1500 kg SESSİZCE 1,5 kg olarak kaydedilir.
 * Kural: SON ayıracın konumuna bakılır.
 *   "1.500"     → sağında tam 3 hane, virgül yok → binlik  → 1500
 *   "1.500,50"  → son ayıraç virgül              → ondalık → 1500.5
 *   "1500,5"    → ondalık virgül                 → 1500.5
 *   "1.5"       → sağında 3 hane yok             → ondalık → 1.5
 * (activity.js içindeki ayiraclariCoz ile aynı kural.)
 * @param {string} s
 * @returns {string}
 */
function ayiraclariCoz(s) {
  const sonV = s.lastIndexOf(",");
  const sonN = s.lastIndexOf(".");
  if (sonV === -1 && sonN === -1) return s;

  let ondalik = null;
  if (sonV > sonN) {
    ondalik = ",";
  } else if (sonN > -1) {
    const sagdaki = s.length - sonN - 1;
    ondalik = (sonV === -1 && sagdaki === 3) ? null : ".";
  }

  if (!ondalik) return s.replace(/[.,]/g, "");         // hepsi binlik ayıracı

  const digeri = ondalik === "," ? "." : ",";
  return s.split(digeri).join("").replace(ondalik, ".");
}

/**
 * Bir alanın girilen değerini şemaya göre doğrular.
 * Sessiz kırpma/temizleme YOKTUR: hatalıysa kullanıcıya söylenir.
 * @returns {{ok:boolean, value?:*, hata?:string}}
 */
function dogrula(field, ham) {
  const tanim = TREE_FIELDS[field];
  if (!tanim) return { ok: false, hata: "Bilinmeyen alan." };

  const s = String(ham ?? "").trim();
  if (!s) return { ok: true, value: null };            // boş = kayıt yok

  if (tanim.type === "int" || tanim.type === "num") {
    // Türkçe virgül + binlik noktası kabul ("1.500,5" → 1500.5)
    const n = Number(ayiraclariCoz(s.replace(/\s/g, "")));
    if (!Number.isFinite(n)) return { ok: false, hata: "Lütfen sadece sayı yazın." };
    if (tanim.min !== undefined && n < tanim.min) {
      return { ok: false, hata: `En küçük değer ${tanim.min} olabilir.` };
    }
    if (tanim.max !== undefined && n > tanim.max) {
      return { ok: false, hata: `En büyük değer ${tanim.max} olabilir.` };
    }
    return { ok: true, value: tanim.type === "int" ? Math.round(n) : n };
  }

  if (tanim.max && s.length > tanim.max) {
    return { ok: false, hata: `En fazla ${tanim.max} karakter yazabilirsiniz.` };
  }
  return { ok: true, value: s };
}

/** Basit eleman üreteci (metin daima textContent ile basılır → XSS yok) */
function yeni(etiket, sinif, metin) {
  const e = document.createElement(etiket);
  if (sinif) e.className = sinif;
  if (metin !== undefined && metin !== null) e.textContent = String(metin);
  return e;
}

/** Yükleniyor iskeleti */
function iskelet(satir = 3) {
  const d = yeni("div", "tc-iskelet");
  for (let i = 0; i < satir; i++) {
    const s = yeni("div", "skeleton skeleton-text");
    if (i === 0) s.classList.add("skeleton-title");
    d.appendChild(s);
  }
  return d;
}

/** Boş durum kutusu */
function bosDurum(ikon, baslik, aciklama) {
  const d = yeni("div", "empty-state");
  d.appendChild(yeni("span", "empty-icon", ikon));
  d.appendChild(yeni("h3", null, baslik));
  if (aciklama) d.appendChild(yeni("p", "muted", aciklama));
  return d;
}

/**
 * Yükleme hatası kutusu — "veri yok" ile "veri gelemedi" AYNI ŞEY DEĞİLDİR.
 * Kayıtları olan bir ağaçta "Geçmiş boş" yazmak kullanıcıya verisinin
 * silindiğini düşündürür.
 * @param {string} baslik
 * @param {string} aciklama
 * @param {() => void} tekrar  "Tekrar dene" düğmesinin işi
 */
function hataDurumu(baslik, aciklama, tekrar) {
  const d = yeni("div", "empty-state");
  d.setAttribute("role", "alert");
  d.appendChild(yeni("span", "empty-icon", "⚠️"));
  d.appendChild(yeni("h3", null, baslik));
  d.appendChild(yeni("p", "muted", aciklama));

  const btn = yeni("button", "btn btn-primary mt-3", "Tekrar dene");
  btn.type = "button";
  btn.addEventListener("click", tekrar);
  d.appendChild(btn);
  return d;
}

/* ==================================================================
 * 3) ANA GÖRÜNÜM
 * ================================================================ */

/**
 * @param {HTMLElement} container
 * @param {object|string} params  {code:"B1-S01-A01"} bekler
 * @returns {Function} cleanup — tüm abonelikleri ve dinleyicileri kapatır
 */
export default function render(container, params, veriBeklendi = false) {
  const code = kodBul(params);
  const p = parseCode(code);

  /* --- Elle eklenen ağaç olabilir: veri gelmeden "bulunamadı" deme ----
     Haritaya sonradan eklenen ağaçların kodları ağaç verisiyle birlikte
     öğrenilir. Bağlantı doğrudan açıldığında (yenileme, yer imi) veri
     henüz gelmemiştir; önce beklenir, sonra karar verilir. */
  if (p && !isRealTree(code) && !store.treesLoaded() && !veriBeklendi) {
    const sar = yeni("div", "wrap");
    sar.appendChild(iskelet(3));
    container.replaceChildren(sar);

    let icTemizlik = null;
    let bitti = false;
    const cikis = store.subscribeTrees(() => {
      if (bitti) return;
      bitti = true;
      queueMicrotask(() => { try { cikis?.(); } catch { /* önemsiz */ } });
      icTemizlik = render(container, params, true);   // artık kodlar biliniyor (bir kez)
    });
    return () => {
      bitti = true;
      try { cikis?.(); } catch { /* önemsiz */ }
      if (typeof icTemizlik === "function") icTemizlik();
    };
  }

  /* --- Geçersiz / haritada olmayan kod: net hata ekranı ------------ */
  if (!p || !isRealTree(code)) {
    const kutu = bosDurum(
      "🔍",
      "Ağaç bulunamadı",
      code
        ? `"${code}" kodlu bir ağaç haritada yok. Kodu kontrol edip tekrar deneyin.`
        : "Ağaç kodu belirtilmemiş."
    );
    const git = yeni("button", "btn btn-primary mt-3", "Haritaya dön");
    git.type = "button";
    git.addEventListener("click", () => {
      // replace: bulunamayan ağacın adresi geçmişte kalmasın, geri tuşu
      // kullanıcıyı aynı hata ekranına geri götürmesin.
      const hedef = GARDEN_IDS.length === 0
        ? "#/bahceler"
        : "#/bahce/" + (p?.gardenId || GARDEN_IDS[0]);
      navigate(hedef, { replace: true });
    });
    kutu.appendChild(git);

    const sar = yeni("div", "wrap");
    sar.appendChild(kutu);
    container.replaceChildren(sar);
    return () => {};
  }

  /* Adres çubuğu dolgusuz yazılmışsa (elle yazılan adres, eski yer imi)
     sessizce kanonik hâle getir. replaceState hashchange TETİKLEMEZ, yani
     kart yeniden çizilmez; sadece adres, paylaşılan bağlantı ve yenileme
     doğru koda işaret eder. */
  const beklenenHash = "#/agac/" + code;
  if (String(location.hash || "").startsWith("#/agac/") && location.hash !== beklenenHash) {
    try {
      history.replaceState(history.state, "", location.pathname + location.search + beklenenHash);
    } catch { /* çok eski tarayıcı: adres yanlış kalır, kart yine doğru çalışır */ }
  }

  const bahce = GARDENS[p.gardenId];
  const siraIci = ordinalInRow(p.gardenId, p.row, p.col);
  const aralik = rowRange(p.gardenId, p.row);
  const uid = "tc" + Math.random().toString(36).slice(2, 8);

  /* ================================================================
   * DURUM (state) — kartın belleği
   * ============================================================== */
  let agac = store.getTree(code) || null;   // son bilinen ağaç belgesi
  let fotolar = [];                         // son bilinen fotoğraf listesi
  let saglikKayitlari = [];
  let gecmisKayitlari = [];
  let gecmisSayfa = 1;                      // geçmiş tablosunda açık sayfa
  let saglikSayfa = 1;                      // sağlık kayıtlarında açık sayfa
  let yukleniyorFoto = false;
  let lightbox = null;                      // açık büyütme penceresi
  let kapandi = false;                      // cleanup çağrıldı mı?

  // "Veri gelmedi" ile "veri yok" birbirine karışmasın: bu bayraklar
  // dolmadan hiçbir sekmede "boş" yazılmaz, iskelet durur.
  let fotoYuklendi = false;
  let gecmisYuklendi = false;

  const kirli = new Set();                  // kaydedilmemiş alanlar
  const alanEl = {};                        // field -> input/textarea
  const hataEl = {};                        // field -> hata satırı
  const grupDugmeleri = {};                 // field -> Map(deger -> button)
  const temizleDugmesi = {};                // field -> button

  /* ================================================================
   * İSKELET — TEK SEFER kurulur, bir daha asla baştan çizilmez
   * ============================================================== */
  const kok = htmlToEl(`
    <div class="tc" data-aktif="genel" data-kod="${attr(code)}">

      <!-- ---------- BAŞLIK ---------- -->
      <header class="tc-head">
        <div class="tc-head-ust">
          <h1 class="tc-ust-baslik">AĞAÇ KARTI – HIZLI GÜNCELLEME</h1>

          <div class="tc-head-eylem">
            <button type="button" class="btn btn-ghost tc-geri" data-rol="haritaya" title="Haritaya dön">
              <span aria-hidden="true">←</span> <span class="tc-geri-yazi">Haritaya dön</span>
            </button>
            <button type="button" class="btn btn-sm tc-favori" data-rol="favori"
                    aria-pressed="false" title="Favorilere ekle">
              <span class="tc-yildiz" aria-hidden="true">☆</span>
              <span class="tc-favori-yazi">Favorilere Ekle</span>
            </button>
            <button type="button" class="btn btn-sm" data-rol="yazdir" title="Ağaç künyesini yazdır">
              <span aria-hidden="true">🖨</span> Yazdır
            </button>
            <button type="button" class="btn btn-sm" data-rol="kapat" aria-label="Kartı kapat">
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        </div>

        <div class="tc-kimlik">
          <span class="tc-agac-gorsel" aria-hidden="true">🌳</span>
          <h1 class="tc-kod">${esc(code)}</h1>
          <p class="tc-kirinti">
            <span>${esc(bahce.name)}</span>
            <span class="tc-ayrac" aria-hidden="true">›</span>
            <span>${esc(p.row)}. sıra</span>
            <span class="tc-ayrac" aria-hidden="true">›</span>
            <span>${esc(siraIci)}. ağaç</span>
            ${siraIci !== p.col ? `<span class="tc-sutun-not">(ızgarada ${esc(p.col)}. sütun)</span>` : ""}
          </p>
        </div>

        <div class="tc-head-alt">
          <span class="badge tc-durum-rozet" data-rol="durumRozet">Kayıtsız</span>
          <span class="badge badge-info tc-elle-rozet" data-rol="elleRozet" hidden>🌱 Elle eklendi</span>
          <span class="tc-guncelleme dim" data-rol="guncelleme">Yükleniyor…</span>
          <span class="tc-kayit-durum" data-rol="kayitDurum" role="status" aria-live="polite"></span>
        </div>
      </header>

      <!-- ---------- SEKMELER (mobil) ---------- -->
      <nav class="tc-sekmeler" role="tablist" aria-label="Ağaç kartı bölümleri" data-noprint>
        <button type="button" class="tc-sekme" role="tab" data-sekme="genel"
                id="${uid}-t-genel" aria-selected="true" aria-controls="${uid}-genel">Genel</button>
        <button type="button" class="tc-sekme" role="tab" data-sekme="foto"
                id="${uid}-t-foto" aria-selected="false" aria-controls="${uid}-foto">
          Fotoğraf <span class="tc-sayac" data-rol="fotoSayac"></span>
        </button>
        <button type="button" class="tc-sekme" role="tab" data-sekme="saglik"
                id="${uid}-t-saglik" aria-selected="false" aria-controls="${uid}-saglik">
          Sağlık <span class="tc-sayac" data-rol="saglikSayac"></span>
        </button>
        <button type="button" class="tc-sekme" role="tab" data-sekme="gecmis"
                id="${uid}-t-gecmis" aria-selected="false" aria-controls="${uid}-gecmis">Geçmiş</button>
      </nav>

      <p class="kutu kutu-bilgi tc-salt-okunur" data-rol="saltOkunur" hidden data-noprint>
        👁 Bu bahçede yalnızca <b>görüntüleme</b> yetkiniz var. Değişiklik
        yapmanız gerekiyorsa bahçe sahibinden yetkinizi yükseltmesini isteyin.
      </p>

      <div class="tc-govde">

        <!-- ================= GENEL ================= -->
        <section class="tc-bolum" data-bolum="genel" id="${uid}-genel" role="tabpanel"
                 aria-labelledby="${uid}-t-genel" tabindex="-1">

          <div class="panel tc-hizli">
            <div class="panel-head">
              <h2>Hızlı Güncelleme</h2>
              <span class="dim">Tek dokunuşla güncelle</span>
            </div>
            <div data-rol="gruplar"></div>
          </div>

          <div class="panel tc-bilgi">
            <div class="panel-head">
              <h2>Temel Bilgiler</h2>
              <span class="dim">Yazdıkça kendiliğinden kaydedilir</span>
            </div>
            <div class="tc-alan-izgara" data-rol="alanlar"></div>

            <div class="field tc-not-alan">
              <label for="${uid}-notes">Hızlı Not</label>
              <textarea id="${uid}-notes" data-alan="notes" rows="4"
                        maxlength="${NOTE_MAX}"
                        placeholder="Bu ağaçla ilgili aklınızda kalsın istediğiniz her şey…"></textarea>
              <div class="tc-not-alt">
                <span class="field-error" data-hata="notes"></span>
                <span class="tc-sayac-metin" data-rol="notSayac">0 / ${NOTE_MAX}</span>
              </div>
            </div>
          </div>

          <!-- Ağacı silme paneli: yazma yetkisi olan kullanıcıda her
               ağaç için görünür. Silinince ağaç haritadan, ızgaradan ve
               raporlardan kalıcı olarak çıkar. -->
          <div class="panel tc-elle-panel" data-rol="ellePanel" hidden data-noprint>
            <div class="panel-head">
              <h2>Ağacı sil</h2>
            </div>
            <p class="dim" data-rol="elleBilgi" hidden></p>
            <p class="dim">
              Bu ağaç ve tüm kayıtları (geçmiş, hastalık, fotoğraf) kalıcı
              olarak silinir. Bu işlem geri alınamaz.
            </p>
            <button type="button" class="btn btn-danger" data-rol="elleSil">
              🗑 Ağacı sil
            </button>
          </div>
        </section>

        <!-- ================= FOTOĞRAF ================= -->
        <section class="tc-bolum" data-bolum="foto" id="${uid}-foto" role="tabpanel"
                 aria-labelledby="${uid}-t-foto" tabindex="-1">
          <div class="panel">
            <div class="panel-head">
              <h2>Fotoğraf</h2>
              <span class="dim" data-rol="fotoBilgi"></span>
            </div>

            <div class="btn-row" data-noprint>
              <button type="button" class="btn btn-primary" data-rol="kameraBtn">
                <span aria-hidden="true">📷</span> Kamera ile Çek (Şimdi)
              </button>
              <button type="button" class="btn" data-rol="galeriBtn">
                <span aria-hidden="true">🖼</span> Galeriden Seç (Var Olan)
              </button>
            </div>

            <!-- İKİ AYRI GİRDİ: capture'lı olan kamerayı, diğeri galeriyi açar -->
            <input type="file" class="sr-only" data-rol="kameraInput"
                   accept="image/*" capture="environment" multiple>
            <input type="file" class="sr-only" data-rol="galeriInput"
                   accept="image/*" multiple>

            <div class="tc-yukleme hidden" data-rol="fotoYukleme" role="status" aria-live="polite">
              <span class="spinner" aria-hidden="true"></span>
              <span data-rol="fotoYuklemeMetin">Fotoğraf hazırlanıyor…</span>
            </div>

            <div class="tc-galeri" data-rol="galeri"></div>
          </div>
        </section>

        <!-- ================= SAĞLIK ================= -->
        <section class="tc-bolum" data-bolum="saglik" id="${uid}-saglik" role="tabpanel"
                 aria-labelledby="${uid}-t-saglik" tabindex="-1">
          <div class="panel">
            <div class="panel-head">
              <h2>Sağlık Kaydı</h2>
              <span class="dim">Türü ve durumu seçin; belirtileri işaretleyin</span>
            </div>

            <!-- Ağacın şu anki hastalık kaydı (varsa): buradan giderilebilir -->
            <div class="tc-hastalik-bilgi tc-mevcut" data-rol="hastalikBilgi" hidden></div>

            <form class="tc-saglik-form" data-rol="saglikForm" novalidate>
              <div class="tc-alan-izgara">
                <div class="field">
                  <label for="${uid}-htur">Kayıt Türü</label>
                  <select id="${uid}-htur" data-rol="hTur">
                    ${HEALTH_TYPES.map((t) => `<option value="${attr(t)}">${esc(t)}</option>`).join("")}
                  </select>
                </div>
                <div class="field">
                  <label for="${uid}-hdurum">Durum</label>
                  <select id="${uid}-hdurum" data-rol="hDurum"></select>
                </div>
                <div class="field" data-rol="hSorunAlan">
                  <label for="${uid}-hsorun" data-rol="hSorunEtiket">Hastalık</label>
                  <select id="${uid}-hsorun" data-rol="hSorun"></select>
                </div>
                <div class="field">
                  <label for="${uid}-hmudahale">Müdahale</label>
                  <input type="text" id="${uid}-hmudahale" data-rol="hMudahale" maxlength="120"
                         list="${uid}-hmudahale-liste"
                         placeholder="örn. ilaçlama yapıldı">
                  <datalist id="${uid}-hmudahale-liste">
                    ${MUDAHALE_ONERILERI.map((x) => `<option value="${attr(x)}"></option>`).join("")}
                  </datalist>
                </div>
              </div>

              <!-- Seçilen hastalık / zararlı / besin eksikliği bilgisi -->
              <div class="tc-hastalik-bilgi" data-rol="hSorunBilgi" hidden></div>

              <!-- Belirti seçimi: yazmak yerine listeden işaretleyin -->
              <details class="tc-belirti-sec" data-rol="hBelirtiKutu">
                <summary>
                  <span>Belirti seç</span>
                  <span class="tc-belirti-sayi" data-rol="hBelirtiSayac">0 seçildi</span>
                </summary>
                <div class="tc-belirti-ic">
                  <p class="dim tc-belirti-not">Ağaçta gördüğünüz belirtilere dokunun (isteğe bağlı).</p>
                  <div class="tc-belirti-gruplar" data-rol="hBelirtiGruplar"></div>
                </div>
              </details>

              <div class="field">
                <label for="${uid}-hnot">Not</label>
                <textarea id="${uid}-hnot" data-rol="hNot" rows="2" maxlength="250"
                          placeholder="İsterseniz ayrıntı yazın"></textarea>
              </div>

              <div class="btn-row">
                <button type="button" class="btn" data-rol="hFotoBtn">
                  <span aria-hidden="true">📷</span> Fotoğraf Ekle
                </button>
                <span class="tc-secilen-foto dim" data-rol="hFotoBilgi">Fotoğraf seçilmedi</span>
                <input type="file" class="sr-only" data-rol="hFotoInput" accept="image/*">
              </div>

              <p class="tc-kural-ipucu" data-rol="hKural"></p>

              <button type="submit" class="btn btn-primary btn-block" data-rol="hKaydet">
                Kaydı Ekle
              </button>
            </form>

            <div class="tc-saglik-liste" data-rol="saglikListe"></div>
          </div>
        </section>

        <!-- ================= GEÇMİŞ ================= -->
        <section class="tc-bolum" data-bolum="gecmis" id="${uid}-gecmis" role="tabpanel"
                 aria-labelledby="${uid}-t-gecmis" tabindex="-1">
          <div class="panel">
            <div class="panel-head">
              <h2>Ağaç Geçmişi</h2>
            </div>
            <div data-rol="gecmisKutu"></div>
          </div>
        </section>
      </div>

      <!-- ---------- ALT GEZİNME ---------- -->
      <footer class="tc-alt" data-noprint>
        <button type="button" class="btn tc-gez" data-rol="onceki">
          <span aria-hidden="true">←</span>
          <span class="tc-gez-yazi">Önceki Ağaç <small data-rol="oncekiKod"></small></span>
        </button>
        <div class="tc-alt-orta tc-alt-eylem">
          <span class="tc-alt-konum dim" data-rol="konum"></span>
          <button type="button" class="btn btn-primary" data-rol="hizliKaydet">💾 Hızlı Kaydet</button>
          <button type="button" class="btn btn-primary tc-kaydet-don" data-rol="kaydetDon">💾 Kaydet ve Haritaya Dön</button>
        </div>
        <button type="button" class="btn tc-gez" data-rol="sonraki">
          <span class="tc-gez-yazi">Sonraki Ağaç <small data-rol="sonrakiKod"></small></span>
          <span aria-hidden="true">→</span>
        </button>
      </footer>

      <!-- ---------- YAZDIRMA KÜNYESİ (ekranda görünmez) ---------- -->
      <section class="print-area" data-rol="yazdirAlan" aria-hidden="true"></section>
    </div>
  `);

  container.replaceChildren(kok);
  container.classList.add("tc-modal-kap");
  document.body.classList.add("tc-modal-acik");

  /* Kısayol seçiciler */
  const R = (rol) => qs(`[data-rol="${rol}"]`, kok);

  /* ================================================================
   * 4) HIZLI DOKUNUŞ GRUPLARI
   *    Basınca kart YENİDEN ÇİZİLMEZ; sadece bu grubun işareti değişir.
   * ============================================================== */
  const gruplarKutu = R("gruplar");

  for (const grup of HIZLI_GRUPLAR) {
    const blok = yeni("div", "tc-grup");
    blok.dataset.grup = grup.field;

    const bas = yeni("div", "tc-grup-bas");
    bas.appendChild(yeni("h3", "tc-grup-baslik", grup.baslik));

    const temizle = yeni("button", "btn btn-sm btn-ghost tc-temizle", "✕ Temizle");
    temizle.type = "button";
    temizle.hidden = true;
    temizle.title = `${grup.baslik} kaydını sil (kayıtsız yap)`;
    // ONAY ŞART: bu düğme grup başlığının hemen yanında duruyor ve tek
    // dokunuşta kaydı siliyordu. Eldivenle/kaydırırken yanlışlıkla değen
    // kullanıcı ağacın durumunu kaybediyor, geri alma yolu da yok
    // (uygulamadaki diğer yıkıcı işlemlerin hepsi onay soruyor).
    temizle.addEventListener("click", async () => {
      const suan = agac?.[grup.field] ?? null;
      if (suan === null) return;                    // zaten kayıtsız
      const tamam = await confirmDialog(
        `"${grup.baslik}" kaydı silinsin mi? Şu anki değer: ${degerMetni(suan)}. ` +
        `Silerseniz bu bilgi kayıtsız olur ve ağaç haritada "Kayıtsız" görünebilir.`,
        { okText: "Evet, sil", cancelText: "Vazgeç", danger: true }
      );
      if (!tamam) return;
      hizliSec(grup.field, null);
    });
    bas.appendChild(temizle);
    temizleDugmesi[grup.field] = temizle;

    blok.appendChild(bas);

    const izgara = yeni("div", "tc-secim-izgara");
    const harita = new Map();

    for (const deger of grup.liste) {
      const b = yeni("button", "tc-secim");
      b.type = "button";
      b.setAttribute("aria-pressed", "false");
      b.dataset.deger = deger;

      const ikon = yeni("span", "tc-secim-ikon", grup.ikon(deger));
      ikon.setAttribute("aria-hidden", "true");
      b.append(ikon, yeni("span", "tc-secim-yazi", deger));

      if (grup.renkli) {
        // Renk daima base.css tokenından gelir (ham renk kodu yazılmaz)
        b.style.setProperty("--tc-durum-renk", statusMeta(deger).color);
        b.classList.add("tc-secim-renkli");
      }

      b.addEventListener("click", () => hizliSec(grup.field, deger));
      izgara.appendChild(b);
      harita.set(deger, b);
    }

    grupDugmeleri[grup.field] = harita;
    blok.appendChild(izgara);
    gruplarKutu.appendChild(blok);
  }

  /* ================================================================
   * 4b) ŞU ANKİ HASTALIK KAYDI (Sağlık sekmesi)
   *     Ağacın kayıtlı hastalığı varsa özetini gösterir; "Hastalık
   *     giderildi" kaydı siler ve ağacı sağlıklı yapar. Yeni hastalık
   *     seçimi Sağlık formundaki "Hastalık / Zararlı" listesinden yapılır.
   * ============================================================== */
  const hastalikBilgi = R("hastalikBilgi");

  /** Şu anki hastalık kaydını ve bilgi kutusunu ekrana yansıtır (veri yazmaz) */
  function hastalikCiz() {
    const seciliId = agac?.disease ?? null;
    const h = seciliId ? hastalikBul(seciliId) : null;
    const durum = statusOf(agac);
    if (!h && durum !== "Hastalıklı") {
      hastalikBilgi.hidden = true;
      hastalikBilgi.innerHTML = "";
      return;
    }
    hastalikBilgi.hidden = false;
    if (!h) {
      hastalikBilgi.innerHTML = `
        <div class="tc-hastalik-uyari">
          <span aria-hidden="true">⚠️</span>
          <span>Ağaç <b>Hastalıklı</b> işaretli ama hastalık seçilmedi.
          Aşağıdaki formdan kayıt türünü ve hastalığı seçip kaydedebilirsiniz.</span>
        </div>`;
      return;
    }
    const gm = grupMeta(h.grup);
    hastalikBilgi.innerHTML = `
      <div class="tc-hastalik-kart">
        <div class="tc-hastalik-ust">
          <span class="tc-hastalik-buyuk" aria-hidden="true">${esc(h.ikon || gm.ikon)}</span>
          <div class="tc-hastalik-ad-kutu">
            <span class="tc-hastalik-etiket">Şu anki kayıt</span>
            <strong>${esc(h.ad)}</strong>
            <span class="tc-hastalik-etken">${esc(gm.ikon)} ${esc(h.grup)}${h.etken ? " · " + esc(h.etken) : ""}</span>
          </div>
        </div>
        <p class="tc-hastalik-kisa">${esc(h.kisa || "")}</p>
        ${(h.bakim || []).length ? `
        <details class="tc-hastalik-bakim">
          <summary>Ne yapılabilir?</summary>
          <ul>${h.bakim.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </details>` : ""}
        <div class="tc-hastalik-eylem">
          <button type="button" class="btn btn-primary tc-iyilesti-btn" data-rol="hastalikGiderildi">
            ✓ Hastalık giderildi
          </button>
          <span class="dim">Hastalık kaydını siler ve ağacı “Sağlıklı” yapar.</span>
        </div>
      </div>`;
    hastalikBilgi.querySelector('[data-rol="hastalikGiderildi"]')
      ?.addEventListener("click", hastalikGiderildi);
  }

  async function hastalikGiderildi() {
    const ad = agac?.disease ? hastalikAdi(agac.disease) : "";
    const onay = await confirmDialog(
      `${code}: ${ad ? `"${ad}" kaydı silinsin` : "hastalık kaydı kaldırılsın"} ve ağaç ` +
      `"Sağlıklı" olarak işaretlensin mi?`,
      { okText: "Evet, giderildi", cancelText: "Vazgeç" }
    );
    if (!onay) return;
    kayitDurumu("kaydediliyor");
    try {
      await store.setTreeField(code, "disease", null);
      if (statusOf(agac) !== "Sağlıklı") {
        await store.setTreeField(code, "status", "Sağlıklı");
        grubuIsaretle("status", "Sağlıklı");
        durumRozetiniYaz("Sağlıklı");
      }
      kayitDurumu("kaydedildi");
      toast(`${code} sağlıklı olarak işaretlendi.`, "ok");
      hastalikCiz();
    } catch (err) {
      console.error("[treeCard] Hastalık giderilemedi:", err);
      kayitDurumu("hata");
      toast(err?.message || "Hastalık kaydı güncellenemedi.", "err");
    }
  }

  /** Bir grubun seçili işaretini günceller (veri yazmaz) */
  function grubuIsaretle(field, deger) {
    const harita = grupDugmeleri[field];
    if (!harita) return;
    for (const [d, b] of harita) {
      const secili = d === deger;
      b.classList.toggle("secili", secili);
      b.setAttribute("aria-pressed", secili ? "true" : "false");
    }
    if (temizleDugmesi[field]) temizleDugmesi[field].hidden = !deger;
  }

  /** Hızlı düğme: anında görsel geri bildirim + tek alan kaydı */
  async function hizliSec(field, deger) {
    const oncekiDeger = agac?.[field] ?? null;
    if (oncekiDeger === deger) {
      // Aynı değere tekrar basıldı: veri yazma (sahte geçmiş üretme) ama
      // kullanıcı "hiçbir şey olmuyor" sanmasın, durumu söyle.
      kayitDurumu("kaydedildi");
      return;
    }

    grubuIsaretle(field, deger);                    // ÖNCE ekran (hızlı his)
    kayitDurumu("kaydediliyor");

    try {
      await store.setTreeField(code, field, deger); // geçmişi kendisi yazar
      // Kaydın GERÇEKTEN olduğunu kullanıcı sayfanın neresinde olursa olsun
      // görsün: gösterge telefonda ekrana sabit şerittir (card.css), düğmenin
      // seçili görünmesi ise iyimserdir (istek bitmeden uygulanır).
      kayitDurumu("kaydedildi");
      // Silme seyrek ama yıkıcı bir işlem: ayrıca bildirimle doğrulanır.
      // (Normal seçimlerde bildirim atılmaz; çiftçi bunlara gün boyu
      //  yüzlerce kez basıyor, her basışta bildirim ekranı boğardı.)
      if (deger === null) toast(`${fieldLabel(field)} kaydı silindi.`, "ok");
      if (field === "status") durumRozetiniYaz(deger);
    } catch (err) {
      console.error("[treeCard] Hızlı kayıt hatası:", err);
      grubuIsaretle(field, oncekiDeger);            // geri al
      kayitDurumu("hata");
      toast(err?.message || "Kaydedilemedi. Lütfen tekrar deneyin.", "err");
    }
  }

  /* ================================================================
   * 5) BİLGİ ALANLARI (otomatik kaydeden)
   * ============================================================== */
  const alanIzgara = R("alanlar");

  for (const tanim of BILGI_ALANLARI) {
    const kutu = yeni("div", "field tc-alan");

    const etiket = yeni("label", null, tanim.label);
    etiket.setAttribute("for", `${uid}-${tanim.field}`);
    kutu.appendChild(etiket);

    const satir = yeni("div", "tc-alan-satir");

    const inp = document.createElement("input");
    inp.type = "text";
    inp.id = `${uid}-${tanim.field}`;
    inp.dataset.alan = tanim.field;
    inp.placeholder = tanim.ipucu || "";
    inp.autocomplete = "off";
    if (tanim.mod) inp.inputMode = tanim.mod;          // mobilde sayı klavyesi
    const sinir = TREE_FIELDS[tanim.field];
    if (sinir?.type === "str" && sinir.max) inp.maxLength = sinir.max;

    satir.appendChild(inp);

    if (tanim.gps) {
      const gpsBtn = yeni("button", "btn btn-sm tc-gps-btn", "📍 Konumumu al");
      gpsBtn.type = "button";
      gpsBtn.addEventListener("click", () => konumAl(gpsBtn));
      satir.appendChild(gpsBtn);
    }

    kutu.appendChild(satir);

    const hata = yeni("div", "field-error");
    hata.dataset.hata = tanim.field;
    kutu.appendChild(hata);

    alanEl[tanim.field] = inp;
    hataEl[tanim.field] = hata;
    alanIzgara.appendChild(kutu);
  }

  alanEl.notes = qs(`[data-alan="notes"]`, kok);
  hataEl.notes = qs(`[data-hata="notes"]`, kok);

  const notSayac = R("notSayac");

  /* --- Yazma / kaydetme akışı ------------------------------------ */

  const gecikmeliKaydet = debounce(() => { kirlileriKaydet(); }, 800);

  function alanDegisti(field) {
    kirli.add(field);
    kayitDurumu("bekliyor");
    if (field === "notes") notSayaciniGuncelle();
    gecikmeliKaydet();
  }

  for (const field of TUM_ALANLAR) {
    const el = alanEl[field];
    if (!el) continue;

    el.addEventListener("input", () => alanDegisti(field));

    // Alandan çıkınca beklemeden kaydet
    el.addEventListener("blur", () => {
      if (!kirli.size) return;
      gecikmeliKaydet.cancel();
      kirlileriKaydet();
    });

    // Enter → hemen kaydet (textarea hariç)
    if (el.tagName === "INPUT") {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          gecikmeliKaydet.cancel();
          kirlileriKaydet();
          el.blur();
        }
      });
    }
  }

  function notSayaciniGuncelle() {
    const n = (alanEl.notes?.value || "").length;
    notSayac.textContent = `${n} / ${NOTE_MAX}`;
    notSayac.classList.toggle("tc-sinirda", n >= NOTE_MAX - 25);
  }

  function alanHatasi(field, mesaj) {
    const el = hataEl[field];
    if (!el) return;
    el.textContent = mesaj || "";
    const girdi = alanEl[field];
    if (girdi) {
      girdi.classList.toggle("tc-hatali", !!mesaj);
      girdi.setAttribute("aria-invalid", mesaj ? "true" : "false");
    }
  }

  /**
   * Kaydetme isteklerini SIRAYA sokar.
   * Kullanıcı hızlı yazarken iki kayıt aynı anda çalışırsa aynı
   * değişiklik iki kez geçmişe düşebilirdi; zincir bunu engeller.
   * @returns {Promise<boolean>}
   */
  let kayitZinciri = Promise.resolve(true);
  function kirlileriKaydet() {
    kayitZinciri = kayitZinciri.then(kaydetmeyiYurut, kaydetmeyiYurut);
    return kayitZinciri;
  }

  /**
   * Kaydedilmemiş tüm alanları tek seferde yazar.
   * - Geçersiz değer varsa o alan kaydedilmez, kullanıcıya söylenir.
   * - Yalnızca GERÇEKTEN değişen alanlar için geçmiş kaydı düşülür.
   * @returns {Promise<boolean>} tamamı kaydedildiyse true
   */
  async function kaydetmeyiYurut() {
    gecikmeliKaydet.cancel();
    if (!kirli.size) return true;

    const patch = {};
    const anlik = {};                 // kaydedilirken DOM'da ne yazıyordu
    const eskiler = {};
    let hataVar = false;

    for (const field of Array.from(kirli)) {
      const el = alanEl[field];
      if (!el) { kirli.delete(field); continue; }

      const ham = el.value;
      const sonuc = dogrula(field, ham);

      if (!sonuc.ok) {
        alanHatasi(field, sonuc.hata);
        hataVar = true;
        continue;                     // kirli kalsın, düzeltilince kaydedilir
      }
      alanHatasi(field, "");

      const eski = agac?.[field] ?? null;
      const yeniDeger = sonuc.value;

      anlik[field] = ham;

      if (eski === yeniDeger) {       // değişmemiş → yazma, geçmiş üretme
        kirli.delete(field);
        continue;
      }
      patch[field] = yeniDeger;
      eskiler[field] = eski;
    }

    const alanlar = Object.keys(patch);
    if (!alanlar.length) {
      kayitDurumu(hataVar ? "hata" : (kirli.size ? "bekliyor" : "kaydedildi"));
      return !hataVar;
    }

    kayitDurumu("kaydediliyor");
    try {
      await store.saveTree(code, patch);

      // Geçmişe alan alan, eski → yeni olarak yaz
      for (const field of alanlar) {
        try {
          await store.addHistory(code, {
            action: HISTORY_ACTIONS.FIELD,
            field,
            from: eskiler[field],
            to: patch[field],
            note: `${fieldLabel(field)}: ${degerMetni(eskiler[field])} → ${degerMetni(patch[field])}`
          });
        } catch (err) {
          console.warn("[treeCard] Geçmiş kaydı yazılamadı:", err);
        }
      }

      // Kayıttan sonra kullanıcı yazmaya devam ettiyse alanı kirli bırak
      for (const field of alanlar) {
        const el = alanEl[field];
        if (el && el.value === anlik[field]) kirli.delete(field);
      }

      kayitDurumu(hataVar || kirli.size ? "hata" : "kaydedildi");
      return !hataVar && !kirli.size;
    } catch (err) {
      console.error("[treeCard] Kayıt hatası:", err);
      kayitDurumu("hata");
      toast(err?.message || "Bilgiler kaydedilemedi.", "err");
      return false;
    }
  }

  /* --- Kayıt durumu göstergesi ----------------------------------- */
  const kayitDurumEl = R("kayitDurum");
  let kayitZaman = null;

  function kayitDurumu(tip) {
    clearTimeout(kayitZaman);
    kayitDurumEl.className = "tc-kayit-durum tc-" + tip;

    if (tip === "bekliyor") {
      kayitDurumEl.textContent = "● Kaydedilmemiş değişiklik";
    } else if (tip === "kaydediliyor") {
      kayitDurumEl.textContent = "Kaydediliyor…";
    } else if (tip === "kaydedildi") {
      kayitDurumEl.textContent = "Kaydedildi ✓";
      kayitZaman = setTimeout(() => {
        if (!kirli.size && !kapandi) {
          kayitDurumEl.textContent = "";
          kayitDurumEl.className = "tc-kayit-durum";
        }
      }, 2500);
    } else if (tip === "hata") {
      kayitDurumEl.textContent = "⚠ Kaydedilemedi — tekrar deneyin";
    } else {
      kayitDurumEl.textContent = "";
    }
  }

  /* --- GPS ------------------------------------------------------- */
  function konumAl(btn) {
    if (!navigator.geolocation) {
      toast("Bu cihaz veya tarayıcı konum özelliğini desteklemiyor.", "err");
      return;
    }
    if (!window.isSecureContext) {
      toast(
        "Konum alabilmek için sayfanın güvenli (https) adresten açılması gerekir.",
        "warn"
      );
      return;
    }

    btn.disabled = true;
    const eskiYazi = btn.textContent;
    btn.textContent = "📍 Alınıyor…";

    navigator.geolocation.getCurrentPosition(
      (konum) => {
        btn.disabled = false;
        btn.textContent = eskiYazi;
        const enlem = konum.coords.latitude.toFixed(6);
        const boylam = konum.coords.longitude.toFixed(6);
        alanEl.gps.value = `${enlem}, ${boylam}`;
        alanDegisti("gps");
        gecikmeliKaydet.cancel();
        kirlileriKaydet().then((tamam) => {
          toast(
            tamam ? "Konum alındı ve kaydedildi." : "Konum yazıldı ama kaydedilemedi.",
            tamam ? "ok" : "warn"
          );
        });
      },
      (hata) => {
        btn.disabled = false;
        btn.textContent = eskiYazi;
        let mesaj = "Konum alınamadı.";
        if (hata.code === 1) {
          mesaj = "Konum izni verilmedi. Telefonun ayarlarından bu site için " +
                  "konum iznini açıp tekrar deneyebilirsiniz. Dilerseniz " +
                  "konumu elle de yazabilirsiniz.";
        } else if (hata.code === 2) {
          mesaj = "Konum bulunamadı. Açık alanda, GPS açıkken tekrar deneyin.";
        } else if (hata.code === 3) {
          mesaj = "Konum alma süresi doldu. Lütfen tekrar deneyin.";
        }
        toast(mesaj, "warn");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  }

  /* ================================================================
   * 6) AĞAÇ BELGESİNİ EKRANA UYGULA
   *    Kirli veya o an yazılan alana ASLA dokunmaz.
   * ============================================================== */
  const durumRozet = R("durumRozet");
  const elleRozet = R("elleRozet");
  const guncellemeEl = R("guncelleme");
  const favoriBtn = R("favori");

  function durumRozetiniYaz(deger) {
    const durum = deger && STATUSES.includes(deger) ? deger : statusOf(agac);
    const meta = statusMeta(durum);
    durumRozet.textContent = `${meta.icon} ${meta.label}`;
    durumRozet.style.setProperty("--tc-durum-renk", meta.color);
    durumRozet.className = "badge tc-durum-rozet tc-durum-" + meta.cssKey;
  }

  /* ----------------------------------------------------------------
   * ELLE EKLENEN AĞAÇ ROZETİ + AĞACI SİLME
   *
   * Silme, yazma yetkisi olan kullanıcıda HER ağaç için açıktır.
   * Onaydan sonra ağaç, geçmişi, hastalık kayıtları ve fotoğraflarıyla
   * birlikte silinir; sabit yerleşim ağacıysa haritadan/ızgara/raporlardan
   * kalıcı olarak çıkar.
   * -------------------------------------------------------------- */
  const ellePanel = R("ellePanel");
  const elleBilgi = R("elleBilgi");
  const elleSilBtn = R("elleSil");

  function elleEklenmeyiUygula() {
    const elle = agac?.manual === true || isManual(code);

    elleRozet.hidden = !elle;
    ellePanel.hidden = !store.canWrite();
    elleBilgi.hidden = !elle;
    if (!elle) return;

    const ekleyen = agac?.addedBy ? ` · ${agac.addedBy}` : "";
    const tarih = agac?.addedAt ? fmtDateTime(agac.addedAt) : "";
    elleBilgi.textContent = tarih
      ? `Bu ağaç haritaya sonradan eklendi (${tarih}${ekleyen}).`
      : "Bu ağaç haritaya sonradan eklendi.";
  }

  elleSilBtn.addEventListener("click", async () => {
    const onay = await confirmDialog(
      `${code} ağacını silmek istediğinize emin misiniz?\n\n` +
      "Ağacın tüm kayıtları, fotoğrafları ve geçmişi de silinir. " +
      "Bu işlem geri alınamaz.",
      { okText: "Evet, sil", cancelText: "Vazgeç", danger: true }
    );
    if (!onay) return;

    elleSilBtn.disabled = true;
    try {
      await store.deleteTree(code);
      // Silinen ağaca bekleyen kayıt yazılmasın.
      kirli.clear();
      gecikmeliKaydet.cancel();
      toast(`${code} silindi.`, "ok");
      navigate("#/bahce/" + p.gardenId);
    } catch (err) {
      console.error("[treeCard] Ağaç silinemedi:", err);
      toast(err?.message || "Ağaç silinemedi.", "err");
      elleSilBtn.disabled = false;
    }
  });

  function agaciUygula(t) {
    agac = t || null;

    // Hızlı gruplar
    for (const grup of HIZLI_GRUPLAR) {
      grubuIsaretle(grup.field, agac?.[grup.field] ?? null);
    }
    durumRozetiniYaz();
    elleEklenmeyiUygula();
    hastalikCiz();

    // Metin alanları: KİRLİ ya da odaktaki alanın üzerine yazma!
    for (const field of TUM_ALANLAR) {
      const el = alanEl[field];
      if (!el) continue;
      if (kirli.has(field)) continue;
      if (document.activeElement === el) continue;
      const yeniDeger = sayiGoster(field, agac?.[field] ?? "");
      if (el.value !== yeniDeger) el.value = yeniDeger;
    }
    notSayaciniGuncelle();

    // Favori
    const fav = !!agac?.favorite;
    favoriBtn.setAttribute("aria-pressed", fav ? "true" : "false");
    favoriBtn.classList.toggle("secili", fav);
    qs(".tc-yildiz", favoriBtn).textContent = fav ? "★" : "☆";
    qs(".tc-favori-yazi", favoriBtn).textContent = fav ? "Favoride" : "Favorilere Ekle";
    favoriBtn.title = fav ? "Favorilerden çıkar" : "Favorilere ekle";

    // Son güncelleme
    if (agac?.updatedAt) {
      const kim = agac.updatedBy ? ` · ${agac.updatedBy}` : "";
      guncellemeEl.textContent =
        `Son güncelleme: ${fmtDateTime(agac.updatedAt)} (${relTime(agac.updatedAt)})${kim}`;
    } else {
      guncellemeEl.textContent = "Bu ağaç için henüz kayıt girilmemiş.";
    }
  }

  favoriBtn.addEventListener("click", async () => {
    const yeniDeger = !agac?.favorite;
    favoriBtn.setAttribute("aria-pressed", yeniDeger ? "true" : "false");
    favoriBtn.classList.toggle("secili", yeniDeger);
    qs(".tc-yildiz", favoriBtn).textContent = yeniDeger ? "★" : "☆";
    try {
      await store.setTreeField(code, "favorite", yeniDeger);
      toast(yeniDeger ? "Ağaç favorilere eklendi." : "Ağaç favorilerden çıkarıldı.", "ok");
    } catch (err) {
      agaciUygula(agac);                    // geri al
      toast(err?.message || "Favori kaydedilemedi.", "err");
    }
  });

  /* ================================================================
   * 7) FOTOĞRAFLAR
   * ============================================================== */
  const galeri = R("galeri");
  const fotoBilgi = R("fotoBilgi");
  const fotoSayac = R("fotoSayac");
  const fotoYukleme = R("fotoYukleme");
  const fotoYuklemeMetin = R("fotoYuklemeMetin");
  const kameraInput = R("kameraInput");
  const galeriInput = R("galeriInput");

  galeri.appendChild(iskelet(2));

  R("kameraBtn").addEventListener("click", () => { kameraInput.click(); });
  R("galeriBtn").addEventListener("click", () => { galeriInput.click(); });

  kameraInput.addEventListener("change", (e) => fotograflariEkle(e.target.files, kameraInput));
  galeriInput.addEventListener("change", (e) => fotograflariEkle(e.target.files, galeriInput));

  function fotolariCiz() {
    // Veri gelmeden "fotoğraf yok" yazma; iskelet dursun.
    if (!fotoYuklendi) return;

    galeri.replaceChildren();
    fotoSayac.textContent = fotolar.length ? `(${fotolar.length})` : "";
    fotoBilgi.textContent = `${fotolar.length} / ${MAX_PHOTOS_PER_TREE} fotoğraf`;

    if (!fotolar.length) {
      // Ağaç belgesi "bu ağacın N fotoğrafı var" diyor ama liste boş geldiyse
      // fotoğraflar YOK değil, GELEMEDİ (zayıf internet / dinleyici hatası).
      // Bu durumda "Henüz fotoğraf yok" demek kullanıcıya fotoğraflarının
      // silindiğini düşündürür.
      const beklenen = Number(agac?.photoCount) || 0;
      if (beklenen > 0) {
        galeri.appendChild(hataDurumu(
          "Fotoğraflar yüklenemedi",
          `Bu ağaçta ${beklenen} fotoğraf kayıtlı görünüyor ama listeye ulaşılamadı. ` +
          `İnternet bağlantınızı kontrol edip tekrar deneyin. Fotoğraflarınız silinmedi.`,
          fotoAboneligiYenile
        ));
        return;
      }

      galeri.appendChild(bosDurum(
        "📷",
        "Henüz fotoğraf yok",
        "Yukarıdaki düğmelerle kameradan çekebilir veya galeriden seçebilirsiniz."
      ));
      return;
    }

    fotolar.forEach((foto, i) => {
      const kutu = yeni("figure", "tc-foto");

      const ac = yeni("button", "tc-foto-ac");
      ac.type = "button";
      ac.setAttribute("aria-label", `Fotoğrafı büyüt (${i + 1}. fotoğraf)`);

      const img = document.createElement("img");
      img.src = safeImageSrc(foto.thumb) || safeImageSrc(foto.dataUrl);
      img.alt = `${code} ağacına ait fotoğraf`;
      img.loading = "lazy";
      img.decoding = "async";
      ac.appendChild(img);
      ac.addEventListener("click", () => lightboxAc(i));

      // Silme düğmesi ARTIK fotoğrafın köşesinde DEĞİL, alt bilgi satırında:
      // köşedeyken büyütme düğmesinin üstüne biniyordu ve 36px olduğu için
      // büyütmek isteyen kullanıcı silme onayını açabiliyordu.
      const alt = yeni("figcaption", "tc-foto-alt");

      const bilgi = yeni("div", "tc-foto-bilgi");
      bilgi.appendChild(yeni("span", "tc-foto-tarih", fmtDateTime(foto.ts) || "—"));
      if (foto.bytes) bilgi.appendChild(yeni("span", "tc-foto-boyut", fmtBytes(foto.bytes)));
      alt.appendChild(bilgi);

      const sil = yeni("button", "tc-foto-sil", "🗑");
      sil.type = "button";
      sil.title = "Fotoğrafı sil";
      sil.setAttribute("aria-label", `${i + 1}. fotoğrafı sil`);
      sil.addEventListener("click", () => fotoSil(foto));
      alt.appendChild(sil);

      kutu.append(ac, alt);
      galeri.appendChild(kutu);
    });
  }

  async function fotograflariEkle(dosyalar, input) {
    const liste = Array.from(dosyalar || []).filter(
      (f) => f && (!f.type || f.type.startsWith("image/"))
    );
    if (input) input.value = "";                  // aynı dosya tekrar seçilebilsin
    if (!liste.length) return;
    if (yukleniyorFoto) {
      toast("Önceki fotoğraflar yükleniyor, lütfen bekleyin.", "warn");
      return;
    }

    const kalan = MAX_PHOTOS_PER_TREE - fotolar.length;
    if (kalan <= 0) {
      toast(
        `Bu ağaçta en fazla ${MAX_PHOTOS_PER_TREE} fotoğraf saklanabilir. ` +
        `Yeni eklemek için eskilerden birini silin.`,
        "warn"
      );
      return;
    }

    const alinacak = liste.slice(0, kalan);
    if (liste.length > kalan) {
      toast(`Yer kalmadığı için yalnızca ${kalan} fotoğraf eklenecek.`, "warn");
    }

    yukleniyorFoto = true;
    fotoYukleme.classList.remove("hidden");
    let basarili = 0;

    for (let i = 0; i < alinacak.length; i++) {
      fotoYuklemeMetin.textContent =
        `Fotoğraf hazırlanıyor… (${i + 1} / ${alinacak.length})`;
      try {
        const kucuk = await compressImage(alinacak[i], {
          maxEdge: 1280,
          quality: 0.72,
          maxBytes: FOTO_HEDEF_BAYT
        });
        const thumb = await makeThumb(kucuk.dataUrl, 160);
        await store.addPhoto(code, { dataUrl: kucuk.dataUrl, thumb, note: null });
        basarili++;
      } catch (err) {
        console.error("[treeCard] Fotoğraf eklenemedi:", err);
        toast(err?.message || "Fotoğraf eklenemedi.", "err");
      }
      if (kapandi) break;
    }

    yukleniyorFoto = false;
    fotoYukleme.classList.add("hidden");

    if (basarili) {
      toast(basarili === 1 ? "Fotoğraf eklendi." : `${basarili} fotoğraf eklendi.`, "ok");
      try {
        await store.addHistory(code, {
          action: HISTORY_ACTIONS.PHOTO,
          note: basarili === 1 ? "Fotoğraf eklendi" : `${basarili} fotoğraf eklendi`
        });
      } catch { /* geçmiş yazılamadıysa iş bozulmasın */ }
    }
  }

  async function fotoSil(foto) {
    const onay = await confirmDialog(
      "Bu fotoğraf silinsin mi? Bu işlem geri alınamaz.",
      { okText: "Sil", cancelText: "Vazgeç", danger: true }
    );
    // Onay penceresi kapanırken gövde kilidini kaldırır; büyütme
    // penceresi hâlâ açıksa arka planın kaymaması için geri koyuyoruz.
    if (lightbox) document.body.classList.add("modal-acik");
    if (!onay) return;

    try {
      await store.deletePhoto(code, foto.id);
      toast("Fotoğraf silindi.", "ok");
      if (lightbox) lightboxKapat();
      try {
        await store.addHistory(code, {
          action: HISTORY_ACTIONS.PHOTO,
          note: "Fotoğraf silindi"
        });
      } catch { /* önemsiz */ }
    } catch (err) {
      toast(err?.message || "Fotoğraf silinemedi.", "err");
    }
  }

  /* --- Büyütme penceresi (lightbox) ------------------------------ */
  let lightboxIndeks = 0;

  function lightboxAc(i) {
    lightboxKapat();
    lightboxIndeks = i;

    const kutu = htmlToEl(`
      <div class="tc-lightbox" role="dialog" aria-modal="true" aria-label="Fotoğraf">
        <div class="tc-lb-ic">
          <img class="tc-lb-img" alt="Büyütülmüş fotoğraf">
          <div class="tc-lb-bilgi"></div>
          <div class="tc-lb-eylem">
            <button type="button" class="btn btn-sm" data-lb="onceki">← Önceki</button>
            <span class="tc-lb-sayac"></span>
            <button type="button" class="btn btn-sm" data-lb="sonraki">Sonraki →</button>
          </div>
        </div>
        <button type="button" class="btn btn-sm tc-lb-kapat" aria-label="Kapat">✕</button>
        <button type="button" class="btn btn-danger btn-sm tc-lb-sil">🗑 Sil</button>
      </div>
    `);

    document.body.appendChild(kutu);
    document.body.classList.add("modal-acik");
    lightbox = kutu;

    qs(".tc-lb-kapat", kutu).addEventListener("click", lightboxKapat);
    if (!store.canWrite()) qs(".tc-lb-sil", kutu).hidden = true;
    qs(".tc-lb-sil", kutu).addEventListener("click", () => {
      const foto = fotolar[lightboxIndeks];
      if (foto) fotoSil(foto);
    });
    qs('[data-lb="onceki"]', kutu).addEventListener("click", () => lightboxKaydir(-1));
    qs('[data-lb="sonraki"]', kutu).addEventListener("click", () => lightboxKaydir(1));
    kutu.addEventListener("mousedown", (e) => { if (e.target === kutu) lightboxKapat(); });

    lightboxGoster();
    qs(".tc-lb-kapat", kutu).focus();
  }

  function lightboxGoster() {
    if (!lightbox) return;
    const foto = fotolar[lightboxIndeks];
    if (!foto) { lightboxKapat(); return; }

    qs(".tc-lb-img", lightbox).src = safeImageSrc(foto.dataUrl) || safeImageSrc(foto.thumb);
    const bilgi = [fmtDateTime(foto.ts), foto.by, foto.bytes ? fmtBytes(foto.bytes) : ""]
      .filter(Boolean).join(" · ");
    qs(".tc-lb-bilgi", lightbox).textContent = bilgi;
    qs(".tc-lb-sayac", lightbox).textContent = `${lightboxIndeks + 1} / ${fotolar.length}`;
    qs('[data-lb="onceki"]', lightbox).disabled = lightboxIndeks <= 0;
    qs('[data-lb="sonraki"]', lightbox).disabled = lightboxIndeks >= fotolar.length - 1;
  }

  function lightboxKaydir(adim) {
    const yeniIndeks = lightboxIndeks + adim;
    if (yeniIndeks < 0 || yeniIndeks >= fotolar.length) return;
    lightboxIndeks = yeniIndeks;
    lightboxGoster();
  }

  function lightboxKapat() {
    if (!lightbox) return;
    lightbox.remove();
    lightbox = null;
    document.body.classList.remove("modal-acik");
  }

  /* ================================================================
   * 8) SAĞLIK KAYITLARI
   * ============================================================== */
  const saglikForm = R("saglikForm");
  const saglikListe = R("saglikListe");
  const hTur = R("hTur");
  const hDurum = R("hDurum");
  const hSorunAlan = R("hSorunAlan");
  const hSorunEtiket = R("hSorunEtiket");
  const hSorun = R("hSorun");
  const hSorunBilgi = R("hSorunBilgi");
  const hBelirtiKutu = R("hBelirtiKutu");
  const hBelirtiGruplar = R("hBelirtiGruplar");
  const hBelirtiSayac = R("hBelirtiSayac");
  const hMudahale = R("hMudahale");
  const hNot = R("hNot");
  const hFotoInput = R("hFotoInput");
  const hFotoBilgi = R("hFotoBilgi");
  const hKural = R("hKural");
  const hKaydet = R("hKaydet");

  let saglikFotoDosya = null;                  // seçilen dosya kaybolmasın
  let saglikYuklendi = false;                  // ilk veri geldi mi?
  const seciliBelirti = new Set();            // seçilen belirti kimlikleri

  saglikListe.appendChild(iskelet(2));

  R("hFotoBtn").addEventListener("click", () => hFotoInput.click());
  hFotoInput.addEventListener("change", () => {
    saglikFotoDosya = hFotoInput.files?.[0] || null;
    hFotoBilgi.textContent = saglikFotoDosya
      ? `Seçildi: ${saglikFotoDosya.name}`
      : "Fotoğraf seçilmedi";
    hFotoBilgi.classList.toggle("tc-secildi", !!saglikFotoDosya);
  });

  /** Tür seçimine göre durum listesi (yalnız konuyla ilgili seçenekler) */
  function turDurumlari(tur) {
    if (tur === "Kuruma") {
      return HEALTH_STATUSES.filter((s) =>
        s === "Kuruma başladı" || s === "İlerliyor" ||
        s === "Tamamen kurudu" || s === "İyileşti"
      );
    }
    return HEALTH_STATUSES.filter((s) =>
      s !== "Kuruma başladı" && s !== "İlerliyor" && s !== "Tamamen kurudu"
    );
  }

  function durumSecenekleriniDoldur() {
    const liste = turDurumlari(hTur.value);
    const onceki = hDurum.value;
    hDurum.innerHTML = liste
      .map((t) => `<option value="${attr(t)}">${esc(t)}</option>`).join("");
    if (liste.includes(onceki)) hDurum.value = onceki;
  }

  /** Seçilen kayıt türüne göre hastalık / zararlı listesini doldurur */
  function sorunSecenekleriniDoldur() {
    const tur = hTur.value;
    const sorunlu = HASTALIK_GRUPLARI.includes(tur);
    hSorunAlan.hidden = !sorunlu;
    if (!sorunlu) {
      hSorun.innerHTML = "";
      hSorun.value = "";
      return;
    }
    hSorunEtiket.textContent = tur;
    const onceki = hSorun.value;
    const liste = HASTALIKLAR.filter((h) => h.grup === tur);
    hSorun.innerHTML =
      `<option value="">Seçiniz (isteğe bağlı)</option>` +
      liste.map((h) => `<option value="${attr(h.id)}">${esc(h.ad)}</option>`).join("");
    if (liste.some((h) => h.id === onceki)) hSorun.value = onceki;
    else hSorun.value = "";
  }

  /** Belirti düğmeleri (bir kez kurulur) */
  const belirtiDugmeleri = new Map();
  for (const grup of BELIRTI_GRUPLARI) {
    const liste = BELIRTILER.filter((b) => b.grup === grup);
    if (!liste.length) continue;

    const blok = yeni("div", "ts-grup");
    blok.appendChild(yeni("h3", "ts-grup-ad", grup));

    const izgara = yeni("div", "ts-chip-izgara");
    for (const b of liste) {
      const btn = yeni("button", "ts-chip");
      btn.type = "button";
      btn.dataset.belirti = b.id;
      btn.setAttribute("aria-pressed", "false");

      const onay = yeni("span", "ts-chip-onay", "✓");
      onay.setAttribute("aria-hidden", "true");
      btn.append(onay, yeni("span", "ts-chip-yazi", b.ad));

      btn.addEventListener("click", () => belirtiDegistir(b.id));
      izgara.appendChild(btn);
      belirtiDugmeleri.set(b.id, btn);
    }
    blok.appendChild(izgara);
    hBelirtiGruplar.appendChild(blok);
  }

  function belirtiDegistir(id) {
    if (seciliBelirti.has(id)) seciliBelirti.delete(id);
    else seciliBelirti.add(id);
    const btn = belirtiDugmeleri.get(id);
    if (btn) {
      const acik = seciliBelirti.has(id);
      btn.classList.toggle("secili", acik);
      btn.setAttribute("aria-pressed", acik ? "true" : "false");
    }
    hBelirtiSayac.textContent = `${seciliBelirti.size} seçildi`;
  }

  function belirtileriTemizle() {
    seciliBelirti.clear();
    for (const btn of belirtiDugmeleri.values()) {
      btn.classList.remove("secili");
      btn.setAttribute("aria-pressed", "false");
    }
    hBelirtiSayac.textContent = "0 seçildi";
  }

  /** Seçilen hastalık / zararlı bilgi kartı */
  function sorunBilgisiniCiz() {
    const h = hSorun.value ? hastalikBul(hSorun.value) : null;
    if (!h) {
      hSorunBilgi.hidden = true;
      hSorunBilgi.innerHTML = "";
      return;
    }
    const gm = grupMeta(h.grup);
    const belirtiAdlari = (h.belirtiler || []).map(belirtiAdi).filter(Boolean);
    hSorunBilgi.hidden = false;
    hSorunBilgi.innerHTML = `
      <div class="tc-hastalik-kart">
        <div class="tc-hastalik-ust">
          <span class="tc-hastalik-buyuk" aria-hidden="true">${esc(h.ikon || gm.ikon)}</span>
          <div class="tc-hastalik-ad-kutu">
            <strong>${esc(h.ad)}</strong>
            <span class="tc-hastalik-etken">${esc(gm.ikon)} ${esc(h.grup)}${h.etken ? " · " + esc(h.etken) : ""}</span>
          </div>
        </div>
        <p class="tc-hastalik-kisa">${esc(h.kisa || "")}</p>
        ${belirtiAdlari.length ? `
        <p class="tc-hastalik-belirti-listesi"><b>Sık görülen belirtiler:</b>
          ${belirtiAdlari.map((x) => `<span>${esc(x)}</span>`).join("")}</p>` : ""}
        ${(h.bakim || []).length ? `
        <details class="tc-hastalik-bakim">
          <summary>Ne yapılabilir?</summary>
          <ul>${h.bakim.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </details>` : ""}
      </div>`;
  }

  function turDegisti() {
    durumSecenekleriniDoldur();
    sorunSecenekleriniDoldur();
    sorunBilgisiniCiz();
    kuralIpucunuYaz();
  }

  function kuralIpucunuYaz() {
    const hedef = saglikDurumKurali(hTur.value, hDurum.value);
    const suAn = statusOf(agac);
    if (!hedef) {
      hKural.textContent = "Bu seçim ağacın genel durumunu değiştirmez.";
      hKural.className = "tc-kural-ipucu";
    } else if (hedef === suAn) {
      hKural.textContent = `Ağacın genel durumu zaten "${hedef}".`;
      hKural.className = "tc-kural-ipucu";
    } else {
      hKural.textContent =
        `Kaydettiğinizde ağacın genel durumunu "${hedef}" yapmayı önereceğiz.`;
      hKural.className = "tc-kural-ipucu tc-uyari";
    }
  }
  hTur.addEventListener("change", turDegisti);
  hDurum.addEventListener("change", kuralIpucunuYaz);
  hSorun.addEventListener("change", sorunBilgisiniCiz);
  durumSecenekleriniDoldur();
  sorunSecenekleriniDoldur();
  sorunBilgisiniCiz();
  kuralIpucunuYaz();

  // Sağlık kaydı yazılamadan fotoğrafı yüklenmişse, tekrar denemede
  // AYNI fotoğraf ikinci kez yüklenmesin diye kimliği saklanır
  let yuklenenSaglikFoto = null;   // { dosya, id }

  function saglikFormunuTemizle() {
    hSorun.value = "";
    hSorunBilgi.hidden = true;
    hSorunBilgi.innerHTML = "";
    belirtileriTemizle();
    if (hBelirtiKutu) hBelirtiKutu.open = false;
    hMudahale.value = "";
    hNot.value = "";
    saglikFotoDosya = null;
    yuklenenSaglikFoto = null;
    hFotoInput.value = "";
    hFotoBilgi.textContent = "Fotoğraf seçilmedi";
    hFotoBilgi.classList.remove("tc-secildi");
    kuralIpucunuYaz();
  }

  saglikForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (hKaydet.disabled) return;

    hKaydet.disabled = true;
    const eskiYazi = hKaydet.textContent;
    hKaydet.textContent = "Kaydediliyor…";

    try {
      // 1) Varsa fotoğrafı önce yükle (ayrı koleksiyona)
      let photoId = null;
      if (saglikFotoDosya && yuklenenSaglikFoto?.dosya === saglikFotoDosya) {
        photoId = yuklenenSaglikFoto.id;               // önceki denemede yüklendi
      } else if (saglikFotoDosya) {
        try {
          const kucuk = await compressImage(saglikFotoDosya, {
            maxEdge: 1280, quality: 0.72, maxBytes: FOTO_HEDEF_BAYT
          });
          const thumb = await makeThumb(kucuk.dataUrl, 160);
          const kayit = await store.addPhoto(code, {
            dataUrl: kucuk.dataUrl,
            thumb,
            note: `${hTur.value} kaydı`
          });
          photoId = kayit?.id || null;
          if (photoId) yuklenenSaglikFoto = { dosya: saglikFotoDosya, id: photoId };
        } catch (err) {
          console.error("[treeCard] Sağlık fotoğrafı eklenemedi:", err);
          const devam = await confirmDialog(
            `Fotoğraf eklenemedi (${err?.message || "bilinmeyen hata"}). ` +
            `Kayıt fotoğrafsız olarak eklensin mi?`,
            { okText: "Fotoğrafsız kaydet", cancelText: "Vazgeç" }
          );
          if (!devam) {
            hKaydet.disabled = false;
            hKaydet.textContent = eskiYazi;
            return;
          }
        }
      }

      // 2) Sağlık kaydı
      const tur = hTur.value;
      const durumDegeri = hDurum.value;
      const secilenHastalik = hSorun.value ? hastalikBul(hSorun.value) : null;
      const belirtiAdlari = Array.from(seciliBelirti).map(belirtiAdi).filter(Boolean);
      const nedenParcalari = [];
      if (secilenHastalik) nedenParcalari.push(secilenHastalik.ad);
      if (belirtiAdlari.length) nedenParcalari.push(belirtiAdlari.join(", "));
      const neden = nedenParcalari.join(" — ");
      await store.addHealth(code, {
        type: tur,
        status: durumDegeri,
        reason: neden || null,
        action: hMudahale.value.trim() || null,
        note: hNot.value.trim() || null,
        photoId
      });

      // Kayıt YAZILDI: form hemen temizlenir. Sonraki adımlardan biri
      // hata verse bile kullanıcı "Kaydı Ekle"ye tekrar basıp aynı kaydı
      // ikinci kez eklemesin (eskiden form dolu kalıyor, kopya oluşuyordu).
      saglikFormunuTemizle();
      toast("Sağlık kaydı eklendi.", "ok");

      try {
        await store.addHistory(code, {
          action: HISTORY_ACTIONS.HEALTH,
          note: `${tur} — ${durumDegeri}` + (neden ? ` · ${neden}` : "")
        });
      } catch (err) {
        console.error("[treeCard] Sağlık kaydının geçmiş girdisi yazılamadı:", err);
      }

      // 3) Seçilen hastalık / zararlı ağacın kaydına işlenir
      if (secilenHastalik && durumDegeri !== "İyileşti" && agac?.disease !== secilenHastalik.id) {
        try {
          await store.setTreeField(code, "disease", secilenHastalik.id);
        } catch (err) {
          console.error("[treeCard] Hastalık alanı kaydedilemedi:", err);
          toast(err?.message || "Hastalık bilgisi ağaca işlenemedi.", "err");
        }
      }

      // 4) Genel durum önerisi — habersiz DEĞİŞTİRMEZ, sorar
      const hedef = saglikDurumKurali(tur, durumDegeri);
      const suAn = statusOf(agac);
      if (hedef && hedef !== suAn && !kapandi) {
        const onay = await confirmDialog(
          `Bu kayda göre ağacın genel durumu "${suAn}" yerine "${hedef}" olmalı. ` +
          `Durum güncellensin mi?`,
          { okText: "Evet, güncelle", cancelText: "Hayır, kalsın" }
        );
        if (onay) {
          try {
            await store.setTreeField(code, "status", hedef);   // geçmişe kendi yazar
            if (hedef === "Sağlıklı" && agac?.disease) {
              await store.setTreeField(code, "disease", null);
            }
            toast(`Ağacın durumu "${hedef}" olarak güncellendi.`, "ok");
          } catch (err) {
            console.error("[treeCard] Durum güncellenemedi:", err);
            toast(err?.message || "Ağacın durumu güncellenemedi.", "err");
          }
        }
      }
    } catch (err) {
      console.error("[treeCard] Sağlık kaydı hatası:", err);
      toast(err?.message || "Kayıt eklenemedi.", "err");
    } finally {
      hKaydet.disabled = false;
      hKaydet.textContent = eskiYazi;
    }
  });

  function saglikCiz() {
    // Veri gelmeden "kayıt yok" yazmayalım; iskelet dursun
    if (!saglikYuklendi) return;

    saglikListe.replaceChildren();
    R("saglikSayac").textContent = saglikKayitlari.length ? `(${saglikKayitlari.length})` : "";

    if (!saglikKayitlari.length) {
      saglikListe.appendChild(bosDurum(
        "🩺",
        "Kayıt yok",
        "Bu ağaç için henüz sağlık kaydı girilmemiş."
      ));
      return;
    }

    const baslik = yeni("h3", "tc-alt-baslik", `Kayıtlar (${saglikKayitlari.length})`);
    saglikListe.appendChild(baslik);

    const saglikSb = sayfayaBol(saglikKayitlari, saglikSayfa, SAGLIK_SAYFA);
    saglikSayfa = saglikSb.sayfa;

    for (const kayit of saglikSb.parca) {
      const kutu = yeni("article", "tc-saglik-kayit");

      const ust = yeni("div", "tc-saglik-ust");
      const rozet = yeni("span", "badge", kayit.type || "Kayıt");
      rozet.classList.add(kayit.type === "Kuruma" ? "badge-warn" : "badge-danger");
      ust.appendChild(rozet);
      ust.appendChild(yeni("strong", null, kayit.status || "—"));
      ust.appendChild(yeni("span", "dim", fmtDateTime(kayit.ts)));
      kutu.appendChild(ust);

      const bilgiler = [
        ["Belirti / Neden", kayit.reason],
        ["Müdahale", kayit.action],
        ["Not", kayit.note],
        ["Kaydeden", kayit.by]
      ];
      const dl = yeni("dl", "tc-saglik-detay");
      for (const [ad, deger] of bilgiler) {
        if (!deger) continue;
        dl.appendChild(yeni("dt", null, ad));
        dl.appendChild(yeni("dd", null, deger));
      }
      if (dl.childElementCount) kutu.appendChild(dl);

      // Kayda bağlı fotoğraf (varsa)
      if (kayit.photoId) {
        const foto = fotolar.find((f) => f.id === kayit.photoId);
        if (foto) {
          const btn = yeni("button", "tc-saglik-foto");
          btn.type = "button";
          btn.setAttribute("aria-label", "Kayda ait fotoğrafı büyüt");
          const img = document.createElement("img");
          img.src = safeImageSrc(foto.thumb) || safeImageSrc(foto.dataUrl);
          img.alt = "Hastalık kaydı fotoğrafı";
          img.loading = "lazy";
          btn.appendChild(img);
          btn.addEventListener("click", () => {
            const i = fotolar.indexOf(foto);
            if (i >= 0) lightboxAc(i);
          });
          kutu.appendChild(btn);
        }
      }

      const sil = yeni("button", "btn btn-sm btn-ghost tc-kayit-sil", "🗑 Kaydı sil");
      sil.type = "button";
      sil.dataset.noprint = "";
      sil.addEventListener("click", async () => {
        const onay = await confirmDialog(
          "Bu sağlık kaydı silinsin mi? Bu işlem geri alınamaz.",
          { okText: "Sil", cancelText: "Vazgeç", danger: true }
        );
        if (!onay) return;
        try {
          await store.deleteHealth(code, kayit.id);
          await store.addHistory(code, {
            action: HISTORY_ACTIONS.HEALTH,
            note: `Sağlık kaydı silindi (${kayit.type || "—"} · ${kayit.status || "—"})`
          });
          toast("Kayıt silindi.", "ok");
        } catch (err) {
          toast(err?.message || "Kayıt silinemedi.", "err");
        }
      });
      kutu.appendChild(sil);

      saglikListe.appendChild(kutu);
    }

    const saglikAlt = sayfaAltligi(saglikSb, saglikKayitlari.length, "kayıt", (n) => {
      saglikSayfa = n;
      saglikCiz();
      baslik.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    if (saglikAlt) saglikListe.appendChild(saglikAlt);
  }

  /* ================================================================
   * 9) GEÇMİŞ
   * ============================================================== */
  const gecmisKutu = R("gecmisKutu");

  gecmisKutu.appendChild(iskelet(3));

  function gecmisCiz() {
    // Veri gelmeden "Geçmiş boş" yazma; iskelet dursun.
    if (!gecmisYuklendi) return;

    gecmisKutu.replaceChildren();

    if (!gecmisKayitlari.length) {
      // Dinleyici hata alırsa arka uç da boş liste gönderir — yani
      // "kayıt yok" ile "kayda ulaşılamadı" buradan ayırt EDİLEMEZ.
      // O yüzden kesin konuşmuyoruz ve kullanıcıya her hâlükârda
      // yeniden deneme yolu bırakıyoruz.
      const kutu = bosDurum(
        "🕘",
        "Geçmiş boş",
        "Bu ağaçta bir değişiklik yaptığınızda burada tarih tarih görünecek. " +
        "Kayıt olması gerektiğini düşünüyorsanız bağlantı sorunu olabilir; " +
        "aşağıdan yeniden deneyin. (Kayıtlar silinmez.)"
      );
      const yeniden = yeni("button", "btn mt-3", "Yeniden yükle");
      yeniden.type = "button";
      yeniden.addEventListener("click", gecmisAboneligiYenile);
      kutu.appendChild(yeniden);
      gecmisKutu.appendChild(kutu);
      return;
    }

    const gecmisSb = sayfayaBol(gecmisKayitlari, gecmisSayfa, GECMIS_SAYFA);
    gecmisSayfa = gecmisSb.sayfa;
    const gosterilecek = gecmisSb.parca;

    const sar = yeni("div", "tablewrap");
    const tablo = yeni("table", "table tc-gecmis");

    const thead = document.createElement("thead");
    const trh = document.createElement("tr");
    for (const b of ["Tarih", "İşlem", "Alan", "Değişiklik", "Not", "Kim"]) {
      trh.appendChild(yeni("th", null, b));
    }
    thead.appendChild(trh);
    tablo.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const k of gosterilecek) {
      const tr = document.createElement("tr");

      tr.appendChild(yeni("td", "nowrap", fmtDateTime(k.ts) || "—"));
      tr.appendChild(yeni("td", null, k.action || "—"));
      tr.appendChild(yeni("td", null, k.field ? fieldLabel(k.field) : "—"));

      const degisim = document.createElement("td");
      if (k.field) {
        degisim.appendChild(yeni("span", "tc-eski", degerMetni(k.from)));
        degisim.appendChild(yeni("span", "tc-ok", " → "));
        degisim.appendChild(yeni("span", "tc-yeni", degerMetni(k.to)));
      } else {
        degisim.textContent = "—";
      }
      tr.appendChild(degisim);

      // Not sütunu: alan değişimlerinde not zaten "eski → yeni" der, tekrar etmeyelim
      tr.appendChild(yeni("td", null, k.field ? "" : (k.note || "—")));
      tr.appendChild(yeni("td", null, k.by || "—"));

      tbody.appendChild(tr);
    }
    tablo.appendChild(tbody);
    sar.appendChild(tablo);
    gecmisKutu.appendChild(sar);

    const gecmisAlt = sayfaAltligi(gecmisSb, gecmisKayitlari.length, "kayıt", (n) => {
      gecmisSayfa = n;
      gecmisCiz();
      gecmisKutu.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    if (gecmisAlt) gecmisKutu.appendChild(gecmisAlt);
  }

  /* ================================================================
   * 10) SEKMELER (mobil) — masaüstünde CSS hepsini yan yana gösterir
   * ============================================================== */
  const sekmeler = qsa(".tc-sekme", kok);

  function sekmeSec(ad) {
    kok.dataset.aktif = ad;
    for (const s of sekmeler) {
      s.setAttribute("aria-selected", s.dataset.sekme === ad ? "true" : "false");
      s.classList.toggle("secili", s.dataset.sekme === ad);
    }
  }

  for (const s of sekmeler) {
    s.addEventListener("click", () => sekmeSec(s.dataset.sekme));
  }
  sekmeSec("genel");

  /* ================================================================
   * 10b) YETKİ — yalnızca görüntüleme yetkisi olan kullanıcı
   * Düzenleme düğmeleri gizlenir, alanlar kilitlenir. Eskiden her şey
   * düzenlenebilir görünüyor, her dokunuşta "yetkiniz yok" hatası
   * çıkıyor ve karttan çıkarken "kaydedilemedi" uyarısı geliyordu.
   * ============================================================== */
  const saltOkunurBant = R("saltOkunur");
  let sonYetki = null;

  function yetkiyiUygula() {
    const yazabilir = store.canWrite();
    if (yazabilir === sonYetki) return;
    sonYetki = yazabilir;
    kok.toggleAttribute("data-salt-okunur", !yazabilir);
    saltOkunurBant.hidden = yazabilir;
    const kilitlenecek = qsa(
      '[data-rol="gruplar"] button, [data-rol="alanlar"] input, [data-rol="alanlar"] select, ' +
      '[data-rol="alanlar"] textarea, [data-rol="alanlar"] button, textarea[data-alan="notes"]',
      kok
    );
    for (const e of kilitlenecek) e.disabled = !yazabilir;
  }
  yetkiyiUygula();

  /* ================================================================
   * 11) GEZİNME (önceki / sonraki / kapat)
   * ============================================================== */
  const oncekiKod = neighborCode(code, -1);
  const sonrakiKod = neighborCode(code, 1);
  const oncekiBtn = R("onceki");
  const sonrakiBtn = R("sonraki");

  function gezinmeKur(btn, hedef, yon) {
    const kodEl = R(yon === -1 ? "oncekiKod" : "sonrakiKod");
    if (kodEl) kodEl.textContent = hedef || "—";
    if (!hedef) {
      btn.disabled = true;
      btn.title = yon === -1
        ? `${bahce.name} bahçesinin ilk ağacındasınız.`
        : `${bahce.name} bahçesinin son ağacındasınız.`;
      return;
    }
    btn.title = hedef;
    btn.addEventListener("click", () => git("#/agac/" + hedef));
  }
  gezinmeKur(oncekiBtn, oncekiKod, -1);
  gezinmeKur(sonrakiBtn, sonrakiKod, 1);

  R("konum").textContent =
    `${bahce.name} · ${p.row}. sıra (${aralik ? aralik.count : 0} ağaç) · ` +
    `sıradaki ${siraIci}. ağaç`;

  /**
   * Başka bir adrese giderken önce kaydedilmemişleri yazar.
   *
   * DAİMA replace: ağaç kartından çıkılan her yer (sonraki/önceki ağaç,
   * haritaya dönüş) tarayıcı geçmişinde YENİ kayıt açsaydı, "Sonraki Ağaç"
   * ile 40 ağaç gezen çiftçi Android geri tuşuna bastığında haritaya değil
   * 39. ağaca dönerdi; haritaya varmak için 40 kez basması gerekirdi.
   * replace ile geçmişte tek bir "ağaç kartı" kaydı durur ve geri tuşu
   * doğrudan gelinen yere (haritaya) götürür.
   */
  async function git(hash) {
    const tamam = await ayrilmayaHazirla();
    if (!tamam) return;
    // "Haritadan geldim" bilgisi ağaçtan ağaca geçerken korunur
    const haritadan = history.state?.haritadan;
    navigate(hash, { replace: true, state: haritadan ? { haritadan } : null });
  }

  /**
   * Karttan ayrılmadan önce: kaydedilmemişleri yaz, geçersiz değer
   * varsa kullanıcıya sor. (Eski sürümde her şey sessizce siliniyordu.)
   * @returns {Promise<boolean>} ayrılmak serbest mi?
   */
  async function ayrilmayaHazirla() {
    if (kirli.size) await kirlileriKaydet();
    if (!kirli.size) return true;

    const alanAdlari = Array.from(kirli).map((f) => fieldLabel(f)).join(", ");
    return confirmDialog(
      `Şu alanlar kaydedilemedi: ${alanAdlari}. ` +
      `Değerleri düzeltmeden çıkarsanız bu bilgiler kaybolur. Yine de çıkılsın mı?`,
      { okText: "Çık", cancelText: "Kartta kal", danger: true }
    );
  }

  /**
   * Haritaya dön: kart haritadan açıldıysa GERİ gidilir (geçmişte harita
   * zaten bir altta duruyor). Eskiden yeni bir harita kaydı yazılıyordu;
   * geçmiş [harita, harita] olunca Android geri tuşu bir şey yapmıyor gibi
   * görünüyor, haritadan çıkmak için defalarca basmak gerekiyordu.
   */
  async function haritayaGit() {
    const hedef = "#/bahce/" + p.gardenId;
    if (history.state?.haritadan === hedef && history.length > 1) {
      const tamam = await ayrilmayaHazirla();
      if (!tamam) return;
      history.back();
      return;
    }
    git(hedef);
  }
  R("haritaya").addEventListener("click", haritayaGit);
  R("kapat").addEventListener("click", haritayaGit);

  // Hızlı kaydet / kaydet ve haritaya dön
  R("hizliKaydet").addEventListener("click", async () => {
    gecikmeliKaydet.cancel();
    const tamam = await kirlileriKaydet();
    if (tamam) {
      toast("Ağaç bilgileri kaydedildi.", "ok");
      kayitDurumu("kaydedildi");
    }
  });
  R("kaydetDon").addEventListener("click", async () => {
    gecikmeliKaydet.cancel();
    const tamam = await kirlileriKaydet();
    if (!tamam) return;
    toast("Kaydedildi. Haritaya dönülüyor…", "ok");
    await haritayaGit();
  });

  // Karartılmış arka plana tıklayınca kapat (içeri tıklamalar etkilemez)
  function arkaplanTiklandi(e) {
    if (e.target === container) R("kapat").click();
  }
  container.addEventListener("click", arkaplanTiklandi);

  /* --- Klavye: sol/sağ ok ile ağaçlar arasında gezin -------------- */
  function klavye(e) {
    if (lightbox) {
      if (e.key === "Escape") { e.preventDefault(); lightboxKapat(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); lightboxKaydir(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); lightboxKaydir(1); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); R("kapat").click(); return; }
    if (e.altKey || e.metaKey) return;
    if (e.ctrlKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      if (e.key === "ArrowLeft" && oncekiKod) git("#/agac/" + oncekiKod);
      if (e.key === "ArrowRight" && sonrakiKod) git("#/agac/" + sonrakiKod);
      return;
    }
    if (e.ctrlKey) return;

    // Yazı yazarken ok tuşları imleci hareket ettirsin
    const hedef = e.target;
    if (hedef && hedef.closest && hedef.closest("input, textarea, select, [contenteditable]")) return;

    if (e.key === "ArrowLeft" && oncekiKod) { e.preventDefault(); git("#/agac/" + oncekiKod); }
    if (e.key === "ArrowRight" && sonrakiKod) { e.preventDefault(); git("#/agac/" + sonrakiKod); }
  }
  document.addEventListener("keydown", klavye);

  /* --- Sayfa kapatılırken uyarı ---------------------------------- */
  function ayrilmaUyarisi(e) {
    if (!kirli.size) return;
    e.preventDefault();
    e.returnValue = "";                      // tarayıcı kendi uyarısını gösterir
    return "";
  }
  window.addEventListener("beforeunload", ayrilmaUyarisi);

  /* ================================================================
   * 12) YAZDIRMA KÜNYESİ
   * ============================================================== */
  const yazdirAlan = R("yazdirAlan");

  function kunyeHazirla() {
    yazdirAlan.replaceChildren();

    const bas = yeni("div", "tc-kunye-bas");
    bas.appendChild(yeni("h1", null, `${code} — Ağaç Künyesi`));
    bas.appendChild(yeni(
      "p", null,
      `${bahce.name} · ${p.row}. sıra · sıradaki ${siraIci}. ağaç (ızgara sütunu ${p.col})`
    ));
    yazdirAlan.appendChild(bas);

    const satirlar = [
      ["Durum", statusOf(agac)],
      ["Cinsiyet", agac?.gender],
      ["Aşı durumu", agac?.grafted],
      ["Ürün durumu", agac?.product],
      ["Hastalık", agac?.disease ? hastalikAdi(agac.disease) : null],
      ["Dikim yılı", agac?.plantYear],
      ["Anaç", agac?.rootstock],
      ["Aşı çeşidi", agac?.variety],
      ["Dikim mesafesi", agac?.spacing],
      ["Boy (m)", sayiGoster("height", agac?.height)],
      ["Gövde çapı (cm)", sayiGoster("trunk", agac?.trunk)],
      ["Taç genişliği (m)", sayiGoster("crown", agac?.crown)],
      ["Durum puanı", agac?.score],
      ["Hasat (kg)", sayiGoster("harvestKg", agac?.harvestKg)],
      ["GPS konumu", agac?.gps],
      ["Favori", agac?.favorite ? "Evet" : "Hayır"],
      // Fotoğraflar henüz indirilmediyse (sekme açılmadı) sayaç kullanılır
      ["Fotoğraf sayısı", fotoYuklendi ? fotolar.length : (Number(agac?.photoCount) || 0)],
      ["Sağlık kaydı", saglikKayitlari.length],
      ["Son güncelleme", agac?.updatedAt ? fmtDateTime(agac.updatedAt) : null],
      ["Güncelleyen", agac?.updatedBy]
    ];

    const tablo = yeni("table", "tc-kunye-tablo");
    const tbody = document.createElement("tbody");
    for (const [ad, deger] of satirlar) {
      const tr = document.createElement("tr");
      tr.appendChild(yeni("th", null, ad));
      tr.appendChild(yeni("td", null, degerMetni(deger === "" ? null : deger)));
      tbody.appendChild(tr);
    }
    tablo.appendChild(tbody);
    yazdirAlan.appendChild(tablo);

    if (agac?.notes) {
      const not = yeni("div", "tc-kunye-not");
      not.appendChild(yeni("h2", null, "Not"));
      not.appendChild(yeni("p", null, agac.notes));
      yazdirAlan.appendChild(not);
    }

    if (saglikKayitlari.length) {
      const bolum = yeni("div", "tc-kunye-saglik");
      bolum.appendChild(yeni("h2", null, "Son sağlık kayıtları"));
      const ul = document.createElement("ul");
      for (const k of saglikKayitlari.slice(0, 5)) {
        ul.appendChild(yeni("li", null,
          `${fmtDateTime(k.ts)} — ${k.type || "—"} / ${k.status || "—"}` +
          (k.action ? ` · Müdahale: ${k.action}` : "")
        ));
      }
      bolum.appendChild(ul);
      yazdirAlan.appendChild(bolum);
    }

    const enYeniFoto = fotolar[0];
    if (enYeniFoto) {
      const src = safeImageSrc(enYeniFoto.dataUrl) || safeImageSrc(enYeniFoto.thumb);
      if (src) {
        const kutu = yeni("div", "tc-kunye-foto");
        const img = document.createElement("img");
        img.src = src;
        img.alt = "Ağaç fotoğrafı";
        kutu.appendChild(img);
        kutu.appendChild(yeni("p", "dim", `Fotoğraf: ${fmtDateTime(enYeniFoto.ts)}`));
        yazdirAlan.appendChild(kutu);
      }
    }

    yazdirAlan.appendChild(yeni(
      "p", "tc-kunye-alt",
      `Fıstık Bahçesi Takip · yazdırma tarihi ${fmtDateTime(new Date().toISOString())}`
    ));
  }

  R("yazdir").addEventListener("click", async () => {
    if (kirli.size) await kirlileriKaydet();
    kunyeHazirla();
    window.print();
  });

  function yazdirmaOncesi() { kunyeHazirla(); }
  window.addEventListener("beforeprint", yazdirmaOncesi);

  /* ================================================================
   * 13) CANLI ABONELİKLER
   * ============================================================== */
  const cikislar = [];

  cikislar.push(store.subscribeTrees((agaclar) => {
    if (kapandi) return;
    yetkiyiUygula();                     // rol, ağaç verisinden önce belli olur
    const t = agaclar?.get?.(code) || null;
    if (t === agac) return;              // gerçekten değişmediyse dokunma
    agaciUygula(t);
    kuralIpucunuYaz();
  }));

  /* Fotoğraf ve geçmiş abonelikleri "yeniden dene" ile kurulabilsin diye
     ayrı tutuluyor: dinleyici hata alıp boş liste gönderdiğinde kullanıcı
     sayfayı yenilemeden tekrar bağlanabilsin. */
  let fotoCikis = null;
  let gecmisCikis = null;

  function fotoAbonelikKur() {
    fotoCikis = store.subscribePhotos(code, (liste) => {
      if (kapandi) return;
      fotolar = Array.isArray(liste) ? liste : [];
      fotoYuklendi = true;
      fotolariCiz();
      elleEklenmeyiUygula();   // kayıt geldiyse kaldırma kilitlenir
      saglikCiz();                        // sağlık kayıtlarındaki fotoğraflar için
      if (lightbox) lightboxGoster();
    });
  }

  function gecmisAbonelikKur() {
    gecmisCikis = store.subscribeHistory(code, (liste) => {
      if (kapandi) return;
      gecmisKayitlari = Array.isArray(liste) ? liste : [];
      gecmisYuklendi = true;
      gecmisCiz();
      elleEklenmeyiUygula();
    });
  }

  function fotoAboneligiYenile() {
    if (kapandi) return;
    try { fotoCikis?.(); } catch { /* önemsiz */ }
    fotoCikis = null;
    fotoYuklendi = false;
    galeri.replaceChildren(iskelet(2));    // "boş" değil, "yükleniyor" göster
    fotoAbonelikKur();
  }

  function gecmisAboneligiYenile() {
    if (kapandi) return;
    try { gecmisCikis?.(); } catch { /* önemsiz */ }
    gecmisCikis = null;
    gecmisYuklendi = false;
    gecmisKutu.replaceChildren(iskelet(3));
    gecmisAbonelikKur();
  }

  /* Fotoğraflar ancak Fotoğraf veya Sağlık bölümü EKRANA GELİNCE
     indirilir. Her fotoğraf yüzlerce KB'tır; kartı yalnızca durum
     işaretlemek için açan kullanıcı için hepsini indirmek ücretsiz
     planın aylık veri kotasını boşuna harcıyordu. Masaüstünde bölümler
     yan yana olduğu için hemen, telefonda sekmeye dokununca yüklenir. */
  let fotoGozcu = null;
  const fotoBolumleri = qsa('.tc-bolum[data-bolum="foto"], .tc-bolum[data-bolum="saglik"]', kok);
  if (typeof IntersectionObserver === "function" && fotoBolumleri.length) {
    fotoGozcu = new IntersectionObserver((girdiler) => {
      if (!girdiler.some((g) => g.isIntersecting)) return;
      fotoGozcu?.disconnect();
      fotoGozcu = null;
      if (!kapandi && !fotoCikis) fotoAbonelikKur();
    }, { rootMargin: "200px" });
    fotoBolumleri.forEach((b) => fotoGozcu.observe(b));
  } else {
    fotoAbonelikKur();
  }
  gecmisAbonelikKur();
  cikislar.push(() => { fotoGozcu?.disconnect(); fotoGozcu = null; });

  // cleanup her ikisini de EN SON hâliyle kapatsın (yenilenmiş olabilirler)
  cikislar.push(() => { fotoCikis?.(); fotoCikis = null; });
  cikislar.push(() => { gecmisCikis?.(); gecmisCikis = null; });

  cikislar.push(store.subscribeHealth(code, (liste) => {
    if (kapandi) return;
    saglikKayitlari = Array.isArray(liste) ? liste : [];
    saglikYuklendi = true;
    saglikCiz();
    elleEklenmeyiUygula();
  }));

  // İlk çizim: elimizde ne varsa onunla başla (abonelikler hemen tazeleyecek)
  agaciUygula(agac);

  /* ================================================================
   * 14) TEMİZLİK — bellek sızıntısı kalmasın
   * ============================================================== */
  return function cleanup() {
    kapandi = true;
    container.classList.remove("tc-modal-kap");
    document.body.classList.remove("tc-modal-acik");
    container.removeEventListener("click", arkaplanTiklandi);

    // Kaydedilmemiş bir şey varsa son bir kez yazmayı dene
    if (kirli.size) {
      gecikmeliKaydet.cancel();
      kirlileriKaydet()
        .then((tamam) => {
          if (tamam) toast("Kaydedilmemiş değişiklikleriniz kaydedildi.", "ok");
          else toast("Bazı alanlar kaydedilemedi. Lütfen ağaç kartını tekrar açıp kontrol edin.", "warn");
        })
        .catch(() => {
          toast("Kaydedilmemiş değişiklikler yazılamadı.", "err");
        });
    } else {
      gecikmeliKaydet.cancel();
    }

    clearTimeout(kayitZaman);
    lightboxKapat();

    document.removeEventListener("keydown", klavye);
    window.removeEventListener("beforeunload", ayrilmaUyarisi);
    window.removeEventListener("beforeprint", yazdirmaOncesi);

    for (const cikis of cikislar) {
      try { cikis?.(); } catch (err) { console.warn("[treeCard] Abonelik kapatılamadı:", err); }
    }
    cikislar.length = 0;
  };
}

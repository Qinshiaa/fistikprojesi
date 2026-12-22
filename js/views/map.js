/**
 * views/map.js — Bahçe haritası (uygulamanın en çok kullanılan ekranı)
 * ------------------------------------------------------------------
 * Ne yapar?
 *   - Bahçenin ızgarasını layout.js'teki GERÇEK yerleşimden üretir.
 *     Kaç sıra, hangi sırada kaç ağaç, hangi sütundan başlıyor, yol
 *     nerede... hepsi tek kaynaktan gelir. Burada elle yazılmış tek
 *     bir sayı yoktur.
 *   - store.subscribeTrees ile CANLI dinler. Veri değiştiğinde tüm
 *     harita yeniden çizilmez; yalnızca DEĞİŞEN hücrenin veri
 *     öznitelikleri güncellenir (çok hücreli bahçede bu fark edilir).
 *   - Filtre/vurgulama, arama, toplu seçim, yakınlaştırma, desenli
 *     görünüm (renk körlüğü), açıklama paneli ve yazdırma içerir.
 *
 * ESKİ SÜRÜMÜN HATALARI — burada TEKRARLANMAZ:
 *   - "Sütunlar: 1 → 16" sabit metni yoktu artık; sütun sayısı ve
 *     yönler bahçeden gelir.
 *   - Sütun başlıkları ile hücreler AYNI ızgaraya konur; 1px'lik
 *     kümülatif kayma imkânsızdır.
 *   - Yön etiketleri kaydırma alanının DIŞINDADIR; harita sağa sola
 *     kaydırılınca ekrandan kaçmazlar.
 *   - Sınıf adları yönden bağımsızdır (.map-dir-left / -right), yani
 *     "east" yazıp içine GÜNEY basmak gibi bir çelişki yok.
 *   - Hücredeki küçük sayının ne olduğu (ızgara sütunu = kodun A
 *     bölümü) açıkça yazılıdır; sıra içi numarayla karıştırılmaz.
 *   - Kullanıcı metni asla ham basılmaz; hepsi esc()/textContent.
 *
 * Dışa aktarım sözleşmesi:
 *   export default function render(container, params) -> cleanup
 */

import {
  esc, attr, toast, confirmDialog, debounce, qs
} from "../util.js";

import {
  GARDENS, GARDEN_IDS,
  STATUSES, STATUSES_WITH_NONE, STATUS_NONE,
  GENDERS, GRAFTS, PRODUCTS,
  STATUS_META, GENDER_META,
  statusMeta, statusOf, genderOf, isRecorded,
  makeCode, hasTree, allCodes, gardenTotal, rowRange, rowColumns, ordinalInRow,
  isAddableCell, isManual, maxRows, maxCols
} from "../layout.js";

import {
  subscribeTrees, treesSnapshot, bulkSetField,
  addManualTree, deleteTree, storageInfo
} from "../store.js";
import { hastalikBul } from "../diseases.js";

/* ==================================================================
 * SABİTLER VE KÜÇÜK YARDIMCILAR
 * ================================================================ */

/** Hücre kenar uzunlukları (px). Varsayılan 44 = önerilen dokunma hedefi. */
const ZOOM_KADEMELERI = [26, 32, 38, 44, 52, 64];
const VARSAYILAN_ZOOM = 3;

const ANAHTAR = {
  zoom: "fistik.map.zoom",
  desen: "fistik.map.desen"
};

/** Toplu güncellemede değiştirilebilen alanlar */
const TOPLU_ALANLAR = [
  { field: "status",  label: "Durum",       list: STATUSES },
  { field: "gender",  label: "Cinsiyet",    list: GENDERS },
  { field: "grafted", label: "Aşı durumu",  list: GRAFTS },
  { field: "product", label: "Ürün durumu", list: PRODUCTS }
];

/** Aşı filtresinde "hiç girilmemiş" seçeneği için özel değer */
const ASI_BOS = "__bos__";

/**
 * Bahçe değiştirilerek yapılan aramada, yeni harita açıldığında
 * hangi ağacın vurgulanacağını taşır. Modül bellekte kaldığı için
 * iki render arasında yaşar.
 */
let bekleyenVurgu = null;

function ayarOku(anahtar, varsayilan) {
  try {
    const v = localStorage.getItem(anahtar);
    return v === null ? varsayilan : v;
  } catch {
    return varsayilan;
  }
}

function ayarYaz(anahtar, deger) {
  try { localStorage.setItem(anahtar, String(deger)); } catch { /* önemsiz */ }
}

function zoomOku() {
  const n = Number(ayarOku(ANAHTAR.zoom, VARSAYILAN_ZOOM));
  return Number.isInteger(n) && n >= 0 && n < ZOOM_KADEMELERI.length ? n : VARSAYILAN_ZOOM;
}

/**
 * Rotadan/parametreden bahçe kimliğini bulur.
 * app.js parametreyi hangi adla verirse versin çalışsın diye
 * birkaç olasılığa bakar, sonuncu çare olarak adres çubuğunu okur.
 * @param {object} params
 * @returns {string|null}
 */
function bahceBul(params) {
  const adaylar = [
    typeof params === "string" ? params : null,
    params?.gardenId, params?.id, params?.garden, params?.bahce,
    params?.[0], params?.[1]
  ];

  for (const aday of adaylar) {
    if (typeof aday !== "string") continue;
    const k = aday.trim().toUpperCase();
    if (GARDENS[k]) return k;
  }

  const m = String(location.hash || "").match(/#\/bahce\/([^/?#]+)/i);
  if (m) {
    const k = decodeURIComponent(m[1]).trim().toUpperCase();
    if (GARDENS[k]) return k;
  }
  return null;
}

/**
 * Kullanıcının yazdığı aramayı ağaç koduna çevirir.
 * Kabul edilen biçimler: "3-7", "3 7", "3/7", "S03-A07",
 * "B1-S03-A07", "B1S03A07"
 * @param {string} giris
 * @param {string} varsayilanBahce
 * @returns {{code:string,gardenId:string,row:number,col:number}|{hata:string}|null}
 */
function kodCoz(giris, varsayilanBahce) {
  const ham = String(giris ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!ham) return null;

  let bahce = varsayilanBahce;
  let kalan = ham;

  const bm = ham.match(/^B(\d+)/);
  if (bm && GARDENS["B" + bm[1]]) {
    bahce = "B" + bm[1];
    kalan = ham.slice(bm[0].length);
  }

  const sayilar = kalan.match(/\d+/g) || [];
  if (sayilar.length < 2) {
    return { hata: "Önce sıra, sonra ağaç numarasını yazın. Örnek: 3-7" };
  }

  const row = Number(sayilar[0]);
  const col = Number(sayilar[1]);
  const g = GARDENS[bahce];
  if (!g) return { hata: "Bahçe bulunamadı." };

  if (!(row >= 1 && row <= g.rows)) {
    return { hata: `${g.name} ${g.rows} sıralıdır. 1 ile ${g.rows} arasında bir sıra yazın.` };
  }
  if (!hasTree(bahce, row, col)) {
    const ar = rowRange(bahce, row);
    return {
      hata: ar && ar.count
        ? `${g.name} ${row}. sırada ${col}. sütunda ağaç yok. Bu sıra ${ar.start}-${ar.end}. sütunlar arasında.`
        : `${g.name} ${row}. sırada ağaç yok.`
    };
  }

  return { code: makeCode(bahce, row, col), gardenId: bahce, row, col };
}

/* ==================================================================
 * KABUK (statik HTML)
 * ================================================================ */

function bahceYokHtml() {
  const secenek = GARDEN_IDS.length
    ? GARDEN_IDS.map((id) =>
        `<a class="btn btn-primary" href="#/bahce/${attr(id)}">${esc(GARDENS[id].name)}</a>`
      ).join("")
    : `<a class="btn btn-primary" href="#/bahceler">Bahçeleri aç</a>`;

  return `
  <div class="map-view">
    <div class="panel">
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">🗺️</span>
        <h3>Bahçe bulunamadı</h3>
        <p>${GARDEN_IDS.length
          ? "Açmak istediğiniz bahçe tanımlı değil. Aşağıdan bir bahçe seçebilirsiniz."
          : "Henüz tanımlı bir bahçe yok. Bahçeler ekranından ilk bahçenizi oluşturun."}</p>
        <div class="btn-row" style="justify-content:center">
          ${secenek}
        </div>
      </div>
    </div>
  </div>`;
}

function secenekler(liste, ilkEtiket) {
  return `<option value="">${esc(ilkEtiket)}</option>` +
    liste.map((x) => `<option value="${attr(x)}">${esc(x)}</option>`).join("");
}

function kabukHtml(g) {
  const d = g.dir;

  return `
  <div class="map-view print-area">
  <div class="map-sol">

    <!-- ÜST BİLGİ ------------------------------------------------ -->
    <div class="panel map-head">
      <div class="row-between">
        <div class="row">
          <a class="btn btn-ghost btn-sm no-print" href="#/bahceler">← Bahçeler</a>
          <h1 class="map-title">🗺️ ${esc(g.name)} — Ağaç Haritası</h1>
          ${g.field
            ? `<a class="btn btn-sm" id="mapUyduLink" href="#/bahce/${attr(g.id)}">🛰️ Uydu görünümü</a>`
            : `<a class="btn btn-sm" id="mapUyduLink" href="#/bahce/${attr(g.id)}/uydu">🛰️ Uydu sınırı ekle</a>`}
        </div>
        <div class="btn-row no-print">
          ${GARDEN_IDS.map((id) => {
            const secili = id === g.id;
            return `<a class="btn btn-sm ${secili ? "btn-primary" : ""}"
                       href="#/harita?bahce=${attr(encodeURIComponent(id))}"
                       ${secili ? 'aria-current="page"' : ""}>${esc(GARDENS[id].name)}</a>`;
          }).join("")}
        </div>
      </div>

      <p class="map-dirline">
        <span class="badge">⬆ Üst: ${esc(d.top)}</span>
        <span class="badge">⬇ Alt: ${esc(d.bottom)}</span>
        <span class="badge">⬅ Sol: ${esc(d.left)}</span>
        <span class="badge">➡ Sağ: ${esc(d.right)}</span>
        <span class="badge badge-info">Sıralar: 1 → ${g.rows} (${esc(d.top)} → ${esc(d.bottom)})</span>
        <span class="badge badge-info">Sütunlar: 1 → ${g.cols} (${esc(d.left)} → ${esc(d.right)})</span>
      </p>

      <div class="cards map-summary">
        <div class="card">
          <span class="card-label">Toplam sıra</span>
          <strong>${g.rows}</strong>
          <span class="dim">${g.roadAfterRow ? `${g.roadAfterRow}. sıradan sonra yol var` : "Yol yok"}</span>
        </div>
        <div class="card">
          <span class="card-label">Toplam ağaç</span>
          <strong>${gardenTotal(g.id)}</strong>
          <span class="dim">Haritadaki gerçek ağaç sayısı</span>
        </div>
        <div class="card">
          <span class="card-label">Kayıtlı ağaç</span>
          <strong id="mapKayitli" class="skeleton">0</strong>
          <span class="dim" id="mapKayitliAlt">Yükleniyor…</span>
        </div>
        <div class="card">
          <span class="card-label">Kayıtsız ağaç</span>
          <strong id="mapKayitsiz" class="skeleton">0</strong>
          <span class="dim" id="mapKayitsizAlt">Henüz hiç bilgi girilmemiş</span>
        </div>
      </div>
    </div>

    <!-- ARAÇ ÇUBUĞU ---------------------------------------------- -->
    <div class="panel map-toolbar no-print">
      <div class="map-tools">
        <div class="field map-tool map-tool-ara">
          <label for="mapAra">Ağaç ara</label>
          <input id="mapAra" type="search" autocomplete="off" enterkeyhint="search"
                 placeholder="Örn. 3-7 veya B1-S03-A07">
          <p class="field-hint" id="mapAraIpucu" role="status">
            Sıra ve ağaç numarasını yazın; harita o ağaca kayar.
          </p>
        </div>

        <div class="field map-tool">
          <label for="mapFiltreCins">Cinsiyete göre</label>
          <select id="mapFiltreCins">${secenekler(GENDERS, "Tüm cinsiyetler")}</select>
        </div>

        <div class="field map-tool">
          <label for="mapFiltreAsi">Aşı durumuna göre</label>
          <select id="mapFiltreAsi">
            <option value="">Tüm aşı durumları</option>
            ${GRAFTS.map((x) => `<option value="${attr(x)}">${esc(x)}</option>`).join("")}
            <option value="${ASI_BOS}">Aşı bilgisi girilmemiş</option>
          </select>
        </div>
      </div>

      <div class="map-tool-alt">
        <div class="btn-row">
          <button type="button" class="btn btn-sm" id="mapZoomAz" aria-label="Haritayı küçült">➖ Küçült</button>
          <button type="button" class="btn btn-sm" id="mapZoomArt" aria-label="Haritayı büyüt">➕ Büyüt</button>
          <button type="button" class="btn btn-sm" id="mapFiltreTemizle">Filtreyi temizle</button>
          <button type="button" class="btn btn-sm" id="mapToplu" aria-pressed="false" hidden>☑️ Toplu seçim</button>
          <button type="button" class="btn btn-sm" id="mapEkle" aria-pressed="false" hidden>🌱 Ağaç ekle</button>
          <button type="button" class="btn btn-sm" id="mapYazdir">🖨️ Yazdır</button>
        </div>
        <label class="switch">
          <input type="checkbox" id="mapDesen">
          <span class="switch-track"></span>
          <span>Desenli görünüm</span>
        </label>
      </div>

      <p class="map-sayac dim" id="mapSayac" role="status"></p>
    </div>

    <!-- TOPLU İŞLEM ÇUBUĞU --------------------------------------- -->
    <div class="bulk-bar no-print" id="mapTopluCubuk" hidden>
      <div class="bulk-line">
        <strong id="mapSecimSayisi">0 ağaç seçili</strong>
        <span class="dim">Hücrelere dokunarak seçin. Sıra başlığına dokunmak o sıranın tamamını seçer.</span>
      </div>
      <div class="bulk-line bulk-uygula">
        <label class="sr-only" for="mapTopluAlan">Değiştirilecek bilgi</label>
        <select id="mapTopluAlan">
          ${TOPLU_ALANLAR.map((a) => `<option value="${attr(a.field)}">${esc(a.label)}</option>`).join("")}
        </select>
        <label class="sr-only" for="mapTopluDeger">Yeni değer</label>
        <select id="mapTopluDeger"></select>
        <button type="button" class="btn btn-primary" id="mapTopluUygula">Seçilenlere uygula</button>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-sm" id="mapTopluHepsi">Görünen ağaçların hepsini seç</button>
        <button type="button" class="btn btn-sm" id="mapTopluTemizle">Seçimi temizle</button>
        <button type="button" class="btn btn-sm" id="mapTopluKapat">Toplu seçimi kapat</button>
      </div>
    </div>

    <!-- HARİTA ---------------------------------------------------- -->
    <div class="panel map-panel">
      <button type="button" class="btn btn-primary map-tam-cik no-print" id="mapTamEkranCik">✕ Tam Ekrandan Çık</button>
      <!-- Toplu kip açıkken haritanın üstünde KALICI uyarı: yoksa kullanıcı
           ağaca dokunup kart açılmayınca uygulamanın bozulduğunu sanıyor. -->
      <div class="map-toplu-bant" id="mapTopluBant" role="status" hidden>
        <span><b>TOPLU SEÇİM AÇIK</b> — ağaca dokunmak kartı açmaz, ağacı seçer.</span>
        <button type="button" class="btn btn-sm" id="mapTopluBantKapat">Toplu seçimi kapat</button>
      </div>

      <div class="map-durum" id="mapDurum" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <span>Ağaç kayıtları yükleniyor…</span>
      </div>

      <div class="map-frame">
        <div class="map-dir map-dir-top"><span>${esc(d.top)}</span></div>
        <div class="map-mid">
          <div class="map-dir map-dir-left"><span>${esc(d.left)}</span></div>
          <div class="map-scroll" id="mapScroll">
            <div class="map-grid" id="mapGrid"></div>
          </div>
          <div class="map-dir map-dir-right"><span>${esc(d.right)}</span></div>
        </div>
        <div class="map-dir map-dir-bottom"><span>${esc(d.bottom)}</span></div>
      </div>

      <p class="dim map-ipucu">
        🌳 Bir ağaca tıklayınca ağaç kartı açılır. Ok tuşlarıyla gezinin,
        <b>Enter</b> ile de kartı açabilirsiniz.
      </p>

      <div class="map-legend" id="mapLegend"></div>
    </div>
  </div>

  <aside class="map-sag no-print" aria-label="Harita panelleri">
    <section class="panel map-kart map-secili" id="mapSeciliKart" aria-live="polite" aria-label="Seçili Ağaç Özeti"></section>

    <section class="panel map-kart" aria-label="Durum Özeti">
      <div class="panel-head"><h2>Durum Özeti</h2></div>
      <ul class="map-ozet-liste" id="mapDurumOzeti"></ul>
      <div class="map-ozet-toplam"><span>Toplam</span><strong id="mapOzetToplam">0</strong></div>
    </section>

    <section class="panel map-kart" aria-label="Harita Kontrolleri">
      <div class="panel-head"><h2>Harita Kontrolleri</h2></div>
      <div class="field">
        <label for="mapFiltreDurum">Durum Filtresi</label>
        <select id="mapFiltreDurum">${secenekler(STATUSES_WITH_NONE, "Tümü")}</select>
      </div>
      <div class="field map-aralik">
        <label for="mapSatirMin">Sıra Aralığı</label>
        <div class="cift-aralik" data-aralik="satir">
          <input type="range" id="mapSatirMin" min="1" max="${g.rows}" value="1" aria-label="Başlangıç sırası">
          <input type="range" id="mapSatirMax" min="1" max="${g.rows}" value="${g.rows}" aria-label="Bitiş sırası">
        </div>
        <div class="cift-deger"><span id="mapSatirMinDeger">1</span><span id="mapSatirMaxDeger">${g.rows}</span></div>
      </div>
      <div class="field map-aralik">
        <label for="mapSutunMin">Sütun Aralığı</label>
        <div class="cift-aralik" data-aralik="sutun">
          <input type="range" id="mapSutunMin" min="1" max="${g.cols}" value="1" aria-label="Başlangıç sütunu">
          <input type="range" id="mapSutunMax" min="1" max="${g.cols}" value="${g.cols}" aria-label="Bitiş sütunu">
        </div>
        <div class="cift-deger"><span id="mapSutunMinDeger">1</span><span id="mapSutunMaxDeger">${g.cols}</span></div>
      </div>
      <div class="map-kontrol-btn">
        <button type="button" class="btn btn-primary btn-block" id="mapYenile">Haritayı Yenile</button>
        <button type="button" class="btn btn-block" id="mapTamEkran" aria-pressed="false">Tam Ekran</button>
      </div>
    </section>
  </aside>
  </div>`;
}

/* ==================================================================
 * ANA RENDER
 * ================================================================ */

/**
 * @param {HTMLElement} container
 * @param {object} params
 * @returns {Function} cleanup
 */
export default function render(container, params = {}) {
  const gardenId = bahceBul(params);
  const g = GARDENS[gardenId];

  if (!g) {
    container.innerHTML = bahceYokHtml();
    return () => { container.innerHTML = ""; };
  }

  /* --- Durum ------------------------------------------------------ */
  const ac = new AbortController();
  const signal = ac.signal;

  const hucreler = new Map();     // code -> button
  const imzalar = new Map();      // code -> görünümü belirleyen imza
  const sayaclar = new Map();     // "durum:Sağlıklı" -> açıklama panelindeki sayaç

  // Bu bahçedeki GERÇEK ağaç kodları. Elle ağaç eklenip silinebildiği için
  // artık sabit değil; kodlariYenile() ile tazelenir.
  let kodlar = allCodes(g.id);

  const state = {
    trees: new Map(),
    yuklendi: false,
    toplu: false,
    ekleme: false,
    yazabilir: false,
    secili: new Set(),
    filtre: { status: "", gender: "", grafted: "" },
    aralik: { satirMin: 1, satirMax: g.rows, sutunMin: 1, sutunMax: g.cols },
    seciliKod: kodlar[0] || null,
    zoom: zoomOku(),
    desen: ayarOku(ANAHTAR.desen, "0") === "1",
    odakKod: kodlar[0] || null
  };

  /**
   * Kullanıcının yazma yetkisi var mı? (ağaç ekleme/silme için)
   * Tek modda rol kavramı yoktur, cihazın sahibi her şeyi yapabilir.
   */
  function yetkiYenile() {
    let yazabilir = false;
    try {
      const bilgi = storageInfo() || {};
      yazabilir = bilgi.mode === "local"
        ? true
        : ["owner", "editor"].includes(bilgi.role);
    } catch (err) {
      console.error("[map] Yetki okunamadı:", err);
    }

    if (yazabilir === state.yazabilir) return;
    state.yazabilir = yazabilir;
    el.ekleBtn.hidden = !yazabilir;
    // Toplu güncelleme de yazma işidir: görüntüleyici görmesin
    el.topluBtn.hidden = !yazabilir;
    if (!yazabilir && state.toplu) topluAyarla(false);

    // Yetki kaybedildiyse açık kalan ekleme modu kapatılmalı
    if (!yazabilir && state.ekleme) eklemeAyarla(false);
  }

  /** Izgaranın kaç satır/sütun çizileceği (ekleme modunda büyür) */
  function sinirlar() {
    const ayar = { ekleme: state.ekleme };
    return { satir: maxRows(g.id, ayar), sutun: maxCols(g.id, ayar) };
  }

  /** Ağaç kodu listesini tazeler; değiştiyse true döner */
  function kodlariYenile() {
    const yeni = allCodes(g.id);
    if (yeni.length === kodlar.length && yeni.every((k, i) => k === kodlar[i])) return false;
    kodlar = yeni;
    if (!kodlar.includes(state.odakKod)) state.odakKod = kodlar[0] || null;
    return true;
  }

  let cikis = null;               // subscribeTrees aboneliği
  let vurguSayaci = null;
  let yuklemeSayaci = null;
  let izgaraYenileniyor = false;  // yeniden kurma sırasında özyinelemeyi önler
  let rolCikis = null;            // rol (yetki) aboneliği

  container.innerHTML = kabukHtml(g);

  /* --- Elemanlar -------------------------------------------------- */
  const el = {
    grid:        qs("#mapGrid", container),
    scroll:      qs("#mapScroll", container),
    durum:       qs("#mapDurum", container),
    legend:      qs("#mapLegend", container),
    sayac:       qs("#mapSayac", container),
    kayitli:     qs("#mapKayitli", container),
    kayitliAlt:  qs("#mapKayitliAlt", container),
    kayitsiz:    qs("#mapKayitsiz", container),
    kayitsizAlt: qs("#mapKayitsizAlt", container),
    ekleBtn:     qs("#mapEkle", container),
    ara:         qs("#mapAra", container),
    araIpucu:    qs("#mapAraIpucu", container),
    fDurum:      qs("#mapFiltreDurum", container),
    fCins:       qs("#mapFiltreCins", container),
    fAsi:        qs("#mapFiltreAsi", container),
    zoomAz:      qs("#mapZoomAz", container),
    zoomArt:     qs("#mapZoomArt", container),
    temizle:     qs("#mapFiltreTemizle", container),
    topluBtn:    qs("#mapToplu", container),
    yazdir:      qs("#mapYazdir", container),
    desen:       qs("#mapDesen", container),
    cubuk:       qs("#mapTopluCubuk", container),
    secimSayisi: qs("#mapSecimSayisi", container),
    topluAlan:   qs("#mapTopluAlan", container),
    topluDeger:  qs("#mapTopluDeger", container),
    topluUygula: qs("#mapTopluUygula", container),
    topluHepsi:  qs("#mapTopluHepsi", container),
    topluTemizle:qs("#mapTopluTemizle", container),
    topluKapat:  qs("#mapTopluKapat", container),
    topluBant:   qs("#mapTopluBant", container),
    topluBantKapat: qs("#mapTopluBantKapat", container),
    seciliKart:  qs("#mapSeciliKart", container),
    ozetListe:   qs("#mapDurumOzeti", container),
    ozetToplam:  qs("#mapOzetToplam", container),
    satirMin:    qs("#mapSatirMin", container),
    satirMax:    qs("#mapSatirMax", container),
    sutunMin:    qs("#mapSutunMin", container),
    sutunMax:    qs("#mapSutunMax", container),
    satirMinDeger: qs("#mapSatirMinDeger", container),
    satirMaxDeger: qs("#mapSatirMaxDeger", container),
    sutunMinDeger: qs("#mapSutunMinDeger", container),
    sutunMaxDeger: qs("#mapSutunMaxDeger", container),
    yenile:      qs("#mapYenile", container),
    tamEkran:    qs("#mapTamEkran", container),
    tamCik:      qs("#mapTamEkranCik", container),
    mapPanel:    qs(".map-panel", container)
  };

  const ozetSpanlar = new Map();

  /* ================================================================
   * IZGARAYI KUR
   * ============================================================== */

  function izgaraKur() {
    const sinir = sinirlar();

    el.grid.style.gridTemplateColumns = `var(--map-label) repeat(${sinir.sutun}, minmax(var(--cell), 1fr))`;
    el.grid.setAttribute("role", "group");
    el.grid.setAttribute("aria-label",
      `${g.name} ağaç haritası. ${sinir.satir} sıra, ${sinir.sutun} sütun, ${gardenTotal(g.id)} ağaç. ` +
      (state.ekleme
        ? "Ağaç ekleme modu açık: boş hücrelere dokunarak yeni ağaç ekleyebilirsiniz."
        : "Ok tuşlarıyla ağaçlar arasında gezinebilir, Enter ile ağaç kartını açabilirsiniz."));

    const parca = document.createDocumentFragment();

    // Sol üst köşe + sütun başlıkları (hücrelerle AYNI ızgarada)
    const kose = document.createElement("div");
    kose.className = "map-corner";
    kose.textContent = "Sıra";
    parca.appendChild(kose);

    for (let c = 1; c <= sinir.sutun; c++) {
      const bas = document.createElement("div");
      bas.className = "map-colhead";
      bas.textContent = String(c);
      bas.title = `${c}. sütun`;
      parca.appendChild(bas);
    }

    for (let r = 1; r <= sinir.satir; r++) {
      // Sıradaki GERÇEK ağaç sayısı: temel yerleşim + elle eklenenler.
      // g.rowCounts sabit olduğu için doğrudan kullanılamaz.
      const adet = rowColumns(g.id, r).length;
      const ar = rowRange(g.id, r);

      // Sıra etiketi (toplu modda tüm sırayı seçer)
      const etiket = document.createElement("button");
      etiket.type = "button";
      etiket.className = "map-rowlabel";
      etiket.dataset.row = String(r);
      const rb = document.createElement("b");
      rb.textContent = `${r}. sıra`;
      const rs = document.createElement("small");
      rs.textContent = `${adet} ağaç`;
      etiket.append(rb, rs);
      etiket.title = adet
        ? `${r}. sıra — ${adet} ağaç (${ar.start}-${ar.end}. sütunlar). Dokunun: sıranın tamamı seçilir.`
        : `${r}. sırada ağaç yok.`;
      etiket.setAttribute("aria-label", `${r}. sıra, ${adet} ağaç. Tüm sırayı seç.`);
      if (!adet) etiket.disabled = true;
      parca.appendChild(etiket);

      for (let c = 1; c <= sinir.sutun; c++) {
        if (!hasTree(g.id, r, c)) {
          const bosKod = makeCode(g.id, r, c);

          // Ekleme modunda boş hücre tıklanabilir bir "+" olur.
          if (state.ekleme && isAddableCell(bosKod)) {
            const ekle = document.createElement("button");
            ekle.type = "button";
            ekle.className = "add-cell";
            ekle.dataset.add = bosKod;
            ekle.textContent = "+";
            ekle.title = `${r}. sıra ${c}. ağaç konumuna ağaç ekle`;
            ekle.setAttribute("aria-label", `${r}. sıra, ${c}. sütun. Buraya ağaç ekle.`);
            parca.appendChild(ekle);
            continue;
          }

          const bos = document.createElement("div");
          bos.className = "empty-cell";
          bos.setAttribute("aria-hidden", "true");
          parca.appendChild(bos);
          continue;
        }

        const code = makeCode(g.id, r, c);
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tree-cell";
        b.dataset.code = code;
        b.dataset.row = String(r);
        b.dataset.col = String(c);
        b.dataset.st = "none";
        b.dataset.g = "unknown";
        b.dataset.foto = "0";
        b.dataset.fav = "0";
        // Elle eklenen ağaçlar haritada ayırt edilebilsin (açıklama panelinde tanımlı)
        if (isManual(code)) b.dataset.manual = "1";
        b.tabIndex = -1;
        b.title = `${code} — ${STATUS_NONE} — Belirlenmedi`;
        b.setAttribute("aria-label", b.title);

        // Alt parçalar sabit sırayla eklenir; güncelleme bunlara bakar.
        const ikon = document.createElement("span");
        ikon.className = "tc-icon";
        ikon.setAttribute("aria-hidden", "true");
        ikon.textContent = statusMeta(STATUS_NONE).icon;

        const sutun = document.createElement("small");
        sutun.className = "tc-col";
        sutun.setAttribute("aria-hidden", "true");
        sutun.textContent = String(c);

        const cins = document.createElement("b");
        cins.className = "tc-gender";
        cins.setAttribute("aria-hidden", "true");

        const foto = document.createElement("i");
        foto.className = "tc-flag tc-flag-foto";
        foto.setAttribute("aria-hidden", "true");
        foto.textContent = "📷";

        const fav = document.createElement("i");
        fav.className = "tc-flag tc-fav";
        fav.setAttribute("aria-hidden", "true");
        fav.textContent = "☆";

        const tik = document.createElement("i");
        tik.className = "tc-tick";
        tik.setAttribute("aria-hidden", "true");
        tik.textContent = "✓";

        b.append(ikon, sutun, cins, foto, fav, tik);
        parca.appendChild(b);
        hucreler.set(code, b);
      }

      // Yol şeridi (bahçe tanımındaki roadAfterRow sırasından sonra)
      if (g.roadAfterRow && r === g.roadAfterRow) {
        const yol = document.createElement("div");
        yol.className = "map-road";
        const ys = document.createElement("span");
        ys.textContent = "YOL";
        yol.appendChild(ys);
        parca.appendChild(yol);
      }
    }

    el.grid.appendChild(parca);

    // İlk ağaç klavye ile ulaşılabilir olsun (dolaşan tabindex)
    if (state.odakKod && hucreler.has(state.odakKod)) {
      hucreler.get(state.odakKod).tabIndex = 0;
    }
  }

  /* ================================================================
   * AÇIKLAMA (LEGEND)
   * ============================================================== */

  function legendKur() {
    const durumlar = STATUSES_WITH_NONE.map((st) => {
      const m = statusMeta(st);
      return `
        <button type="button" class="chip legend-item" data-status="${attr(st)}" aria-pressed="false"
                title="${attr(st)} ağaçları vurgula">
          <span class="swatch swatch-${attr(m.cssKey)}" data-st="${attr(m.cssKey)}" aria-hidden="true"></span>
          <span class="legend-ad">${esc(m.icon)} ${esc(st)}</span>
          <span class="legend-count" data-sayac="durum:${attr(st)}">0</span>
        </button>`;
    }).join("");

    const cinsler = GENDERS.map((gn) => {
      const m = GENDER_META[gn] || {};
      const key = gn === "Dişi" ? "female" : gn === "Erkek" ? "male" : "unknown";
      return `
        <button type="button" class="chip legend-item" data-gender="${attr(gn)}" aria-pressed="false"
                title="${attr(gn)} ağaçları vurgula">
          <span class="legend-mark" data-g="${attr(key)}" aria-hidden="true">${esc(m.icon || "?")}</span>
          <span class="legend-ad">${esc(gn)}</span>
          <span class="legend-count" data-sayac="cins:${attr(gn)}">0</span>
        </button>`;
    }).join("");

    el.legend.innerHTML = `
      <h2 class="legend-baslik">Açıklama (Lejant)</h2>
      <p class="dim legend-alt">Bir renge dokunursanız yalnızca o ağaçlar belirginleşir.</p>
      <div class="legend-list">${durumlar}</div>
      <div class="legend-list">${cinsler}</div>
      <p class="dim legend-not">
        📷 fotoğrafı olan ağaç · ☆ favori ağaç · ✓ toplu seçimde seçili ağaç ·
        Kenar rengi ve ♀ / ♂ işareti cinsiyeti gösterir.
      </p>`;

    // Sayaçları bir kez bulup saklıyoruz; her veri güncellemesinde
    // yeniden DOM araması yapılmasın.
    sayaclar.clear();
    el.legend.querySelectorAll("[data-sayac]").forEach((x) => {
      sayaclar.set(x.dataset.sayac, x);
    });
  }

  /** Açıklamadaki sayaç kutucuklarını günceller */
  function legendSayaclari(durumSayim, cinsSayim) {
    for (const [ad, deger] of Object.entries(durumSayim)) {
      const hedef = sayaclar.get("durum:" + ad);
      if (hedef && hedef.textContent !== String(deger)) hedef.textContent = String(deger);
    }
    for (const [ad, deger] of Object.entries(cinsSayim)) {
      const hedef = sayaclar.get("cins:" + ad);
      if (hedef && hedef.textContent !== String(deger)) hedef.textContent = String(deger);
    }
  }

  /** Açıklama düğmelerinin basılı görünümünü filtreyle eşitler */
  function legendBasiliGuncelle() {
    el.legend.querySelectorAll("[data-status]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.status === state.filtre.status));
    });
    el.legend.querySelectorAll("[data-gender]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.gender === state.filtre.gender));
    });
  }

  /* ================================================================
   * SAĞ PANEL — Seçili Ağaç Özeti / Durum Özeti / Kontroller
   * ============================================================== */

  function ozetKur() {
    const satirlar = STATUSES_WITH_NONE.map((st) => {
      const m = statusMeta(st);
      return `<li data-ozet="${attr(st)}"><span class="map-ozet-ad"><span class="map-ozet-ikon" data-st="${attr(m.cssKey)}" aria-hidden="true">${esc(m.icon)}</span>${esc(st)}</span><strong>0</strong></li>`;
    });
    satirlar.push(`<li data-ozet="asisiz"><span class="map-ozet-ad"><span class="map-ozet-ikon" data-st="graftless" aria-hidden="true">✕</span>Aşısız</span><strong>0</strong></li>`);
    el.ozetListe.innerHTML = satirlar.join("");
    ozetSpanlar.clear();
    el.ozetListe.querySelectorAll("[data-ozet]").forEach((li) => {
      const strong = li.querySelector("strong");
      if (strong) ozetSpanlar.set(li.dataset.ozet, strong);
    });
  }

  function ozetGuncelle(durumSayim, asisiz) {
    for (const [ad, deger] of Object.entries(durumSayim)) {
      const hedef = ozetSpanlar.get(ad);
      if (hedef && hedef.textContent !== String(deger)) hedef.textContent = String(deger);
    }
    const a = ozetSpanlar.get("asisiz");
    if (a) a.textContent = String(asisiz);
    if (el.ozetToplam) el.ozetToplam.textContent = String(kodlar.length);
  }

  function seciliOzetCiz() {
    if (!el.seciliKart) return;
    const code = state.seciliKod;
    const t = code ? (state.trees.get(code) || null) : null;
    if (!code) {
      el.seciliKart.innerHTML = `<div class="panel-head"><h2>Seçili Ağaç Özeti</h2></div><p class="dim mb-0">Haritadan bir ağaca tıklayın.</p>`;
      return;
    }
    const st = statusOf(t);
    const m = statusMeta(st);
    const parca = code.split("-");
    const row = Number(String(parca[1] || "").replace(/^S/i, "")) || 1;
    const col = Number(String(parca[2] || "").replace(/^A/i, "")) || 1;
    const siraIci = ordinalInRow(g.id, row, col);
    const asi = t?.grafted || "Belirtilmedi";
    const urun = t?.product || "—";
    const hastalik = t?.disease ? hastalikBul(t.disease) : null;
    el.seciliKart.innerHTML = `
      <div class="panel-head"><h2>Seçili Ağaç Özeti</h2></div>
      <div class="map-secili-bas">
        <span class="map-secili-ikon" data-st="${attr(m.cssKey)}" aria-hidden="true">${esc(m.icon)}</span>
        <strong>${esc(code)}</strong>
      </div>
      <dl class="map-secili-liste">
        <div><dt>Sıra</dt><dd>${row}</dd></div>
        <div><dt>Ağaç</dt><dd>${siraIci}</dd></div>
        <div><dt>Durum</dt><dd><span class="map-mini-ikon" data-st="${attr(m.cssKey)}" aria-hidden="true">${esc(m.icon)}</span> ${esc(st)}</dd></div>
        <div><dt>Aşı</dt><dd><span aria-hidden="true">🪄</span> ${esc(asi)}</dd></div>
        <div><dt>Ürün</dt><dd><span aria-hidden="true">🌰</span> ${esc(urun)}</dd></div>
        ${hastalik ? `<div><dt>Hastalık</dt><dd><span aria-hidden="true">${esc(hastalik.ikon || "🐛")}</span> ${esc(hastalik.ad)}</dd></div>` : ""}
      </dl>
      <button type="button" class="btn map-detay-btn" data-detay="${attr(code)}">Detaylı Kart</button>`;
  }

  function seciliIsaretle(code) {
    const eski = state.seciliKod ? hucreler.get(state.seciliKod) : null;
    if (eski) eski.classList.remove("secili-agac");
    state.seciliKod = code && hucreler.has(code) ? code : null;
    const yeni = state.seciliKod ? hucreler.get(state.seciliKod) : null;
    if (yeni) yeni.classList.add("secili-agac");
    seciliOzetCiz();
  }

  function kartAc(code) {
    const haritaHash = "#/bahce/" + g.id;
    location.hash = "#/agac/" + code;
    try { history.replaceState({ haritadan: haritaHash }, ""); } catch { /* önemsiz */ }
  }

  function aralikDegerleriYaz() {
    const a = state.aralik;
    if (el.satirMinDeger) el.satirMinDeger.textContent = String(a.satirMin);
    if (el.satirMaxDeger) el.satirMaxDeger.textContent = String(a.satirMax);
    if (el.sutunMinDeger) el.sutunMinDeger.textContent = String(a.sutunMin);
    if (el.sutunMaxDeger) el.sutunMaxDeger.textContent = String(a.sutunMax);
  }

  function aralikVarMi() {
    const a = state.aralik;
    return a.satirMin > 1 || a.satirMax < g.rows || a.sutunMin > 1 || a.sutunMax < g.cols;
  }

  /* ================================================================
   * VERİ → EKRAN
   * ============================================================== */

  /**
   * Tek hücreyi günceller. Yalnızca görünümü etkileyen bir şey
   * değiştiyse DOM'a dokunur; aksi halde hemen döner.
   */
  function hucreGuncelle(code, tree) {
    const hucre = hucreler.get(code);
    if (!hucre) return;

    const st = statusOf(tree);
    const gen = genderOf(tree);
    const fotoVar = Number(tree?.photoCount) > 0;
    const fav = !!tree?.favorite;

    const imza = `${st}|${gen}|${fotoVar ? 1 : 0}|${fav ? 1 : 0}`;
    if (imzalar.get(code) === imza) return;
    imzalar.set(code, imza);

    const meta = statusMeta(st);
    hucre.dataset.st = meta.cssKey;
    hucre.dataset.g = gen === "Dişi" ? "female" : gen === "Erkek" ? "male" : "unknown";
    hucre.dataset.foto = fotoVar ? "1" : "0";
    hucre.dataset.fav = fav ? "1" : "0";

    const ikon = hucre.querySelector(".tc-icon");
    if (ikon && ikon.textContent !== meta.icon) ikon.textContent = meta.icon;

    const cins = hucre.querySelector(".tc-gender");
    if (cins) {
      const isaret = gen === "Belirlenmedi" ? "" : (GENDER_META[gen]?.icon || "");
      if (cins.textContent !== isaret) cins.textContent = isaret;
    }

    // Sözleşme gereği: "B1-S03-A07 — Sağlıklı — Dişi"
    const baslik = `${code} — ${st} — ${gen}`;
    hucre.title = baslik;
    hucre.setAttribute(
      "aria-label",
      baslik + (fotoVar ? " — fotoğraflı" : "") + (fav ? " — favori" : "")
    );
  }

  /** Yeni ağaç verisi geldiğinde çağrılır */
  function verileriUygula(harita) {
    state.trees = harita instanceof Map ? harita : new Map();
    yetkiYenile();

    const durumSayim = {};
    const cinsSayim = {};
    for (const st of STATUSES_WITH_NONE) durumSayim[st] = 0;
    for (const gn of GENDERS) cinsSayim[gn] = 0;

    let kayitli = 0;

    // Elle ağaç eklendiyse/silindiyse ızgaranın kendisi değişmiştir.
    // Bu durumda hücreleri güncellemek yetmez, ızgara baştan kurulmalıdır.
    if (kodlariYenile() && !izgaraYenileniyor) {
      izgaraYenileniyor = true;
      try { izgarayiYenidenKur(); } finally { izgaraYenileniyor = false; }
      return;
    }

    for (const code of kodlar) {
      const t = state.trees.get(code) || null;
      hucreGuncelle(code, t);

      const st = statusOf(t);
      const gen = genderOf(t);
      durumSayim[st] = (durumSayim[st] || 0) + 1;
      cinsSayim[gen] = (cinsSayim[gen] || 0) + 1;
      if (isRecorded(t)) kayitli++;
    }

    const kayitsiz = kodlar.length - kayitli;
    const yuzde = kodlar.length ? Math.round((kayitli / kodlar.length) * 100) : 0;

    el.kayitli.classList.remove("skeleton");
    el.kayitsiz.classList.remove("skeleton");
    el.kayitli.textContent = String(kayitli);
    el.kayitsiz.textContent = String(kayitsiz);
    el.kayitliAlt.textContent = `Bahçenin %${yuzde} kadarı tarandı`;
    el.kayitsizAlt.textContent = kayitsiz
      ? "Henüz hiç bilgi girilmemiş ağaç"
      : "Tüm ağaçlara bilgi girilmiş 👏";

    let asisiz = 0;
    for (const code of kodlar) {
      if (state.trees.get(code)?.grafted === "Aşısız") asisiz++;
    }
    ozetGuncelle(durumSayim, asisiz);
    if (!state.seciliKod || !kodlar.includes(state.seciliKod)) state.seciliKod = kodlar[0] || null;
    legendSayaclari(durumSayim, cinsSayim);
    filtreUygula();
    seciliIsaretle(state.seciliKod);

    if (!state.yuklendi) {
      state.yuklendi = true;
      clearTimeout(yuklemeSayaci);
    }
    // Ekleme kipindeyken yol gösteren bant silinmesin (her eklemede
    // veri tazelenince kayboluyordu)
    if (state.ekleme) eklemeBandiniGoster();
    else durumGoster(kayitli === 0 ? "bos" : "gizli");
  }

  function eklemeBandiniGoster() {
    durumGoster(
      "bilgi",
      "Ağaç ekleme açık. Boş hücrelere dokunarak ağaç ekleyin. " +
      "Bitirince “Eklemeyi bitir”e dokunun."
    );
  }

  /* ================================================================
   * DURUM ŞERİDİ (yükleniyor / boş / hata)
   * ============================================================== */

  function durumGoster(tip, mesaj) {
    const d = el.durum;
    d.className = "map-durum " + (tip === "gizli" ? "" : "map-durum-" + tip);
    d.innerHTML = "";

    if (tip === "gizli") { d.hidden = true; return; }
    d.hidden = false;

    if (tip === "yukleniyor") {
      const s = document.createElement("span");
      s.className = "spinner";
      s.setAttribute("aria-hidden", "true");
      const m = document.createElement("span");
      m.textContent = mesaj || "Ağaç kayıtları yükleniyor…";
      d.append(s, m);
      return;
    }

    const m = document.createElement("span");
    if (tip === "bos") {
      m.textContent = mesaj ||
        "Bu bahçede henüz hiçbir ağaca bilgi girilmemiş. Bir ağaca dokunup ilk kaydı oluşturabilirsiniz.";
      d.appendChild(m);
      return;
    }

    // Bilgilendirme (ör. ağaç ekleme modu açık) — yeniden dene düğmesi olmaz
    if (tip === "bilgi") {
      m.textContent = mesaj || "";
      d.appendChild(m);
      return;
    }

    // hata
    m.textContent = mesaj ||
      "Ağaç kayıtları yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-sm";
    btn.textContent = "Tekrar dene";
    btn.addEventListener("click", () => aboneOl(), { signal });
    d.append(m, btn);
  }

  /* ================================================================
   * FİLTRE / VURGULAMA
   * ============================================================== */

  function filtreleriOku() {
    state.filtre.status = el.fDurum.value || "";
    state.filtre.gender = el.fCins.value || "";
    state.filtre.grafted = el.fAsi.value || "";
  }

  function uyuyorMu(tree) {
    const f = state.filtre;
    if (f.status && statusOf(tree) !== f.status) return false;
    if (f.gender && genderOf(tree) !== f.gender) return false;
    if (f.grafted) {
      const asi = tree?.grafted || "";
      if (f.grafted === ASI_BOS) { if (asi) return false; }
      else if (asi !== f.grafted) return false;
    }
    return true;
  }

  function filtreVarMi() {
    return !!(state.filtre.status || state.filtre.gender || state.filtre.grafted || aralikVarMi());
  }

  function araliktaMi(hucre) {
    const a = state.aralik;
    const r = Number(hucre.dataset.row);
    const c = Number(hucre.dataset.col);
    return r >= a.satirMin && r <= a.satirMax && c >= a.sutunMin && c <= a.sutunMax;
  }

  /** Eşleşmeyen hücreleri soluklaştırır (GİZLEMEZ; ızgara bozulmaz) */
  function filtreUygula() {
    let eslesen = 0;

    for (const [code, hucre] of hucreler) {
      const ok = uyuyorMu(state.trees.get(code) || null) && araliktaMi(hucre);
      hucre.classList.toggle("soluk", !ok);
      if (ok) eslesen++;
    }

    if (filtreVarMi()) {
      const parcalar = [];
      if (state.filtre.status) parcalar.push(`durum: ${state.filtre.status}`);
      if (state.filtre.gender) parcalar.push(`cinsiyet: ${state.filtre.gender}`);
      if (state.filtre.grafted) {
        parcalar.push(`aşı: ${state.filtre.grafted === ASI_BOS ? "girilmemiş" : state.filtre.grafted}`);
      }
      if (aralikVarMi()) {
        const a = state.aralik;
        parcalar.push(`sıra ${a.satirMin}-${a.satirMax}`, `sütun ${a.sutunMin}-${a.sutunMax}`);
      }
      el.sayac.textContent =
        `${eslesen} / ${kodlar.length} ağaç belirgin (${parcalar.join(" · ")}).`;
    } else {
      el.sayac.textContent = `Tüm ağaçlar gösteriliyor (${kodlar.length} ağaç).`;
    }

    el.temizle.disabled = !filtreVarMi() && !el.ara.value;
    legendBasiliGuncelle();
  }

  function filtreYaz(alan, deger) {
    if (alan === "status") el.fDurum.value = state.filtre.status === deger ? "" : deger;
    if (alan === "gender") el.fCins.value = state.filtre.gender === deger ? "" : deger;
    filtreleriOku();
    filtreUygula();
  }

  /* ================================================================
   * ODAK / VURGU / GEZİNME
   * ============================================================== */

  function odakVer(code, kaydir = true) {
    const hedef = hucreler.get(code);
    if (!hedef) return;

    const onceki = state.odakKod ? hucreler.get(state.odakKod) : null;
    if (onceki && onceki !== hedef) onceki.tabIndex = -1;

    hedef.tabIndex = 0;
    state.odakKod = code;
    hedef.focus({ preventScroll: !kaydir });
  }

  function hucreVurgula(code) {
    const hedef = hucreler.get(code);
    if (!hedef) return;

    hedef.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    odakVer(code, false);

    container.querySelectorAll(".tree-cell.vurgu").forEach((x) => x.classList.remove("vurgu"));
    hedef.classList.add("vurgu");

    clearTimeout(vurguSayaci);
    vurguSayaci = setTimeout(() => hedef.classList.remove("vurgu"), 3200);
  }

  /** Aynı sırada yandaki ağaç */
  function yatayKomsu(r, c, adim) {
    for (let x = c + adim; x >= 1 && x <= g.cols; x += adim) {
      if (hasTree(g.id, r, x)) return makeCode(g.id, r, x);
    }
    return null;
  }

  /** Üstteki/alttaki sırada aynı (yoksa en yakın) sütun */
  function dikeyKomsu(r, c, adim) {
    for (let y = r + adim; y >= 1 && y <= g.rows; y += adim) {
      const ar = rowRange(g.id, y);
      if (!ar || !ar.count) continue;
      const hedefC = Math.min(Math.max(c, ar.start), ar.end);
      if (hasTree(g.id, y, hedefC)) return makeCode(g.id, y, hedefC);
    }
    return null;
  }

  function satirUcu(r, taraf) {
    const ar = rowRange(g.id, r);
    if (!ar || !ar.count) return null;
    return makeCode(g.id, r, taraf === "bas" ? ar.start : ar.end);
  }

  /* ================================================================
   * TOPLU SEÇİM
   * ============================================================== */

  /* ================================================================
   * AĞAÇ EKLEME MODU
   *
   * Izgaranın satır/sütun sayısı bu modda değiştiği (kenarlara +2)
   * için hücreleri tek tek güncellemek yetmez; ızgara baştan kurulur.
   *  Büyük bahçelerde bu işlem tek seferliktir ve gözle fark edilmez.
   * ============================================================== */

  function izgarayiYenidenKur() {
    hucreler.clear();
    imzalar.clear();
    el.grid.replaceChildren();
    izgaraKur();
    zoomUygula(false);
    desenUygula(false);
    if (state.trees.size || state.yuklendi) verileriUygula(state.trees);

    // Toplu seçim yeni ızgarada da görünsün. Haritadan kalkan (silinen)
    // ağaç seçimden çıkarılır: görünmeyen ağaca işlem uygulanmasın.
    for (const code of Array.from(state.secili)) {
      if (hucreler.has(code)) secimIsaretle(code, true);
      else state.secili.delete(code);
    }
    secimSayisiGuncelle();
  }

  function eklemeAyarla(acik) {
    state.ekleme = !!acik && state.yazabilir;

    el.ekleBtn.setAttribute("aria-pressed", String(state.ekleme));
    el.ekleBtn.classList.toggle("btn-primary", state.ekleme);
    el.ekleBtn.textContent = state.ekleme ? "✓ Eklemeyi bitir" : "🌱 Ağaç ekle";
    el.grid.classList.toggle("ekleme-mod", state.ekleme);

    // İki kip aynı anda açık olamaz: ikisi de dokunmayı ele geçiriyor.
    if (state.ekleme && state.toplu) topluAyarla(false);

    izgarayiYenidenKur();

    if (state.ekleme) {
      eklemeBandiniGoster();
    } else {
      durumGoster("gizli");
    }
  }

  /** Boş hücreye ağaç ekler; geri alma seçeneğiyle bildirir. */
  async function agacEkle(code) {
    if (!state.yazabilir) {
      toast("Ağaç eklemek için düzenleme yetkiniz olmalı.", "warn");
      return;
    }
    try {
      await addManualTree(code);
      // Yerleşim ve ızgara subscribeTrees geri çağrısıyla tazelenir;
      // yine de anında görünmesi için burada da yeniliyoruz.
      kodlariYenile();
      izgarayiYenidenKur();

      toast(`${code} eklendi.`, "ok", {
        sure: 7000,
        eylem: {
          etiket: "Geri al",
          calistir: async () => {
            try {
              await deleteTree(code);
              kodlariYenile();
              izgarayiYenidenKur();
              toast(`${code} geri alındı.`, "info");
            } catch (err) {
              console.error("[map] Geri alma başarısız:", err);
              toast(err?.message || "Ağaç geri alınamadı.", "err");
            }
          }
        }
      });
    } catch (err) {
      console.error("[map] Ağaç eklenemedi:", err);
      toast(err?.message || "Ağaç eklenemedi.", "err");
    }
  }

  function topluAyarla(acik) {
    state.toplu = !!acik;
    el.topluBtn.setAttribute("aria-pressed", String(state.toplu));
    el.topluBtn.classList.toggle("btn-primary", state.toplu);
    el.cubuk.hidden = !state.toplu;
    el.topluBant.hidden = !state.toplu;
    el.grid.classList.toggle("toplu-mod", state.toplu);

    for (const hucre of hucreler.values()) {
      if (state.toplu) hucre.setAttribute("aria-pressed", hucre.classList.contains("secili") ? "true" : "false");
      else hucre.removeAttribute("aria-pressed");
    }

    if (!state.toplu) secimiTemizle();
    else secimSayisiGuncelle();
  }

  function secimIsaretle(code, secili) {
    const hucre = hucreler.get(code);
    if (!hucre) return;
    hucre.classList.toggle("secili", secili);
    if (state.toplu) hucre.setAttribute("aria-pressed", String(secili));
  }

  function secimDegistir(code) {
    if (state.secili.has(code)) {
      state.secili.delete(code);
      secimIsaretle(code, false);
    } else {
      state.secili.add(code);
      secimIsaretle(code, true);
    }
    secimSayisiGuncelle();
  }

  function secimiTemizle() {
    for (const code of state.secili) secimIsaretle(code, false);
    state.secili.clear();
    secimSayisiGuncelle();
  }

  function secimSayisiGuncelle() {
    const n = state.secili.size;
    el.secimSayisi.textContent = n ? `${n} ağaç seçili` : "Henüz ağaç seçilmedi";
    el.topluUygula.disabled = n === 0;
    el.topluTemizle.disabled = n === 0;
  }

  /**
   * Sıra etiketine kazara dokunmayla toplu kipe girilmesin diye önce sorar.
   * @param {number} r  sıra numarası
   */
  async function topluOnayIste(r) {
    const ar = rowRange(g.id, r);
    let adet = 0;
    if (ar && ar.count) {
      for (let c = ar.start; c <= ar.end; c++) if (hasTree(g.id, r, c)) adet++;
    }
    if (!adet) return;                       // boş sıra: yapacak bir şey yok

    const onay = await confirmDialog(
      `${r}. sıradaki ${adet} ağacı birden düzenlemek için "toplu seçim" açılsın mı? ` +
      `Toplu seçim açıkken ağaçlara dokunmak ağaç kartını AÇMAZ, ağacı seçer.`,
      { okText: "Toplu seçimi aç", cancelText: "Vazgeç" }
    );
    if (!onay) return;

    topluAyarla(true);
    const s = siraSec(r);
    toast(`Toplu seçim açıldı — ${r}. sıradaki ${s?.adet || 0} ağaç seçildi.`, "info");
  }

  function siraSec(r) {
    const ar = rowRange(g.id, r);
    if (!ar || !ar.count) return;

    const siraKodlari = [];
    for (let c = ar.start; c <= ar.end; c++) {
      if (hasTree(g.id, r, c)) siraKodlari.push(makeCode(g.id, r, c));
    }
    const hepsiSecili = siraKodlari.every((c) => state.secili.has(c));

    for (const code of siraKodlari) {
      if (hepsiSecili) { state.secili.delete(code); secimIsaretle(code, false); }
      else { state.secili.add(code); secimIsaretle(code, true); }
    }
    secimSayisiGuncelle();
    return { adet: siraKodlari.length, kaldirildi: hepsiSecili };
  }

  function topluDegerleriDoldur() {
    const alan = TOPLU_ALANLAR.find((a) => a.field === el.topluAlan.value) || TOPLU_ALANLAR[0];
    el.topluDeger.innerHTML = alan.list
      .map((x) => `<option value="${attr(x)}">${esc(x)}</option>`)
      .join("");
  }

  async function topluUygula() {
    const kodListesi = Array.from(state.secili);
    if (!kodListesi.length) {
      toast("Önce haritadan ağaç seçin.", "warn");
      return;
    }

    const alan = TOPLU_ALANLAR.find((a) => a.field === el.topluAlan.value);
    const deger = el.topluDeger.value;
    if (!alan || !deger) {
      toast("Değiştirilecek bilgiyi ve yeni değeri seçin.", "warn");
      return;
    }

    const onay = await confirmDialog(
      `${kodListesi.length} ağacın "${alan.label}" bilgisi "${deger}" olarak değiştirilecek. ` +
      `Bu işlem seçili tüm ağaçlara uygulanır. Onaylıyor musunuz?`,
      { okText: "Evet, uygula", cancelText: "Vazgeç" }
    );
    if (!onay) return;

    el.topluUygula.disabled = true;
    const eskiMetin = el.topluUygula.textContent;
    el.topluUygula.textContent = "Uygulanıyor…";

    try {
      const sonuc = await bulkSetField(kodListesi, alan.field, deger);
      const degisen = Number.isFinite(sonuc?.changed) ? sonuc.changed : kodListesi.length;
      if (degisen === 0) {
        toast(`Seçilen ağaçlarda "${alan.label}" zaten "${deger}" idi; değişiklik yapılmadı.`, "info");
      } else {
        toast(`${degisen} ağacın "${alan.label}" bilgisi "${deger}" olarak kaydedildi.`, "ok");
      }
    } catch (err) {
      console.error("[map] Toplu güncelleme başarısız:", err);
      toast("Toplu güncelleme yapılamadı: " + (err?.message || "bilinmeyen hata"), "err");
    } finally {
      el.topluUygula.disabled = state.secili.size === 0;
      el.topluUygula.textContent = eskiMetin;
    }
  }

  /* ================================================================
   * YAKINLAŞTIRMA / DESEN
   * ============================================================== */

  function zoomUygula(kaydet = true) {
    const px = ZOOM_KADEMELERI[state.zoom];
    el.grid.style.setProperty("--cell", px + "px");
    el.grid.dataset.zoom = px <= 26 ? "xs" : px <= 32 ? "sm" : "md";
    el.zoomAz.disabled = state.zoom <= 0;
    el.zoomArt.disabled = state.zoom >= ZOOM_KADEMELERI.length - 1;
    if (kaydet) ayarYaz(ANAHTAR.zoom, state.zoom);
  }

  function desenUygula(kaydet = true) {
    el.desen.checked = state.desen;
    el.grid.classList.toggle("desenli", state.desen);
    el.legend.classList.toggle("desenli", state.desen);
    if (kaydet) ayarYaz(ANAHTAR.desen, state.desen ? "1" : "0");
  }

  /* ================================================================
   * ARAMA
   * ============================================================== */

  function aramaYap(kesin) {
    const sonuc = kodCoz(el.ara.value, g.id);

    if (!sonuc) {
      el.araIpucu.textContent = "Sıra ve ağaç numarasını yazın; harita o ağaca kayar.";
      el.araIpucu.classList.remove("field-error");
      el.temizle.disabled = !filtreVarMi();
      return;
    }

    if (sonuc.hata) {
      el.araIpucu.textContent = sonuc.hata;
      el.araIpucu.classList.add("field-error");
      if (kesin) toast(sonuc.hata, "warn");
      return;
    }

    el.araIpucu.classList.remove("field-error");

    if (sonuc.gardenId !== g.id) {
      const diger = GARDENS[sonuc.gardenId];
      el.araIpucu.textContent = `${sonuc.code} ${diger.name} içinde. Açmak için Enter'a basın.`;
      if (kesin) {
        bekleyenVurgu = sonuc.code;
        location.hash = "#/bahce/" + sonuc.gardenId;
      }
      return;
    }

    const sira = ordinalInRow(g.id, sonuc.row, sonuc.col);
    el.araIpucu.textContent =
      `${sonuc.code} bulundu — ${sonuc.row}. sıranın ${sira}. ağacı (ızgara sütunu ${sonuc.col}).`;
    hucreVurgula(sonuc.code);
    el.temizle.disabled = false;
  }

  const aramaGecikmeli = debounce(() => aramaYap(false), 320);

  /* ================================================================
   * OLAY BAĞLARI
   * ============================================================== */

  function olaylariBagla() {
    // --- Haritaya dokunma ---
    el.grid.addEventListener("click", (e) => {
      const hedef = e.target instanceof Element ? e.target : null;
      if (!hedef) return;

      // Ekleme modunda boş hücre: yeni ağaç
      const ekleHucre = hedef.closest(".add-cell");
      if (ekleHucre) {
        agacEkle(ekleHucre.dataset.add);
        return;
      }

      const hucre = hedef.closest(".tree-cell");
      if (hucre) {
        const code = hucre.dataset.code;
        odakVer(code, false);

        // Ekleme modunda mevcut ağaca dokunmak kartı AÇMAZ; kullanıcı
        // boş hücre ararken kazayla karta düşmesin.
        if (state.ekleme) {
          toast(`${code} konumunda zaten ağaç var.`, "info");
          return;
        }

        if (state.toplu) { secimDegistir(code); return; }
        // Tek tık: ağacı seç ve ağaç kartını aç.
        seciliIsaretle(code);
        kartAc(code);
        return;
      }

      const etiket = hedef.closest(".map-rowlabel");
      if (etiket) {
        const r = Number(etiket.dataset.row);

        if (state.toplu) {
          const s = siraSec(r);
          if (s) {
            toast(
              s.kaldirildi
                ? `${r}. sıra seçimden çıkarıldı.`
                : `${r}. sıradaki ${s.adet} ağaç seçildi.`,
              "info"
            );
          }
          return;
        }

        // TOPLU KİP KAPALIYKEN ONAY ŞART. Sıra etiketi ızgaranın sol
        // kenarında, haritayı yatay kaydırmak için parmağın en çok değdiği
        // yerde duruyor. Eskiden kazara dokunuş kipi habersizce açıyordu;
        // sonrasında ağaçlara dokunmak kartı açmadığı için kullanıcı
        // "uygulama bozuldu" sanıyordu.
        topluOnayIste(r);
      }
    }, { signal });

    // Sağ paneldeki "Detaylı Kart" düğmesi
    el.seciliKart.addEventListener("click", (e) => {
      const btn = e.target instanceof Element ? e.target.closest("[data-detay]") : null;
      if (btn) kartAc(btn.dataset.detay);
    }, { signal });

    // --- Klavye ile gezinme ---
    el.grid.addEventListener("keydown", (e) => {
      const hedef = e.target instanceof Element ? e.target.closest(".tree-cell") : null;
      if (!hedef) return;

      if (e.key === "Enter" && !state.toplu && !state.ekleme) {
        e.preventDefault();
        seciliIsaretle(hedef.dataset.code);
        kartAc(hedef.dataset.code);
        return;
      }

      const r = Number(hedef.dataset.row);
      const c = Number(hedef.dataset.col);
      let git = null;

      switch (e.key) {
        case "ArrowRight": git = yatayKomsu(r, c, 1); break;
        case "ArrowLeft":  git = yatayKomsu(r, c, -1); break;
        case "ArrowDown":  git = dikeyKomsu(r, c, 1); break;
        case "ArrowUp":    git = dikeyKomsu(r, c, -1); break;
        case "Home":       git = satirUcu(r, "bas"); break;
        case "End":        git = satirUcu(r, "son"); break;
        default: return;
      }

      e.preventDefault();
      if (git) odakVer(git);
    }, { signal });

    // Fare/dokunma ile odaklanınca dolaşan tabindex'i güncelle
    el.grid.addEventListener("focusin", (e) => {
      const hucre = e.target instanceof Element ? e.target.closest(".tree-cell") : null;
      if (!hucre || !hucre.dataset.code) return;
      const onceki = state.odakKod ? hucreler.get(state.odakKod) : null;
      if (onceki && onceki !== hucre) onceki.tabIndex = -1;
      hucre.tabIndex = 0;
      state.odakKod = hucre.dataset.code;
    }, { signal });

    // --- Filtreler ---
    for (const s of [el.fDurum, el.fCins, el.fAsi]) {
      s.addEventListener("change", () => { filtreleriOku(); filtreUygula(); }, { signal });
    }

    // --- Sıra / sütun çift uçlu kaydırıcılar ---
    const aralikBagla = (minEl, maxEl, minKey, maxKey, minY, maxY) => {
      const uygula = () => {
        let min = Number(minEl.value);
        let max = Number(maxEl.value);
        if (min > max) {
          if (document.activeElement === minEl) max = min; else min = max;
          minEl.value = String(min);
          maxEl.value = String(max);
        }
        state.aralik[minKey] = min;
        state.aralik[maxKey] = max;
        aralikDegerleriYaz();
        filtreUygula();
      };
      minEl.addEventListener("input", uygula, { signal });
      maxEl.addEventListener("input", uygula, { signal });
      // min dolduğunda max'ı, max dolduğunda min'i sınırla (üst üste gelen kaydırıcılar)
      minEl.addEventListener("change", () => { if (Number(minEl.value) > Number(maxY.value)) maxY.value = minEl.value; uygula(); }, { signal });
      maxEl.addEventListener("change", () => { if (Number(maxEl.value) < Number(minY.value)) minY.value = maxEl.value; uygula(); }, { signal });
    };
    aralikBagla(el.satirMin, el.satirMax, "satirMin", "satirMax", el.satirMin, el.satirMax);
    aralikBagla(el.sutunMin, el.sutunMax, "sutunMin", "sutunMax", el.sutunMin, el.sutunMax);

    el.temizle.addEventListener("click", () => {
      el.fDurum.value = "";
      el.fCins.value = "";
      el.fAsi.value = "";
      el.ara.value = "";
      state.aralik = { satirMin: 1, satirMax: g.rows, sutunMin: 1, sutunMax: g.cols };
      el.satirMin.value = "1"; el.satirMax.value = String(g.rows);
      el.sutunMin.value = "1"; el.sutunMax.value = String(g.cols);
      aralikDegerleriYaz();
      el.araIpucu.classList.remove("field-error");
      el.araIpucu.textContent = "Sıra ve ağaç numarasını yazın; harita o ağaca kayar.";
      filtreleriOku();
      filtreUygula();
      toast("Filtre ve aralıklar temizlendi.", "info");
    }, { signal });

    // --- Haritayı Yenile / Tam Ekran ---
    el.yenile.addEventListener("click", () => {
      aboneOl();
      toast("Harita yenilendi.", "info");
    }, { signal });

    const tamEkranAyarla = (acik) => {
      if (!el.mapPanel) return;
      el.mapPanel.classList.toggle("tam-ekran", acik);
      el.tamEkran.setAttribute("aria-pressed", String(acik));
      el.tamEkran.textContent = acik ? "Tam Ekrandan Çık" : "Tam Ekran";
      document.body.classList.toggle("harita-tam-ekran", acik);
      if (el.tamCik) el.tamCik.hidden = !acik;
      if (acik) el.mapPanel.focus?.();
    };
    el.tamEkran.addEventListener("click", () => tamEkranAyarla(!el.mapPanel.classList.contains("tam-ekran")), { signal });
    el.tamCik?.addEventListener("click", () => {
      tamEkranAyarla(false);
      el.tamEkran.focus();
    }, { signal });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && el.mapPanel.classList.contains("tam-ekran")) {
        tamEkranAyarla(false);
        el.tamEkran.focus();
      }
    }, { signal });

    // --- Açıklama panelinden filtreleme ---
    el.legend.addEventListener("click", (e) => {
      const btn = e.target instanceof Element ? e.target.closest(".legend-item") : null;
      if (!btn) return;
      if (btn.dataset.status) filtreYaz("status", btn.dataset.status);
      else if (btn.dataset.gender) filtreYaz("gender", btn.dataset.gender);
    }, { signal });

    // --- Arama ---
    el.ara.addEventListener("input", aramaGecikmeli, { signal });
    el.ara.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      aramaGecikmeli.cancel();
      aramaYap(true);
    }, { signal });

    // --- Yakınlaştırma / desen / yazdırma ---
    el.zoomAz.addEventListener("click", () => {
      if (state.zoom > 0) { state.zoom--; zoomUygula(); }
    }, { signal });

    el.zoomArt.addEventListener("click", () => {
      if (state.zoom < ZOOM_KADEMELERI.length - 1) { state.zoom++; zoomUygula(); }
    }, { signal });

    el.desen.addEventListener("change", () => {
      state.desen = el.desen.checked;
      desenUygula();
    }, { signal });

    el.yazdir.addEventListener("click", () => {
      toast("Yazdırma penceresi açılıyor. Harita tek sayfaya sığacak şekilde küçültülür.", "info");
      setTimeout(() => window.print(), 350);
    }, { signal });

    // --- Toplu mod ---
    el.topluBtn.addEventListener("click", () => topluAyarla(!state.toplu), { signal });
    el.ekleBtn.addEventListener("click", () => eklemeAyarla(!state.ekleme), { signal });
    el.topluKapat.addEventListener("click", () => topluAyarla(false), { signal });
    el.topluBantKapat.addEventListener("click", () => topluAyarla(false), { signal });
    el.topluTemizle.addEventListener("click", () => secimiTemizle(), { signal });

    el.topluHepsi.addEventListener("click", () => {
      let eklenen = 0;
      let gorunen = 0;

      for (const [code, hucre] of hucreler) {
        if (hucre.classList.contains("soluk")) continue;   // filtre dışı kalanlar seçilmez
        gorunen++;
        if (!state.secili.has(code)) { state.secili.add(code); secimIsaretle(code, true); eklenen++; }
      }
      secimSayisiGuncelle();

      if (!gorunen) {
        toast("Filtreye uyan ağaç yok. Önce filtreyi değiştirin.", "warn");
      } else if (!eklenen) {
        toast(`Görünen ${gorunen} ağacın hepsi zaten seçili.`, "info");
      } else {
        toast(`${eklenen} ağaç seçime eklendi (toplam ${state.secili.size}).`, "info");
      }
    }, { signal });

    el.topluAlan.addEventListener("change", topluDegerleriDoldur, { signal });
    el.topluUygula.addEventListener("click", topluUygula, { signal });
  }

  /* ================================================================
   * ABONELİK
   * ============================================================== */

  function aboneOl() {
    try { cikis?.(); } catch { /* önemsiz */ }
    cikis = null;

    if (!state.yuklendi) durumGoster("yukleniyor");

    clearTimeout(yuklemeSayaci);
    yuklemeSayaci = setTimeout(() => {
      if (!state.yuklendi) durumGoster("hata");
    }, 15000);

    try {
      cikis = subscribeTrees((harita) => {
        try {
          verileriUygula(harita);
        } catch (err) {
          console.error("[map] Harita güncellenemedi:", err);
          durumGoster("hata", "Harita güncellenirken bir sorun oluştu.");
        }
      });
    } catch (err) {
      console.error("[map] Ağaç verisi dinlenemedi:", err);
      clearTimeout(yuklemeSayaci);
      durumGoster("hata");
    }
  }

  /* ================================================================
   * BAŞLAT
   * ============================================================== */

  izgaraKur();
  legendKur();
  ozetKur();
  aralikDegerleriYaz();
  seciliOzetCiz();
  zoomUygula(false);
  desenUygula(false);
  topluDegerleriDoldur();
  secimSayisiGuncelle();
  filtreleriOku();
  filtreUygula();
  olaylariBagla();

  // Elde hazır veri varsa (başka bir ekran zaten dinliyorsa) hemen çiz
  const hazir = treesSnapshot();
  if (hazir instanceof Map && hazir.size) verileriUygula(hazir);

  aboneOl();

  // Başka bahçeden gelen arama sonucu varsa onu vurgula
  if (bekleyenVurgu && hucreler.has(bekleyenVurgu)) {
    const kod = bekleyenVurgu;
    bekleyenVurgu = null;
    setTimeout(() => hucreVurgula(kod), 60);
  } else if (bekleyenVurgu) {
    bekleyenVurgu = null;
  }

  /* ================================================================
   * TEMİZLİK — bellek sızıntısı olmasın
   * ============================================================== */
  return function cleanup() {
    document.body.classList.remove("harita-tam-ekran");
    try { cikis?.(); } catch { /* önemsiz */ }
    cikis = null;
    try { rolCikis?.(); } catch { /* önemsiz */ }
    rolCikis = null;
    ac.abort();
    aramaGecikmeli.cancel?.();
    clearTimeout(vurguSayaci);
    clearTimeout(yuklemeSayaci);
    hucreler.clear();
    imzalar.clear();
    sayaclar.clear();
    state.secili.clear();
    state.trees = new Map();
  };
}

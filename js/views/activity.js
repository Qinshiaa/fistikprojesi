/**
 * views/activity.js — Faaliyet (bakım) yönetimi  (#/faaliyet)
 * ------------------------------------------------------------------
 * NE YAPAR
 *   Sulama, gübreleme, ilaçlama, budama, hasat gibi bahçe işlerini
 *   kaydeder, LİSTELER, düzenler, siler ve özetler.
 *
 * ESKİ SÜRÜMDE NE YANLIŞTI, BURADA NASIL DÜZELTİLDİ
 *   1. Faaliyetler kaydediliyor ama HİÇBİR EKRANDA gösterilmiyordu.
 *      Kullanıcı ay boyunca sulama girip hiçbirini bir daha göremiyordu.
 *      Artık liste, filtre, düzenleme, silme ve özet var.
 *   2. Tarih varsayılanı new Date().toISOString() ile üretiliyordu; UTC
 *      olduğu için Türkiye'de gece 00:00-03:00 arasında BİR GÜN GERİ
 *      tarih yazıyordu. Burada util.todayLocalIso() kullanılır.
 *   3. "Belirli sıralar" / "Seçilen ağaçlar" seçenekleri vardı ama
 *      hangi sıraların seçileceğine dair arayüz yoktu; kayıt anlamsız
 *      bir metinden ibaretti. Artık sıra seçimi ve ağaç kodu ekleme
 *      gerçek veriye (layout) doğrulatılarak yapılır.
 *   4. Form yeniden çizildiğinde girilenler uçuyordu. Burada form BİR
 *      KEZ kurulur; liste güncellendiğinde yalnızca liste bölümü
 *      yeniden çizilir, formda yazdıklarınız yerinde kalır.
 *
 * VERİ ŞEMASI NOTU
 *   store.addActivity yalnızca şu alanları yazar:
 *     date, garden, type, scope, scopeDetail, codes, rows, detail, amount
 *   Maliyet / malzeme / süre / yapan kişi bilgileri bu listede
 *   olmadığı için kayıt oluşturulduktan hemen sonra
 *   store.updateActivity ile eklenir (updateActivity gelen alanları
 *   olduğu gibi birleştirir). Böylece store.js'e dokunmadan hiçbir
 *   bilgi sessizce kaybolmaz.
 */

import {
  esc, attr, fmtDate, fmtDateTime, toDate, todayLocalIso,
  toast, confirmDialog, downloadFile, toCsv, qs, debounce,
  sayfayaBol, sayfalamaHtml
} from "../util.js";

import {
  GARDENS, GARDEN_IDS, ACTIVITY_TYPES, ACTIVITY_SCOPES,
  parseCode, isRealTree, makeCode, rowRange, gardenTotal
} from "../layout.js";

import {
  subscribeActivities, addActivity, updateActivity, deleteActivity, canWrite, onAuth
} from "../store.js";

/* ==================================================================
 * 0) SABİTLER
 * ================================================================ */

const HEPSI = "ALL";

/** Kapsam seçenekleri (layout'tan gelir) — kolay okumak için adlandırıldı */
const KAPSAM_TUM     = ACTIVITY_SCOPES[0];   // "Tüm bahçe"
const KAPSAM_SIRALAR = ACTIVITY_SCOPES[1];   // "Belirli sıralar"
const KAPSAM_BOLGE   = ACTIVITY_SCOPES[2];   // "Belirli bölge"
const KAPSAM_AGACLAR = ACTIVITY_SCOPES[3];   // "Seçilen ağaçlar"

/**
 * Bakım hatırlatma aralıkları (gün).
 * Bunlar bir ÖNERİDİR; bahçenin gerçek programı toprağa, havaya ve
 * sulama biçimine göre değişir. Süre aşılınca uyarı rozeti çıkar.
 */
const BAKIM_ARALIK = {
  "Sulama": 10,
  "İlaçlama": 30,
  "Gübreleme": 60
};

/** Özette takip edilen bakım türleri (sıralı) */
const TAKIP_TURLERI = Object.keys(BAKIM_ARALIK);

/** Listede bir sayfada gösterilecek faaliyet sayısı */
const SAYFA = 50;

/** Serbest metin alanlarının üst sınırı */
const METIN_MAX = 120;
const DETAY_MAX = 500;

/* ==================================================================
 * 1) KÜÇÜK YARDIMCILAR
 * ================================================================ */

const sayiBicim = new Intl.NumberFormat("tr-TR");
const ondalikBicim = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const paraBicim = new Intl.NumberFormat("tr-TR", {
  style: "currency", currency: "TRY", maximumFractionDigits: 2
});

const sayi = (n) => (Number.isFinite(Number(n)) ? sayiBicim.format(Number(n)) : "0");
const ondalik = (n) => (Number.isFinite(Number(n)) ? ondalikBicim.format(Number(n)) : "0");
const para = (n) => (Number.isFinite(Number(n)) ? paraBicim.format(Number(n)) : "—");

let idSayaci = 0;
const yeniCizimId = (on = "fa") => `${on}-${++idSayaci}`;

/**
 * Metni sayıya çevirir; boş/geçersizse null döner (uydurma 0 YAZMAYIZ).
 * Türkçe yazımı da anlar:  "1500,50" · "1.500,50" · "1500 TL" · "₺1500"
 * @param {*} v
 * @param {{min?:number, max?:number}} [sinir]
 * @returns {number|null}
 */
function sayiyaCevir(v, { min = 0, max = Infinity } = {}) {
  if (v === null || v === undefined) return null;
  let s = String(v).trim().replace(/[\s₺]/g, "").replace(/tl$/i, "");
  if (!s) return null;

  s = ayiraclariCoz(s);

  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  if (n < min || n > max) return null;
  return n;
}

/**
 * Türkçe yazılmış bir sayıdaki binlik/ondalık ayıraçlarını çözer ve
 * Number()'ın anlayacağı biçime getirir.
 *
 * NEDEN: Türk kullanıcı maliyeti çoğu zaman "1.500" diye yazar. Nokta
 * ondalık sanılırsa Number("1.500") = 1.5 çıkar; 1.500 TL sessizce
 * 1,50 TL olarak kaydedilirdi. Kural: SON ayıracın konumuna bakılır.
 *   "1.500"      → binlik  → 1500
 *   "1.500,50"   → ondalık virgül → 1500.5
 *   "1500,5"     → ondalık virgül → 1500.5
 *   "1.5"        → ondalık nokta (sağında 3 hane yok) → 1.5
 *   "1.234.567"  → binlik → 1234567
 *
 * @param {string} s
 * @returns {string}
 */
function ayiraclariCoz(s) {
  const sonV = s.lastIndexOf(",");
  const sonN = s.lastIndexOf(".");

  // Hiç ayıraç yok
  if (sonV === -1 && sonN === -1) return s;

  let ondalik = null;

  if (sonV > sonN) {
    ondalik = ",";                       // "1.500,50" · "1500,5"
  } else if (sonN > -1) {
    // Noktanın sağında tam 3 hane varsa ve virgül hiç yoksa bu bir
    // BİNLİK ayıracıdır ("1.500"). Aksi hâlde ondalıktır ("1.5").
    const sagdaki = s.length - sonN - 1;
    ondalik = (sonV === -1 && sagdaki === 3) ? null : ".";
  }

  if (!ondalik) {
    // Tüm ayıraçlar binliktir: hepsini sil
    return s.replace(/[.,]/g, "");
  }

  const digeri = ondalik === "," ? "." : ",";
  return s
    .split(digeri).join("")              // binlik ayıraçlarını sil
    .replace(ondalik, ".");              // ondalığı noktaya çevir
}

/** Sayıyı forma yazarken Türkçe ondalık ayıracı kullan (1500.5 → "1500,5") */
function girdiyeYaz(n) {
  if (n === null || n === undefined || n === "") return "";
  return String(n).replace(".", ",");
}

/** Boş metni null yapar, uzunluğu sınırlar */
function metneCevir(v, max = METIN_MAX) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

/** "2026-08-14" → bugüne kaç gün kaldı/geçti (geçmiş için pozitif) */
function gunFarki(tarih) {
  const d = toDate(tarih);
  if (!d) return null;
  const bugun = new Date();
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(bugun.getFullYear(), bugun.getMonth(), bugun.getDate()).getTime();
  return Math.round((b - a) / 86400000);
}

/** Bahçe adı (bilinmeyen kimlik gelirse çökmesin) */
function bahceAdi(id) {
  return GARDENS[id]?.name || "—";
}

/**
 * Kullanıcının yazdığı ağaç kodunu düzeltir.
 * Kabul edilenler: "B1-S01-A01", "b1 s1 a1", "B1S01A01", "1-3" (sıra-ağaç).
 * @param {string} ham
 * @param {string} varsayilanBahce
 * @returns {string|null} düzgün kod veya null
 */
function koduDuzelt(ham, varsayilanBahce) {
  const s = String(ham || "").toUpperCase().replace(/[^0-9A-Z]+/g, " ").trim();
  if (!s) return null;

  // B1 S01 A01  /  B1S01A01
  let m = s.match(/^B\s*(\d+)\s*S?\s*(\d+)\s*A?\s*(\d+)$/);
  if (m) return makeCode("B" + Number(m[1]), Number(m[2]), Number(m[3]));

  // S01 A01  /  1 3  → seçili bahçe varsayılır
  m = s.match(/^S?\s*(\d+)\s*A?\s*(\d+)$/);
  if (m && varsayilanBahce) return makeCode(varsayilanBahce, Number(m[1]), Number(m[2]));

  return null;
}

/** Kapsamı tek satırda okunaklı anlatır */
function kapsamMetni(a) {
  if (a.scope === KAPSAM_SIRALAR && Array.isArray(a.rows) && a.rows.length) {
    return `${a.rows.join(", ")}. sıra`;
  }
  if (a.scope === KAPSAM_AGACLAR && Array.isArray(a.codes) && a.codes.length) {
    return a.codes.length <= 3
      ? a.codes.join(", ")
      : `${a.codes.slice(0, 3).join(", ")} +${a.codes.length - 3} ağaç`;
  }
  if (a.scopeDetail) return String(a.scopeDetail);
  return a.scope || "—";
}

/* ==================================================================
 * 2) SVG ÇUBUK GRAFİK  (harici kütüphane YOK)
 * ================================================================ */

function cubukGrafik({ baslik, veriler, toplam, birim = "kayıt" }) {
  const bId = yeniCizimId("bas");
  const dId = yeniCizimId("acik");

  const satirYuk = 28;
  const genislik = 320;
  const yukseklik = Math.max(satirYuk, veriler.length * satirYuk) + 4;
  const enBuyuk = veriler.reduce((m, v) => Math.max(m, v.deger), 0) || 1;

  const cubuklar = veriler.map((v, i) => {
    const y = i * satirYuk;
    const w = v.deger > 0 ? Math.max(2, Math.round((v.deger / enBuyuk) * genislik)) : 0;
    return `
      <text class="rp-svg-etiket" x="0" y="${y + 10}">${esc(v.etiket)}</text>
      <text class="rp-svg-deger" x="${genislik}" y="${y + 10}" text-anchor="end">${esc(sayi(v.deger))}</text>
      <rect class="rp-track" x="0" y="${y + 15}" width="${genislik}" height="8" rx="4"></rect>
      ${w ? `<rect class="rp-bar fa-bar" x="0" y="${y + 15}" width="${w}" height="8" rx="4"></rect>` : ""}
    `;
  }).join("");

  const aciklama = veriler.length
    ? veriler.map((v) => `${v.etiket}: ${sayi(v.deger)} ${birim}`).join(", ")
    : "Gösterilecek veri yok.";

  return `
    <svg class="rp-grafik-svg" viewBox="0 0 ${genislik} ${yukseklik}" role="img"
         aria-labelledby="${bId} ${dId}" preserveAspectRatio="xMinYMin meet">
      <title id="${bId}">${esc(baslik)}</title>
      <desc id="${dId}">${esc(aciklama)}</desc>
      ${cubuklar}
    </svg>`;
}

/* ==================================================================
 * 3) FORM KABUĞU
 * ================================================================ */

function secenekHtml(liste, secili) {
  return liste.map((v) => {
    const deger = typeof v === "string" ? v : v.deger;
    const ad = typeof v === "string" ? v : v.ad;
    return `<option value="${attr(deger)}"${deger === secili ? " selected" : ""}>${esc(ad)}</option>`;
  }).join("");
}

function kabukHtml() {
  const bugun = todayLocalIso();

  return `
  <div class="wrap fa-sayfa">

    <div class="row-between mb-3" data-noprint>
      <h1 class="mb-0">🚜 Faaliyetler</h1>
      <div class="btn-row">
        <button type="button" class="btn" data-eylem="csv">⬇ CSV indir</button>
        <button type="button" class="btn" data-eylem="yazdir">🖨 Yazdır / PDF</button>
      </div>
    </div>

    <!-- ============================ FORM ============================ -->
    <section class="panel fa-form" aria-labelledby="faFormBaslik" data-noprint>
      <div class="panel-head">
        <h2 class="mb-0" id="faFormBaslik">Yeni faaliyet ekle</h2>
        <span class="badge hidden" id="faDuzenRozet">Düzenleme</span>
      </div>

      <div class="fa-form-grid">
        <div class="field">
          <label for="faBahce">Bahçe</label>
          <select id="faBahce">
            ${GARDEN_IDS.length
              ? secenekHtml(GARDEN_IDS.map((id) => ({ deger: id, ad: GARDENS[id].name })), GARDEN_IDS[0])
              : `<option value="">Tüm bahçeler</option>`}
          </select>
          ${GARDEN_IDS.length === 0
            ? `<p class="field-hint">Henüz bahçe yok. Faaliyet bahçe seçilmeden kaydedilir. Bahçe eklemek için <a href="#/bahceler">Bahçeler</a> ekranına gidin.</p>`
            : ""}
        </div>

        <label class="field">
          <span>Faaliyet türü <span class="fa-zorunlu" aria-hidden="true">*</span></span>
          <select id="faTur">
            <option value="">Seçiniz…</option>
            ${secenekHtml(ACTIVITY_TYPES)}
          </select>
        </label>

        <label class="field">
          <span>Tarih <span class="fa-zorunlu" aria-hidden="true">*</span></span>
          <input type="date" id="faTarih" value="${attr(bugun)}" max="2100-12-31">
        </label>

        <label class="field">
          <span>Kapsam</span>
          <select id="faKapsam">${secenekHtml(ACTIVITY_SCOPES, KAPSAM_TUM)}</select>
        </label>
      </div>

      <!-- Kapsama göre değişen bölüm -->
      <div id="faKapsamAlan" class="fa-kapsam"></div>

      <div class="fa-form-grid">
        <label class="field">
          <span>Kullanılan malzeme / ilaç</span>
          <input type="text" id="faMalzeme" maxlength="${METIN_MAX}" placeholder="örn. Bakır sülfat">
        </label>

        <label class="field">
          <span>Miktar</span>
          <input type="text" id="faMiktar" maxlength="${METIN_MAX}" placeholder="örn. 12 kg / 200 lt">
        </label>

        <!-- DİKKAT: Bu iki alan bilerek type="number" DEĞİL.
             type="number" alanına virgüllü yazan kullanıcının değeri
             ("1500,50") tarayıcı tarafından geçersiz sayılır ve JS'e
             BOŞ olarak gelir; para sessizce kaybolurdu. type="text" +
             inputmode="decimal" ile virgül de nokta da kabul edilir. -->
        <label class="field">
          <span>Maliyet (TL)</span>
          <input type="text" id="faMaliyet" inputmode="decimal" maxlength="16" placeholder="örn. 1500 veya 1500,50">
        </label>

        <label class="field">
          <span>Süre (saat)</span>
          <input type="text" id="faSure" inputmode="decimal" maxlength="8" placeholder="örn. 3 veya 2,5">
        </label>

        <label class="field">
          <span>Yapan kişi</span>
          <input type="text" id="faKisi" maxlength="${METIN_MAX}" placeholder="örn. Mehmet Usta">
        </label>
      </div>

      <label class="field">
        <span>Detay notu</span>
        <textarea id="faDetay" maxlength="${DETAY_MAX}" rows="3"
                  placeholder="Ne yapıldı, nasıl yapıldı? (isteğe bağlı)"></textarea>
        <span class="field-hint"><span id="faDetaySayac">0</span> / ${DETAY_MAX}</span>
      </label>

      <p class="field-error hidden" id="faHata" role="alert"></p>

      <div class="btn-row">
        <button type="button" class="btn btn-primary btn-lg" data-eylem="kaydet" id="faKaydetBtn">
          Faaliyeti Kaydet
        </button>
        <button type="button" class="btn hidden" data-eylem="vazgec" id="faVazgecBtn">
          Düzenlemeden vazgeç
        </button>
      </div>
    </section>

    <div class="print-area fa-govde">

      <div class="rp-yazdir-baslik">
        <h2>Fıstık Bahçesi — Faaliyet Raporu</h2>
        <p id="faYazdirOzet" class="dim"></p>
      </div>

      <!-- ============================ ÖZET ============================ -->
      <section class="panel" aria-label="Faaliyet özeti">
        <div class="panel-head">
          <h2 class="mb-0">Bu yılın özeti</h2>
          <span class="dim" id="faYil"></span>
        </div>
        <div id="faOzet"><div class="skeleton skeleton-card"></div></div>
      </section>

      <!-- =========================== LİSTE ============================ -->
      <section class="panel" aria-label="Faaliyet kayıtları">
        <div class="panel-head">
          <h2 class="mb-0">Faaliyet kayıtları</h2>
          <span class="dim" id="faListeSayi"></span>
        </div>

        <div class="fa-filtre" role="group" aria-label="Faaliyet filtreleri" data-noprint>
          <label class="field">
            <span>Bahçe</span>
            <select id="faFBahce">
              <option value="${HEPSI}">Tüm bahçeler</option>
              ${secenekHtml(GARDEN_IDS.map((id) => ({ deger: id, ad: GARDENS[id].name })))}
            </select>
          </label>
          <label class="field">
            <span>Tür</span>
            <select id="faFTur">
              <option value="${HEPSI}">Tümü</option>
              ${secenekHtml(ACTIVITY_TYPES)}
            </select>
          </label>
          <label class="field">
            <span>Başlangıç</span>
            <input type="date" id="faFBas">
          </label>
          <label class="field">
            <span>Bitiş</span>
            <input type="date" id="faFBit">
          </label>
          <div class="fa-filtre-btn">
            <button type="button" class="btn btn-sm" data-eylem="filtreTemizle">Filtreleri temizle</button>
          </div>
        </div>

        <div id="faListe"><div class="skeleton skeleton-card"></div></div>
      </section>

    </div>
  </div>`;
}

/* ==================================================================
 * 4) KAPSAM ALANI (kapsama göre değişen giriş)
 * ================================================================ */

function kapsamAlanHtml(kapsam, bahceId, secimler) {
  if (kapsam === KAPSAM_SIRALAR) {
    const g = GARDENS[bahceId];
    if (!g) return "";
    const cipler = Array.from({ length: g.rows }, (_, i) => {
      const no = i + 1;
      const aralik = rowRange(bahceId, no);
      const secili = secimler.siralar.has(no);
      return `
        <button type="button" class="chip fa-sira-cip" data-sira="${no}"
                aria-pressed="${secili ? "true" : "false"}"
                title="${attr(`${no}. sırada ${aralik ? aralik.count : 0} ağaç var`)}">
          ${no}<span class="fa-sira-adet">${aralik ? aralik.count : 0}</span>
        </button>`;
    }).join("");

    return `
      <fieldset class="fa-kapsam-kutu">
        <legend>Hangi sıralar?</legend>
        <div class="btn-row mb-3">
          <button type="button" class="btn btn-sm" data-eylem="siraHepsi">Tümünü seç</button>
          <button type="button" class="btn btn-sm" data-eylem="siraTemizle">Seçimi temizle</button>
        </div>
        <div class="chip-row fa-siralar">${cipler}</div>
        <p class="field-hint" id="faSiraOzet"></p>
      </fieldset>`;
  }

  if (kapsam === KAPSAM_BOLGE) {
    return `
      <fieldset class="fa-kapsam-kutu">
        <legend>Hangi bölge?</legend>
        <label class="field">
          <span>Bölge tarifi</span>
          <input type="text" id="faBolge" maxlength="${METIN_MAX}"
                 value="${attr(secimler.bolge)}"
                 placeholder="örn. Kuzey uç, yol kenarı ilk 5 sıra">
        </label>
      </fieldset>`;
  }

  if (kapsam === KAPSAM_AGACLAR) {
    const cipler = secimler.kodlar.length
      ? secimler.kodlar.map((k) => `
          <span class="chip fa-kod-cip">
            ${esc(k)}
            <button type="button" class="fa-kod-sil" data-kodsil="${attr(k)}"
                    aria-label="${attr(k + " kodunu listeden çıkar")}">✕</button>
          </span>`).join("")
      : `<p class="dim mb-0">Henüz ağaç eklenmedi.</p>`;

    return `
      <fieldset class="fa-kapsam-kutu">
        <legend>Hangi ağaçlar?</legend>
        <div class="fa-kod-giris">
          <label class="field grow">
            <span>Ağaç kodu</span>
            <input type="text" id="faKodGiris" placeholder="örn. B1-S14-A07" autocomplete="off">
          </label>
          <button type="button" class="btn" data-eylem="kodEkle">Ekle</button>
        </div>
        <p class="field-hint">
          Kısa yazabilirsiniz: <strong>b1 14 7</strong> veya <strong>14 7</strong>
          (seçili bahçe kullanılır). Kod haritada gerçekten ağaç olan bir yeri
          göstermiyorsa eklenmez.
        </p>
        <div class="chip-row fa-kodlar">${cipler}</div>
      </fieldset>`;
  }

  // Tüm bahçe
  const g = GARDENS[bahceId];
  return `
    <p class="field-hint fa-kapsam-bilgi">
      Faaliyet <strong>${esc(g ? g.name : "Tüm bahçeler")}</strong> bahçesinin tamamına
      (${esc(sayi(g ? gardenTotal(g.id) : 0))} ağaç) işlenecek.
    </p>`;
}

/* ==================================================================
 * 5) LİSTE VE ÖZET ÜRETİCİLERİ
 * ================================================================ */

function listeHtml(kayitlar, sayfa) {
  if (!kayitlar.length) {
    return `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">📋</span>
        <h3>Kayıt yok</h3>
        <p>Bu filtrelerle faaliyet bulunamadı. Yukarıdaki formdan yeni bir faaliyet ekleyebilirsiniz.</p>
      </div>`;
  }

  const sb = sayfayaBol(kayitlar, sayfa, SAYFA);
  const parca = sb.parca;

  const kartlar = parca.map((a) => {
    const gun = gunFarki(a.date);
    const gunMetni = gun === null ? "" : (gun === 0 ? "bugün" : (gun > 0 ? `${gun} gün önce` : `${-gun} gün sonra`));
    const satirlar = [];

    if (a.material || a.amount) {
      satirlar.push({
        ad: "Malzeme",
        deger: [a.material, a.amount].filter(Boolean).join(" · ")
      });
    }
    if (Number.isFinite(Number(a.hours)) && a.hours !== null && a.hours !== "") {
      satirlar.push({ ad: "Süre", deger: `${ondalik(a.hours)} saat` });
    }
    if (Number.isFinite(Number(a.cost)) && a.cost !== null && a.cost !== "") {
      satirlar.push({ ad: "Maliyet", deger: para(a.cost) });
    }
    if (a.person) satirlar.push({ ad: "Yapan", deger: a.person });
    if (a.detail) satirlar.push({ ad: "Detay", deger: a.detail });
    if (a.by) satirlar.push({ ad: "Kaydeden", deger: a.by });

    return `
      <article class="fa-kart" data-id="${attr(a.id)}">
        <header class="fa-kart-bas">
          <div>
            <span class="fa-kart-tur">${esc(a.type || "Faaliyet")}</span>
            <span class="badge">${esc(bahceAdi(a.garden))}</span>
          </div>
          <div class="fa-kart-tarih">
            <strong>${esc(fmtDate(a.date))}</strong>
            ${gunMetni ? `<span class="dim">${esc(gunMetni)}</span>` : ""}
          </div>
        </header>

        <p class="fa-kart-kapsam">
          <span class="badge badge-info">${esc(a.scope || "—")}</span>
          <span>${esc(kapsamMetni(a))}</span>
        </p>

        ${satirlar.length ? `
          <dl class="fa-kart-detay">
            ${satirlar.map((s) => `
              <div>
                <dt>${esc(s.ad)}</dt>
                <dd>${esc(s.deger)}</dd>
              </div>`).join("")}
          </dl>` : ""}

        <footer class="btn-row" data-noprint>
          <button type="button" class="btn btn-sm" data-duzenle="${attr(a.id)}">✎ Düzenle</button>
          <button type="button" class="btn btn-sm btn-danger" data-sil="${attr(a.id)}">🗑 Sil</button>
        </footer>
      </article>`;
  }).join("");

  return `
    <div class="fa-liste">${kartlar}</div>
    <div class="rp-liste-alt">
      <p class="dim">${esc(sayi(sb.bas))}–${esc(sayi(sb.bit))} arası gösteriliyor (toplam ${esc(sayi(kayitlar.length))} kayıt).</p>
      ${sayfalamaHtml(sb.sayfa, sb.toplamSayfa)}
    </div>`;
}

function ozetHtml(tumKayitlar) {
  const yil = todayLocalIso().slice(0, 4);
  const buYil = tumKayitlar.filter((a) => String(a.date || "").startsWith(yil));

  /* --- Bahçe başına sayı ve maliyet --- */
  const bahceOzet = GARDEN_IDS.map((id) => {
    const liste = buYil.filter((a) => a.garden === id);
    const maliyet = liste.reduce((t, a) => t + (sayiyaCevir(a.cost) || 0), 0);
    const sure = liste.reduce((t, a) => t + (sayiyaCevir(a.hours) || 0), 0);
    return { id, ad: GARDENS[id].name, adet: liste.length, maliyet, sure };
  });
  const bilinmeyen = buYil.filter((a) => !GARDENS[a.garden]);
  const toplamMaliyet = buYil.reduce((t, a) => t + (sayiyaCevir(a.cost) || 0), 0);
  const toplamSure = buYil.reduce((t, a) => t + (sayiyaCevir(a.hours) || 0), 0);

  /* --- Türe göre dağılım --- */
  const turVeri = ACTIVITY_TYPES
    .map((t) => ({ etiket: t, deger: buYil.filter((a) => a.type === t).length }))
    .filter((v) => v.deger > 0);

  /* --- Son bakımlar (tüm zamanlar) --- */
  const sonBakim = GARDEN_IDS.map((id) => {
    const satirlar = TAKIP_TURLERI.map((tur) => {
      const liste = tumKayitlar
        .filter((a) => a.garden === id && a.type === tur && a.date)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const son = liste[0] || null;
      const gun = son ? gunFarki(son.date) : null;
      const sinir = BAKIM_ARALIK[tur];
      const gecikti = gun !== null && gun > sinir;
      return { tur, son, gun, sinir, gecikti };
    });
    return { id, ad: GARDENS[id].name, satirlar };
  });

  return `
    <div class="fa-ozet-kartlar">
      ${bahceOzet.map((b) => `
        <div class="rp-stat">
          <span class="rp-stat-ad">${esc(b.ad)}</span>
          <strong class="rp-stat-deger">${esc(sayi(b.adet))}</strong>
          <span class="rp-stat-alt">faaliyet · ${esc(para(b.maliyet))}</span>
        </div>`).join("")}
      <div class="rp-stat">
        <span class="rp-stat-ad">Toplam maliyet</span>
        <strong class="rp-stat-deger">${esc(para(toplamMaliyet))}</strong>
        <span class="rp-stat-alt">${esc(sayi(buYil.length))} faaliyet</span>
      </div>
      <div class="rp-stat">
        <span class="rp-stat-ad">Toplam süre</span>
        <strong class="rp-stat-deger">${esc(ondalik(toplamSure))}</strong>
        <span class="rp-stat-alt">saat</span>
      </div>
    </div>

    ${bilinmeyen.length ? `
      <p class="field-hint">
        ${esc(sayi(bilinmeyen.length))} kaydın bahçesi belirtilmemiş; bahçe
        kartlarında sayılmadı, toplamlara dahildir.
      </p>` : ""}

    <div class="fa-ozet-alt">
      <section aria-label="Faaliyet türüne göre dağılım">
        <h3>Türe göre dağılım</h3>
        ${turVeri.length
          ? cubukGrafik({ baslik: `${yil} yılı faaliyet türleri`, veriler: turVeri, toplam: buYil.length })
          : `<p class="dim">${esc(yil)} yılında henüz faaliyet kaydı yok.</p>`}
      </section>

      <section aria-label="Son bakımlar">
        <h3>Son bakımlar</h3>
        <p class="field-hint">
          Öneri aralıkları: sulama ${BAKIM_ARALIK["Sulama"]} gün,
          ilaçlama ${BAKIM_ARALIK["İlaçlama"]} gün,
          gübreleme ${BAKIM_ARALIK["Gübreleme"]} gün. Süre aşılınca uyarı çıkar;
          kendi programınıza göre değerlendirin.
        </p>
        <div class="fa-bakim">
          ${sonBakim.map((b) => `
            <div class="fa-bakim-bahce">
              <h4>${esc(b.ad)}</h4>
              <ul class="fa-bakim-liste">
                ${b.satirlar.map((s) => `
                  <li class="${s.gecikti ? "fa-gecikti" : ""}">
                    <span class="fa-bakim-tur">${esc(s.tur)}</span>
                    ${s.son
                      ? `<span class="fa-bakim-tarih">${esc(fmtDate(s.son.date))}</span>
                         <span class="badge ${s.gecikti ? "badge-warn" : "badge-ok"}">
                           ${esc(s.gun === 0 ? "bugün" : `${s.gun} gün önce`)}${s.gecikti ? " · gecikti" : ""}
                         </span>`
                      : `<span class="badge badge-danger">hiç kayıt yok</span>`}
                  </li>`).join("")}
              </ul>
            </div>`).join("")}
        </div>
      </section>
    </div>`;
}

/* ==================================================================
 * 6) CSV
 * ================================================================ */

const CSV_BASLIKLAR = [
  { key: "tarihMetin", label: "Tarih" },
  { key: "bahceAd", label: "Bahçe" },
  { key: "type", label: "Faaliyet" },
  { key: "scope", label: "Kapsam" },
  { key: "kapsamMetin", label: "Kapsam detayı" },
  { key: "siraMetin", label: "Sıralar" },
  { key: "kodMetin", label: "Ağaç kodları" },
  { key: "material", label: "Malzeme / ilaç" },
  { key: "amount", label: "Miktar" },
  { key: "hours", label: "Süre (saat)" },
  { key: "cost", label: "Maliyet (TL)" },
  { key: "person", label: "Yapan kişi" },
  { key: "detail", label: "Detay" },
  { key: "by", label: "Kaydeden" },
  { key: "kayitMetin", label: "Kayıt zamanı" }
];

function csvIndir(kayitlar) {
  if (!kayitlar.length) {
    toast("Dışa aktarılacak faaliyet yok.", "warn");
    return;
  }
  try {
    // Excel-Türkçe ondalık ayıracı olarak virgül bekler
    const trSayi = (v) =>
      (v === null || v === undefined || v === "") ? "" : String(v).replace(".", ",");

    const veri = kayitlar.map((a) => ({
      ...a,
      cost: trSayi(a.cost),
      hours: trSayi(a.hours),
      tarihMetin: fmtDate(a.date),
      bahceAd: bahceAdi(a.garden),
      kapsamMetin: a.scopeDetail || kapsamMetni(a),
      siraMetin: Array.isArray(a.rows) ? a.rows.join(", ") : "",
      kodMetin: Array.isArray(a.codes) ? a.codes.join(", ") : "",
      kayitMetin: a.ts ? fmtDateTime(a.ts) : ""
    }));
    downloadFile(
      `fistik-faaliyetler-${todayLocalIso()}.csv`,
      toCsv(veri, CSV_BASLIKLAR),
      "text/csv;charset=utf-8"
    );
    toast(`${sayi(kayitlar.length)} faaliyet CSV olarak indirildi.`, "ok");
  } catch (err) {
    console.error("[faaliyet] CSV üretilemedi:", err);
    toast("Dosya indirilemedi. Tarayıcı indirmeyi engellemiş olabilir.", "err");
  }
}

/* ==================================================================
 * 7) GÖRÜNÜM
 * ================================================================ */

/**
 * @param {HTMLElement} container
 * @param {object} [params]
 * @returns {Function} cleanup
 */
export default function render(container, params) {
  const durum = {
    kayitlar: null,          // null = henüz yüklenmedi
    sayfa: 1,
    duzenlenenId: null,
    kaydediliyor: false,
    filtre: { bahce: HEPSI, tur: HEPSI, bas: "", bit: "" },
    // Form içindeki kapsam seçimleri (yeniden çizimlerde korunur)
    secim: { siralar: new Set(), kodlar: [], bolge: "" }
  };

  container.innerHTML = kabukHtml();

  // Yalnızca görüntüleme yetkisi olan kullanıcı formu ve düzenle/sil
  // düğmelerini görmez (her dokunuşta "yetkiniz yok" hatası almasın)
  const sayfaKok = container.querySelector(".fa-sayfa");
  function yetkiyiUygula() {
    sayfaKok?.toggleAttribute("data-salt-okunur", !canWrite());
  }
  yetkiyiUygula();
  // Rol, oturum açıldıktan biraz sonra belli olur: belli olunca yeniden bak
  const yetkiCikis = onAuth(() => yetkiyiUygula());

  const el = {
    // form
    bahce: qs("#faBahce", container),
    tur: qs("#faTur", container),
    tarih: qs("#faTarih", container),
    kapsam: qs("#faKapsam", container),
    kapsamAlan: qs("#faKapsamAlan", container),
    malzeme: qs("#faMalzeme", container),
    miktar: qs("#faMiktar", container),
    maliyet: qs("#faMaliyet", container),
    sure: qs("#faSure", container),
    kisi: qs("#faKisi", container),
    detay: qs("#faDetay", container),
    detaySayac: qs("#faDetaySayac", container),
    hata: qs("#faHata", container),
    kaydetBtn: qs("#faKaydetBtn", container),
    vazgecBtn: qs("#faVazgecBtn", container),
    formBaslik: qs("#faFormBaslik", container),
    duzenRozet: qs("#faDuzenRozet", container),
    // filtre
    fBahce: qs("#faFBahce", container),
    fTur: qs("#faFTur", container),
    fBas: qs("#faFBas", container),
    fBit: qs("#faFBit", container),
    // çıktı
    ozet: qs("#faOzet", container),
    liste: qs("#faListe", container),
    listeSayi: qs("#faListeSayi", container),
    yil: qs("#faYil", container),
    yazdirOzet: qs("#faYazdirOzet", container)
  };

  el.yil.textContent = todayLocalIso().slice(0, 4) + " yılı";

  /* ---------------- Kapsam alanı ---------------- */

  function kapsamCiz() {
    el.kapsamAlan.innerHTML = kapsamAlanHtml(el.kapsam.value, el.bahce.value, durum.secim);
    siraOzetiniGuncelle();
  }

  function siraOzetiniGuncelle() {
    const ozet = qs("#faSiraOzet", container);
    if (!ozet) return;
    const secili = Array.from(durum.secim.siralar).sort((a, b) => a - b);
    if (!secili.length) {
      ozet.textContent = "Henüz sıra seçilmedi.";
      return;
    }
    const agacSayisi = secili.reduce((t, no) => {
      const r = rowRange(el.bahce.value, no);
      return t + (r ? r.count : 0);
    }, 0);
    ozet.textContent = `${secili.length} sıra seçildi (${secili.join(", ")}) · toplam ${sayi(agacSayisi)} ağaç.`;
  }

  /* ---------------- Hata gösterimi ---------------- */

  function hataGoster(mesaj, odakElemani) {
    el.hata.textContent = mesaj;
    el.hata.classList.remove("hidden");
    toast(mesaj, "err");
    if (odakElemani) {
      try { odakElemani.focus(); } catch { /* önemsiz */ }
    }
  }
  function hatayiTemizle() {
    el.hata.textContent = "";
    el.hata.classList.add("hidden");
  }

  /* ---------------- Formu okuma / doldurma / sıfırlama ---------------- */

  function formuOku() {
    const kapsam = el.kapsam.value;
    const bolgeGirisi = qs("#faBolge", container);
    if (bolgeGirisi) durum.secim.bolge = bolgeGirisi.value;

    const siralar = Array.from(durum.secim.siralar).sort((a, b) => a - b);

    let scopeDetail = null;
    if (kapsam === KAPSAM_BOLGE) scopeDetail = metneCevir(durum.secim.bolge);
    else if (kapsam === KAPSAM_SIRALAR && siralar.length) scopeDetail = `${siralar.join(", ")}. sıra`;
    else if (kapsam === KAPSAM_AGACLAR && durum.secim.kodlar.length) {
      scopeDetail = `${durum.secim.kodlar.length} ağaç`;
    }

    return {
      date: el.tarih.value || todayLocalIso(),
      garden: el.bahce.value || null,
      type: el.tur.value || null,
      scope: kapsam,
      scopeDetail,
      rows: kapsam === KAPSAM_SIRALAR && siralar.length ? siralar : null,
      codes: kapsam === KAPSAM_AGACLAR && durum.secim.kodlar.length ? durum.secim.kodlar.slice() : null,
      detail: metneCevir(el.detay.value, DETAY_MAX),
      amount: metneCevir(el.miktar.value),
      // Şemada olmayan ama kullanıcının girdiği bilgiler:
      material: metneCevir(el.malzeme.value),
      cost: sayiyaCevir(el.maliyet.value, { min: 0, max: 100000000 }),
      hours: sayiyaCevir(el.sure.value, { min: 0, max: 1000 }),
      person: metneCevir(el.kisi.value)
    };
  }

  function formuDoldur(a) {
    el.bahce.value = GARDENS[a.garden] ? a.garden : (GARDEN_IDS[0] || "");
    el.tur.value = ACTIVITY_TYPES.includes(a.type) ? a.type : "";
    el.tarih.value = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || "")) ? a.date : todayLocalIso();
    el.kapsam.value = ACTIVITY_SCOPES.includes(a.scope) ? a.scope : KAPSAM_TUM;

    durum.secim.siralar = new Set(
      Array.isArray(a.rows) ? a.rows.map(Number).filter((n) => Number.isInteger(n)) : []
    );
    durum.secim.kodlar = Array.isArray(a.codes) ? a.codes.filter(isRealTree) : [];
    durum.secim.bolge = a.scope === KAPSAM_BOLGE ? String(a.scopeDetail || "") : "";

    el.malzeme.value = a.material || "";
    el.miktar.value = a.amount || "";
    el.maliyet.value = (a.cost === 0 || a.cost) ? girdiyeYaz(a.cost) : "";
    el.sure.value = (a.hours === 0 || a.hours) ? girdiyeYaz(a.hours) : "";
    el.kisi.value = a.person || "";
    el.detay.value = a.detail || "";
    detaySayaciniGuncelle();
    kapsamCiz();
  }

  function formuSifirla() {
    el.tur.value = "";
    el.tarih.value = todayLocalIso();
    el.kapsam.value = KAPSAM_TUM;
    durum.secim.siralar = new Set();
    durum.secim.kodlar = [];
    durum.secim.bolge = "";
    el.malzeme.value = "";
    el.miktar.value = "";
    el.maliyet.value = "";
    el.sure.value = "";
    el.detay.value = "";
    // "Yapan kişi" bilerek korunur: aynı kişi arka arkaya kayıt girer.
    detaySayaciniGuncelle();
    hatayiTemizle();
    kapsamCiz();
  }

  function duzenlemeyiBitir() {
    durum.duzenlenenId = null;
    el.formBaslik.textContent = "Yeni faaliyet ekle";
    el.kaydetBtn.textContent = "Faaliyeti Kaydet";
    el.vazgecBtn.classList.add("hidden");
    el.duzenRozet.classList.add("hidden");
  }

  function detaySayaciniGuncelle() {
    const n = String(el.detay.value || "").length;
    el.detaySayac.textContent = String(n);
    el.detaySayac.parentElement?.classList.toggle("fa-sinirda", n > DETAY_MAX - 40);
  }

  /* ---------------- Kaydetme ---------------- */

  async function kaydet() {
    if (durum.kaydediliyor) return;
    hatayiTemizle();

    const veri = formuOku();

    if (!veri.type) { hataGoster("Lütfen faaliyet türünü seçin.", el.tur); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(veri.date)) { hataGoster("Lütfen geçerli bir tarih girin.", el.tarih); return; }
    if (veri.scope === KAPSAM_SIRALAR && !veri.rows) {
      hataGoster("En az bir sıra seçin ya da kapsamı “Tüm bahçe” yapın."); return;
    }
    if (veri.scope === KAPSAM_AGACLAR && !veri.codes) {
      hataGoster("En az bir ağaç kodu ekleyin ya da kapsamı “Tüm bahçe” yapın."); return;
    }
    if (veri.scope === KAPSAM_BOLGE && !veri.scopeDetail) {
      hataGoster("Bölgeyi kısaca tarif edin (örn. “yol kenarı ilk 5 sıra”)."); return;
    }
    if (el.maliyet.value.trim() && veri.cost === null) {
      hataGoster("Maliyet sayı olmalı (örn. 1500 veya 1500,50).", el.maliyet); return;
    }
    if (el.sure.value.trim() && veri.hours === null) {
      hataGoster("Süre sayı olmalı (örn. 3 veya 2,5).", el.sure); return;
    }
    if (veri.date > todayLocalIso()) {
      const devam = await confirmDialog(
        "Girdiğiniz tarih ileri bir gün. Kayıt yine de eklensin mi?",
        { okText: "Evet, ekle", cancelText: "Tarihi düzelteyim" }
      );
      if (!devam) { el.tarih.focus(); return; }
    }

    durum.kaydediliyor = true;
    el.kaydetBtn.disabled = true;
    el.kaydetBtn.textContent = "Kaydediliyor…";

    try {
      if (durum.duzenlenenId) {
        // Düzenleme: tüm alanlar tek seferde birleştirilir
        await updateActivity(durum.duzenlenenId, veri);
        toast("Faaliyet güncellendi.", "ok");
        duzenlemeyiBitir();
        formuSifirla();
      } else {
        // store.addActivity yalnızca temel alanları yazar; kalanlar
        // hemen ardından updateActivity ile eklenir.
        const temel = {
          date: veri.date, garden: veri.garden, type: veri.type,
          scope: veri.scope, scopeDetail: veri.scopeDetail,
          codes: veri.codes, rows: veri.rows,
          detail: veri.detail, amount: veri.amount
        };
        const kayit = await addActivity(temel);

        const ekler = {};
        if (veri.material !== null) ekler.material = veri.material;
        if (veri.cost !== null) ekler.cost = veri.cost;
        if (veri.hours !== null) ekler.hours = veri.hours;
        if (veri.person !== null) ekler.person = veri.person;

        if (Object.keys(ekler).length) {
          if (kayit && kayit.id) {
            try {
              await updateActivity(kayit.id, ekler);
            } catch (err) {
              console.error("[faaliyet] Ek bilgiler kaydedilemedi:", err);
              toast(
                "Faaliyet kaydedildi ancak maliyet/malzeme bilgileri eklenemedi. " +
                "Kaydı düzenleyip tekrar deneyin.",
                "warn"
              );
            }
          } else {
            toast(
              "Faaliyet kaydedildi ancak maliyet/malzeme bilgileri eklenemedi. " +
              "Kaydı düzenleyip tekrar deneyin.",
              "warn"
            );
          }
        }
        toast("Faaliyet kaydedildi.", "ok");
        formuSifirla();
      }
    } catch (err) {
      console.error("[faaliyet] Kaydedilemedi:", err);
      hataGoster(err?.message || "Faaliyet kaydedilemedi. Lütfen tekrar deneyin.");
    } finally {
      durum.kaydediliyor = false;
      el.kaydetBtn.disabled = false;
      // Metin, işlem sonrası GERÇEK duruma göre yazılır (düzenleme bittiyse
      // "Faaliyeti Kaydet"e döner; hata olduysa düzenleme metni kalır).
      el.kaydetBtn.textContent = durum.duzenlenenId ? "Değişikliği Kaydet" : "Faaliyeti Kaydet";
    }
  }

  /* ---------------- Listeleme ---------------- */

  let filtreliListe = [];

  function filtrele(kayitlar) {
    const f = durum.filtre;
    return kayitlar.filter((a) => {
      if (f.bahce !== HEPSI && a.garden !== f.bahce) return false;
      if (f.tur !== HEPSI && a.type !== f.tur) return false;
      const t = String(a.date || "");
      if (f.bas && t < f.bas) return false;
      if (f.bit && t > f.bit) return false;
      return true;
    });
  }

  function ciz() {
    if (durum.kayitlar === null) {
      el.ozet.innerHTML = `<div class="skeleton skeleton-card"></div>`;
      el.liste.innerHTML = `<p class="dim"><span class="spinner" aria-hidden="true"></span> Faaliyetler yükleniyor…</p>`;
      el.listeSayi.textContent = "";
      return;
    }

    filtreliListe = filtrele(durum.kayitlar);

    el.ozet.innerHTML = ozetHtml(durum.kayitlar);
    el.liste.innerHTML = listeHtml(filtreliListe, durum.yazdirTumu ? 0 : durum.sayfa);
    el.listeSayi.textContent = `${sayi(filtreliListe.length)} kayıt`;

    const f = durum.filtre;
    const ozetParcalar = [
      f.bahce === HEPSI ? "Tüm bahçeler" : bahceAdi(f.bahce),
      f.tur === HEPSI ? "Tüm türler" : f.tur
    ];
    if (f.bas || f.bit) ozetParcalar.push(`${f.bas ? fmtDate(f.bas) : "…"} – ${f.bit ? fmtDate(f.bit) : "…"}`);
    el.yazdirOzet.textContent =
      `${ozetParcalar.join(" · ")} · ${sayi(filtreliListe.length)} kayıt · ${fmtDate(new Date())}`;
  }

  const cizGec = debounce(ciz, 60);

  /* ---------------- Olaylar ---------------- */

  const baglar = [];
  function bagla(hedef, olay, fn) {
    if (!hedef) return;
    hedef.addEventListener(olay, fn);
    baglar.push(() => hedef.removeEventListener(olay, fn));
  }

  bagla(el.bahce, "change", () => {
    // Bahçe değişince başka bahçeye ait seçimler geçersizdir
    const g = GARDENS[el.bahce.value];
    const eskiSira = durum.secim.siralar.size;
    durum.secim.siralar = new Set(
      Array.from(durum.secim.siralar).filter((n) => g && n >= 1 && n <= g.rows)
    );
    const eskiKod = durum.secim.kodlar.length;
    durum.secim.kodlar = durum.secim.kodlar.filter((k) => k.startsWith(el.bahce.value + "-"));
    if (eskiSira !== durum.secim.siralar.size || eskiKod !== durum.secim.kodlar.length) {
      toast("Bahçe değişti; başka bahçeye ait seçimler kaldırıldı.", "info");
    }
    kapsamCiz();
  });

  bagla(el.kapsam, "change", kapsamCiz);
  bagla(el.detay, "input", detaySayaciniGuncelle);

  /* Bölge tarifi kapsam alanının içinde olduğu için her yeniden çizimde
     yeniden oluşur. Yazılanı ANINDA saklarız; yoksa bahçe değiştirince
     veya kapsam seçimi değişince kullanıcının yazdığı metin uçardı. */
  bagla(container, "input", (e) => {
    const hedef = e.target;
    if (hedef instanceof Element && hedef.id === "faBolge") {
      durum.secim.bolge = hedef.value;
    }
  });

  bagla(el.fBahce, "change", () => { durum.filtre.bahce = el.fBahce.value; durum.sayfa = 1; ciz(); });
  bagla(el.fTur, "change", () => { durum.filtre.tur = el.fTur.value; durum.sayfa = 1; ciz(); });
  bagla(el.fBas, "change", () => { durum.filtre.bas = el.fBas.value; durum.sayfa = 1; ciz(); });
  bagla(el.fBit, "change", () => { durum.filtre.bit = el.fBit.value; durum.sayfa = 1; ciz(); });

  /** Ağaç kodu ekleme (buton veya Enter) */
  function kodEkle() {
    const giris = qs("#faKodGiris", container);
    if (!giris) return;
    const ham = giris.value;
    if (!String(ham).trim()) return;

    const kod = koduDuzelt(ham, el.bahce.value);
    if (!kod || !parseCode(kod)) {
      hataGoster(`“${String(ham).trim()}” bir ağaç kodu gibi görünmüyor. Örnek: B1-S14-A07`, giris);
      return;
    }
    if (!isRealTree(kod)) {
      hataGoster(`${kod} haritada boş bir yer; orada ağaç yok.`, giris);
      return;
    }
    if (!kod.startsWith(el.bahce.value + "-")) {
      hataGoster(`${kod} başka bir bahçeye ait. Önce yukarıdan o bahçeyi seçin.`, giris);
      return;
    }
    if (durum.secim.kodlar.includes(kod)) {
      toast(`${kod} zaten listede.`, "info");
      giris.value = "";
      return;
    }

    hatayiTemizle();
    durum.secim.kodlar.push(kod);
    durum.secim.kodlar.sort((a, b) => a.localeCompare(b, "tr"));
    kapsamCiz();
    const yeniGiris = qs("#faKodGiris", container);
    if (yeniGiris) { yeniGiris.value = ""; yeniGiris.focus(); }
  }

  // Kod kutusunda Enter → ekle (form olmadığı için elle bağlanır)
  bagla(container, "keydown", (e) => {
    if (e.key !== "Enter") return;
    const hedef = e.target;
    if (hedef instanceof Element && hedef.id === "faKodGiris") {
      e.preventDefault();
      kodEkle();
    }
  });

  bagla(container, "click", (e) => {
    const hedef = e.target instanceof Element ? e.target : null;
    if (!hedef) return;

    /* --- Sayfa düğmeleri --- */
    const sayfaBtn = hedef.closest("[data-sayfa]");
    if (sayfaBtn) {
      durum.sayfa = Number(sayfaBtn.dataset.sayfa) || 1;
      el.liste.innerHTML = listeHtml(filtreliListe, durum.sayfa);
      el.liste.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    /* --- Sıra çipleri --- */
    const siraCip = hedef.closest(".fa-sira-cip");
    if (siraCip) {
      const no = Number(siraCip.dataset.sira);
      if (durum.secim.siralar.has(no)) durum.secim.siralar.delete(no);
      else durum.secim.siralar.add(no);
      siraCip.setAttribute("aria-pressed", String(durum.secim.siralar.has(no)));
      siraOzetiniGuncelle();
      return;
    }

    /* --- Ağaç kodu silme --- */
    const kodSil = hedef.closest("[data-kodsil]");
    if (kodSil) {
      durum.secim.kodlar = durum.secim.kodlar.filter((k) => k !== kodSil.dataset.kodsil);
      kapsamCiz();
      return;
    }

    /* --- Kayıt düzenle --- */
    const duzenleBtn = hedef.closest("[data-duzenle]");
    if (duzenleBtn) {
      const kayit = (durum.kayitlar || []).find((a) => a.id === duzenleBtn.dataset.duzenle);
      if (!kayit) { toast("Kayıt bulunamadı; liste yenilenmiş olabilir.", "warn"); return; }
      durum.duzenlenenId = kayit.id;
      formuDoldur(kayit);
      el.formBaslik.textContent = "Faaliyeti düzenle";
      el.kaydetBtn.textContent = "Değişikliği Kaydet";
      el.vazgecBtn.classList.remove("hidden");
      el.duzenRozet.classList.remove("hidden");
      el.duzenRozet.textContent = `Düzenleniyor: ${fmtDate(kayit.date)} ${kayit.type || ""}`.trim();
      // scrollIntoView her ortamda bulunmayabilir; olmazsa akış kesilmesin
      try {
        qs(".fa-form", container)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      } catch { /* önemsiz */ }
      try { el.tur.focus(); } catch { /* önemsiz */ }
      return;
    }

    /* --- Kayıt sil --- */
    const silBtn = hedef.closest("[data-sil]");
    if (silBtn) {
      const id = silBtn.dataset.sil;
      const kayit = (durum.kayitlar || []).find((a) => a.id === id);
      const ad = kayit ? `${fmtDate(kayit.date)} · ${kayit.type || "faaliyet"}` : "bu kayıt";
      confirmDialog(`${ad} silinsin mi? Bu işlem geri alınamaz.`, {
        okText: "Evet, sil", cancelText: "Vazgeç", danger: true
      }).then(async (onay) => {
        if (!onay) return;
        try {
          await deleteActivity(id);
          if (durum.duzenlenenId === id) { duzenlemeyiBitir(); formuSifirla(); }
          toast("Faaliyet silindi.", "ok");
        } catch (err) {
          console.error("[faaliyet] Silinemedi:", err);
          toast(err?.message || "Faaliyet silinemedi.", "err");
        }
      });
      return;
    }

    /* --- Genel eylemler --- */
    const eylemBtn = hedef.closest("[data-eylem]");
    if (!eylemBtn) return;

    switch (eylemBtn.dataset.eylem) {
      case "kaydet":
        kaydet();
        break;

      case "vazgec":
        duzenlemeyiBitir();
        formuSifirla();
        toast("Düzenlemeden vazgeçildi.", "info");
        break;

      case "kodEkle":
        kodEkle();
        break;

      case "siraHepsi": {
        const g = GARDENS[el.bahce.value];
        if (g) for (let i = 1; i <= g.rows; i++) durum.secim.siralar.add(i);
        kapsamCiz();
        break;
      }

      case "siraTemizle":
        durum.secim.siralar.clear();
        kapsamCiz();
        break;

      case "filtreTemizle":
        durum.filtre = { bahce: HEPSI, tur: HEPSI, bas: "", bit: "" };
        el.fBahce.value = HEPSI;
        el.fTur.value = HEPSI;
        el.fBas.value = "";
        el.fBit.value = "";
        durum.sayfa = 1;
        ciz();
        break;

      case "csv":
        csvIndir(filtreliListe);
        break;

      case "yazdir":
        // Yazdırırken yalnız açık sayfa değil, bütün liste basılsın
        durum.yazdirTumu = true;
        ciz();
        window.addEventListener("afterprint", () => { durum.yazdirTumu = false; ciz(); }, { once: true });
        setTimeout(() => window.print(), 60);
        break;
    }
  });

  /* ---------------- Veri aboneliği ---------------- */

  const aboneCikis = subscribeActivities((liste) => {
    yetkiyiUygula();
    durum.kayitlar = Array.isArray(liste) ? liste : [];
    cizGec();
  });

  kapsamCiz();
  detaySayaciniGuncelle();
  ciz();

  /* ---------------- Temizlik ---------------- */
  return function cleanup() {
    try { aboneCikis?.(); } catch { /* önemsiz */ }
    try { yetkiCikis?.(); } catch { /* önemsiz */ }
    cizGec.cancel?.();
    baglar.forEach((c) => { try { c(); } catch { /* önemsiz */ } });
    baglar.length = 0;
  };
}

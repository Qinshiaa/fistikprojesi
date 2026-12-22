/**
 * app.js — Uygulama kabuğu ve yönlendirici (router)
 * ------------------------------------------------------------------
 * Bu dosya uygulamanın iskeletidir:
 *   1. Temayı uygular (sistem / açık / koyu)
 *   2. Veri katmanını başlatır (store.init)
 *   3. Kullanıcı bilgisi gelince doğrudan kabuğa geçer
 *      (başlık + gezinme + görünüm)
 *   4. Adres çubuğundaki # rotasına göre görünüm modülünü yükler
 *   5. Çevrimdışı durumunu ve beklenmeyen hataları kullanıcıya bildirir
 *
 * GÖRÜNÜM SÖZLEŞMESİ:
 *   Her görünüm modülü varsayılan (default) bir fonksiyon verir:
 *       export default function render(container, params) { ... }
 *   Geri döndürdüğü fonksiyon (varsa) "temizlik"tir: görünümden
 *   çıkılırken çağrılır ve kurduğu TÜM abonelikleri kapatmalıdır.
 *   Böylece ağaç verisini dinleyen abonelikler üst üste birikmez.
 */

import * as store from "./store.js";
import { esc, attr, toast, confirmDialog, fmtDateTime } from "./util.js";
import { GARDENS, GARDEN_IDS, gardenTotal, totalTrees, allCodesGlobal } from "./layout.js";

/* ==================================================================
 * 0) SABİTLER
 * ================================================================ */

/** Tema seçimi (index.html içindeki açılış betiği ile aynı anahtar) */
const TEMA_ANAHTARI = "fistik.theme";

/** Tarayıcı çubuğu renkleri — base.css'teki --bg değerleriyle aynı */
const TEMA_RENGI = { light: "#eef0ee", dark: "#0f1c14" };

/** Sürüm bilgisi (üst bar rozeti ve kenar menü altı) */
const SURUM = "v20";

/** Tek tip çizgi ikonlar (24x24, currentColor) */
const svg = (d) => `<svg class="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IKON = {
  ana: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-7h6v7"/>'),
  bahce: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  agac: svg('<path d="M12 22v-7"/><path d="M8 15h8a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 6 6.5 4.2 4.2 0 0 0 6.2 15z"/>'),
  harita: svg('<path d="M3 6.5 8.5 4l7 2.5L21 4v13.5L15.5 20l-7-2.5L3 20z"/><path d="M8.5 4v13.5M15.5 6.5V20"/>'),
  faaliyet: svg('<rect x="5" y="4" width="15" height="17" rx="2"/><path d="M9 4V2.5M16 4V2.5M9 10h7M9 14h7M9 18h4"/>'),
  rapor: svg('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>'),
  takvim: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>'),
  notlar: svg('<path d="M5 3h11l4 4v14H5z"/><path d="M16 3v4h4M9 12h7M9 16h5"/>'),
  teshis: svg('<path d="M5 3v6a4 4 0 0 0 8 0V3"/><path d="M9 13v2a5 5 0 0 0 10 0v-2"/><circle cx="19" cy="10" r="2"/>'),
  ayar: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-4v-.1A1.7 1.7 0 0 0 9 19.3a1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H3v-4h.1A1.7 1.7 0 0 0 4.7 9a1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.7 1.7 1.7 0 0 0 10 3h4a1.7 1.7 0 0 0 1 1.7 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.1v4H21a1.7 1.7 0 0 0-1.6 1z"/>')
};

/** Sol menüdeki sayfalar */
const NAV = [
  { hash: "#/",         ikon: IKON.ana,      ad: "Ana Sayfa" },
  { hash: "#/bahceler", ikon: IKON.bahce,    ad: "Bahçeler" },
  { hash: "#/agaclar",  ikon: IKON.agac,     ad: "Ağaçlar" },
  { hash: "#/teshis",   ikon: IKON.teshis,   ad: "Hastalık Teşhisi" },
  { hash: "#/harita",   ikon: IKON.harita,   ad: "Harita" },
  { hash: "#/faaliyet", ikon: IKON.faaliyet, ad: "Faaliyetler" },
  { hash: "#/rapor",    ikon: IKON.rapor,    ad: "Raporlar" },
  { hash: "#/takvim",   ikon: IKON.takvim,   ad: "Takvim" },
  { hash: "#/notlar",   ikon: IKON.notlar,   ad: "Notlar" },
  { hash: "#/ayarlar",  ikon: IKON.ayar,     ad: "Ayarlar" }
];

/* ==================================================================
 * 1) TEMA
 * ================================================================ */

/** @returns {'system'|'light'|'dark'} */
export function getTheme() {
  try {
    const v = localStorage.getItem(TEMA_ANAHTARI);
    return v === "dark" || v === "light" ? v : "system";
  } catch {
    return "system";
  }
}

/** Seçilen temayı uygular ve kaydeder. */
export function setTheme(tema) {
  const t = tema === "dark" || tema === "light" ? tema : "system";
  try {
    if (t === "system") localStorage.removeItem(TEMA_ANAHTARI);
    else localStorage.setItem(TEMA_ANAHTARI, t);
  } catch (err) {
    console.warn("[app] Tema kaydedilemedi:", err);
  }
  temayiUygula(t);
}

/** data-theme özniteliğini ve tarayıcı çubuğu rengini günceller. */
function temayiUygula(t) {
  const kok = document.documentElement;
  if (t === "system") kok.removeAttribute("data-theme");
  else kok.setAttribute("data-theme", t);

  const koyu =
    t === "dark" ||
    (t === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);

  const meta = document.getElementById("tema-rengi");
  if (meta) meta.setAttribute("content", koyu ? TEMA_RENGI.dark : TEMA_RENGI.light);
}

/** Sistem teması değişirse (kullanıcı "Sistem" seçtiyse) takip et. */
function temaSisteminiDinle() {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (!mq) return;
  const elden = () => { if (getTheme() === "system") temayiUygula("system"); };
  if (mq.addEventListener) mq.addEventListener("change", elden);
  else if (mq.addListener) mq.addListener(elden);      // eski tarayıcılar
}

/* ==================================================================
 * 2) TELEFONA KURMA (PWA)
 *    Tarayıcı "kurulabilir" dediği anı yakalamalıyız; sonradan
 *    yakalanamıyor. Bu yüzden dinleyici modül yüklenir yüklenmez kurulur.
 * ================================================================ */

let kurulumOlayi = null;
const kurulumDinleyicileri = new Set();

function kurulumDuyur() {
  for (const cb of Array.from(kurulumDinleyicileri)) {
    try { cb(!!kurulumOlayi); } catch (err) { console.error("[app] Kurulum dinleyicisi:", err); }
  }
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();               // tarayıcının kendi balonunu erteliyoruz
  kurulumOlayi = e;
  kurulumDuyur();
});

window.addEventListener("appinstalled", () => {
  kurulumOlayi = null;
  kurulumDuyur();
  toast("Uygulama telefona kuruldu. Artık ana ekrandan açabilirsiniz.", "ok");
});

/** Kurulum penceresi açılabilir mi? */
export function canInstall() { return !!kurulumOlayi; }

/** Uygulama zaten kurulu olarak mı çalışıyor? */
export function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches === true ||
         window.navigator.standalone === true;
}

/** Kurulum durumu değişince haber verir. @returns {()=>void} */
export function onInstallChange(cb) {
  kurulumDinleyicileri.add(cb);
  return () => kurulumDinleyicileri.delete(cb);
}

/** Kurulum penceresini açar. @returns {Promise<boolean>} kabul edildi mi */
export async function promptInstall() {
  if (!kurulumOlayi) return false;
  const olay = kurulumOlayi;
  kurulumOlayi = null;              // her olay yalnızca bir kez kullanılabilir
  kurulumDuyur();
  try {
    olay.prompt();
    const sonuc = await olay.userChoice;
    return sonuc?.outcome === "accepted";
  } catch (err) {
    console.error("[app] Kurulum penceresi açılamadı:", err);
    return false;
  }
}

/* ==================================================================
 * 3) YÖNLENDİRİCİ
 * ================================================================ */

const rotalar = [];

/**
 * Yeni bir rota tanımlar.
 * @param {string} pattern  "#/bahce/:id" gibi
 * @param {(container:Element, params:object)=>(Function|void|Promise<Function|void>)} handler
 * @param {{ad?:string|Function, nav?:string}} [meta]
 */
export function registerRoute(pattern, handler, meta = {}) {
  const anahtarlar = [];
  const desen = String(pattern)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")          // regex özel karakterlerini kaçır
    .replace(/:(\w+)/g, (_, k) => { anahtarlar.push(k); return "([^/]+)"; });

  rotalar.push({
    pattern,
    anahtarlar,
    re: new RegExp("^" + desen + "$"),
    handler,
    ad: meta.ad || pattern,
    nav: meta.nav || pattern
  });
}

/**
 * Adresi yol ve sorgu olarak ikiye ayırır.
 * "#/rapor?bahce=B1" → { yol:"#/rapor", sorgu:"bahce=B1" }
 *
 * Raporlar ekranı seçilen filtreleri adrese yazar (yer imi/paylaşım
 * için). Rota eşleştirmesi bu sorgu bölümünü GÖRMEZDEN gelmelidir;
 * aksi halde "#/rapor?bahce=B1" bilinmeyen adres sayılıp ana sayfaya
 * atılır ve kullanıcının filtresi kaybolur.
 */
function hashBol(h) {
  let s = String(h ?? "").trim();
  if (!s) return { yol: "#/", sorgu: "" };
  if (s.startsWith("#")) s = s.slice(1);

  let sorgu = "";
  const i = s.indexOf("?");
  if (i !== -1) { sorgu = s.slice(i + 1); s = s.slice(0, i); }

  if (!s.startsWith("/")) s = "/" + s;
  if (s.length > 1 && s.endsWith("/")) s = s.slice(0, -1);
  return { yol: "#" + s, sorgu };
}

/** Adresi tek biçime getirir: her zaman "#/..." ve sonda / yok. */
function duzeltHash(h) {
  const { yol, sorgu } = hashBol(h);
  return sorgu ? `${yol}?${sorgu}` : yol;
}

/**
 * Adrese uyan rotayı bulur.
 * Dönen params içinde rota değişkenleri (":id" gibi) ve ayrıca
 * sorgu bölümü `query` (URLSearchParams) olarak bulunur.
 */
function rotaBul(hash) {
  const { yol, sorgu } = hashBol(hash);
  for (const r of rotalar) {
    const m = yol.match(r.re);
    if (!m) continue;
    const params = { query: new URLSearchParams(sorgu) };
    r.anahtarlar.forEach((k, i) => {
      try { params[k] = decodeURIComponent(m[i + 1]); }
      catch { params[k] = m[i + 1]; }
    });
    return { rota: r, params };
  }
  return null;
}

/**
 * Şu anki rota bilgisi.
 * @returns {{hash:string, pattern:string|null, params:object}}
 */
export function currentRoute() {
  const hash = duzeltHash(location.hash || "#/");
  const e = rotaBul(hash);
  return { hash, pattern: e ? e.rota.pattern : null, params: e ? e.params : {} };
}

/**
 * Başka bir ekrana gider.
 * @param {string} hash
 * @param {{replace?:boolean}} [ayar]  replace: geçmişe yeni kayıt eklemez
 */
export function navigate(hash, ayar = {}) {
  const hedef = duzeltHash(hash);
  const suan = duzeltHash(location.hash || "#/");

  if (hedef === suan) { rotaCiz(); return; }        // aynı adres: yeniden çiz

  if (ayar.replace) {
    // history.replaceState + elle çizim: location.replace geçmiş kaydının
    // "state" bilgisini siliyordu; ağaç kartı "haritadan geldim" bilgisini
    // ağaçtan ağaca geçerken korumak zorunda (bkz. treeCard.js → geri tuşu).
    try {
      history.replaceState(ayar.state ?? null, "", location.pathname + location.search + hedef);
      rotaCiz();
    } catch {
      location.replace(location.pathname + location.search + hedef);
    }
  } else {
    location.hash = hedef;
  }
}

/* --- Çizim döngüsü ------------------------------------------------ */

let aktifTemizle = null;      // içinde bulunduğumuz görünümün temizlik fonksiyonu
let aktifHash = null;
let cizimJetonu = 0;          // yarış durumunu engeller (hızlı gezinme)
const kaydirmaHafizasi = new Map();

/** Önceki görünümü kapatır (abonelikler burada sonlanır). */
function oncekiniKapat() {
  if (typeof aktifTemizle === "function") {
    try { aktifTemizle(); }
    catch (err) { console.error("[app] Görünüm temizlenirken hata:", err); }
  }
  aktifTemizle = null;
}

/** Görünüm yüklenirken gösterilen yer tutucu */
function iskeletHtml() {
  return `
    <div class="gorunum-yukleniyor" role="status" aria-live="polite">
      <span class="sr-only">Yükleniyor…</span>
      <div class="skeleton skeleton-title"></div>
      <div class="skeleton skeleton-card mb-3"></div>
      <div class="skeleton skeleton-card"></div>
    </div>`;
}

/** Adres çubuğundaki rotayı ekrana çizer. */
async function rotaCiz() {
  if (ekranDurumu !== "kabuk") return;              // giriş/kurulum ekranındayız

  const hash = duzeltHash(location.hash || "#/");
  const eslesme = rotaBul(hash);

  // Bilinmeyen adres → ana sayfa (geçmişte çöp kayıt bırakmadan)
  if (!eslesme) {
    navigate("#/", { replace: true });
    return;
  }

  // Ayrılmadan önce bulunduğumuz yerin kaydırma konumunu hatırla:
  // haritadan ağaç kartına girip geri dönünce aynı yere düşelim.
  if (aktifHash && aktifHash !== hash) {
    kaydirmaHafizasi.set(aktifHash, window.scrollY);
  }

  oncekiniKapat();
  aktifHash = hash;
  const jeton = ++cizimJetonu;

  navGuncelle(eslesme);
  basligiGuncelle(eslesme);
  yanMenuAc(false);
  durumCubuguGuncelle();

  const kap = document.getElementById("gorunum");
  if (!kap) return;
  kap.innerHTML = iskeletHtml();

  // Görünüm modülü geç gelirse (yavaş internette 40 KB'lık rapor kodu gibi)
  // bu arada başka ekrana geçilmiş olabilir. Handler bunu sorabilsin diye
  // "hâlâ geçerli miyim?" fonksiyonunu veriyoruz.
  const gecerliMi = () => jeton === cizimJetonu && kap === document.getElementById("gorunum");

  try {
    const sonuc = await eslesme.rota.handler(kap, eslesme.params, gecerliMi);

    // Bu arada başka bir yere gidildiyse yeni görünümü ez(dir)me
    if (jeton !== cizimJetonu) {
      if (typeof sonuc === "function") { try { sonuc(); } catch { /* önemsiz */ } }
      return;
    }

    aktifTemizle = typeof sonuc === "function" ? sonuc : null;

    const y = kaydirmaHafizasi.get(hash) || 0;
    requestAnimationFrame(() => window.scrollTo(0, y));
  } catch (err) {
    if (jeton !== cizimJetonu) return;
    console.error("[app] Görünüm yüklenemedi:", err);
    kap.innerHTML = `
      <div class="gorunum-hata" role="alert">
        <span class="hata-ikon" aria-hidden="true">⚠️</span>
        <h2>Bu bölüm açılamadı</h2>
        <p class="muted">${esc(err?.message || "Bilinmeyen bir sorun oluştu.")}</p>
        <div class="btn-row" style="justify-content:center">
          <button type="button" class="btn btn-primary" id="tekrarDene">Tekrar dene</button>
          <button type="button" class="btn" data-nav="#/">Ana sayfa</button>
        </div>
      </div>`;
    kap.querySelector("#tekrarDene")?.addEventListener("click", () => rotaCiz());
  }
}

/**
 * Görünüm modülünü ihtiyaç anında yükleyen sarmalayıcı.
 * Böylece açılışta yalnızca kabuk indirilir, harita/rapor kodu
 * kullanıcı oraya gidince yüklenir.
 */
function gecYukle(yol) {
  return async (kap, params, gecerliMi) => {
    const mod = await import(yol);

    // İNDİRME SIRASINDA BAŞKA EKRANA GEÇİLDİYSE DOM'A HİÇ DOKUNMA.
    // (Yoksa geç gelen modül yeni ekranın üstüne çizer; sonra rotaCiz
    // jeton uyuşmazlığı görüp bu modülün aboneliklerini kapatır ve
    // ekranda ölü bir görünüm kalır.)
    if (typeof gecerliMi === "function" && !gecerliMi()) return null;

    const render = mod?.default;
    if (typeof render !== "function") {
      throw new Error("Bu bölümün ekran kodu eksik (varsayılan render fonksiyonu yok).");
    }
    kap.innerHTML = "";                    // yer tutucuyu kaldır
    return render(kap, params);
  };
}

/* --- Rota tablosu ------------------------------------------------- */

registerRoute("#/",             gecYukle("./views/home.js"),     { ad: "Ana Sayfa", nav: "#/" });
registerRoute("#/bahceler",     gecYukle("./views/gardens.js"),  { ad: "Bahçeler",  nav: "#/bahceler" });
registerRoute("#/bahce/yeni",   gecYukle("./views/gardenWizard.js"), { ad: "Yeni bahçe", nav: "#/bahceler" });
registerRoute("#/bahce/:id/izgara", gecYukle("./views/map.js"),  { ad: (p) => GARDENS[p.id]?.name || "Bahçe", nav: "#/harita" });
registerRoute("#/bahce/:id/uydu",   gecYukle("./views/fieldMap.js"), { ad: (p) => GARDENS[p.id]?.name || "Bahçe", nav: "#/harita" });
registerRoute("#/bahce/:id", async (kap, params, gecerliMi) => {
  const id = String(params?.id || "").trim().toUpperCase();
  const hedef = GARDENS[id]?.field ? "./views/fieldMap.js" : "./views/map.js";
  return gecYukle(hedef)(kap, params, gecerliMi);
}, { ad: (p) => GARDENS[p.id]?.name || "Bahçe", nav: "#/harita" });
registerRoute("#/harita", async (kap, params, gecerliMi) => {
  const qid = params?.query?.get("bahce");
  const id = qid && GARDENS[qid] ? qid : GARDEN_IDS[0];
  if (!id) { navigate("#/bahceler", { replace: true }); return null; }
  return gecYukle("./views/map.js")(kap, { ...params, id }, gecerliMi);
}, { ad: (p) => GARDENS[p?.query?.get("bahce")]?.name || "Harita", nav: "#/harita" });
registerRoute("#/agac/:code",   gecYukle("./views/treeCard.js"), { ad: (p) => p.code, nav: "#/harita" });
registerRoute("#/agaclar",      gecYukle("./views/trees.js"),    { ad: "Ağaçlar",   nav: "#/agaclar" });
registerRoute("#/teshis",       gecYukle("./views/diagnosis.js"), { ad: "Hastalık Teşhisi", nav: "#/teshis" });
registerRoute("#/faaliyet",     gecYukle("./views/activity.js"), { ad: "Faaliyetler", nav: "#/faaliyet" });
registerRoute("#/rapor",        gecYukle("./views/reports.js"),  { ad: "Raporlar",  nav: "#/rapor" });
registerRoute("#/takvim",       gecYukle("./views/calendar.js"), { ad: "Takvim",    nav: "#/takvim" });
registerRoute("#/notlar",       gecYukle("./views/notes.js"),    { ad: "Notlar",    nav: "#/notlar" });
registerRoute("#/yardim",       gecYukle("./views/help.js"),     { ad: "Yardım",    nav: "#/yardim" });
registerRoute("#/ayarlar",      gecYukle("./views/settings.js"), { ad: "Ayarlar",   nav: "#/ayarlar" });

/* ==================================================================
 * 4) EKRANLAR
 * ================================================================ */

let ekranDurumu = null;       // 'kabuk' | 'hata'
let kullanici = null;

function app() { return document.getElementById("app"); }

/** Açılış ekranını (splash) kapatır. */
function acilisiKapat() {
  const s = document.getElementById("splash");
  if (!s) return;
  s.classList.add("cikis");
  setTimeout(() => s.remove(), 260);
}

/** Kabuk ekranını gösterir. */
function ekraniSec() {
  kabugaGec();
  acilisiKapat();
}

/* ------------------------------------------------------------------
 * 4c) KABUK (normal kullanım)
 * ---------------------------------------------------------------- */

function kabugaGec() {
  if (ekranDurumu === "kabuk") {
    hesabiGuncelle();
    return;
  }
  oncekiniKapat();
  ekranDurumu = "kabuk";
  aktifHash = null;

  const navHtml = NAV.map((n) => `
    <button type="button" class="nav-item" data-nav="${attr(n.hash)}" data-navkey="${attr(n.hash)}">
      <span class="nav-ikon" aria-hidden="true">${n.ikon}</span>
      <span>${esc(n.ad)}</span>
    </button>`).join("");

  app().innerHTML = `
    <div class="app-shell">
      <button type="button" class="skip-link" id="iceriyeGec">İçeriğe geç</button>

      <header class="app-header">
        <div class="app-header-inner">
          <button type="button" class="menu-btn" id="menuBtn" aria-label="Menüyü aç"
                  aria-controls="anaMenu" aria-expanded="false">☰</button>
          <button type="button" class="marka" data-nav="#/" aria-label="Ana sayfaya git">
            <span class="marka-ikon" aria-hidden="true">🌿</span>
            <span class="marka-yazi">
              <span class="marka-ust">Fıstık Bahçesi Takip Sistemi</span>
              <span class="marka-alt" id="ustBaslik">Ana Sayfa</span>
            </span>
            <span class="surum-rozet" title="Sürüm">${esc(SURUM)}</span>
          </button>

          <span class="header-bosluk"></span>

          <span class="cevrimdisi-rozet hidden" id="cevrimdisiRozet" role="status">
            <span aria-hidden="true">📴</span>
            <span class="cevrimdisi-metin">Çevrimdışı</span>
          </span>

          <div class="ust-eylemler">
            <button type="button" class="ust-btn" id="ustYedek" title="Verileri JSON dosyası olarak indir">
              <span aria-hidden="true">💾</span><span class="ust-btn-yazi">Verileri Yedekle</span>
            </button>
            <button type="button" class="ust-btn" data-nav="#/ayarlar" title="Ayarlar">
              <span aria-hidden="true">⚙</span><span class="ust-btn-yazi">Ayarlar</span>
            </button>
            <button type="button" class="ust-btn" data-nav="#/yardim" title="Yardım">
              <span aria-hidden="true">?</span><span class="ust-btn-yazi">Yardım</span>
            </button>
          </div>

          <button type="button" class="avatar-btn" id="hesapBtn"
                  aria-haspopup="true" aria-expanded="false" aria-label="Hesap menüsü">?</button>
        </div>
      </header>

      <button type="button" class="yan-karartma" id="yanKarartma" hidden aria-label="Menüyü kapat"></button>
      <aside class="yan-menu" id="anaMenu" aria-label="Gezinme ve bahçeler">
        <button type="button" class="yan-kapat" id="yanKapat" aria-label="Menüyü kapat">✕</button>
        <nav class="nav" id="anaNav" aria-label="Ana menü">${navHtml}</nav>
        <div class="yan-bahceler" id="yanBahceler"></div>
        <p class="yan-alt">v20.0 © 2026</p>
      </aside>

      <main class="wrap app-main" id="gorunum" tabindex="-1"></main>

      <footer class="durum-cubugu" id="durumCubugu" aria-label="Bahçe durum çubuğu">
        <span class="dc-parca"><span class="dc-etiket">Bahçe:</span> <strong id="dcBahce">—</strong></span>
        <span class="dc-parca"><span class="dc-etiket">Toplam Sıra:</span> <strong id="dcSira">0</strong></span>
        <span class="dc-parca"><span class="dc-etiket">Toplam Ağaç:</span> <strong id="dcAgac">0</strong></span>
        <span class="dc-parca"><span class="dc-etiket">Son Güncelleme:</span> <strong id="dcGuncelleme">—</strong></span>
      </footer>
    </div>`;

  document.getElementById("iceriyeGec").addEventListener("click", () => {
    document.getElementById("gorunum")?.focus();
  });

  document.getElementById("hesapBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    hesapMenusunuAcKapa();
  });

  document.getElementById("menuBtn").addEventListener("click", () => {
    yanMenuAc(!document.getElementById("anaMenu")?.classList.contains("acik"));
  });
  document.getElementById("yanKapat").addEventListener("click", () => yanMenuAc(false));
  document.getElementById("yanKarartma").addEventListener("click", () => yanMenuAc(false));
  document.getElementById("ustYedek").addEventListener("click", hizliYedekle);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.getElementById("anaMenu")?.classList.contains("acik")) {
      yanMenuAc(false);
      document.getElementById("menuBtn")?.focus();
    }
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth >= 900) yanMenuAc(false);
  });

  hesabiGuncelle();
  cevrimdisiGuncelle();
  bahceleriDinle();
  yanBahceleriCiz();
  yanBahceDinle();
  durumCubuguGuncelle();
  rotaCiz();
}

/* --- Mobil çekmece, çevrimiçi yedek ve alt durum çubuğu ----------- */

function yanMenuAc(acik) {
  const menu = document.getElementById("anaMenu");
  const karartma = document.getElementById("yanKarartma");
  const btn = document.getElementById("menuBtn");
  if (!menu) return;
  menu.classList.toggle("acik", acik);
  if (karartma) karartma.hidden = !acik;
  btn?.setAttribute("aria-expanded", String(acik));
  document.body.classList.toggle("menu-acik", acik);
}

async function hizliYedekle() {
  const btn = document.getElementById("ustYedek");
  if (btn) btn.disabled = true;
  try {
    const veri = await store.exportBackup();
    const blob = new Blob([JSON.stringify(veri, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const ad = `fistik-yedek-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
    const a = document.createElement("a");
    a.href = url;
    a.download = ad;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast(`Yedek indirildi: ${ad}`, "ok");
  } catch (err) {
    console.error("[app] Yedek alınamadı:", err);
    toast(err?.message || "Yedek alınamadı.", "err");
  } finally {
    if (btn) btn.disabled = false;
  }
}

let sonAgaclar = new Map();

function aktifBahceId() {
  const h = location.hash || "#/";
  let m = h.match(/^#\/bahce\/([^/?]+)/);
  if (m) return decodeURIComponent(m[1]).toUpperCase();
  m = h.match(/[?&]bahce=([^&]+)/);
  if (m) return decodeURIComponent(m[1]).toUpperCase();
  return null;
}

function durumCubuguGuncelle() {
  const bEl = document.getElementById("dcBahce");
  if (!bEl) return;
  const id = aktifBahceId();
  const g = id ? GARDENS[id] : null;
  let sira = 0;
  let toplam = 0;
  let kodlar = [];

  if (g) {
    sira = g.rows || 0;
    toplam = gardenTotal(g.id);
    bEl.textContent = g.name;
  } else {
    for (const gid of GARDEN_IDS) sira += GARDENS[gid].rows || 0;
    toplam = totalTrees();
    bEl.textContent = GARDEN_IDS.length > 1 ? "Tüm Bahçeler" : (GARDENS[GARDEN_IDS[0]]?.name || "—");
    if (GARDEN_IDS.length === 1) toplam = gardenTotal(GARDEN_IDS[0]);
  }
  kodlar = allCodesGlobal();
  let son = 0;
  for (const code of kodlar) {
    if (g && !code.startsWith(g.id + "-")) continue;
    const t = sonAgaclar.get(code);
    const z = t?.updatedAt ? new Date(t.updatedAt).getTime() : 0;
    if (z > son) son = z;
  }
  const sEl = document.getElementById("dcSira");
  const aEl = document.getElementById("dcAgac");
  const gEl = document.getElementById("dcGuncelleme");
  if (sEl) sEl.textContent = String(sira);
  if (aEl) aEl.textContent = String(toplam);
  if (gEl) gEl.textContent = son ? fmtDateTime(new Date(son).toISOString()) : "—";
}

/** Kenar menüdeki "Bahçelerim" kutusunu doldurur. */
function yanBahceleriCiz() {
  const kutu = document.getElementById("yanBahceler");
  if (!kutu) return;
  const aktif = aktifBahceId();
  const bas = `<p class="yan-baslik">Bahçelerim</p>`;
  if (!GARDEN_IDS.length) {
    kutu.innerHTML = `${bas}<p class="yan-bos">Henüz bahçe yok.</p>`;
    return;
  }
  kutu.innerHTML = bas + GARDEN_IDS.map((id) => {
    const g = GARDENS[id];
    return `<a class="yan-bahce${aktif === id ? " aktif" : ""}" href="#/harita?bahce=${attr(encodeURIComponent(id))}">
      <span class="yan-bahce-ad">${esc(g.name)}</span>
      <span class="yan-bahce-sayi">${gardenTotal(id)} ağaç</span>
    </a>`;
  }).join("");
}

let yanAgacAboneligi = null;
function yanBahceDinle() {
  if (yanAgacAboneligi) return;
  yanAgacAboneligi = store.subscribeTrees((harita) => {
    sonAgaclar = harita instanceof Map ? harita : new Map();
    yanBahceleriCiz();
    durumCubuguGuncelle();
  });
}

/**
 * Kayıtlı bahçe ölçülerini dinler. Ölçüler değişince (başka bir telefonda
 * düzenlendi, yedek yüklendi, ilk açılışta kayıt geldi) açık ekran yeni
 * ölçülerle baştan çizilir.
 */
let bahceAboneligi = null;
function bahceleriDinle() {
  bahceAboneligi?.();
  bahceAboneligi = store.subscribeGardens((degisti) => {
    yanBahceleriCiz();
    durumCubuguGuncelle();
    if (degisti && ekranDurumu === "kabuk") rotaCiz();
  });
}

/** Üst başlıktaki sayfa adını ve sekme başlığını günceller. */
function basligiGuncelle(eslesme) {
  const ad = typeof eslesme.rota.ad === "function"
    ? eslesme.rota.ad(eslesme.params)
    : eslesme.rota.ad;

  const el = document.getElementById("ustBaslik");
  if (el) el.textContent = ad;
  document.title = `${ad} · Fıstık Bahçesi Takip`;
}

/** Alt gezinmede hangi düğmenin seçili olduğunu işaretler. */
function navGuncelle(eslesme) {
  const hedef = eslesme.rota.nav;
  document.querySelectorAll("#anaNav .nav-item").forEach((b) => {
    if (b.dataset.navkey === hedef) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
}

/* --- Hesap menüsü ------------------------------------------------- */

let hesapMenu = null;

function hesapBasHarfi() {
  const kaynak = (kullanici?.displayName || kullanici?.email || "?").trim();
  return (kaynak[0] || "?").toLocaleUpperCase("tr-TR");
}

function hesabiGuncelle() {
  const btn = document.getElementById("hesapBtn");
  if (!btn) return;
  const foto = kullanici?.photoURL;
  if (foto && /^https?:\/\//i.test(foto)) {
    btn.innerHTML = `<img src="${attr(foto)}" alt="">`;
  } else {
    btn.textContent = hesapBasHarfi();
  }
  btn.setAttribute("aria-label", `Hesap menüsü — ${kullanici?.displayName || kullanici?.email || "Kullanıcı"}`);
}

function hesapMenusunuKapat() {
  if (!hesapMenu) return;
  hesapMenu.remove();
  hesapMenu = null;
  document.getElementById("hesapBtn")?.setAttribute("aria-expanded", "false");
  document.removeEventListener("click", disariTiklandi, true);
  document.removeEventListener("keydown", menuTus, true);
}

function disariTiklandi(e) {
  if (!hesapMenu) return;
  if (hesapMenu.contains(e.target)) return;
  // Menü düğmesinin kendisi "aç/kapa" yapar; burada kapatmayalım
  if (e.target?.closest?.("#hesapBtn")) return;
  hesapMenusunuKapat();
}

function menuTus(e) {
  if (e.key === "Escape") {
    hesapMenusunuKapat();
    document.getElementById("hesapBtn")?.focus();
  }
}

function hesapMenusunuAcKapa() {
  if (hesapMenu) { hesapMenusunuKapat(); return; }

  hesapMenu = document.createElement("div");
  hesapMenu.className = "hesap-menu";
  hesapMenu.setAttribute("role", "dialog");
  hesapMenu.setAttribute("aria-label", "Hesap menüsü");
  hesapMenu.innerHTML = `
    <div class="hesap-ad">${esc(kullanici?.displayName || "Kullanıcı")}</div>
    <div class="hesap-eposta">${esc(kullanici?.email || "")}</div>
    <hr>
    <button type="button" class="menu-btn" id="menuAyarlar">
      <span aria-hidden="true">⚙️</span> Ayarlar
    </button>
    <button type="button" class="menu-btn tehlike" id="menuCikis">
      <span aria-hidden="true">🚪</span> Kullanıcıyı sıfırla
    </button>`;

  document.body.appendChild(hesapMenu);
  document.getElementById("hesapBtn")?.setAttribute("aria-expanded", "true");

  hesapMenu.querySelector("#menuAyarlar").addEventListener("click", () => {
    hesapMenusunuKapat();
    navigate("#/ayarlar");
  });

  hesapMenu.querySelector("#menuCikis").addEventListener("click", async () => {
    hesapMenusunuKapat();
    const soru = "Bu cihazdaki kullanıcı adı sıfırlansın mı? Bahçe kayıtlarınız SİLİNMEZ.";
    if (!(await confirmDialog(soru, { okText: "Evet", cancelText: "Vazgeç" }))) return;
    try {
      await store.signOutUser();
      toast("Kullanıcı bilgisi sıfırlandı.", "ok");
    } catch (err) {
      console.error("[app] Çıkış hatası:", err);
      toast(err?.message || "Çıkış yapılamadı.", "err");
    }
  });

  // Menü dışına tıklayınca / Esc ile kapansın
  setTimeout(() => {
    document.addEventListener("click", disariTiklandi, true);
    document.addEventListener("keydown", menuTus, true);
  }, 0);

  hesapMenu.querySelector("#menuAyarlar").focus();
}

/* ==================================================================
 * 5) ÇEVRİMDIŞI DURUMU
 * ================================================================ */

function cevrimdisiGuncelle() {
  const el = document.getElementById("cevrimdisiRozet");
  if (!el) return;

  const cevrimdisi = !navigator.onLine;
  el.classList.toggle("hidden", !cevrimdisi);
  if (!cevrimdisi) return;

  el.querySelector(".cevrimdisi-metin").textContent = "Çevrimdışı — veriler bu cihazda";
  el.title = "İnternet yok. Bütün kayıtlar bu cihazda saklanıyor.";
}

function agDurumunuDinle() {
  window.addEventListener("offline", () => {
    cevrimdisiGuncelle();
    toast("İnternet kesildi. Kayıtlarınız zaten bu cihazda tutuluyor.", "warn");
  });

  window.addEventListener("online", () => {
    cevrimdisiGuncelle();
  });
}

/* ==================================================================
 * 6) BEKLENMEYEN HATALAR
 *    Kullanıcı boş ekranla kalmasın; en azından ne olduğunu görsün.
 * ================================================================ */

let sonHataZamani = 0;

function hataBildir(mesaj) {
  const simdi = Date.now();
  if (simdi - sonHataZamani < 4000) return;          // toast yağmuru olmasın
  sonHataZamani = simdi;
  toast(mesaj, "err");
}

function hatalariYakala() {
  window.addEventListener("error", (e) => {
    // Resim/CSS gibi kaynak yükleme hataları buraya da düşer; onları geç
    if (e.target && e.target !== window && e.target.tagName) return;
    console.error("[app] Yakalanmamış hata:", e.error || e.message);
    hataBildir("Beklenmeyen bir sorun oluştu. İşleminiz tamamlanmamış olabilir, tekrar deneyin.");
  });

  window.addEventListener("unhandledrejection", (e) => {
    console.error("[app] Sonuçlanmamış işlem hatası:", e.reason);
    const m = e.reason?.message;
    hataBildir(m && m.length < 160 ? m : "Bir işlem tamamlanamadı. Tekrar deneyin.");
  });
}

/** Veri katmanı hiç açılamazsa gösterilecek son çare ekranı */
function hataEkrani(err) {
  ekranDurumu = "hata";
  app().innerHTML = `
    <div class="orta-ekran">
      <div class="orta-kart">
        <div class="marka-basi">
          <div class="buyuk-logo" aria-hidden="true">⚠️</div>
          <h1>Uygulama açılamadı</h1>
          <p>Veri katmanı başlatılamadı.</p>
        </div>
        <div class="kutu kutu-tehlike">${esc(err?.message || "Bilinmeyen hata")}</div>
        <div class="kutu kutu-bilgi">
          Verileriniz silinmedi. Kayıtlar bu cihazın tarayıcısında tutulur.
          Sayfayı yenilemeyi deneyin; sorun sürerse uygulamayı kapatıp
          yeniden açın.
        </div>
        <button type="button" class="btn btn-primary btn-block" id="hataYenile">Sayfayı yenile</button>
      </div>
    </div>`;

  app().querySelector("#hataYenile").addEventListener("click", () => location.reload());
}

/* ==================================================================
 * 7) GENEL TIKLAMA — data-nav taşıyan her düğme rota değiştirir
 * ================================================================ */

document.addEventListener("click", (e) => {
  const el = e.target?.closest?.("[data-nav]");
  if (!el) return;
  const hedef = el.getAttribute("data-nav");
  if (!hedef) return;
  e.preventDefault();
  if (el.closest("#anaMenu")) yanMenuAc(false);
  navigate(hedef);
});

/* ==================================================================
 * 8) SERVICE WORKER — çevrimdışı çalışma ve güncelleme akışı
 *
 * sw.js uygulamanın kabuğunu (index.html, css, js, ikonlar) telefona
 * kaydeder; tarlada internet yokken uygulama yine açılır.
 *
 * GÜNCELLEME: Yeni sürüm hazır olduğunda service worker sayfaya
 * { type:"YENI_SURUM_HAZIR" } yollar. Sayfayı kullanıcının altından
 * çekmeyiz; sorarız. Kullanıcı "Güncelle" derse bekleyen sürüme
 * "SKIP_WAITING" yollarız, o devreye girince (controllerchange)
 * sayfa bir kez yenilenir.
 * ================================================================ */

let swSoruluyor = false;
let swYenilendi = false;

/** Bekleyen yeni sürümü devreye alır. */
async function guncellemeyiUygula() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const hedef = reg?.waiting || reg?.installing;
    if (hedef) hedef.postMessage({ type: "SKIP_WAITING" });
    else location.reload();
  } catch (err) {
    console.error("[app] Güncelleme uygulanamadı:", err);
    location.reload();
  }
}

/** Kullanıcıya "yeni sürüm var" diye sorar (üst üste sormaz). */
async function guncellemeyiSor() {
  if (swSoruluyor || swYenilendi) return;
  swSoruluyor = true;
  try {
    const evet = await confirmDialog(
      "Uygulamanın yeni sürümü hazır. Şimdi güncellensin mi? " +
      "Kayıtlarınız etkilenmez; sayfa bir kez yenilenir.",
      { okText: "Güncelle", cancelText: "Sonra" }
    );
    if (evet) await guncellemeyiUygula();
  } finally {
    swSoruluyor = false;
  }
}

async function serviceWorkerKur() {
  if (!("serviceWorker" in navigator)) return;

  // Güvenli olmayan bağlamda (file:// veya düz http) tarayıcı zaten
  // izin vermez; boşuna hata basmayalım.
  if (!window.isSecureContext) return;

  // Sayfa açılırken zaten bir service worker bizi yönetiyor muydu?
  // İLK kurulumda yönetmiyordur; o durumda devreye girmesi bir
  // "güncelleme" değildir ve sayfayı yenilememiz gerekmez.
  const ilkKontrolcuVardi = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.addEventListener("message", (e) => {
    const tur = typeof e.data === "string" ? e.data : e.data?.type;
    if (tur === "YENI_SURUM_HAZIR") guncellemeyiSor();
  });

  // Yeni sürüm devreye girdi → sayfayı BİR KEZ yenile
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!ilkKontrolcuVardi || swYenilendi) return;
    swYenilendi = true;
    location.reload();
  });

  try {
    // updateViaCache:"none" → tarayıcı sw.js'i kendi önbelleğinden değil
    // her seferinde sunucudan kontrol eder (yeni sürüm gecikmesin)
    const reg = await navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" });

    // Önceki açılışta "Sonra" denmiş, bekleyen bir sürüm varsa tekrar sor
    if (reg.waiting && navigator.serviceWorker.controller) guncellemeyiSor();

    // Uygulama günlerce açık kalabilir (telefonda arka planda): ekrana
    // her dönüldüğünde yeni sürüm var mı diye bak (en fazla saatte bir)
    let sonKontrol = Date.now();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - sonKontrol < 60 * 60 * 1000) return;
      sonKontrol = Date.now();
      reg.update().catch(() => { /* çevrimdışı: önemsiz */ });
    });

    // Sayfa açıkken indirilen güncellemeleri de yakala
    reg.addEventListener("updatefound", () => {
      const yeni = reg.installing;
      if (!yeni) return;
      yeni.addEventListener("statechange", () => {
        // Zaten bir sürüm çalışıyorken "installed" olduysa bu bir güncellemedir
        if (yeni.state === "installed" && navigator.serviceWorker.controller) {
          guncellemeyiSor();
        }
      });
    });
  } catch (err) {
    console.warn("[app] Çevrimdışı katmanı kurulamadı:", err);
  }
}

/* ==================================================================
 * 9) BAŞLANGIÇ
 * ================================================================ */

async function baslat() {
  temayiUygula(getTheme());
  temaSisteminiDinle();
  hatalariYakala();
  agDurumunuDinle();
  serviceWorkerKur();                  // beklemeye gerek yok; arkada kurulur

  window.addEventListener("hashchange", () => rotaCiz());

  try {
    await store.init();
  } catch (err) {
    console.error("[app] store.init başarısız:", err);
    acilisiKapat();
    hataEkrani(err);
    return;
  }

  // Yerel kullanıcı hemen gelir; kabuk doğrudan açılır.
  store.onAuth((u) => {
    kullanici = u;
    ekraniSec();
  });
}

baslat();

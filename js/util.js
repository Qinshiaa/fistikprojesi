/**
 * util.js — Ortak yardımcılar
 * ------------------------------------------------------------------
 * Uygulamanın her yerinde kullanılan küçük araçlar:
 *   - Güvenli metin basma (esc / attr)  → XSS'i kökten engeller
 *   - Tarih biçimlendirme (fmtDate / fmtDateTime / relTime)
 *   - Bildirim ve pencereler (toast / confirmDialog / promptDialog)
 *     Bunlar tarayıcının kendi alert/confirm kutuları DEĞİLDİR;
 *     gerçek DOM bileşenleridir, Esc ile kapanır, klavye odağı
 *     içeride tutulur, ekran okuyucular için etiketlidir.
 *   - Dosya indirme ve CSV üretimi (Excel'de Türkçe bozulmaz)
 *   - Küçük DOM kısayolları (qs / qsa / htmlToEl)
 *
 * Burada hiçbir global değişken oluşturulmaz; her şey modül içidir.
 */

/* ==================================================================
 * 1) GÜVENLİ METİN
 * ================================================================ */

/**
 * HTML içine basılacak metni güvenli hale getirir.
 * null/undefined → "" döner. Böylece "undefined" yazısı görünmez.
 * @param {*} v
 * @returns {string}
 */
export function esc(v) {
  if (v === null || v === undefined) return "";
  return String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Bir HTML özniteliği (attribute) içine basılacak metni güvenli yapar.
 * esc()'e ek olarak backtick ve eşittir de kaçırılır; böylece
 * tırnaksız yazılmış özniteliklerde bile kırılma olmaz.
 * @param {*} v
 * @returns {string}
 */
export function attr(v) {
  return esc(v)
    .replaceAll("`", "&#96;")
    .replaceAll("=", "&#61;")
    .replaceAll("\r", "&#13;")
    .replaceAll("\n", "&#10;");
}

/* ==================================================================
 * 2) TARİH / SAAT
 * ================================================================ */

/** Şu anın makine-okunur (ISO) karşılığı. Tüm kayıtlarda bunu kullanırız. */
export function nowIso() {
  return new Date().toISOString();
}

/**
 * Bugünün YEREL tarihini "2026-08-14" biçiminde verir.
 * DİKKAT: toISOString() UTC'ye göre çalıştığı için Türkiye'de
 * gece 00:00-03:00 arasında bir GÜN GERİ tarih üretir. Tarih
 * girişlerinin varsayılanında hep bu fonksiyon kullanılmalıdır.
 * @returns {string}
 */
export function todayLocalIso() {
  const d = new Date();
  return (
    d.getFullYear() +
    "-" + String(d.getMonth() + 1).padStart(2, "0") +
    "-" + String(d.getDate()).padStart(2, "0")
  );
}

/**
 * Her türlü tarihi (ISO metni, "14.08.2026", Date, zaman damgası)
 * Date nesnesine çevirmeye çalışır. Olmazsa null döner.
 * @param {*} v
 * @returns {Date|null}
 */
export function toDate(v) {
  if (!v && v !== 0) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof v === "object" && typeof v.toDate === "function") {
    // "toDate()" metodu olan tarih nesneleri
    try { const d = v.toDate(); return isNaN(d.getTime()) ? null : d; } catch { return null; }
  }
  const s = String(v).trim();
  if (!s) return null;

  // Türkçe biçim: 14.08.2026  veya  14.08.2026 21:18(:05)
  const tr = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (tr) {
    const d = new Date(
      Number(tr[3]), Number(tr[2]) - 1, Number(tr[1]),
      Number(tr[4] || 0), Number(tr[5] || 0), Number(tr[6] || 0)
    );
    return isNaN(d.getTime()) ? null : d;
  }

  // Yalnızca gün: 2026-08-14 → yerel gün başı olarak yorumla
  const gun = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (gun) {
    const d = new Date(Number(gun[1]), Number(gun[2]) - 1, Number(gun[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * "14.08.2026" biçiminde tarih.
 * @param {*} iso
 * @returns {string}
 */
export function fmtDate(iso) {
  const d = toDate(iso);
  if (!d) return "";
  return (
    String(d.getDate()).padStart(2, "0") + "." +
    String(d.getMonth() + 1).padStart(2, "0") + "." +
    d.getFullYear()
  );
}

/**
 * "14.08.2026 21:18" biçiminde tarih ve saat.
 * @param {*} iso
 * @returns {string}
 */
export function fmtDateTime(iso) {
  const d = toDate(iso);
  if (!d) return "";
  return (
    fmtDate(d) + " " +
    String(d.getHours()).padStart(2, "0") + ":" +
    String(d.getMinutes()).padStart(2, "0")
  );
}

/**
 * "3 gün önce", "az önce", "2 saat sonra" gibi okunaklı süre.
 * @param {*} iso
 * @returns {string}
 */
export function relTime(iso) {
  const d = toDate(iso);
  if (!d) return "";
  const fark = Date.now() - d.getTime();     // pozitif → geçmiş
  const gecmis = fark >= 0;
  const ek = gecmis ? "önce" : "sonra";
  const sn = Math.abs(fark) / 1000;

  if (sn < 45) return "az önce";
  const dk = sn / 60;
  if (dk < 60) return `${Math.round(dk)} dakika ${ek}`;
  const sa = dk / 60;
  if (sa < 24) return `${Math.round(sa)} saat ${ek}`;
  const gun = sa / 24;
  if (gun < 7) return `${Math.round(gun)} gün ${ek}`;
  const hafta = gun / 7;
  if (hafta < 5) return `${Math.round(hafta)} hafta ${ek}`;
  const ay = gun / 30.44;
  if (ay < 12) return `${Math.round(ay)} ay ${ek}`;
  return `${Math.round(gun / 365.25)} yıl ${ek}`;
}

/* ==================================================================
 * 3) BİLDİRİM (TOAST)
 * ================================================================ */

let toastHost = null;

/** Bildirimlerin toplandığı kabı (yoksa) oluşturur. */
function ensureToastHost() {
  if (toastHost && document.body.contains(toastHost)) return toastHost;
  toastHost = document.createElement("div");
  toastHost.className = "toast-host";
  // Ekran okuyucu bildirimleri sırayla okusun
  toastHost.setAttribute("aria-live", "polite");
  toastHost.setAttribute("aria-atomic", "false");
  document.body.appendChild(toastHost);
  return toastHost;
}

const TOAST_IKON = { ok: "✅", err: "⛔", warn: "⚠️", info: "ℹ️" };

/**
 * Ekranda bir süre görünüp kaybolan bildirim gösterir.
 *
 * İsteğe bağlı bir EYLEM düğmesi taşıyabilir ("Geri al" gibi). Eylemli
 * bildirimler daha uzun durur, çünkü tarlada kullanıcının tepki süresi
 * masa başındakinden uzundur.
 *
 * @param {string} msg  Kullanıcıya gösterilecek Türkçe mesaj
 * @param {'ok'|'err'|'info'|'warn'} [type='info']
 * @param {{sure?:number, eylem?:{etiket:string, calistir:()=>any}}} [ayar]
 * @returns {() => void} bildirimi elle kapatan fonksiyon
 */
/**
 * Arka ucun (veritabanı katmanının) en son gösterdiği hata.
 * Arka uç bir hatayı anlaşılır Türkçe metinle zaten gösterip
 * hatayı ekrana da iletiyor; ekran da kendi bildirimini gösterince
 * aynı hata için İKİ kırmızı kutu çıkıyordu. Arka uç bildiriminden
 * hemen sonra gelen ikinci hata bildirimi bu yüzden gösterilmez.
 */
let sonArkaUcHatasi = 0;
const TEKRAR_PENCERESI = 1500;   // ms

export function toast(msg, type = "info", ayar = {}) {
  const tur = TOAST_IKON[type] ? type : "info";
  const metinStr = String(msg ?? "");
  const host = ensureToastHost();

  if (ayar?.kaynak === "arka-uc") {
    sonArkaUcHatasi = Date.now();
  } else if (tur === "err" && Date.now() - sonArkaUcHatasi < TEKRAR_PENCERESI) {
    return () => {};                     // aynı hatanın ikinci bildirimi
  }
  // Ekranda aynı metin zaten duruyorsa ikincisini açma
  for (const t of host.querySelectorAll(".toast:not(.cikis) .toast-msg")) {
    if (t.textContent === metinStr) return () => {};
  }

  // Ekranı doldurmasın: en fazla 4 bildirim dursun
  while (host.children.length >= 4) host.firstElementChild?.remove();

  const el = document.createElement("div");
  el.className = `toast ${tur}`;
  // Hatalar anında okunsun, diğerleri sıraya girsin
  el.setAttribute("role", tur === "err" ? "alert" : "status");

  const ikon = document.createElement("span");
  ikon.className = "toast-icon";
  ikon.setAttribute("aria-hidden", "true");
  ikon.textContent = TOAST_IKON[tur];

  const metin = document.createElement("span");
  metin.className = "toast-msg";
  metin.textContent = metinStr;            // textContent → HTML yorumlanmaz, XSS yok

  const kapat = document.createElement("button");
  kapat.type = "button";
  kapat.className = "toast-close";
  kapat.setAttribute("aria-label", "Bildirimi kapat");
  kapat.textContent = "✕";

  el.append(ikon, metin);

  let eylemBtn = null;
  if (ayar?.eylem?.etiket && typeof ayar.eylem.calistir === "function") {
    eylemBtn = document.createElement("button");
    eylemBtn.type = "button";
    eylemBtn.className = "toast-action";
    eylemBtn.textContent = String(ayar.eylem.etiket);
    el.appendChild(eylemBtn);
  }

  el.appendChild(kapat);
  host.appendChild(el);

  let kapandi = false;
  const kaldir = () => {
    if (kapandi) return;
    kapandi = true;
    clearTimeout(sayac);
    el.classList.add("cikis");
    setTimeout(() => el.remove(), 220);
  };

  kapat.addEventListener("click", kaldir);

  if (eylemBtn) {
    // Eylem düğmesine basınca bildirim kapanmadan önce iş çalışsın;
    // ayrıca gövdeye tıklayınca kazayla kapanmasın (eylem kaçırılmasın).
    eylemBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      eylemBtn.disabled = true;
      try {
        Promise.resolve(ayar.eylem.calistir()).catch((err) => {
          console.error("[toast] Eylem başarısız:", err);
        });
      } finally {
        kaldir();
      }
    });
  } else {
    el.addEventListener("click", kaldir);
  }

  // Hata mesajları daha uzun kalsın, kullanıcı okuyabilsin
  const varsayilanSure = tur === "err" ? 6500 : tur === "warn" ? 5000 : 3500;
  const sure = Number.isFinite(ayar?.sure) ? ayar.sure : (eylemBtn ? 7000 : varsayilanSure);
  const sayac = setTimeout(kaldir, sure);

  return kaldir;
}

/* ==================================================================
 * 4) PENCERELER (confirmDialog / promptDialog)
 *    Tarayıcının kendi confirm/prompt kutuları KULLANILMAZ.
 * ================================================================ */

/** Odak tuzağı için: pencere içindeki odaklanabilir elemanlar */
function odaklanabilirler(kok) {
  const sec = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  return Array.from(kok.querySelectorAll(sec)).filter(
    (el) => !el.disabled && el.offsetParent !== null
  );
}

let acikPencere = null;   // aynı anda tek pencere

/**
 * Ortak pencere kurucusu. confirmDialog ve promptDialog bunu kullanır.
 * @param {object} ayar
 * @returns {Promise<any>}
 */
function pencereAc({ msg, okText, cancelText, girdi = false, defaultValue = "", tehlike = false }) {
  return new Promise((resolve) => {
    // Önce açık bir pencere varsa onu iptal et
    if (acikPencere) acikPencere.kapat(null);

    const oncekiOdak = document.activeElement;
    const baslikId = "modal-baslik-" + Math.random().toString(36).slice(2, 9);

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";

    const modal = document.createElement("div");
    modal.className = "modal";
    modal.setAttribute("role", girdi ? "dialog" : "alertdialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", baslikId);

    const govde = document.createElement("div");
    govde.className = "modal-body";
    const baslik = document.createElement("p");
    baslik.className = "modal-title";
    baslik.id = baslikId;
    baslik.textContent = String(msg ?? "");   // güvenli
    govde.appendChild(baslik);

    let input = null;
    if (girdi) {
      input = document.createElement("input");
      input.type = "text";
      input.className = "modal-input";
      input.value = defaultValue ?? "";
      input.setAttribute("aria-labelledby", baslikId);
      govde.appendChild(input);
    }

    const eylemler = document.createElement("div");
    eylemler.className = "modal-actions";

    const iptalBtn = document.createElement("button");
    iptalBtn.type = "button";
    iptalBtn.className = "btn btn-ghost";
    iptalBtn.textContent = cancelText || "Vazgeç";

    const tamamBtn = document.createElement("button");
    tamamBtn.type = "button";
    tamamBtn.className = "btn " + (tehlike ? "btn-danger" : "btn-primary");
    tamamBtn.textContent = okText || "Tamam";

    eylemler.append(iptalBtn, tamamBtn);
    modal.append(govde, eylemler);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    document.body.classList.add("modal-acik");

    let bitti = false;
    function kapat(sonuc) {
      if (bitti) return;
      bitti = true;
      acikPencere = null;
      document.removeEventListener("keydown", tusla, true);
      backdrop.classList.add("cikis");
      document.body.classList.remove("modal-acik");
      setTimeout(() => backdrop.remove(), 180);
      // Odağı geldiği yere geri ver (ekran okuyucu ve klavye için şart)
      try { oncekiOdak?.focus?.(); } catch { /* önemsiz */ }
      resolve(sonuc);
    }

    function tusla(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        kapat(girdi ? null : false);
        return;
      }
      if (e.key === "Enter" && (!girdi || e.target === input)) {
        e.preventDefault();
        // Odak "Vazgeç" düğmesindeyse Enter VAZGEÇMEKTİR. Eskiden her Enter
        // "Tamam" sayılıyordu; silme gibi geri alınamaz işler onaylanıyordu.
        if (document.activeElement === iptalBtn) { kapat(girdi ? null : false); return; }
        kapat(girdi ? (input.value ?? "") : true);
        return;
      }
      // Pencere açıkken alttaki sayfanın kısayolları (ok tuşlarıyla ağaç
      // değiştirme vb.) çalışmasın: onay başka bir ağaca uygulanabiliyordu
      if (e.key !== "Tab") e.stopPropagation();
      // Odak tuzağı: Tab ile pencerenin dışına çıkılamasın
      if (e.key === "Tab") {
        const liste = odaklanabilirler(modal);
        if (!liste.length) return;
        const ilk = liste[0];
        const son = liste[liste.length - 1];
        if (e.shiftKey && document.activeElement === ilk) {
          e.preventDefault(); son.focus();
        } else if (!e.shiftKey && document.activeElement === son) {
          e.preventDefault(); ilk.focus();
        } else if (!modal.contains(document.activeElement)) {
          e.preventDefault(); ilk.focus();
        }
      }
    }

    iptalBtn.addEventListener("click", () => kapat(girdi ? null : false));
    tamamBtn.addEventListener("click", () => kapat(girdi ? (input.value ?? "") : true));
    // Boşluğa tıklamak vazgeçmek sayılır
    backdrop.addEventListener("mousedown", (e) => {
      if (e.target === backdrop) kapat(girdi ? null : false);
    });
    document.addEventListener("keydown", tusla, true);

    acikPencere = { kapat };

    // Odağı pencereye al
    requestAnimationFrame(() => {
      if (input) { input.focus(); input.select(); }
      else tamamBtn.focus();
    });
  });
}

/**
 * Onay penceresi. Native confirm() DEĞİLDİR.
 * @param {string} msg
 * @param {{okText?:string, cancelText?:string, danger?:boolean}} [ayar]
 * @returns {Promise<boolean>}
 */
export function confirmDialog(msg, ayar = {}) {
  return pencereAc({
    msg,
    okText: ayar.okText || "Evet",
    cancelText: ayar.cancelText || "Vazgeç",
    tehlike: !!ayar.danger,
    girdi: false
  });
}

/**
 * Birkaç seçenekli pencere (ör. "Uydu haritasından ekle" / "Haritasız ekle").
 * Seçilen seçeneğin `deger` alanını döner; vazgeçilirse null.
 * @param {string} baslik
 * @param {Array<{deger:any, etiket:string, aciklama?:string}>} secenekler
 * @param {{cancelText?:string}} [ayar]
 * @returns {Promise<any>}
 */
export function secimDialog(baslik, secenekler, ayar = {}) {
  return new Promise((resolve) => {
    if (acikPencere) acikPencere.kapat(null);

    const oncekiOdak = document.activeElement;
    const baslikId = "modal-baslik-" + Math.random().toString(36).slice(2, 9);

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";

    const modal = document.createElement("div");
    modal.className = "modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", baslikId);

    const govde = document.createElement("div");
    govde.className = "modal-body";
    const bas = document.createElement("p");
    bas.className = "modal-title";
    bas.id = baslikId;
    bas.textContent = String(baslik ?? "");
    govde.appendChild(bas);

    const kap = document.createElement("div");
    kap.className = "modal-secenekler";
    (Array.isArray(secenekler) ? secenekler : []).forEach((s, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-block modal-secenek" + (i === 0 ? " btn-primary" : "");
      const etiket = document.createElement("span");
      etiket.className = "modal-secenek-etiket";
      etiket.textContent = String(s?.etiket ?? "");
      btn.appendChild(etiket);
      if (s?.aciklama) {
        const aciklama = document.createElement("span");
        aciklama.className = "modal-secenek-aciklama";
        aciklama.textContent = String(s.aciklama);
        btn.appendChild(aciklama);
      }
      btn.addEventListener("click", () => kapat(s?.deger ?? null));
      kap.appendChild(btn);
    });
    govde.appendChild(kap);

    const eylemler = document.createElement("div");
    eylemler.className = "modal-actions";
    const iptalBtn = document.createElement("button");
    iptalBtn.type = "button";
    iptalBtn.className = "btn btn-ghost";
    iptalBtn.textContent = ayar.cancelText || "Vazgeç";
    iptalBtn.addEventListener("click", () => kapat(null));
    eylemler.appendChild(iptalBtn);

    modal.append(govde, eylemler);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    document.body.classList.add("modal-acik");

    let bitti = false;
    function kapat(sonuc) {
      if (bitti) return;
      bitti = true;
      acikPencere = null;
      document.removeEventListener("keydown", tusla, true);
      backdrop.classList.add("cikis");
      document.body.classList.remove("modal-acik");
      setTimeout(() => backdrop.remove(), 180);
      try { oncekiOdak?.focus?.(); } catch { /* önemsiz */ }
      resolve(sonuc);
    }

    function tusla(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        kapat(null);
        return;
      }
      if (e.key !== "Tab") e.stopPropagation();
      if (e.key === "Tab") {
        const liste = odaklanabilirler(modal);
        if (!liste.length) return;
        const ilk = liste[0];
        const son = liste[liste.length - 1];
        if (e.shiftKey && document.activeElement === ilk) {
          e.preventDefault(); son.focus();
        } else if (!e.shiftKey && document.activeElement === son) {
          e.preventDefault(); ilk.focus();
        } else if (!modal.contains(document.activeElement)) {
          e.preventDefault(); ilk.focus();
        }
      }
    }

    backdrop.addEventListener("mousedown", (e) => {
      if (e.target === backdrop) kapat(null);
    });
    document.addEventListener("keydown", tusla, true);

    acikPencere = { kapat };

    requestAnimationFrame(() => {
      const ilk = modal.querySelector(".modal-secenek");
      (ilk || iptalBtn).focus();
    });
  });
}

/**
 * Metin isteyen pencere. Native prompt() DEĞİLDİR.
 * Vazgeçilirse null döner.
 * @param {string} msg
 * @param {string} [defaultValue]
 * @param {{okText?:string, cancelText?:string}} [ayar]
 * @returns {Promise<string|null>}
 */
export function promptDialog(msg, defaultValue = "", ayar = {}) {
  return pencereAc({
    msg,
    defaultValue,
    okText: ayar.okText || "Tamam",
    cancelText: ayar.cancelText || "Vazgeç",
    girdi: true
  });
}

/* ==================================================================
 * 5) KÜÇÜK ARAÇLAR
 * ================================================================ */

/**
 * Bir fonksiyonu, çağrılar durduktan `ms` sonra bir kez çalıştırır.
 * Arama kutusu gibi yerlerde her harfte iş yapmayı engeller.
 * @param {Function} fn
 * @param {number} ms
 * @returns {Function & {cancel:Function}}
 */
export function debounce(fn, ms = 250) {
  let t = null;
  const sarmal = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  sarmal.cancel = () => clearTimeout(t);
  return sarmal;
}

const TR_HARF = {
  ç: "c", Ç: "c", ğ: "g", Ğ: "g", ı: "i", I: "i", İ: "i",
  ö: "o", Ö: "o", ş: "s", Ş: "s", ü: "u", Ü: "u"
};

/**
 * Türkçe metni sadeleştirip CSS sınıfı/dosya adı için uygun
 * kebab-case'e çevirir. Örn: "Kuruma Başladı" → "kuruma-basladi"
 * @param {*} s
 * @returns {string}
 */
export function slug(s) {
  return String(s ?? "")
    .replace(/[çÇğĞıIİöÖşŞüÜ]/g, (h) => TR_HARF[h] || h)
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")  // kalan aksanları at
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    || "yok";
}

/**
 * İçeriği dosya olarak indirir.
 * @param {string} filename
 * @param {string|Blob} content
 * @param {string} [mime='text/plain;charset=utf-8']
 */
export function downloadFile(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  // Tarayıcının indirmeyi başlatmasına zaman tanı, sonra temizle
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
}

/** Bir CSV hücresini güvenli hale getirir. */
function csvHucre(v) {
  let s = v === null || v === undefined ? "" : String(v);
  // Excel formül enjeksiyonunu engelle: =, +, -, @ ile başlayan hücreler
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  // Ayırıcı, tırnak veya satır sonu varsa tırnak içine al
  if (/[";\n\r]/.test(s)) s = '"' + s.replaceAll('"', '""') + '"';
  return s;
}

/**
 * Satırları CSV metnine çevirir.
 * - Ayırıcı ";" (Excel'in Türkçe yerel ayarı bunu bekler)
 * - Başta UTF-8 BOM var (Excel Türkçe harfleri bozmasın)
 *
 * @param {Array<object|Array>} rows
 * @param {Array<string|{key:string,label:string}>} headers
 *        Metin verilirse hem sütun adı hem alan adı olarak kullanılır.
 * @returns {string}
 */
export function toCsv(rows, headers) {
  const basliklar = (headers || []).map((h) =>
    typeof h === "string" ? { key: h, label: h } : { key: h.key, label: h.label ?? h.key }
  );

  const satirlar = [basliklar.map((h) => csvHucre(h.label)).join(";")];

  for (const satir of rows || []) {
    const hucreler = basliklar.map((h, i) => {
      if (Array.isArray(satir)) return csvHucre(satir[i]);
      return csvHucre(satir?.[h.key]);
    });
    satirlar.push(hucreler.join(";"));
  }

  // \r\n → Excel her işletim sisteminde doğru okur
  return "\uFEFF" + satirlar.join("\r\n") + "\r\n";
}

/* ==================================================================
 * 6) DOM KISAYOLLARI
 * ================================================================ */

/**
 * Tek eleman seçer.
 * @param {string} sel
 * @param {ParentNode} [root=document]
 * @returns {Element|null}
 */
export function qs(sel, root = document) {
  return root.querySelector(sel);
}

/**
 * Eleman listesi seçer (gerçek dizi döner).
 * @param {string} sel
 * @param {ParentNode} [root=document]
 * @returns {Element[]}
 */
export function qsa(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}

/**
 * HTML metnini gerçek bir Element'e çevirir.
 * @param {string} htmlString
 * @returns {Element|null}
 */
export function htmlToEl(htmlString) {
  const t = document.createElement("template");
  t.innerHTML = String(htmlString ?? "").trim();
  return t.content.firstElementChild;
}

/* ==================================================================
 * SAYFALAMA (pagination)
 * ================================================================ */

/**
 * Uzun listeyi sayfalara böler.
 * sayfa 0 verilirse (yazdırırken) bütün liste tek parça döner.
 * İstenen sayfa listede yoksa (ör. kayıt silindi) en yakın geçerli sayfa kullanılır.
 */
export function sayfayaBol(liste, sayfa, boyut) {
  const toplamSayfa = Math.max(1, Math.ceil(liste.length / boyut));
  if (sayfa === 0) {
    return { parca: liste, sayfa: 0, toplamSayfa, bas: 1, bit: liste.length };
  }
  const s = Math.min(Math.max(1, Number(sayfa) || 1), toplamSayfa);
  const basIdx = (s - 1) * boyut;
  const parca = liste.slice(basIdx, basIdx + boyut);
  return { parca, sayfa: s, toplamSayfa, bas: basIdx + 1, bit: basIdx + parca.length };
}

/**
 * Sayfa düğmeleri: « Önceki  1 … 4 [5] 6 … 20  Sonraki »
 * Her düğme data-sayfa="n" taşır; tıklamayı görünüm kendisi yakalar.
 * Tek sayfa varsa hiçbir şey çizmez.
 */
export function sayfalamaHtml(sayfa, toplamSayfa) {
  if (toplamSayfa <= 1 || sayfa === 0) return "";

  // Gösterilecek numaralar: ilk, son, seçilinin iki yanı
  const numaralar = new Set([1, toplamSayfa]);
  for (let i = sayfa - 1; i <= sayfa + 1; i++) {
    if (i >= 1 && i <= toplamSayfa) numaralar.add(i);
  }
  const sirali = [...numaralar].sort((a, b) => a - b);

  const parcalar = [];
  let onceki = 0;
  for (const n of sirali) {
    if (n - onceki > 1) parcalar.push(`<span class="sayfalama-bosluk" aria-hidden="true">…</span>`);
    parcalar.push(n === sayfa
      ? `<button type="button" class="btn btn-sm sayfalama-no aktif" aria-current="page" disabled>${n}</button>`
      : `<button type="button" class="btn btn-sm sayfalama-no" data-sayfa="${n}" aria-label="${n}. sayfa">${n}</button>`);
    onceki = n;
  }

  return `
    <nav class="sayfalama" aria-label="Sayfalar" data-noprint>
      <button type="button" class="btn btn-sm" data-sayfa="${sayfa - 1}" ${sayfa <= 1 ? "disabled" : ""}>‹ Önceki</button>
      ${parcalar.join("")}
      <button type="button" class="btn btn-sm" data-sayfa="${sayfa + 1}" ${sayfa >= toplamSayfa ? "disabled" : ""}>Sonraki ›</button>
    </nav>`;
}

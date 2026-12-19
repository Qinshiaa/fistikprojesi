/**
 * views/calendar.js — TAKVİM
 * ------------------------------------------------------------------
 * Faaliyetleri aylık ızgarada renk kodlu gösterir; bir güne tıklayınca
 * o günün ayrıntıları altta listelenir. Yeni faaliyet ekleme mevcut
 * Faaliyetler sayfasından yapılır.
 */

import * as store from "../store.js";
import { esc, attr, fmtDate, todayLocalIso } from "../util.js";
import { GARDENS, gardenTotal } from "../layout.js";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const GUNLER = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

function gunKodu(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function turSinifi(tur) {
  const t = String(tur || "").toLocaleLowerCase("tr-TR");
  if (t.includes("sulama")) return "tk-tur-0";
  if (t.includes("gübre")) return "tk-tur-1";
  if (t.includes("ilaç")) return "tk-tur-2";
  if (t.includes("budama")) return "tk-tur-3";
  if (t.includes("hasat")) return "tk-tur-4";
  if (t.includes("aşı")) return "tk-tur-5";
  return "tk-tur-6";
}

export default function render(container) {
  const bugun = new Date();
  let buAy = new Date(bugun.getFullYear(), bugun.getMonth(), 1);
  let seciliGun = todayLocalIso();
  let kayitlar = [];

  container.innerHTML = `
    <div class="sayfa-basi sayfa-basi-eylemli">
      <div>
        <h1>Takvim</h1>
        <p>Bahçe işlerini aylık görünümde izleyin; bir güne tıklayarak ayrıntıları görün.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" data-nav="#/faaliyet">Faaliyet listesi</button>
        <a class="btn btn-primary" href="#/faaliyet">+ Yeni Faaliyet</a>
      </div>
    </div>

    <div class="tk-duzen">
      <section class="panel tk-takvim" aria-label="Aylık takvim">
        <div class="tk-ust">
          <button type="button" class="btn btn-sm" id="tkOnceki" aria-label="Önceki ay">←</button>
          <h2 id="tkBaslik" aria-live="polite"></h2>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" id="tkBugun">Bugün</button>
            <button type="button" class="btn btn-sm" id="tkSonraki" aria-label="Sonraki ay">→</button>
          </div>
        </div>
        <div class="tk-gunler" aria-hidden="true">
          ${GUNLER.map((g) => `<span>${g}</span>`).join("")}
        </div>
        <div class="tk-izgara" id="tkIzgara" role="grid" aria-label="Ay günleri"></div>
      </section>

      <aside class="panel tk-detay" aria-label="Günlük ayrıntılar">
        <div class="panel-head">
          <h2 id="tkDetayBaslik">Günlük Detay</h2>
          <span class="dim" id="tkDetaySayi"></span>
        </div>
        <div id="tkDetayListe"></div>
        <div class="btn-row tk-detay-alt">
          <a class="btn btn-sm" href="#/faaliyet">+ Yeni Faaliyet / Hatırlatıcı</a>
        </div>
      </aside>
    </div>
  `;

  const el = {
    baslik: container.querySelector("#tkBaslik"),
    izgara: container.querySelector("#tkIzgara"),
    detayBaslik: container.querySelector("#tkDetayBaslik"),
    detaySayi: container.querySelector("#tkDetaySayi"),
    detayListe: container.querySelector("#tkDetayListe")
  };

  function gununKayitlari(gun) {
    return kayitlar
      .filter((a) => String(a.date || "") === gun)
      .sort((a, b) => String(b.createdAt || b.date || "").localeCompare(String(a.createdAt || a.date || "")));
  }

  function detayCiz() {
    const liste = gununKayitlari(seciliGun);
    el.detayBaslik.textContent = seciliGun ? fmtDate(seciliGun) : "Günlük Detay";
    el.detaySayi.textContent = liste.length ? `${liste.length} faaliyet` : "kayıt yok";
    if (!liste.length) {
      el.detayListe.innerHTML = `
        <div class="empty-state tk-bos">
          <span class="empty-icon" aria-hidden="true">📅</span>
          <h3>Bu gün için kayıt yok</h3>
          <p>Yeni bir faaliyet eklemek için aşağıdaki bağlantıyı kullanın.</p>
        </div>`;
      return;
    }
    el.detayListe.innerHTML = liste.map((a) => {
      const g = GARDENS[a.garden];
      return `
        <article class="tk-kayit ${turSinifi(a.type)}">
          <header>
            <span class="tk-tur">${esc(a.type || "Faaliyet")}</span>
            <span class="badge">${esc(g ? g.name : (a.garden || "Bahçe"))}</span>
          </header>
          ${a.scope || a.scopeDetail ? `<p class="dim tk-kapsam">${esc([a.scope, a.scopeDetail].filter(Boolean).join(" · "))}</p>` : ""}
          ${a.detail ? `<p>${esc(a.detail)}</p>` : ""}
          <p class="dim tk-meta">${[a.person, a.by, a.cost ? `${a.cost} TL` : ""].filter(Boolean).map(esc).join(" · ")}</p>
        </article>`;
    }).join("");
  }

  function ciz() {
    const yil = buAy.getFullYear();
    const ay = buAy.getMonth();
    el.baslik.textContent = `${AYLAR[ay]} ${yil}`;

    const ilkGun = new Date(yil, ay, 1);
    const bosluk = (ilkGun.getDay() + 6) % 7;
    const gunSayisi = new Date(yil, ay + 1, 0).getDate();
    const oncekiGun = new Date(yil, ay, 0).getDate();
    const bugunKod = todayLocalIso();
    const parca = [];

    const hucreYap = (tarih, ayDisi) => {
      const kod = gunKodu(tarih);
      const liste = gununKayitlari(kod);
      const secili = kod === seciliGun;
      const cipler = liste.slice(0, 2).map((a) =>
        `<span class="tk-cip ${turSinifi(a.type)}" title="${attr(a.type || "Faaliyet")}">${esc(a.type || "Faaliyet")}</span>`
      ).join("");
      return `
        <button type="button" class="tk-gun${ayDisi ? " ay-disi" : ""}${secili ? " secili" : ""}${kod === bugunKod ? " bugun" : ""}"
                data-gun="${attr(kod)}" aria-pressed="${secili}" aria-label="${attr(`${fmtDate(kod)}${liste.length ? `, ${liste.length} faaliyet` : ""}`)}">
          <span class="tk-gun-no">${tarih.getDate()}</span>
          <span class="tk-cipler">${cipler}${liste.length > 2 ? `<span class="tk-fazla">+${liste.length - 2}</span>` : ""}</span>
        </button>`;
    };

    for (let i = 0; i < bosluk; i++) {
      parca.push(hucreYap(new Date(yil, ay - 1, oncekiGun - bosluk + i + 1), true));
    }
    for (let g = 1; g <= gunSayisi; g++) {
      parca.push(hucreYap(new Date(yil, ay, g), false));
    }
    const kalan = (7 - ((bosluk + gunSayisi) % 7)) % 7;
    for (let i = 1; i <= kalan; i++) {
      parca.push(hucreYap(new Date(yil, ay + 1, i), true));
    }
    el.izgara.innerHTML = parca.join("");
    detayCiz();
  }

  el.izgara.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest("[data-gun]") : null;
    if (!btn) return;
    seciliGun = btn.dataset.gun;
    const [y, m] = seciliGun.split("-").map(Number);
    buAy = new Date(y, m - 1, 1);
    ciz();
  });

  container.querySelector("#tkOnceki").addEventListener("click", () => {
    buAy = new Date(buAy.getFullYear(), buAy.getMonth() - 1, 1);
    ciz();
  });
  container.querySelector("#tkSonraki").addEventListener("click", () => {
    buAy = new Date(buAy.getFullYear(), buAy.getMonth() + 1, 1);
    ciz();
  });
  container.querySelector("#tkBugun").addEventListener("click", () => {
    const d = new Date();
    buAy = new Date(d.getFullYear(), d.getMonth(), 1);
    seciliGun = todayLocalIso();
    ciz();
  });

  ciz();
  const abonelik = store.subscribeActivities((liste) => {
    kayitlar = Array.isArray(liste) ? liste : [];
    ciz();
  });

  return function cleanup() {
    try { abonelik?.(); } catch { /* önemsiz */ }
  };
}

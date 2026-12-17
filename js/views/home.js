/**
 * views/home.js — Ana sayfa (gösterge paneli)
 * ------------------------------------------------------------------
 * Kullanıcı uygulamayı açtığında bahçenin genel durumunu tek bakışta
 * görür:
 *   - Özet sayılar (toplam / kayıtlı / sağlıklı / hastalıklı …)
 *   - Her bahçe için durum dağılımı çubuğu
 *   - Bahçelere hızlı geçiş
 *   - Son güncellenen ağaçlar (sayfalı, 5'er)
 *   - Son 5 faaliyet
 *
 * ÖNEMLİ: Sayılar haritanın GEOMETRİSİNDEN üretilir (tanımlı tüm
 * ağaçlar), yalnızca kayıt açılmış ağaçlardan değil. Böylece "bahçenin
 * ne kadarı tarandı" sorusu doğru yanıtlanır ve harita ile rapor
 * birbiriyle çelişmez. Hiç bahçe yoksa karşılama paneli gösterilir.
 */

import * as store from "../store.js";
import {
  esc, attr, relTime, fmtDate, debounce, sayfayaBol, sayfalamaHtml
} from "../util.js";
import {
  GARDENS, GARDEN_IDS,
  allCodesGlobal, gardenTotal, totalTrees,
  STATUSES_WITH_NONE, STATUS_NONE,
  statusMeta, statusOf, isRecorded, isRealTree, gardenNameOf
} from "../layout.js";

/** "Son güncellenen ağaçlar" listesinde bir sayfadaki ağaç sayısı */
const AGAC_SAYFA = 5;

/* ==================================================================
 * Yardımcılar
 * ================================================================ */

/** Yüzde (0-100), bölme hatası olmadan */
function yuzde(pay, toplam) {
  if (!toplam) return 0;
  return Math.round((pay / toplam) * 100);
}

/**
 * Bütün bahçelerin durum sayımını çıkarır.
 * @param {Map<string,object>} agaclar
 */
function hesapla(agaclar) {
  const sonuc = {
    toplam: totalTrees(),
    kayitli: 0,
    disi: 0,
    erkek: 0,
    asisiz: 0,
    durum: {},
    bahce: {}
  };

  for (const s of STATUSES_WITH_NONE) sonuc.durum[s] = 0;

  for (const id of GARDEN_IDS) {
    sonuc.bahce[id] = { toplam: gardenTotal(id), kayitli: 0, durum: {} };
    for (const s of STATUSES_WITH_NONE) sonuc.bahce[id].durum[s] = 0;
  }

  for (const code of allCodesGlobal()) {
    const t = agaclar.get(code) || null;
    const bahceId = code.slice(0, code.indexOf("-"));
    const b = sonuc.bahce[bahceId];

    const d = statusOf(t);                    // kaydı yoksa "Kayıtsız"
    sonuc.durum[d] = (sonuc.durum[d] || 0) + 1;
    if (b) b.durum[d] = (b.durum[d] || 0) + 1;

    if (isRecorded(t)) {
      sonuc.kayitli++;
      if (b) b.kayitli++;
    }

    if (t?.gender === "Dişi") sonuc.disi++;
    else if (t?.gender === "Erkek") sonuc.erkek++;

    if (t?.grafted === "Aşısız") sonuc.asisiz++;
  }

  return sonuc;
}

/** Tek bir özet kartı */
function statHtml(etiket, deger, ton = "", alt = "") {
  return `
    <div class="stat"${ton ? ` data-ton="${attr(ton)}"` : ""}>
      <span class="stat-deger">${esc(deger)}</span>
      <span class="stat-etiket">${esc(etiket)}</span>
      ${alt ? `<span class="stat-alt">${esc(alt)}</span>` : ""}
    </div>`;
}

/** Bir bahçenin yığılmış durum çubuğu + açıklaması */
function dagilimHtml(bahceId, veri) {
  const g = GARDENS[bahceId];
  if (!g) return "";
  const toplam = veri.toplam || 1;

  const parcalar = STATUSES_WITH_NONE
    .map((s) => ({ s, n: veri.durum[s] || 0 }))
    .filter((x) => x.n > 0);

  const okunur = parcalar.map((x) => `${x.s}: ${x.n}`).join(", ");

  const segmentler = parcalar.map((x) => {
    const m = statusMeta(x.s);
    const w = (x.n / toplam) * 100;
    return `<span class="bar-seg" style="width:${w.toFixed(3)}%;background:${m.color}"
                  title="${attr(`${x.s}: ${x.n} ağaç`)}"></span>`;
  }).join("");

  const aciklama = parcalar.map((x) => {
    const m = statusMeta(x.s);
    return `<li><span class="swatch swatch-${attr(m.cssKey)}" aria-hidden="true"></span>
                ${esc(x.s)} <b>${x.n}</b></li>`;
  }).join("");

  return `
    <div class="dagilim-blok">
      <div class="dagilim-basi">
        <span class="dagilim-ad">${esc(g.name)}</span>
        <span class="dagilim-sayi">${veri.kayitli} / ${veri.toplam} ağaç kayıtlı
          (%${yuzde(veri.kayitli, veri.toplam)})</span>
      </div>
      <div class="bar" role="img" aria-label="${attr(`${g.name} durum dağılımı — ${okunur}`)}">
        ${segmentler}
      </div>
      <ul class="bar-legend">${aciklama}</ul>
    </div>`;
}

/** Bahçe kısayol kartı */
function bahceKartHtml(bahceId, veri) {
  const g = GARDENS[bahceId];
  if (!g) return "";
  const or = yuzde(veri.kayitli, veri.toplam);
  return `
    <button type="button" class="bahce-kart" data-nav="#/bahce/${attr(g.id)}">
      <span class="bahce-ad"><span aria-hidden="true">🌳</span> ${esc(g.name)}</span>
      <span class="bahce-olcu">
        <span><b>${g.rows}</b> sıra</span>
        <span><b>${gardenTotal(g.id)}</b> ağaç</span>
        <span><b>${veri.kayitli}</b> kayıtlı</span>
      </span>
      <span class="oran" role="img" aria-label="${attr(`Kayıt oranı yüzde ${or}`)}">
        <span style="width:${or}%"></span>
      </span>
      <span class="bahce-yon">Haritayı açmak için dokunun</span>
    </button>`;
}

/** Son güncellenen ağaç satırı */
function agacSatirHtml(t) {
  const d = statusOf(t);
  const m = statusMeta(d);
  const kim = t.updatedBy ? ` · ${t.updatedBy}` : "";
  return `
    <li>
      <button type="button" class="liste-satir" data-nav="#/agac/${attr(t.code)}">
        <span class="st-nokta" style="background:${m.color}" aria-hidden="true"></span>
        <span class="liste-orta">
          <span class="liste-ad">${esc(t.code)}</span>
          <span class="liste-alt">${esc(gardenNameOf(t.code))} · ${esc(d)}${esc(kim)}</span>
        </span>
        <span class="liste-sag">${esc(relTime(t.updatedAt))}</span>
      </button>
    </li>`;
}

/** Faaliyet satırı */
function faaliyetSatirHtml(a) {
  const bahce = a.garden && GARDENS[a.garden] ? GARDENS[a.garden].name : "Tüm bahçeler";
  const kapsam = a.scope ? ` · ${a.scope}` : "";
  return `
    <li>
      <button type="button" class="liste-satir" data-nav="#/faaliyet">
        <span class="st-nokta" style="background:var(--brand-light)" aria-hidden="true"></span>
        <span class="liste-orta">
          <span class="liste-ad">${esc(a.type || "Faaliyet")}</span>
          <span class="liste-alt">${esc(bahce)}${esc(kapsam)}${a.detail ? " · " + esc(a.detail) : ""}</span>
        </span>
        <span class="liste-sag">${esc(fmtDate(a.date || a.ts))}</span>
      </button>
    </li>`;
}

function bosHtml(ikon, baslik, aciklama) {
  return `
    <div class="empty-state">
      <span class="empty-icon" aria-hidden="true">${ikon}</span>
      <h3>${esc(baslik)}</h3>
      <p class="mb-0">${esc(aciklama)}</p>
    </div>`;
}

function iskelet(satir = 3) {
  return `<div class="stack">${
    Array.from({ length: satir }, () => `<div class="skeleton" style="height:52px"></div>`).join("")
  }</div>`;
}

/* ==================================================================
 * GÖRÜNÜM
 * ================================================================ */

/**
 * Görünüm sözleşmesi: render(container, params) -> cleanup
 * (Bu ekranın parametresi yoktur; imza tüm görünümlerde aynıdır.)
 * @param {Element} container
 * @param {object} [params]
 * @returns {Function} temizlik
 */
export default function render(container, params) {
  if (GARDEN_IDS.length === 0) {
    container.innerHTML = `
      <div class="sayfa-basi">
        <h1>Bahçe Özeti</h1>
        <p>Toplam ${totalTrees()} ağaç · ${GARDEN_IDS.length} bahçe</p>
      </div>
      <section class="panel" aria-labelledby="bBos">
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">🌱</span>
          <h2 id="bBos">Henüz bahçeniz yok</h2>
          <p>Kendi bahçenizi tanımlayın; ağaç haritası, kayıtlar ve raporlar burada görünsün.</p>
          <button type="button" class="btn btn-primary btn-lg" data-nav="#/bahceler">Bahçeleri aç</button>
        </div>
      </section>`;
    return () => {};
  }

  container.innerHTML = `
    <div class="sayfa-basi">
      <h1>Bahçe Özeti</h1>
      <p>Toplam ${totalTrees()} ağaç · ${GARDEN_IDS.length} bahçe</p>
    </div>

    <section class="panel" aria-labelledby="bOzet">
      <div class="bolum-basi">
        <h2 id="bOzet">Genel durum</h2>
        <span class="dim" id="ozetNot">Yükleniyor…</span>
      </div>
      <div class="stat-grid" id="ozetKartlar">${iskelet(2)}</div>
    </section>

    <section class="panel" aria-labelledby="bDagilim">
      <div class="bolum-basi"><h2 id="bDagilim">Bahçelere göre durum</h2></div>
      <div id="dagilim">${iskelet(2)}</div>
    </section>

    <section class="panel" aria-labelledby="bBahceler">
      <div class="bolum-basi">
        <h2 id="bBahceler">Bahçeler</h2>
        <button type="button" class="btn btn-sm" data-nav="#/bahceler">Bahçe listesi</button>
      </div>
      <div class="bahce-grid" id="bahceKartlar">${iskelet(1)}</div>
    </section>

    <section class="panel" aria-labelledby="bSonAgac">
      <div class="bolum-basi">
        <h2 id="bSonAgac">Son güncellenen ağaçlar</h2>
        <button type="button" class="btn btn-sm" data-nav="#/rapor">Raporlar</button>
      </div>
      <div id="sonAgaclar">${iskelet(3)}</div>
    </section>

    <section class="panel" aria-labelledby="bSonFaal">
      <div class="bolum-basi">
        <h2 id="bSonFaal">Son faaliyetler</h2>
        <button type="button" class="btn btn-sm" data-nav="#/faaliyet">Faaliyet ekle</button>
      </div>
      <div id="sonFaaliyetler">${iskelet(2)}</div>
    </section>`;

  const ozetKartlar = container.querySelector("#ozetKartlar");
  const ozetNot = container.querySelector("#ozetNot");
  const dagilim = container.querySelector("#dagilim");
  const bahceKartlar = container.querySelector("#bahceKartlar");
  const sonAgaclar = container.querySelector("#sonAgaclar");
  const sonFaaliyetler = container.querySelector("#sonFaaliyetler");

  let sonAgacHaritasi = new Map();
  let agacSayfa = 1;

  // Sayfa düğmeleri (liste her yeniden çizildiğinde açık sayfa korunur)
  sonAgaclar.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest("[data-sayfa]") : null;
    if (!btn) return;
    agacSayfa = Number(btn.dataset.sayfa) || 1;
    agaclariCiz();
  });

  /* --- Ağaç verisi geldikçe özetleri tazele --- */
  function agaclariCiz() {
    const agaclar = sonAgacHaritasi;
    const v = hesapla(agaclar);

    ozetNot.textContent = `%${yuzde(v.kayitli, v.toplam)} tarandı`;

    ozetKartlar.innerHTML = [
      statHtml("Toplam ağaç", v.toplam, "marka"),
      statHtml("Kayıt girilmiş", v.kayitli, "bilgi", `${v.toplam - v.kayitli} ağaç kaldı`),
      statHtml("Kayıtsız", v.durum[STATUS_NONE] || 0),
      statHtml("Sağlıklı", v.durum["Sağlıklı"] || 0, "ok"),
      statHtml("Zayıf", v.durum["Zayıf"] || 0, "uyari"),
      statHtml("Hastalıklı", v.durum["Hastalıklı"] || 0, "tehlike"),
      statHtml("Kuruma başladı", v.durum["Kuruma Başladı"] || 0, "uyari"),
      statHtml("Kurudu", v.durum["Kurudu"] || 0, "tehlike"),
      statHtml("Söküldü", v.durum["Söküldü"] || 0),
      statHtml("Dişi", v.disi, "disi"),
      statHtml("Erkek", v.erkek, "erkek"),
      statHtml("Aşısız", v.asisiz, "uyari")
    ].join("");

    dagilim.innerHTML = GARDEN_IDS.map((id) => dagilimHtml(id, v.bahce[id])).join("");
    bahceKartlar.innerHTML = GARDEN_IDS.map((id) => bahceKartHtml(id, v.bahce[id])).join("");

    // Son güncellenen ağaçlar — en yeni önce, sayfa sayfa
    const liste = Array.from(agaclar.values())
      .filter((t) => t && t.code && t.updatedAt && isRealTree(t.code))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

    const sb = sayfayaBol(liste, agacSayfa, AGAC_SAYFA);
    agacSayfa = sb.sayfa;

    sonAgaclar.innerHTML = liste.length
      ? `<ul class="liste">${sb.parca.map(agacSatirHtml).join("")}</ul>
         ${sb.toplamSayfa > 1 ? `
           <div class="rp-liste-alt">
             <p class="dim">${sb.bas}–${sb.bit} / ${liste.length} ağaç</p>
             ${sayfalamaHtml(sb.sayfa, sb.toplamSayfa)}
           </div>` : ""}`
      : bosHtml("🌱", "Henüz ağaç kaydı yok",
          "Bir bahçe açıp haritadan ağaca dokunun; durum, cinsiyet ve aşı bilgisini oradan girebilirsiniz.");
  }

  const agaclariCizGecikmeli = debounce(agaclariCiz, 80);

  const agacCikis = store.subscribeTrees((agaclar) => {
    sonAgacHaritasi = agaclar;
    agaclariCizGecikmeli();
  });

  /* --- Faaliyetler --- */
  // Yalnızca son 5 kayıt gösterilir: fazlasını okumak ücretsiz kotayı harcar
  const faaliyetCikis = store.subscribeActivities((liste) => {
    const son = Array.isArray(liste) ? liste.slice(0, 5) : [];
    sonFaaliyetler.innerHTML = son.length
      ? `<ul class="liste">${son.map(faaliyetSatirHtml).join("")}</ul>`
      : bosHtml("📋", "Henüz faaliyet kaydı yok",
          "Sulama, gübreleme, ilaçlama gibi işleri kaydederseniz burada görürsünüz.");
  }, { limit: 5 });

  /* --- Temizlik: abonelikler kapanmazsa bellek sızar --- */
  return function temizle() {
    agaclariCizGecikmeli.cancel?.();
    agacCikis?.();
    faaliyetCikis?.();
  };
}

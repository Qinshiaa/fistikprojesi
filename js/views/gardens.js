/**
 * views/gardens.js — Bahçe listesi ve bahçe ölçülerini düzenleme
 * ------------------------------------------------------------------
 * Her bahçe için sıra/sütun/ağaç sayısı, kaç ağaca kayıt girildiği,
 * yön bilgisi ve haritayı açma düğmesi.
 *
 * Bahçe sahibi buradan yeni bahçe ekleyebilir (uydu haritası sihirbazı:
 * #/bahce/yeni), bir bahçenin ölçülerini (sıra sayısı, sıradaki ağaç
 * sayısı, yönler, yol) değiştirebilir ve bir bahçeyi ağaçları,
 * kayıtları, fotoğrafları ve faaliyetleriyle birlikte silebilir.
 * Ölçüler store.saveGardens ile saklanır; uygulama başka bir çiftçi
 * için de böylece kullanılabilir.
 *
 * Yön bilgileri SABİT YAZILMAZ; her bahçenin kendi dir tanımından
 * okunur (eski sürümde Bahçe 1 için yanlış yön yazıyordu).
 */

import * as store from "../store.js";
import { esc, attr, debounce, toast, confirmDialog, promptDialog, secimDialog } from "../util.js";
import {
  GARDENS, GARDEN_IDS,
  allCodes, gardenTotal, totalTrees,
  STATUSES_WITH_NONE, statusMeta, statusOf, isRecorded,
  YONLER, SIRA_SINIRI, SUTUN_SINIRI, BAHCE_SINIRI,
  gardenDefs, nextGardenId, validateGardenDef, codesOfDef,
  isManual
} from "../layout.js";

function yuzde(pay, toplam) {
  if (!toplam) return 0;
  return Math.round((pay / toplam) * 100);
}

/** Bir bahçenin kayıt ve durum sayımı */
function bahceSayimi(bahceId, agaclar) {
  const sayim = { kayitli: 0, durum: {} };
  for (const s of STATUSES_WITH_NONE) sayim.durum[s] = 0;

  for (const code of allCodes(bahceId)) {
    const t = agaclar.get(code) || null;
    const d = statusOf(t);
    sayim.durum[d] = (sayim.durum[d] || 0) + 1;
    if (isRecorded(t)) sayim.kayitli++;
  }
  return sayim;
}

/** Sıra uzunluklarının kısa özeti */
function siraOzeti(g) {
  const enUzun = Math.max(...g.rowCounts);
  const enKisa = Math.min(...g.rowCounts);
  return `Sıralarda ${enKisa}–${enUzun} arası ağaç var`;
}

function bahcePanelHtml(bahceId, sayim) {
  const g = GARDENS[bahceId];
  const toplam = gardenTotal(bahceId);
  const or = yuzde(sayim.kayitli, toplam);

  const parcalar = STATUSES_WITH_NONE
    .map((s) => ({ s, n: sayim.durum[s] || 0 }))
    .filter((x) => x.n > 0);

  const segmentler = parcalar.map((x) => {
    const m = statusMeta(x.s);
    return `<span class="bar-seg" style="width:${((x.n / toplam) * 100).toFixed(3)}%;background:${m.color}"
                  title="${attr(`${x.s}: ${x.n} ağaç`)}"></span>`;
  }).join("");

  const aciklama = parcalar.map((x) => {
    const m = statusMeta(x.s);
    return `<li><span class="swatch swatch-${attr(m.cssKey)}" aria-hidden="true"></span>
                ${esc(x.s)} <b>${x.n}</b></li>`;
  }).join("");

  const yol = g.roadAfterRow
    ? `<span class="badge">🚜 ${g.roadAfterRow}. sıradan sonra yol</span>`
    : "";
  const uyduYolSayisi = Array.isArray(g.field?.roads) ? g.field.roads.length : 0;
  const uyduYol = uyduYolSayisi
    ? `<span class="badge">🛣️ ${uyduYolSayisi} yol</span>`
    : "";
  const olcu = g.spacing
    ? `<span class="badge">📏 Sıra arası ${esc(String(g.spacing.row))} m · ağaç arası ${esc(String(g.spacing.tree))} m</span>`
    : "";
  const bilgi = g.info || null;
  const bilgiParcalari = [];
  if (bilgi) {
    if (bilgi.sulama && bilgi.sulama !== "Belirlenmedi") {
      bilgiParcalari.push(`💧 Sulama: ${esc(bilgi.sulama)}`);
    }
    if (bilgi.toprak && bilgi.toprak !== "Belirlenmedi") {
      bilgiParcalari.push(`🪨 Toprak: ${esc(bilgi.toprak)}`);
    }
    if (bilgi.cesit) bilgiParcalari.push(`🌰 Çeşit: ${esc(bilgi.cesit)}`);
    if (bilgi.yil) bilgiParcalari.push(`📅 Dikim: ${esc(String(bilgi.yil))}`);
  }
  const bilgiHtml = bilgiParcalari.length
    ? `<div class="row mb-3">${bilgiParcalari.map((x) => `<span class="badge">${x}</span>`).join("")}</div>`
    : "";
  const notHtml = bilgi?.not
    ? `<p class="dim mb-3">${esc(bilgi.not)}</p>`
    : "";

  return `
    <section class="panel" aria-labelledby="bahce-${attr(g.id)}">
      <div class="bolum-basi">
        <h2 id="bahce-${attr(g.id)}">${esc(g.name)}</h2>
        <span class="badge badge-brand">${esc(g.id)}</span>
      </div>

      <div class="bahce-olcu mb-3">
        <span><b>${g.rows}</b> sıra</span>
        <span><b>${g.cols}</b> sütun</span>
        <span><b>${toplam}</b> ağaç</span>
        <span><b>${sayim.kayitli}</b> kayıtlı</span>
      </div>

      <div class="oran mb-3" role="img" aria-label="${attr(`Kayıt oranı yüzde ${or}`)}">
        <span style="width:${or}%"></span>
      </div>
      <p class="dim">${sayim.kayitli} / ${toplam} ağaca kayıt girildi (%${or}). ${esc(siraOzeti(g))}.</p>

      <div class="bar" role="img" aria-label="${attr(
        `${g.name} durum dağılımı — ` + parcalar.map((x) => `${x.s}: ${x.n}`).join(", ")
      )}">${segmentler}</div>
      <ul class="bar-legend mb-3">${aciklama}</ul>

      <div class="row mb-3">
        <span class="badge">⬆️ Üst: ${esc(g.dir.top)}</span>
        <span class="badge">⬇️ Alt: ${esc(g.dir.bottom)}</span>
        <span class="badge">⬅️ Sol: ${esc(g.dir.left)}</span>
        <span class="badge">➡️ Sağ: ${esc(g.dir.right)}</span>
        ${yol}
        ${uyduYol}
        ${olcu}
      </div>
      ${bilgiHtml}
      ${notHtml}

      <button type="button" class="btn btn-primary btn-block btn-lg" data-nav="#/bahce/${attr(g.id)}">
        🗺️ ${esc(g.name)} haritasını aç
      </button>
      ${!g.field ? `
      <a class="btn btn-block mt-2" href="#/bahce/${attr(encodeURIComponent(g.id))}/uydu">
        🛰️ Uydu sınırı ekle
      </a>` : ""}
      ${store.isOwner() ? `
      <div class="btn-row mt-3">
        <button type="button" class="btn" data-duzenle="${attr(g.id)}">
          ✏️ Ölçüleri düzenle
        </button>
        <button type="button" class="btn btn-danger" data-sil="${attr(g.id)}">
          🗑️ Bahçeyi sil
        </button>
      </div>` : ""}
    </section>`;
}

/* ==================================================================
 * BAHÇE ÖLÇÜLERİ DÜZENLEYİCİ
 * ================================================================ */

/** Yeni bahçe için başlangıç taslağı */
function yeniTaslak() {
  const id = nextGardenId();
  const no = id ? id.slice(1) : "";
  return {
    id,
    name: `Bahçe ${no}`,
    rows: 10,
    cols: 10,
    rowCounts: Array.from({ length: 10 }, () => 10),
    rowStarts: Array.from({ length: 10 }, () => 1),
    dir: { top: "KUZEY", bottom: "GÜNEY", left: "BATI", right: "DOĞU" },
    roadAfterRow: 0,
    spacing: { tree: 6, row: 7, margin: 2 }
  };
}

/** Bütün sıralar aynı uzunlukta ve 1. yerden mi başlıyor? */
function duzMu(t) {
  return t.rowCounts.every((n) => n === t.cols) && t.rowStarts.every((b) => b === 1);
}

function yonSecHtml(ad, etiket, secili) {
  return `
    <div class="field">
      <label for="bd-${ad}">${esc(etiket)}</label>
      <select id="bd-${ad}" data-yon="${ad}">
        ${YONLER.map((y) => `<option value="${attr(y)}" ${y === secili ? "selected" : ""}>${esc(y)}</option>`).join("")}
      </select>
    </div>`;
}

/** Sıra sıra ağaç sayısı / başlangıç tablosu */
function siraTablosuHtml(t) {
  const satirlar = [];
  for (let i = 0; i < t.rows; i++) {
    satirlar.push(`
      <tr>
        <th scope="row">${i + 1}. sıra</th>
        <td><input type="number" inputmode="numeric" min="0" max="${t.cols}"
                   value="${attr(t.rowCounts[i])}" data-sira-adet="${i}"
                   aria-label="${attr(`${i + 1}. sıradaki ağaç sayısı`)}"></td>
        <td><input type="number" inputmode="numeric" min="1" max="${t.cols}"
                   value="${attr(t.rowStarts[i])}" data-sira-bas="${i}"
                   aria-label="${attr(`${i + 1}. sıra kaçıncı yerden başlıyor`)}"></td>
      </tr>`);
  }
  return `
    <table class="bd-siralar">
      <thead><tr><th>Sıra</th><th>Ağaç sayısı</th><th>Kaçıncı yerden başlar</th></tr></thead>
      <tbody>${satirlar.join("")}</tbody>
    </table>`;
}

/** Taslağın küçük kuşbakışı çizimi (SVG) */
function onizlemeHtml(t) {
  const h = 8;                       // hücre boyu
  const yolPayi = t.roadAfterRow ? h : 0;
  const gen = t.cols * h;
  const yuk = t.rows * h + yolPayi;
  const kareler = [];
  for (let r = 0; r < t.rows; r++) {
    const y = r * h + (t.roadAfterRow && r >= t.roadAfterRow ? yolPayi : 0);
    const bas = t.rowStarts[r] || 1;
    const adet = t.rowCounts[r] || 0;
    for (let i = 0; i < adet; i++) {
      const c = bas - 1 + i;
      if (c >= t.cols) break;
      kareler.push(`<rect x="${c * h + 1}" y="${y + 1}" width="${h - 2}" height="${h - 2}" rx="1.5"/>`);
    }
  }
  const yol = t.roadAfterRow
    ? `<rect class="bd-yol" x="0" y="${t.roadAfterRow * h}" width="${gen}" height="${yolPayi}"/>`
    : "";
  return `
    <div class="bd-onizleme">
      <span class="bd-yon-etiket">${esc(t.dir.top)}</span>
      <div class="bd-orta">
        <span class="bd-yon-etiket bd-dikey">${esc(t.dir.left)}</span>
        <svg viewBox="0 0 ${gen} ${yuk}" width="${Math.min(gen * 2, 320)}" role="img"
             aria-label="${attr(`Bahçenin kuşbakışı görünümü, ${t.rows} sıra`)}">
          ${yol}<g class="bd-agac">${kareler.join("")}</g>
        </svg>
        <span class="bd-yon-etiket bd-dikey">${esc(t.dir.right)}</span>
      </div>
      <span class="bd-yon-etiket">${esc(t.dir.bottom)}</span>
    </div>`;
}

/**
 * Düzenleyiciyi açar.
 * @param {Element} kap        çizilecek yer
 * @param {string|null} id     düzenlenecek bahçe (null → yeni bahçe)
 * @param {()=>void} kapat     listeye dönüş
 */
function duzenleyiciAc(kap, id, kapat) {
  const yeni = !id;
  const mevcut = yeni ? null : gardenDefs().find((g) => g.id === id);
  if (!yeni && !mevcut) { kapat(); return; }

  /** Üzerinde çalışılan taslak (kaydedilene kadar hiçbir yere yazılmaz) */
  const t = yeni ? yeniTaslak() : JSON.parse(JSON.stringify(mevcut));
  if (!t.id) {
    toast(`En fazla ${BAHCE_SINIRI} bahçe tanımlanabilir.`, "warn");
    kapat();
    return;
  }
  // Dikim ölçüleri: eski (haritasız) bahçelerde yoktur; varsayılanla başlar.
  if (!t.spacing || typeof t.spacing !== "object") {
    t.spacing = { tree: 6, row: 7, margin: 2 };
  }
  let duzensiz = !duzMu(t);

  kap.innerHTML = `
    <section class="panel" aria-labelledby="bdBaslik">
      <div class="bolum-basi">
        <h2 id="bdBaslik">${yeni ? "Yeni bahçe ekle" : `${esc(t.name)} — ölçüleri düzenle`}</h2>
        <span class="badge badge-brand">${esc(t.id)}</span>
      </div>
      <p class="dim mb-3">
        Bahçeyi haritadaki gibi düşünün: <b>sıralar</b> yukarıdan aşağıya, her sıradaki
        <b>ağaçlar</b> soldan sağa dizilir. Ağaç kodları buna göre verilir
        (ör. ${esc(t.id)}-S03-A07 = 3. sıra, 7. ağaç).
      </p>

      <form id="bdForm" novalidate>
        <div class="field">
          <label for="bdAd">Bahçenin adı</label>
          <input type="text" id="bdAd" maxlength="40" value="${attr(t.name)}" required>
        </div>

        <div class="bd-ikili">
          <div class="field">
            <label for="bdSira">Kaç sıra var?</label>
            <input type="number" id="bdSira" inputmode="numeric" min="1" max="${SIRA_SINIRI}" value="${attr(t.rows)}">
          </div>
          <div class="field">
            <label for="bdSutun">En uzun sırada kaç ağaç var?</label>
            <input type="number" id="bdSutun" inputmode="numeric" min="1" max="${SUTUN_SINIRI}" value="${attr(t.cols)}">
          </div>
        </div>

        <fieldset class="field bd-sekil">
          <legend class="field-label">Sıraların uzunluğu</legend>
          <label class="bd-secenek">
            <input type="radio" name="bdSekil" value="duz" ${duzensiz ? "" : "checked"}>
            Bütün sıralarda aynı sayıda ağaç var
          </label>
          <label class="bd-secenek">
            <input type="radio" name="bdSekil" value="duzensiz" ${duzensiz ? "checked" : ""}>
            Sıralar farklı uzunlukta (tarla eğri, köşesi kesik vb.)
          </label>
        </fieldset>

        <div id="bdSiraTablo" class="${duzensiz ? "" : "hidden"}">
          <p class="field-hint mb-3">
            Her sıranın ağaç sayısını yazın. Sıra soldan biraz içeride başlıyorsa
            "kaçıncı yerden başlar" kutusuna o yeri yazın (en soldaki yer = 1).
          </p>
          <div id="bdSiraTabloIc"></div>
        </div>

        <div class="bd-ikili">
          ${yonSecHtml("top", "Haritanın üstü hangi yön?", t.dir.top)}
          ${yonSecHtml("bottom", "Haritanın altı hangi yön?", t.dir.bottom)}
          ${yonSecHtml("left", "Haritanın solu hangi yön?", t.dir.left)}
          ${yonSecHtml("right", "Haritanın sağı hangi yön?", t.dir.right)}
        </div>

        <div class="field">
          <label for="bdYol">Sıraların arasından yol geçiyor mu?</label>
          <input type="number" id="bdYol" inputmode="numeric" min="0" value="${attr(t.roadAfterRow || 0)}">
          <div class="field-hint">Yol kaçıncı sıradan sonra geçiyorsa onu yazın. Yol yoksa 0 bırakın.</div>
        </div>

        <h3 class="mt-4">Dikim ölçüleri</h3>
        <p class="field-hint mb-3">
          Ağaçlar arasındaki ve sıralar arasındaki mesafe. Bahçeyi sonradan uydu
          haritasına geçirdiğinizde bu ölçüler hazır gelir ve ağaçlar buna göre
          yerleştirilir.
        </p>
        <div class="gw-ayar-grid bd-olcu-grid">
          <div class="field">
            <label for="bdAgacAralik">Ağaç arası (m)</label>
            <input type="number" id="bdAgacAralik" inputmode="decimal" min="0.5" max="50" step="0.5"
                   value="${attr(t.spacing.tree)}">
            <div class="field-error" id="bdAgacHata"></div>
          </div>
          <div class="field">
            <label for="bdSiraAralik">Sıra arası (m)</label>
            <input type="number" id="bdSiraAralik" inputmode="decimal" min="0.5" max="50" step="0.5"
                   value="${attr(t.spacing.row)}">
            <div class="field-error" id="bdSiraHata"></div>
          </div>
          <div class="field">
            <label for="bdKenarBosluk">Kenar boşluğu (m)</label>
            <input type="number" id="bdKenarBosluk" inputmode="decimal" min="0.5" max="50" step="0.5"
                   value="${attr(t.spacing.margin)}">
            <div class="field-error" id="bdKenarHata"></div>
          </div>
        </div>

        <h3 class="mt-4">Önizleme</h3>
        <p id="bdOzet" class="mb-3" aria-live="polite"></p>
        <div id="bdOnizleme"></div>
        <div id="bdUyari" class="field-error" role="alert"></div>

        <div class="btn-row mt-4">
          <button type="submit" class="btn btn-primary" id="bdKaydet">💾 Kaydet</button>
          <button type="button" class="btn" id="bdVazgec">Vazgeç</button>
          ${!yeni
            ? `<button type="button" class="btn btn-danger" id="bdSil">🗑️ Bahçeyi sil</button>`
            : ""}
        </div>
      </form>
    </section>`;

  const $ = (sel) => kap.querySelector(sel);
  const el = {
    form: $("#bdForm"), ad: $("#bdAd"), sira: $("#bdSira"), sutun: $("#bdSutun"),
    yol: $("#bdYol"), tablo: $("#bdSiraTablo"), tabloIc: $("#bdSiraTabloIc"),
    ozet: $("#bdOzet"), onizleme: $("#bdOnizleme"), uyari: $("#bdUyari"),
    agacAralik: $("#bdAgacAralik"), siraAralik: $("#bdSiraAralik"), kenarBosluk: $("#bdKenarBosluk"),
    agacHata: $("#bdAgacHata"), siraHata: $("#bdSiraHata"), kenarHata: $("#bdKenarHata"),
    kaydet: $("#bdKaydet")
  };

  const sayi = (v) => {
    const n = Number(String(v ?? "").trim());
    return Number.isFinite(n) ? Math.round(n) : NaN;
  };

  /** Sıra sayısı değişince sıra listesini uzat/kısalt (girilenler korunur) */
  function siralariAyarla() {
    const n = t.rows;
    // Kutu boşken / sınır dışıyken dokunma: dizi boyu NaN olamaz.
    if (!(Number.isInteger(n) && n >= 1 && n <= SIRA_SINIRI)) return;
    if (!(Number.isInteger(t.cols) && t.cols >= 1 && t.cols <= SUTUN_SINIRI)) return;
    while (t.rowCounts.length < n) t.rowCounts.push(t.cols);
    while (t.rowStarts.length < n) t.rowStarts.push(1);
    t.rowCounts.length = n;
    t.rowStarts.length = n;
    if (!duzensiz) {
      t.rowCounts.fill(t.cols);
      t.rowStarts.fill(1);
    }
  }

  function tabloyuCiz() {
    el.tablo.classList.toggle("hidden", !duzensiz);
    el.tabloIc.innerHTML = duzensiz ? siraTablosuHtml(t) : "";
  }

  /**
   * Bu değişiklikle haritanın dışında kalacak KAYITLI ağaçlar.
   * Kayıtlar silinmez; ölçüler geri alınırsa yeniden görünür.
   */
  function disaridaKalanlar(tanim) {
    const yeniKodlar = codesOfDef(tanim);
    const liste = [];
    for (const [code, agac] of store.treesSnapshot()) {
      if (!code.startsWith(tanim.id + "-")) continue;
      if (isManual(code)) continue;              // elle dikilen ağaç yerinde kalır
      if (!isRecorded(agac)) continue;
      if (!yeniKodlar.has(code)) liste.push(code);
    }
    return liste;
  }

  /** Dikim ölçüsü kutusunu okur (virgül de kabul edilir) */
  function olcuOku(inp) {
    const s = String(inp?.value ?? "").trim().replace(",", ".");
    if (!s) return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  /** Dikim ölçülerini denetler; geçerliyse taslağa yazar */
  function olculariUygula() {
    const agac = olcuOku(el.agacAralik);
    const sira = olcuOku(el.siraAralik);
    const kenar = olcuOku(el.kenarBosluk);
    const aralikta = (n) => Number.isFinite(n) && n >= 0.5 && n <= 50;
    el.agacHata.textContent = aralikta(agac) ? "" : "Ağaç arası 0,5 ile 50 metre arasında olmalı.";
    el.siraHata.textContent = aralikta(sira) ? "" : "Sıra arası 0,5 ile 50 metre arasında olmalı.";
    el.kenarHata.textContent = aralikta(kenar) ? "" : "Kenar boşluğu 0,5 ile 50 metre arasında olmalı.";
    if (!(aralikta(agac) && aralikta(sira) && aralikta(kenar))) return false;
    t.spacing = {
      tree: Math.round(agac * 100) / 100,
      row: Math.round(sira * 100) / 100,
      margin: Math.round(kenar * 100) / 100
    };
    return true;
  }

  /** Taslağı denetler, özeti ve önizlemeyi günceller */
  function guncelle() {
    if (!olculariUygula()) {
      el.ozet.textContent = "";
      el.onizleme.innerHTML = "";
      el.uyari.textContent = t.id ? "Dikim ölçülerini düzeltin." : "";
      el.kaydet.disabled = true;
      return null;
    }
    const { tanim, hata } = validateGardenDef(t);
    if (hata) {
      el.ozet.textContent = "";
      el.onizleme.innerHTML = "";
      el.uyari.textContent = hata;
      el.kaydet.disabled = true;
      return null;
    }
    el.kaydet.disabled = false;
    el.ozet.innerHTML =
      `<b>${tanim.rows}</b> sıra · toplam <b>${tanim.total}</b> ağaç` +
      (tanim.roadAfterRow ? ` · ${tanim.roadAfterRow}. sıradan sonra yol` : "") +
      (tanim.spacing
        ? ` · dikim: sıra arası ${esc(String(tanim.spacing.row))} m, ağaç arası ${esc(String(tanim.spacing.tree))} m`
        : "");
    el.onizleme.innerHTML = onizlemeHtml(tanim);

    const disari = yeni ? [] : disaridaKalanlar(tanim);
    el.uyari.textContent = disari.length
      ? `Dikkat: bu ölçülerle ${disari.length} kayıtlı ağaç haritanın dışında kalır ` +
        `(ör. ${disari.slice(0, 3).join(", ")}). Kayıtları silinmez; ölçüleri geri ` +
        `alırsanız yeniden görünürler.`
      : "";
    return { tanim, disari };
  }

  el.ad.addEventListener("input", () => { t.name = el.ad.value; guncelle(); });

  el.sira.addEventListener("input", () => {
    const n = sayi(el.sira.value);
    if (!(n >= 1 && n <= SIRA_SINIRI)) { t.rows = n; guncelle(); return; }
    t.rows = n;
    siralariAyarla();
    tabloyuCiz();
    guncelle();
  });

  el.sutun.addEventListener("input", () => {
    const n = sayi(el.sutun.value);
    t.cols = n;
    if (n >= 1 && n <= SUTUN_SINIRI) {
      siralariAyarla();
      tabloyuCiz();
    }
    guncelle();
  });

  el.yol.addEventListener("input", () => {
    const n = sayi(el.yol.value);
    t.roadAfterRow = n >= 0 ? n : 0;
    guncelle();
  });

  for (const inp of [el.agacAralik, el.siraAralik, el.kenarBosluk]) {
    inp.addEventListener("input", () => guncelle());
  }

  kap.querySelectorAll('input[name="bdSekil"]').forEach((r) => {
    r.addEventListener("change", () => {
      duzensiz = r.value === "duzensiz" && r.checked;
      siralariAyarla();
      tabloyuCiz();
      guncelle();
    });
  });

  // Sıra tablosu (olay devri: tablo yeniden çizilebilir)
  el.tabloIc.addEventListener("input", (e) => {
    const hedef = e.target;
    if (hedef.dataset.siraAdet !== undefined) {
      t.rowCounts[Number(hedef.dataset.siraAdet)] = sayi(hedef.value);
    } else if (hedef.dataset.siraBas !== undefined) {
      t.rowStarts[Number(hedef.dataset.siraBas)] = sayi(hedef.value);
    }
    guncelle();
  });

  kap.querySelectorAll("[data-yon]").forEach((s) => {
    s.addEventListener("change", () => { t.dir[s.dataset.yon] = s.value; guncelle(); });
  });

  $("#bdVazgec").addEventListener("click", kapat);

  $("#bdSil")?.addEventListener("click", async () => {
    const silindi = await bahceSil(t.id);
    if (silindi) kapat();
  });

  el.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!store.treesLoaded()) {
      toast("Ağaç kayıtları henüz yüklenmedi. Biraz bekleyip tekrar deneyin.", "warn");
      return;
    }
    const sonuc = guncelle();
    if (!sonuc) return;
    if (sonuc.disari.length) {
      const evet = await confirmDialog(
        `${sonuc.disari.length} kayıtlı ağaç haritanın dışında kalacak. ` +
        `Kayıtları silinmez ama ölçüleri geri alana kadar görünmezler. Devam edilsin mi?`,
        { okText: "Evet, kaydet", danger: true }
      );
      if (!evet) return;
    }

    const liste = gardenDefs();
    const { total, ...saklanacak } = sonuc.tanim;
    const i = liste.findIndex((g) => g.id === t.id);
    if (i === -1) liste.push(saklanacak); else liste[i] = saklanacak;

    el.kaydet.disabled = true;
    try {
      await store.saveGardens(liste);
      toast(`${saklanacak.name} kaydedildi (${total} ağaç).`, "ok");
      kapat();
    } catch (err) {
      el.kaydet.disabled = false;
      toast(err?.message || "Bahçe ölçüleri kaydedilemedi.", "err");
    }
  });

  siralariAyarla();
  tabloyuCiz();
  guncelle();
  el.ad.focus();
}

/**
 * Bahçeyi kullanıcı onayıyla ağaçları, kayıtları, fotoğrafları ve
 * faaliyetleriyle birlikte siler.
 *
 * Onay kuralı: önce sayıları gösteren net bir onay alınır; kayıtlı ağaç
 * veya faaliyet varsa ayrıca bahçe adının tam olarak yazılması istenir.
 * Yanlış ad, vazgeçme ya da hata durumunda hiçbir veri silinmez.
 *
 * @param {string} bahceId
 * @returns {Promise<boolean>} silindi mi?
 */
async function bahceSil(bahceId) {
  const g = GARDENS[bahceId];
  if (!g) {
    toast("Bahçe bulunamadı.", "warn");
    return false;
  }
  if (!store.treesLoaded()) {
    toast("Ağaç kayıtları henüz yüklenmedi. Biraz bekleyip tekrar deneyin.", "warn");
    return false;
  }

  const agaclar = store.treesSnapshot();
  const toplam = gardenTotal(bahceId);
  let kayitli = 0;
  for (const code of allCodes(bahceId)) {
    if (isRecorded(agaclar.get(code) || null)) kayitli++;
  }

  const faaliyet = await faaliyetSayisi(bahceId);
  if (faaliyet === null) {
    toast("Faaliyet kayıtları okunamadı. İnternet bağlantısını kontrol edip tekrar deneyin.", "warn");
    return false;
  }

  const evet = await confirmDialog(
    `${g.name} silinsin mi? ` +
    `Bu bahçede ${toplam} ağaç var; bunlardan ${kayitli} tanesine kayıt girilmiş. ` +
    `Bahçeye bağlı ${faaliyet} faaliyet kaydı var. ` +
    `Ağaçlar, kayıtlar, geçmiş, hastalık kayıtları, fotoğraflar ve faaliyetler ` +
    `bu bahçeyle birlikte silinir. Bu işlem geri alınamaz.`,
    { okText: "Evet, sil", danger: true }
  );
  if (!evet) return false;

  if (kayitli > 0 || faaliyet > 0) {
    const yazilan = await promptDialog(
      `Emin olmak için bahçenin adını yazın: ${g.name}`,
      "",
      { okText: "Sil", cancelText: "Vazgeç" }
    );
    if (yazilan === null) return false;
    if (String(yazilan).trim() !== g.name) {
      toast("Yazılan ad bahçe adıyla eşleşmedi. Silme iptal edildi.", "warn");
      return false;
    }
  }

  try {
    await store.deleteGarden(bahceId);
    toast(`${g.name} silindi.`, "ok");
    return true;
  } catch (err) {
    toast(err?.message || "Bahçe silinemedi.", "err");
    return false;
  }
}

/**
 * Bir bahçeye ait faaliyet kaydı sayısı.
 * Okunamazsa (çevrimdışı, yetki) null döner; çağıran silmeyi reddeder.
 * @param {string} bahceId
 * @returns {Promise<number|null>}
 */
function faaliyetSayisi(bahceId) {
  return new Promise((coz) => {
    let bitti = false;
    let cikis = null;
    const bitir = (deger) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(sayac);
      queueMicrotask(() => { try { cikis?.(); } catch { /* önemsiz */ } });
      coz(deger);
    };
    const sayac = setTimeout(() => bitir(null), 8000);
    cikis = store.subscribeActivities((liste, bilgi) => {
      if (!Array.isArray(liste) || bilgi?.error) { bitir(null); return; }
      const sayi = liste.filter((a) => a && a.garden === bahceId).length;
      // Önbellekten gelen "0" kesin değildir (çevrimdışı, boş önbellek):
      // sunucu cevabını bekleriz; gelmezse zaman aşımı null döndürür.
      if (sayi === 0 && bilgi?.fromCache) return;
      bitir(sayi);
    });
    if (bitti) { try { cikis?.(); } catch { /* önemsiz */ } }
  });
}

/**
 * Görünüm sözleşmesi: render(container, params) -> cleanup
 * (Bu ekranın parametresi yoktur; imza tüm görünümlerde aynıdır.)
 * @param {Element} container
 * @param {object} [params]
 * @returns {Function} temizlik
 */
export default function render(container, params) {
  const sahip = store.isOwner();

  container.innerHTML = `
    <div class="sayfa-basi">
      <h1>Bahçeler</h1>
      <p id="bahceUstBilgi"></p>
    </div>
    <div id="bahceListesi">
      <div class="skeleton skeleton-card mb-3"></div>
      <div class="skeleton skeleton-card"></div>
    </div>
    <div id="bahceDuzenleyici"></div>`;

  const liste = container.querySelector("#bahceListesi");
  const duzenleyici = container.querySelector("#bahceDuzenleyici");
  const ustBilgi = container.querySelector("#bahceUstBilgi");
  let agaclar = new Map();
  let duzenleniyor = false;

  function ciz() {
    if (duzenleniyor) return;
    ustBilgi.textContent = GARDEN_IDS.length
      ? `Toplam ${totalTrees()} ağaç, ${GARDEN_IDS.length} bahçe. Haritayı açmak için bahçe seçin.`
      : "Henüz bahçe yok. İlk bahçenizi oluşturarak başlayın.";

    const bosDurum = GARDEN_IDS.length === 0
      ? `<div class="panel">
           <div class="empty-state">
             <span class="empty-icon" aria-hidden="true">🌱</span>
             <h2>Henüz bahçe yok</h2>
             <p>Bahçenizi uydu haritasından bulun, sınırını çizin; ağaçlar otomatik yerleşsin.</p>
             ${sahip
               ? `<button type="button" class="btn btn-primary btn-lg" data-ekle="ilk">İlk bahçemi oluştur</button>`
               : ""}
           </div>
         </div>`
      : "";

    const ekle = sahip && GARDEN_IDS.length < BAHCE_SINIRI
      ? `<button type="button" class="btn btn-block btn-lg mb-4" id="bahceEkle">➕ Yeni bahçe ekle</button>`
      : "";

    liste.innerHTML = bosDurum + GARDEN_IDS
      .map((id) => bahcePanelHtml(id, bahceSayimi(id, agaclar)))
      .join("") + ekle;
  }

  /** Yeni bahçe ekleme: uydu haritası mı, haritasız mı? */
  async function yeniBahceSecimiAc() {
    const secim = await secimDialog("Yeni bahçe nasıl eklensin?", [
      {
        deger: "uydu",
        etiket: "🛰️ Uydu haritasından ekle",
        aciklama: "Haritada sınırı çizin; ağaçlar otomatik yerleşsin."
      },
      {
        deger: "haritasiz",
        etiket: "🔲 Haritasız ekle",
        aciklama: "Sıra ve sütun sayılarını elle girin. Uydu sınırını sonradan ekleyebilirsiniz."
      }
    ]);
    if (secim === "uydu") location.hash = "#/bahce/yeni";
    else if (secim === "haritasiz") duzenleyiciyiAc(null);
  }

  function duzenleyiciyiAc(id) {
    duzenleniyor = true;
    liste.classList.add("hidden");
    duzenleyiciAc(duzenleyici, id, () => {
      duzenleniyor = false;
      duzenleyici.innerHTML = "";
      liste.classList.remove("hidden");
      ciz();
      window.scrollTo(0, 0);
    });
    window.scrollTo(0, 0);
  }

  liste.addEventListener("click", async (e) => {
    const sil = e.target.closest("[data-sil]");
    if (sil) {
      const silindi = await bahceSil(sil.dataset.sil);
      if (silindi) ciz();
      return;
    }
    const d = e.target.closest("[data-duzenle]");
    if (d) { duzenleyiciyiAc(d.dataset.duzenle); return; }
    if (e.target.closest("#bahceEkle") || e.target.closest("[data-ekle]")) {
      yeniBahceSecimiAc();
    }
  });

  const cizGecikmeli = debounce(ciz, 80);

  const cikis = store.subscribeTrees((yeni) => {
    agaclar = yeni;
    cizGecikmeli();
  });

  return function temizle() {
    cizGecikmeli.cancel?.();
    cikis?.();
  };
}

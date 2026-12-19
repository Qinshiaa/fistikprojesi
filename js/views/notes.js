/**
 * views/notes.js — NOTLAR
 * ------------------------------------------------------------------
 * Ağaç notlarını kart ızgarasında gösterir; arama, bahçe filtresi ve
 * sabitleme vardır. Hızlı not formu seçilen ağacın not alanını günceller.
 */

import * as store from "../store.js";
import { esc, attr, fmtDateTime, toast, confirmDialog } from "../util.js";
import {
  GARDENS, GARDEN_IDS, allCodesGlobal, parseCode, ordinalInRow,
  statusOf, statusMeta, NOTE_MAX
} from "../layout.js";

const SABIT_ANAHTAR = "fistik.notlar.sabit";

function sabitleriOku() {
  try {
    const v = JSON.parse(localStorage.getItem(SABIT_ANAHTAR) || "[]");
    return new Set(Array.isArray(v) ? v : []);
  } catch { return new Set(); }
}

function sabitleriYaz(set) {
  try { localStorage.setItem(SABIT_ANAHTAR, JSON.stringify(Array.from(set))); } catch { /* önemsiz */ }
}

export default function render(container) {
  container.innerHTML = `
    <div class="sayfa-basi sayfa-basi-eylemli">
      <div>
        <h1>Notlar</h1>
        <p>Ağaçlara eklenen notları arayın, sabitleyin ve hızlıca yeni not ekleyin.</p>
      </div>
      <button type="button" class="btn btn-primary" id="ntYeniBtn">+ Hızlı Not Ekle</button>
    </div>

    <section class="panel nt-form" id="ntForm" hidden aria-label="Hızlı not ekle">
      <div class="panel-head">
        <h2>Hızlı Not Ekle</h2>
        <button type="button" class="btn btn-sm" id="ntFormKapat">Kapat</button>
      </div>
      <form id="ntFormu" class="nt-form-izgara" novalidate>
        <label class="field">
          <span>Ağaç</span>
          <select id="ntAgac" required></select>
        </label>
        <label class="field nt-not-alan">
          <span>Not</span>
          <textarea id="ntMetin" rows="2" maxlength="${NOTE_MAX}" placeholder="Ağaçla ilgili kısa bir not…"></textarea>
        </label>
        <button type="submit" class="btn btn-primary">Notu Kaydet</button>
      </form>
      <p class="dim nt-sayac" id="ntSayac">0 / ${NOTE_MAX}</p>
    </section>

    <section class="panel nt-filtreler" aria-label="Not filtreleri">
      <div class="nt-filtre-izgara">
        <label class="field">
          <span>Ara</span>
          <input type="search" id="ntArama" placeholder="Kod veya not metni…" autocomplete="off">
        </label>
        <label class="field">
          <span>Bahçe</span>
          <select id="ntBahce">
            <option value="">Tüm bahçeler</option>
            ${GARDEN_IDS.map((id) => `<option value="${attr(id)}">${esc(GARDENS[id].name)}</option>`).join("")}
          </select>
        </label>
      </div>
      <p class="dim" id="ntSonuc" role="status" aria-live="polite">Yükleniyor…</p>
    </section>

    <div id="ntListe" class="nt-izgara"></div>
  `;

  const el = {
    formKutu: container.querySelector("#ntForm"),
    form: container.querySelector("#ntFormu"),
    agac: container.querySelector("#ntAgac"),
    metin: container.querySelector("#ntMetin"),
    sayac: container.querySelector("#ntSayac"),
    arama: container.querySelector("#ntArama"),
    bahce: container.querySelector("#ntBahce"),
    sonuc: container.querySelector("#ntSonuc"),
    liste: container.querySelector("#ntListe")
  };

  let agaclar = new Map();
  let sabitler = sabitleriOku();

  function agacDoldur() {
    const eski = el.agac.value;
    el.agac.innerHTML = allCodesGlobal().map((code) => {
      const p = parseCode(code);
      const g = p ? GARDENS[p.gardenId] : null;
      return `<option value="${attr(code)}">${esc(code)}${g ? ` — ${esc(g.name)}` : ""}</option>`;
    }).join("");
    if (eski && Array.from(el.agac.options).some((o) => o.value === eski)) el.agac.value = eski;
  }

  function ciz() {
    const q = el.arama.value.trim().toLocaleLowerCase("tr-TR");
    const fBahce = el.bahce.value;
    const liste = [];
    for (const code of allCodesGlobal()) {
      const t = agaclar.get(code);
      const not = String(t?.notes || "").trim();
      if (!not) continue;
      const p = parseCode(code);
      if (!p) continue;
      if (fBahce && p.gardenId !== fBahce) continue;
      if (q && !`${code} ${not}`.toLocaleLowerCase("tr-TR").includes(q)) continue;
      const g = GARDENS[p.gardenId];
      liste.push({
        code, not, gardenId: p.gardenId, gardenName: g ? g.name : p.gardenId,
        row: p.row, siraIci: ordinalInRow(p.gardenId, p.row, p.col),
        status: statusOf(t), updated: t?.updatedAt || t?.addedAt || "",
        sabit: sabitler.has(code)
      });
    }
    liste.sort((a, b) => {
      if (a.sabit !== b.sabit) return a.sabit ? -1 : 1;
      return String(b.updated || "").localeCompare(String(a.updated || "")) || a.code.localeCompare(b.code, "tr");
    });

    el.sonuc.textContent = liste.length ? `${liste.length} not bulundu.` : "Henüz not yok veya filtreyle eşleşen not bulunamadı.";
    if (!liste.length) {
      el.liste.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">📝</span>
          <h3>Not yok</h3>
          <p>“Hızlı Not Ekle” ile ilk notunuzu yazabilirsiniz.</p>
        </div>`;
      return;
    }

    el.liste.innerHTML = liste.map((n) => {
      const m = statusMeta(n.status);
      return `
        <article class="nt-kart${n.sabit ? " sabit" : ""}" data-code="${attr(n.code)}">
          <header class="nt-kart-bas">
            <div>
              <a class="nt-kod" href="#/agac/${attr(encodeURIComponent(n.code))}">${esc(n.code)}</a>
              <p class="dim">${esc(n.gardenName)} · ${n.row}. sıra, ${n.siraIci}. ağaç</p>
            </div>
            <button type="button" class="nt-sabitle${n.sabit ? " aktif" : ""}" data-sabitle="${attr(n.code)}"
                    aria-pressed="${n.sabit}" aria-label="${attr(n.sabit ? "Sabitlemeyi kaldır" : "Notu sabitle")}"
                    title="${n.sabit ? "Sabitlemeyi kaldır" : "Sabitle"}">📌</button>
          </header>
          <p class="nt-metin">${esc(n.not)}</p>
          <footer class="nt-kart-alt">
            <span class="rozet-durum" data-st="${attr(m.cssKey || "none")}"><span aria-hidden="true">${esc(m.icon || "•")}</span> ${esc(n.status)}</span>
            <span class="dim">${n.updated ? esc(fmtDateTime(n.updated)) : ""}</span>
          </footer>
        </article>`;
    }).join("");
  }

  el.liste.addEventListener("click", async (e) => {
    const btn = e.target instanceof Element ? e.target.closest("[data-sabitle]") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const code = btn.dataset.sabitle;
    if (sabitler.has(code)) sabitler.delete(code); else sabitler.add(code);
    sabitleriYaz(sabitler);
    ciz();
  });

  el.arama.addEventListener("input", ciz);
  el.bahce.addEventListener("change", ciz);

  container.querySelector("#ntYeniBtn").addEventListener("click", () => {
    el.formKutu.hidden = false;
    agacDoldur();
    el.metin.focus();
  });
  container.querySelector("#ntFormKapat").addEventListener("click", () => { el.formKutu.hidden = true; });

  el.metin.addEventListener("input", () => {
    el.sayac.textContent = `${el.metin.value.length} / ${NOTE_MAX}`;
  });

  el.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = el.agac.value;
    const metin = el.metin.value.trim();
    if (!code) { toast("Önce bir ağaç seçin.", "warn"); return; }
    if (!metin) { toast("Not metni boş olamaz.", "warn"); el.metin.focus(); return; }
    const eski = String(agaclar.get(code)?.notes || "").trim();
    if (eski) {
      const evet = await confirmDialog(
        `${code} ağacının mevcut notu bu yeni notla değiştirilecek. Onaylıyor musunuz?`,
        { okText: "Değiştir", cancelText: "Vazgeç" }
      );
      if (!evet) return;
    }
    try {
      await store.setTreeField(code, "notes", metin.slice(0, NOTE_MAX));
      toast(`${code} notu kaydedildi.`, "ok");
      el.metin.value = "";
      el.sayac.textContent = `0 / ${NOTE_MAX}`;
      el.formKutu.hidden = true;
    } catch (err) {
      console.error("[notes] Not kaydedilemedi:", err);
      toast(err?.message || "Not kaydedilemedi.", "err");
    }
  });

  el.agac.addEventListener("focus", agacDoldur);
  agacDoldur();
  ciz();

  const abonelik = store.subscribeTrees((harita) => {
    agaclar = harita instanceof Map ? harita : new Map();
    agacDoldur();
    ciz();
  });

  return function cleanup() {
    try { abonelik?.(); } catch { /* önemsiz */ }
  };
}

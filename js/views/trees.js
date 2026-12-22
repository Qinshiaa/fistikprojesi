/**
 * views/trees.js — AĞAÇLAR
 * ------------------------------------------------------------------
 * Bütün ağaçların aranabilir, filtrelenebilir ve sıralanabilir tablosu.
 * Satıra tıklamak ağaç kartını açar; seçilen ağaçlarda toplu durum/aşı
 * değiştirilebilir, liste CSV olarak dışa aktarılabilir.
 */

import * as store from "../store.js";
import { esc, attr, fmtDateTime, confirmDialog, toast, sayfayaBol, sayfalamaHtml } from "../util.js";
import {
  GARDENS, GARDEN_IDS, allCodesGlobal, parseCode, ordinalInRow,
  STATUSES_WITH_NONE, GRAFTS, statusOf, statusMeta
} from "../layout.js";
import { hastalikAdi, hastalikBul } from "../diseases.js";

const SAYFA_BOYU = 25;

export default function render(container, params) {
  container.innerHTML = `
    <div class="sayfa-basi sayfa-basi-eylemli">
      <div>
        <h1>Ağaçlar</h1>
        <p>Tüm bahçelerdeki ağaçları arayın, filtreleyin ve toplu güncelleyin.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" id="agCsv">⬇ CSV / Excel indir</button>
        <button type="button" class="btn btn-primary" id="agHarita">Haritaya git</button>
      </div>
    </div>

    <section class="panel ag-filtreler" aria-label="Arama ve filtreler">
      <div class="ag-filtre-izgara">
        <label class="field">
          <span>Ara</span>
          <input type="search" id="agArama" placeholder="Kod, anaç, çeşit veya not…" autocomplete="off">
        </label>
        <label class="field">
          <span>Bahçe</span>
          <select id="agBahce">
            <option value="">Tüm bahçeler</option>
            ${GARDEN_IDS.map((id) => `<option value="${attr(id)}">${esc(GARDENS[id].name)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span>Durum</span>
          <select id="agDurum">
            <option value="">Tüm durumlar</option>
            ${STATUSES_WITH_NONE.map((s) => `<option value="${attr(s)}">${esc(s)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span>Aşı Durumu</span>
          <select id="agAsi">
            <option value="">Tümü</option>
            ${GRAFTS.map((s) => `<option value="${attr(s)}">${esc(s)}</option>`).join("")}
          </select>
        </label>
      </div>
      <div class="ag-hizli-filtre">
        <button type="button" class="ag-filtre-cip" id="agHastalikli" aria-pressed="false">
          <span aria-hidden="true">🐛</span> Hastalıklı ağaçlar
          <span class="ag-filtre-sayi" id="agHastalikliSayi">0</span>
        </button>
      </div>
      <p class="dim ag-sonuc" id="agSonuc" role="status" aria-live="polite">Yükleniyor…</p>
    </section>

    <section class="panel ag-toplu" id="agToplu" hidden aria-label="Toplu işlem">
      <span><strong id="agSecimSayi">0</strong> ağaç seçili</span>
      <label class="field field-inline">
        <span>Alan</span>
        <select id="agTopluAlan">
          <option value="status">Durum</option>
          <option value="grafted">Aşı Durumu</option>
        </select>
      </label>
      <label class="field field-inline">
        <span>Yeni değer</span>
        <select id="agTopluDeger"></select>
      </label>
      <button type="button" class="btn btn-primary btn-sm" id="agTopluUygula">Seçilenlere uygula</button>
      <button type="button" class="btn btn-sm" id="agSecimTemizle">Seçimi temizle</button>
    </section>

    <section class="panel ag-tablo-panel" aria-label="Ağaç listesi">
      <div class="ag-tablo-sar">
        <table class="ag-tablo">
          <thead>
            <tr>
              <th class="ag-onay"><input type="checkbox" id="agHepsi" aria-label="Bu sayfadaki tüm ağaçları seç"></th>
              <th><button type="button" class="ag-sirala" data-sort="code">Kod <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="garden">Bahçe <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="row">Sıra <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="col">Ağaç No <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="status">Durum <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="grafted">Aşı <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="product">Ürün <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="disease">Hastalık <span aria-hidden="true"></span></button></th>
              <th><button type="button" class="ag-sirala" data-sort="updated">Son Güncelleme <span aria-hidden="true"></span></button></th>
            </tr>
          </thead>
          <tbody id="agGovde"></tbody>
        </table>
      </div>
      <div class="ag-alt" id="agAlt"></div>
    </section>
  `;

  const el = {
    arama: container.querySelector("#agArama"),
    bahce: container.querySelector("#agBahce"),
    durum: container.querySelector("#agDurum"),
    asi: container.querySelector("#agAsi"),
    sonuc: container.querySelector("#agSonuc"),
    govde: container.querySelector("#agGovde"),
    alt: container.querySelector("#agAlt"),
    hepsi: container.querySelector("#agHepsi"),
    toplu: container.querySelector("#agToplu"),
    secimSayi: container.querySelector("#agSecimSayi"),
    topluAlan: container.querySelector("#agTopluAlan"),
    topluDeger: container.querySelector("#agTopluDeger"),
    hastalikli: container.querySelector("#agHastalikli"),
    hastalikliSayi: container.querySelector("#agHastalikliSayi")
  };

  /** Yalnız hastalıklı (veya hastalığı işaretli) ağaçları göster */
  let sadeceHastalikli = false;

  if (GARDEN_IDS.length === 1) el.bahce.value = GARDEN_IDS[0];
  if (params?.query?.get("bahce") && GARDENS[params.query.get("bahce")]) {
    el.bahce.value = params.query.get("bahce");
  }
  // Bağlantıdan gelen ön filtre: #/agaclar?durum=Hastalıklı
  const qDurum = params?.query?.get("durum");
  if (qDurum && STATUSES_WITH_NONE.includes(qDurum)) el.durum.value = qDurum;

  let agaclar = new Map();
  let sayfa = 1;
  const secili = new Set();
  const siralama = { alan: "code", yon: "asc" };

  function rozet(st) {
    const m = statusMeta(st);
    return `<span class="rozet-durum" data-st="${attr(m.cssKey || "none")}"><span aria-hidden="true">${esc(m.icon || "•")}</span> ${esc(st)}</span>`;
  }

  /** Bir ağaç "hastalıklı" sayılır mı? (durum ya da seçili hastalık) */
  function hastalikliMi(t) {
    return statusOf(t) === "Hastalıklı" || !!(t && t.disease);
  }

  /** Hastalıklı ağaç sayısı (tüm bahçeler) */
  function hastalikliSayisi() {
    let n = 0;
    for (const code of allCodesGlobal()) {
      if (hastalikliMi(agaclar.get(code) || null)) n++;
    }
    return n;
  }

  function satirlar() {
    const q = el.arama.value.trim().toLocaleLowerCase("tr-TR");
    const fBahce = el.bahce.value;
    const fDurum = el.durum.value;
    const fAsi = el.asi.value;
    const liste = [];

    for (const code of allCodesGlobal()) {
      const p = parseCode(code);
      if (!p) continue;
      const g = GARDENS[p.gardenId];
      if (!g) continue;
      const t = agaclar.get(code) || null;
      const st = statusOf(t);
      if (fBahce && p.gardenId !== fBahce) continue;
      if (fDurum && st !== fDurum) continue;
      if (fAsi && (t?.grafted || "") !== fAsi) continue;
      if (sadeceHastalikli && !hastalikliMi(t)) continue;
      const disease = t?.disease ? hastalikAdi(t.disease) : "";
      if (q) {
        const metin = [code, g.name, t?.rootstock, t?.variety, t?.notes, t?.gps, disease]
          .filter(Boolean).join(" ").toLocaleLowerCase("tr-TR");
        if (!metin.includes(q)) continue;
      }
      liste.push({
        code, gardenId: p.gardenId, gardenName: g.name, row: p.row, col: p.col,
        siraIci: ordinalInRow(p.gardenId, p.row, p.col),
        tree: t, status: st, grafted: t?.grafted || "", product: t?.product || "",
        disease, diseaseId: t?.disease || "",
        hastalikli: hastalikliMi(t),
        updated: t?.updatedAt || t?.addedAt || ""
      });
    }

    const yon = siralama.yon === "asc" ? 1 : -1;
    liste.sort((a, b) => {
      let x, y;
      switch (siralama.alan) {
        case "garden": x = a.gardenName; y = b.gardenName; break;
        case "row": x = a.row; y = b.row; break;
        case "col": x = a.col; y = b.col; break;
        case "status": x = a.status; y = b.status; break;
        case "grafted": x = a.grafted; y = b.grafted; break;
        case "product": x = a.product; y = b.product; break;
        case "disease": x = a.disease || ""; y = b.disease || ""; break;
        case "updated": x = a.updated || ""; y = b.updated || ""; break;
        default: x = a.code; y = b.code;
      }
      if (typeof x === "number") return (x - y) * yon;
      return String(x).localeCompare(String(y), "tr") * yon;
    });
    return liste;
  }

  function topluDegerDoldur() {
    const alan = el.topluAlan.value;
    const liste = alan === "grafted" ? GRAFTS : STATUSES_WITH_NONE.filter((s) => s !== "Kayıtsız");
    el.topluDeger.innerHTML = liste.map((x) => `<option value="${attr(x)}">${esc(x)}</option>`).join("");
  }

  /** Hastalık sütunu: hastalık adı + "Hastalık giderildi" düğmesi */
  function hastalikHucreHtml(x) {
    if (!x.hastalikli) return `<span class="dim">—</span>`;
    const h = x.diseaseId ? hastalikBul(x.diseaseId) : null;
    const ad = h
      ? `<span class="ag-hastalik-ad"><span aria-hidden="true">${esc(h.ikon || "🐛")}</span> ${esc(h.ad)}</span>`
      : `<span class="ag-hastalik-ad ag-hastalik-belirsiz">Hastalık seçilmedi</span>`;
    return `
      <div class="ag-hastalik-kutu">
        ${ad}
        <button type="button" class="btn btn-sm btn-iyilesti" data-iyilesti="${attr(x.code)}"
                title="Hastalığı kaldır ve ağacı sağlıklı yap">✓ Hastalık giderildi</button>
      </div>`;
  }

  function secimGuncelle(sayfaKodlari) {
    el.toplu.hidden = secili.size === 0;
    el.secimSayi.textContent = String(secili.size);
    const hepsi = sayfaKodlari.length > 0 && sayfaKodlari.every((c) => secili.has(c));
    el.hepsi.checked = hepsi;
    el.hepsi.indeterminate = !hepsi && sayfaKodlari.some((c) => secili.has(c));
  }

  let sonSayfaKodlari = [];

  function ciz() {
    const liste = satirlar();
    for (const code of Array.from(secili)) {
      if (!liste.some((x) => x.code === code)) secili.delete(code);
    }
    const sb = sayfayaBol(liste, sayfa, SAYFA_BOYU);
    sayfa = sb.sayfa;
    const parca = sb.parca;
    sonSayfaKodlari = parca.map((x) => x.code);

    el.sonuc.textContent = liste.length
      ? `${liste.length} ağaç bulundu${secili.size ? ` · ${secili.size} ağaç seçili` : ""}.`
      : "Bu filtrelerle eşleşen ağaç yok.";

    const hastalikliToplam = hastalikliSayisi();
    if (el.hastalikliSayi) el.hastalikliSayi.textContent = String(hastalikliToplam);
    if (el.hastalikli) {
      el.hastalikli.classList.toggle("secili", sadeceHastalikli);
      el.hastalikli.setAttribute("aria-pressed", sadeceHastalikli ? "true" : "false");
      el.hastalikli.classList.toggle("bos", hastalikliToplam === 0);
      el.hastalikli.title = sadeceHastalikli
        ? "Hastalıklı ağaç filtresini kapat"
        : "Yalnız hastalıklı ağaçları göster";
    }

    el.govde.innerHTML = parca.length ? parca.map((x) => `
      <tr data-code="${attr(x.code)}" tabindex="0" class="ag-satir${secili.has(x.code) ? " secili" : ""}">
        <td class="ag-onay"><input type="checkbox" data-sec="${attr(x.code)}" aria-label="${attr(x.code + " ağacını seç")}" ${secili.has(x.code) ? "checked" : ""}></td>
        <td><strong class="ag-kod">${esc(x.code)}</strong>${x.tree?.favorite ? " <span title=\"Favori\">★</span>" : ""}</td>
        <td>${esc(x.gardenName)}</td>
        <td>${x.row}</td>
        <td>${x.siraIci}${x.siraIci !== x.col ? ` <span class="dim">(sütun ${x.col})</span>` : ""}</td>
        <td>${rozet(x.status)}</td>
        <td>${x.grafted ? esc(x.grafted) : "<span class=\"dim\">—</span>"}</td>
        <td>${x.product ? esc(x.product) : "<span class=\"dim\">—</span>"}</td>
        <td class="ag-hastalik-hucre">${hastalikHucreHtml(x)}</td>
        <td>${x.updated ? esc(fmtDateTime(x.updated)) : "<span class=\"dim\">—</span>"}</td>
      </tr>`).join("") : `
      <tr><td colspan="10">
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">🌳</span>
          <h3>Ağaç bulunamadı</h3>
          <p>Filtreleri değiştirin veya yeni bahçe ekleyin.</p>
        </div>
      </td></tr>`;

    el.alt.innerHTML = sb.toplamSayfa > 1
      ? `<p class="dim">${sb.bas}–${sb.bit} / ${liste.length} ağaç</p>${sayfalamaHtml(sb.sayfa, sb.toplamSayfa)}`
      : `<p class="dim">${liste.length ? `${liste.length} kayıt` : ""}</p>`;

    container.querySelectorAll(".ag-sirala").forEach((b) => {
      const aktif = b.dataset.sort === siralama.alan;
      const ok = b.querySelector("span");
      if (ok) ok.textContent = aktif ? (siralama.yon === "asc" ? "▲" : "▼") : "";
      b.setAttribute("aria-sort", aktif ? (siralama.yon === "asc" ? "ascending" : "descending") : "none");
    });
    secimGuncelle(sonSayfaKodlari);
  }

  function satirAc(code) {
    try { history.replaceState({ tablodan: true }, "", location.pathname + location.search + location.hash); } catch { /* önemsiz */ }
    location.hash = "#/agac/" + encodeURIComponent(code);
  }

  /** Hastalığı kaldırır ve ağacı sağlıklı yapar */
  async function hastalikGiderildi(code) {
    const t = agaclar.get(code) || null;
    const hAd = t?.disease ? hastalikAdi(t.disease) : "";
    const evet = await confirmDialog(
      `${code} ağacında ${hAd ? `"${hAd}" kaydı silinsin ve ağaç` : "hastalık kaydı kaldırılsın ve ağaç"} ` +
      `"Sağlıklı" olarak işaretlensin mi?`, 
      { okText: "Evet, giderildi", cancelText: "Vazgeç" }
    );
    if (!evet) return;
    try {
      if (t?.disease) await store.setTreeField(code, "disease", null);
      if (statusOf(t) !== "Sağlıklı") await store.setTreeField(code, "status", "Sağlıklı");
      toast(`${code} sağlıklı olarak işaretlendi.`, "ok");
      ciz();
    } catch (err) {
      console.error("[trees] Hastalık giderilemedi:", err);
      toast(err?.message || "Hastalık kaydı güncellenemedi.", "err");
    }
  }

  el.hastalikli?.addEventListener("click", () => {
    sadeceHastalikli = !sadeceHastalikli;
    sayfa = 1;
    ciz();
  });

  el.govde.addEventListener("click", (e) => {
    const hedef = e.target instanceof Element ? e.target : null;
    if (!hedef) return;
    const iyilesti = hedef.closest("[data-iyilesti]");
    if (iyilesti) {
      e.stopPropagation();
      hastalikGiderildi(iyilesti.dataset.iyilesti);
      return;
    }
    const cb = hedef.closest("input[data-sec]");
    if (cb) {
      e.stopPropagation();
      if (cb.checked) secili.add(cb.dataset.sec); else secili.delete(cb.dataset.sec);
      cb.closest("tr")?.classList.toggle("secili", cb.checked);
      secimGuncelle(sonSayfaKodlari);
      el.toplu.hidden = secili.size === 0;
      el.secimSayi.textContent = String(secili.size);
      return;
    }
    const tr = hedef.closest("tr[data-code]");
    if (tr) satirAc(tr.dataset.code);
  });

  el.govde.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target instanceof Element && e.target.matches("input")) return;
    const tr = e.target instanceof Element ? e.target.closest("tr[data-code]") : null;
    if (!tr) return;
    e.preventDefault();
    satirAc(tr.dataset.code);
  });

  el.hepsi.addEventListener("change", () => {
    for (const code of sonSayfaKodlari) {
      if (el.hepsi.checked) secili.add(code); else secili.delete(code);
    }
    ciz();
  });

  el.topluAlan.addEventListener("change", topluDegerDoldur);
  el.topluDeger.addEventListener("change", () => { /* seçim */ });

  container.querySelector("#agTopluUygula").addEventListener("click", async () => {
    const alan = el.topluAlan.value;
    const deger = el.topluDeger.value;
    const kodlar = Array.from(secili);
    if (!kodlar.length || !deger) return;
    const etiket = alan === "status" ? "Durum" : "Aşı Durumu";
    const evet = await confirmDialog(
      `${kodlar.length} ağacın ${etiket} bilgisi "${deger}" olarak değiştirilecek. Onaylıyor musunuz?`,
      { okText: "Evet, uygula", cancelText: "Vazgeç" }
    );
    if (!evet) return;
    try {
      const sonuc = await store.bulkSetField(kodlar, alan, deger);
      const degisen = Number.isFinite(sonuc?.changed) ? sonuc.changed : kodlar.length;
      toast(degisen ? `${degisen} ağaç güncellendi.` : "Değişiklik yapılmadı.", degisen ? "ok" : "info");
      secili.clear();
      ciz();
    } catch (err) {
      console.error("[trees] Toplu güncelleme başarısız:", err);
      toast(err?.message || "Toplu güncelleme yapılamadı.", "err");
    }
  });

  container.querySelector("#agSecimTemizle").addEventListener("click", () => {
    secili.clear();
    ciz();
  });

  for (const girdi of [el.arama, el.bahce, el.durum, el.asi]) {
    girdi.addEventListener(girdi === el.arama ? "input" : "change", () => { sayfa = 1; ciz(); });
  }

  container.querySelectorAll(".ag-sirala").forEach((b) => {
    b.addEventListener("click", () => {
      if (siralama.alan === b.dataset.sort) siralama.yon = siralama.yon === "asc" ? "desc" : "asc";
      else { siralama.alan = b.dataset.sort; siralama.yon = "asc"; }
      ciz();
    });
  });

  el.alt.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest("[data-sayfa]") : null;
    if (!b || b.disabled) return;
    sayfa = Number(b.dataset.sayfa) || 1;
    ciz();
    container.querySelector(".ag-tablo-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  container.querySelector("#agCsv").addEventListener("click", () => {
    const liste = satirlar();
    const basliklar = ["Kod", "Bahçe", "Sıra", "Ağaç No", "Durum", "Aşı Durumu", "Ürün Durumu", "Hastalık", "Anaç", "Aşı Çeşidi", "Dikim Yılı", "Hasat (kg)", "Not", "Son Güncelleme"];
    const hucre = (v) => `"${String(v ?? "").replaceAll('"', '""').replaceAll("\n", " ")}"`;
    const satirlarCsv = liste.map((x) => [
      x.code, x.gardenName, x.row, x.siraIci, x.status, x.tree?.grafted || "", x.tree?.product || "",
      x.disease || "",
      x.tree?.rootstock || "", x.tree?.variety || "", x.tree?.plantYear || "", x.tree?.harvestKg || "",
      x.tree?.notes || "", x.updated ? fmtDateTime(x.updated) : ""
    ].map(hucre).join(";"));
    const csv = "\uFEFF" + [basliklar.map(hucre).join(";"), ...satirlarCsv].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "agaclar.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`${liste.length} ağaç CSV olarak indirildi.`, "ok");
  });

  container.querySelector("#agHarita").addEventListener("click", () => {
    const id = el.bahce.value || GARDEN_IDS[0];
    location.hash = id ? `#/harita?bahce=${encodeURIComponent(id)}` : "#/bahceler";
  });

  topluDegerDoldur();
  ciz();

  const abonelik = store.subscribeTrees((harita) => {
    agaclar = harita instanceof Map ? harita : new Map();
    ciz();
  });

  return function cleanup() {
    try { abonelik?.(); } catch { /* önemsiz */ }
  };
}

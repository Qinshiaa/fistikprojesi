/**
 * views/diagnosis.js — HASTALIK TEŞHİSİ
 * ------------------------------------------------------------------
 * #/teshis rotası. Antep fıstığında görülen hastalık, zararlı ve besin
 * eksikliklerini belirtiye göre daraltır:
 *   1) Ağaçta görülen belirtileri işaretleyin (tek dokunuş).
 *   2) Uyan hastalık / zararlılar eşleşme oranına göre sıralanır;
 *      ne olduğu ve ne yapılabileceği kısa ve anlaşılır yazılır.
 *
 * Veri kaynağı: js/diseases.js (ağaç kartındaki hastalık seçimi de
 * aynı listeyi kullanır). Bu sayfa hiçbir veri yazmaz.
 */

import { esc, attr } from "../util.js";
import {
  BELIRTILER, BELIRTI_GRUPLARI, HASTALIKLAR, teshisEt, grupMeta, hastalikBelirtileri
} from "../diseases.js";

export default function render(container) {
  container.innerHTML = `
    <div class="sayfa-basi sayfa-basi-eylemli ts-bas">
      <div>
        <h1>🩺 Hastalık Teşhisi</h1>
        <p>Ağacınızda gördüğünüz belirtileri seçin; uyabilecek hastalık, zararlı ve besin eksikliğini sıralayalım.</p>
      </div>
      <div class="btn-row">
        <a class="btn" href="#/agaclar?durum=Hastalıklı">🐛 Hastalıklı ağaçlar</a>
      </div>
    </div>

    <div class="ts-duzen">
      <section class="panel ts-secim" aria-label="Belirti seçimi">
        <div class="panel-head ts-bas-satir">
          <div class="ts-adim-bas">
            <span class="ts-adim-no" aria-hidden="true">1</span>
            <div>
              <h2>Belirtileri seçin</h2>
              <p class="dim ts-alt-yazi">Ağaçta gördüğünüz her belirtiye dokunun.</p>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-ghost" id="tsTemizle" hidden>✕ Seçimi temizle</button>
        </div>
        <div id="tsGruplar" class="ts-gruplar"></div>
      </section>

      <section class="panel ts-sonuc" aria-label="Teşhis sonuçları">
        <div class="panel-head ts-bas-satir">
          <div class="ts-adim-bas">
            <span class="ts-adim-no" aria-hidden="true">2</span>
            <div>
              <h2>Olası teşhis</h2>
              <p class="dim ts-alt-yazi" id="tsSonucAlt">Seçtiğiniz belirtilere uyan hastalıklar burada listelenir.</p>
            </div>
          </div>
        </div>
        <div id="tsSonuc" class="ts-sonuc-ic" aria-live="polite"></div>
      </section>
    </div>

    <p class="ts-not dim">
      ℹ️ Bu sayfa bilgilendirme amaçlıdır; kesin teşhis için il/ilçe tarım müdürlüğüne
      veya uzmana danışın. İlaçlama kararını güncel ruhsat ve yerel öneriye göre verin.
    </p>

    <div class="ts-mobil-bar" id="tsMobilBar" hidden>
      <span id="tsMobilMetin"></span>
      <button type="button" class="btn btn-primary btn-sm" id="tsMobilGit">Sonuçları gör ↓</button>
    </div>
  `;

  const el = {
    gruplar: container.querySelector("#tsGruplar"),
    temizle: container.querySelector("#tsTemizle"),
    sonuc: container.querySelector("#tsSonuc"),
    sonucAlt: container.querySelector("#tsSonucAlt"),
    mobilBar: container.querySelector("#tsMobilBar"),
    mobilMetin: container.querySelector("#tsMobilMetin"),
    mobilGit: container.querySelector("#tsMobilGit")
  };

  /** Seçili belirti kimlikleri */
  const secili = new Set();

  /* --- Belirti düğmeleri (bir kez kurulur) --- */
  const dugmeler = new Map();
  for (const grup of BELIRTI_GRUPLARI) {
    const liste = BELIRTILER.filter((b) => b.grup === grup);
    if (!liste.length) continue;

    const blok = document.createElement("div");
    blok.className = "ts-grup";

    const bas = document.createElement("h3");
    bas.className = "ts-grup-ad";
    bas.textContent = grup;
    blok.appendChild(bas);

    const izgara = document.createElement("div");
    izgara.className = "ts-chip-izgara";
    for (const b of liste) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ts-chip";
      btn.dataset.belirti = b.id;
      btn.setAttribute("aria-pressed", "false");

      const onay = document.createElement("span");
      onay.className = "ts-chip-onay";
      onay.setAttribute("aria-hidden", "true");
      onay.textContent = "✓";

      const yazi = document.createElement("span");
      yazi.className = "ts-chip-yazi";
      yazi.textContent = b.ad;

      btn.append(onay, yazi);
      btn.addEventListener("click", () => belirtiDegistir(b.id));
      izgara.appendChild(btn);
      dugmeler.set(b.id, btn);
    }
    blok.appendChild(izgara);
    el.gruplar.appendChild(blok);
  }

  function belirtiDegistir(id) {
    if (secili.has(id)) secili.delete(id);
    else secili.add(id);
    const btn = dugmeler.get(id);
    if (btn) {
      const acik = secili.has(id);
      btn.classList.toggle("secili", acik);
      btn.setAttribute("aria-pressed", acik ? "true" : "false");
    }
    ciz();
  }

  /* --- Sonuç kartı --- */
  function sonucKartiHtml(s, sira) {
    const h = s.hastalik;
    const gm = grupMeta(h.grup);
    const yuzde = Math.round(s.oran * 100);
    const eslesen = s.eslesenBelirtiler.map((id) =>
      `<span class="ts-etiket ts-etiket-uyan"><span aria-hidden="true">✓</span> ${esc(
        hastalikBelirtileri(h).find((x) => x.id === id)?.ad || id
      )}</span>`).join("");
    const diger = s.digerBelirtiler.slice(0, 4).map((id) =>
      `<span class="ts-etiket ts-etiket-diger">${esc(
        hastalikBelirtileri(h).find((x) => x.id === id)?.ad || id
      )}</span>`).join("");
    const bakim = (h.bakim || []).map((b) => `<li>${esc(b)}</li>`).join("");

    return `
      <article class="ts-kart ts-grup-${attr(gm.css)}${sira === 0 ? " ts-ilk" : ""}">
        <header class="ts-kart-ust">
          <span class="ts-kart-ikon" aria-hidden="true">${esc(h.ikon || gm.ikon)}</span>
          <div class="ts-kart-ad">
            <h3>
              ${esc(h.ad)}
              ${sira === 0 ? `<span class="ts-en-olasi">En olası</span>` : ""}
            </h3>
            <p class="ts-etken">${esc(h.etken || "")}</p>
          </div>
          <span class="ts-grup-rozet">${esc(gm.ikon)} ${esc(h.grup)}</span>
        </header>

        <div class="ts-eslesme">
          <div class="ts-eslesme-yazi">
            <strong>${s.eslesen} belirti uyuyor</strong>
            <span class="dim">bu hastalığın belirtilerinin %${yuzde}'i</span>
          </div>
          <div class="ts-bar" role="img" aria-label="${attr(`Uyum yüzde ${yuzde}`)}">
            <span style="width:${yuzde}%"></span>
          </div>
        </div>

        <p class="ts-kisa">${esc(h.kisa || "")}</p>

        <div class="ts-etiket-alan">
          <p class="ts-etiket-bas">Sizin seçtiğiniz uyan belirtiler</p>
          <div class="ts-etiketler">${eslesen}</div>
        </div>
        ${diger ? `
        <details class="ts-diger">
          <summary>Bu hastalıkta görülebilen diğer belirtiler</summary>
          <div class="ts-etiketler">${diger}</div>
        </details>` : ""}

        ${bakim ? `
        <div class="ts-bakim-kutu">
          <p class="ts-etiket-bas">Ne yapılabilir?</p>
          <ul class="ts-bakim">${bakim}</ul>
        </div>` : ""}
      </article>`;
  }

  /** Belirti seçilmeden önce gösterilen bilgi kütüphanesi */
  function kutuphaneHtml() {
    const gruplar = ["Hastalık", "Zararlı", "Besin Eksikliği"];
    return `
      <div class="ts-bos">
        <span class="ts-bos-ikon" aria-hidden="true">🔎</span>
        <h3>Başlamak için soldan belirti seçin</h3>
        <p class="dim">
          Birden fazla belirti seçebilirsiniz. Seçim yaptıkça uyan hastalıklar
          yukarıda sıralanır.
        </p>
      </div>
      <div class="ts-kutuphane">
        <h3 class="ts-kutup-bas">Antep fıstığında sık görülenler</h3>
        ${gruplar.map((grup) => {
          const gm = grupMeta(grup);
          const liste = HASTALIKLAR.filter((h) => h.grup === grup);
          if (!liste.length) return "";
          return `
            <div class="ts-kutup-grup">
              <p class="ts-kutup-grup-ad"><span aria-hidden="true">${gm.ikon}</span> ${esc(grup)}</p>
              ${liste.map((h) => `
                <details class="ts-kutup-kart">
                  <summary>
                    <span class="ts-kutup-ikon" aria-hidden="true">${esc(h.ikon || gm.ikon)}</span>
                    <span class="ts-kutup-ad">${esc(h.ad)}</span>
                    <span class="ts-kutup-belirti-sayi">${(h.belirtiler || []).length} belirti</span>
                  </summary>
                  <div class="ts-kutup-ic">
                    <p class="ts-etken">${esc(h.etken || "")}</p>
                    <p>${esc(h.kisa || "")}</p>
                    ${(h.bakim || []).length ? `
                    <div class="ts-bakim-kutu">
                      <p class="ts-etiket-bas">Ne yapılabilir?</p>
                      <ul class="ts-bakim">${h.bakim.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>
                    </div>` : ""}
                  </div>
                </details>`).join("")}
            </div>`;
        }).join("")}
      </div>`;
  }

  function ciz() {
    const n = secili.size;
    el.temizle.hidden = n === 0;

    if (!n) {
      el.sonucAlt.textContent = "Seçtiğiniz belirtilere uyan hastalıklar burada listelenir.";
      el.sonuc.innerHTML = kutuphaneHtml();
      el.mobilBar.hidden = true;
      return;
    }

    const sonuclar = teshisEt(Array.from(secili));
    el.sonucAlt.textContent = sonuclar.length
      ? `${n} belirtiye göre ${sonuclar.length} olası teşhis bulundu.`
      : `${n} belirti seçildi; bu belirtilere uyan bir kayıt bulunamadı.`;

    if (!sonuclar.length) {
      el.sonuc.innerHTML = `
        <div class="ts-bos">
          <span class="ts-bos-ikon" aria-hidden="true">🤔</span>
          <h3>Bu belirtilere uyan kayıt yok</h3>
          <p class="dim">
            Seçtiğiniz belirtiler listedeki hastalık, zararlı ve besin eksikliklerinin
            hiçbiriyle örtüşmüyor. Farklı belirtiler seçmeyi deneyin; belirti net
            değilse uzmana danışın.
          </p>
        </div>`;
    } else {
      el.sonuc.innerHTML = `
        <p class="ts-uyari">
          <span aria-hidden="true">ℹ️</span>
          Listelenenler <b>olası</b> teşhislerdir; kesin tanı için belirtiyi ve gerekiyorsa
          örnek alıp uzmana danışın.
        </p>
        <div class="ts-sonuc-liste">${sonuclar.map((s, i) => sonucKartiHtml(s, i)).join("")}</div>`;
    }

    el.mobilMetin.textContent = `${n} belirti seçildi · ${sonuclar.length} olası teşhis`;
    el.mobilBar.hidden = false;
  }

  el.temizle.addEventListener("click", () => {
    secili.clear();
    for (const [id, btn] of dugmeler) {
      btn.classList.remove("secili");
      btn.setAttribute("aria-pressed", "false");
      void id;
    }
    ciz();
  });

  el.mobilGit.addEventListener("click", () => {
    container.querySelector(".ts-sonuc")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  ciz();

  return function temizle() {
    container.innerHTML = "";
  };
}

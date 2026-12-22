/**
 * views/fieldMap.js — Uydu haritalı bahçe görünümü
 * ------------------------------------------------------------------
 * `field` alanı olan bahçelerde `#/bahce/:id` rotası bu ekranı açar.
 *
 * Görevler:
 *   - Esri World Imagery uydu karoları üzerinde sınır poligonu ve
 *     ağaç işaretlerini gösterir.
 *   - Sahip ağaçları sürükleyerek taşır (`posX`/`posY`).
 *   - Sahip boş bir yere dokunarak elle ağaç ekler (ilk uygun hücre).
 *   - Sahip elle eklediği ağacı onayla siler.
 *   - Sahip sınır köşelerini sürükler, kenara dokunarak köşe ekler,
 *     köşe siler ve sınırı kaydeder.
 *
 * Sözleşme: export default function render(container, params) -> cleanup
 */

import * as store from "../store.js";
import { esc, attr, toast, confirmDialog } from "../util.js";
import {
  GARDENS, STATUS_META, statusOf, allCodes, isAddableCell,
  makeCode, maxRows, maxCols, parseCode, parseCodeFormat, isRecorded, isManual,
  SIRA_SINIRI, SUTUN_SINIRI
} from "../layout.js";
import {
  fieldToLocal, localToField, fieldPointToLocal, validateField, fieldAreaM2,
  fieldRoadsLocal,
  FIELD_MIN_KOSE, FIELD_MAX_KOSE, FIELD_MAX_MESAFE,
  FIELD_MIN_YOL_KOSE, FIELD_MAX_YOL, FIELD_MAX_YOL_KOSE
} from "../field.js";
import {
  noktaEngellerdeMi, ENGE_PAYI_VARSAYILAN, dizilimUret, dizilimKodlari,
  enUzunKenarAcisi, BOSLUK_MIN, BOSLUK_MAX
} from "../planting.js";
import { hastalikAdi, hastalikBul } from "../diseases.js";

/** Esri World Imagery karo adresi (sihirbazla aynı) */
const KARO_ADRESI =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

/** Zorunlu atıf metni (sihirbazla aynı) */
const KARO_ATIF =
  "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";

/** Esri'nin görüntü verdiği en yakın karo seviyesi (sihirbazla aynı). */
const KARO_GERCEK_ZOOM = 18;

/** Yer arama adresi (sihirbazla aynı) */
const ARAMA_ADRESI = "https://nominatim.openstreetmap.org/search";

/** Türkçe sayı gösterimi (2 ondalık) */
function sayiYaz(n, basamak = 2) {
  if (!Number.isFinite(n)) n = 0;
  try {
    return n.toLocaleString("tr-TR", {
      minimumFractionDigits: basamak,
      maximumFractionDigits: basamak
    });
  } catch {
    return n.toFixed(basamak).replace(".", ",");
  }
}

/** Rotadan/parametreden bahçe kimliğini bulur (büyük harfe çevirir). */
function bahceIdBul(params) {
  const adaylar = [
    typeof params === "string" ? params : null,
    params?.id, params?.gardenId, params?.bahce
  ];
  for (const aday of adaylar) {
    if (typeof aday === "string" && aday.trim()) return aday.trim().toUpperCase();
  }
  const m = String(location.hash || "").match(/#\/bahce\/([^/?#]+)/i);
  if (!m) return "";
  try { return decodeURIComponent(m[1]).trim().toUpperCase(); }
  catch { return m[1].trim().toUpperCase(); }
}

function bahceYokHtml() {
  return `
  <div class="fm">
    <div class="panel">
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">🛰️</span>
        <h2>Bahçe bulunamadı</h2>
        <p>Açmak istediğiniz bahçe tanımlı değil ya da silinmiş.</p>
        <a class="btn btn-primary mt-3" href="#/bahceler">Bahçelere dön</a>
      </div>
    </div>
  </div>`;
}

function haritaYokHtml() {
  return `
  <div class="fm">
    <div class="panel">
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">⚠️</span>
        <h2>Harita yüklenemedi</h2>
        <p>Harita kütüphanesi yüklenemedi. Sayfayı yenileyip tekrar deneyin.</p>
        <a class="btn btn-primary mt-3" href="#/bahceler">Bahçelere dön</a>
      </div>
    </div>
  </div>`;
}

/**
 * Uydu bahçe görünümü.
 * @param {Element} container
 * @param {object} [params]
 * @returns {Function} temizlik
 */
export default function render(container, params = {}) {
  const id = bahceIdBul(params);
  const g = GARDENS[id];

  if (!g) {
    container.innerHTML = bahceYokHtml();
    return () => { container.innerHTML = ""; };
  }
  const L = window.L;
  if (!L) {
    container.innerHTML = haritaYokHtml();
    return () => { container.innerHTML = ""; };
  }

  const sahip = store.isOwner();
  const kurulum = !g.field;     // uydu sınırı henüz eklenmemiş bahçe

  const state = {
    kurulum,
    trees: new Map(),
    secili: null,          // seçili ağaç kodu
    seciliKose: null,      // seçili köşe indeksi (düzenleme modu)
    ekleme: false,
    duzenleme: false,
    taslak: null,          // [{lat, lng}] sınır düzenleme taslağı
    yollar: [],            // [{corners:[{lat,lng}]}] yol alanları (kayıtlı/taslak)
    yolAktif: [],          // [{lat, lng}] çizilmekte olan yol
    mod: "sinir",          // "sinir" | "yol"
    kurulumOnizleme: null, // uyduya geçirmede dizilim önizlemesi
    kurulumYonDokunuldu: false,
    islemde: false,
    yokEdildi: false
  };

  container.innerHTML = `
    <section class="fm" aria-labelledby="fmBaslik">
      <div class="panel fm-ust">
        <div class="row-between">
          <div class="row">
            <a class="btn btn-ghost btn-sm" href="#/bahceler">← Bahçeler</a>
            <h1 class="fm-baslik" id="fmBaslik">🛰️ ${esc(g.name)} — ${kurulum ? "Uydu sınırı ekle" : "Uydu Görünümü"}</h1>
          </div>
          <div class="btn-row fm-ust-btnler">
            <a class="btn btn-sm" id="fmIzgaraLink"
               href="#/bahce/${attr(encodeURIComponent(id))}/izgara">🔲 Izgara görünümü</a>
            ${!kurulum && sahip ? `<a class="btn btn-sm" id="fmOlcuLink" href="#/bahceler">⚙️ Ölçüleri düzenle</a>` : ""}
          </div>
        </div>
        <p class="dim fm-aciklama">
          ${kurulum
            ? "Bu bahçenin henüz uydu haritası sınırı yok. Haritada bahçenizin köşelerine dokunarak sınırı çizin."
            : "Ağaçlara dokunarak bilgilerini görün; sahipseniz önce ağaca dokunun, sonra sürükleyerek taşıyın."}
        </p>
        ${sahip && !kurulum ? `
        <div class="fm-modlar btn-row">
            <button type="button" class="btn btn-sm" id="fmEkleBtn" aria-pressed="false">➕ Ağaç ekle</button>
            <button type="button" class="btn btn-sm" id="fmDuzenleBtn" aria-pressed="false">✏️ Sınırı düzenle</button>
        </div>
        <p class="fm-mod-bilgi" id="fmModBilgi" role="status" hidden></p>
        <div class="fm-duzenle-bar" id="fmDuzenleBar" hidden>
          <div class="btn-row fm-mod-secim" role="group" aria-label="Düzenleme modu">
            <button type="button" class="btn btn-sm fm-mod-btn fm-aktif" id="fmModSinir" aria-pressed="true">🔲 Sınır</button>
            <button type="button" class="btn btn-sm fm-mod-btn" id="fmModYol" aria-pressed="false">🛣️ Yol çiz</button>
          </div>
          <span class="dim" id="fmDuzenleIpucu">Köşeleri sürükleyin; eklemek için sınıra dokunun.</span>
          <div class="btn-row" id="fmDSinirAraclar"></div>
          <div class="btn-row hidden" id="fmDYolAraclar">
            <button type="button" class="btn btn-sm btn-primary" id="fmDYolBitir">✔ Yolu bitir</button>
            <button type="button" class="btn btn-sm" id="fmDYolGeriAl">↶ Son noktayı geri al</button>
            <button type="button" class="btn btn-sm" id="fmDYolSil">🗑️ Son yolu sil</button>
            <button type="button" class="btn btn-sm" id="fmDYolTemizle">🧹 Yolları temizle</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" id="fmIptalBtn">İptal</button>
            <button type="button" class="btn btn-primary btn-sm" id="fmKaydetBtn">💾 Sınırı kaydet</button>
          </div>
        </div>` : ""}
      </div>

      ${kurulum ? `
      <div class="panel fm-kurulum" id="fmKurulum">
        ${sahip ? `
        <form class="gw-arama" id="fmAramaForm" role="search" novalidate>
          <label class="field-label" for="fmArama">Yer ara</label>
          <div class="gw-arama-satir">
            <input type="search" id="fmArama" placeholder="İl, ilçe, köy veya mahalle" autocomplete="off">
            <button type="submit" class="btn btn-primary" id="fmAraBtn">Ara</button>
          </div>
        </form>
        <button type="button" class="btn mt-3" id="fmKonumBtn">📍 Konumumu bul</button>
        <div id="fmSonuclar" class="gw-sonuclar" aria-live="polite"></div>
        <div class="btn-row mt-3 fm-mod-secim" role="group" aria-label="Çizim modu">
          <button type="button" class="btn btn-sm fm-mod-btn fm-aktif" id="fmKModSinir" aria-pressed="true">🔲 Bahçe sınırı</button>
          <button type="button" class="btn btn-sm fm-mod-btn" id="fmKModYol" aria-pressed="false">🛣️ Yol çiz</button>
        </div>
        <div id="fmKSinirAraclar">
          <p class="field-hint">Haritada bahçenizin köşelerine dokunarak sınırı çizin. Köşeleri sürükleyerek düzeltebilirsiniz.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" id="fmGeriAlBtn">↶ Son köşeyi geri al</button>
            <button type="button" class="btn btn-sm" id="fmTemizleBtn">🗑️ Sınırı temizle</button>
          </div>
        </div>
        <div id="fmKYolAraclar" class="hidden">
          <p class="field-hint">Bahçenin içinden geçen yolun kenarlarına sırayla dokunun. En az ${FIELD_MIN_YOL_KOSE} noktadan sonra “Yolu bitir”e basın. Yol alanına ağaç konulmaz.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-sm btn-primary" id="fmKYolBitir">✔ Yolu bitir</button>
            <button type="button" class="btn btn-sm" id="fmKYolGeriAl">↶ Son noktayı geri al</button>
            <button type="button" class="btn btn-sm" id="fmKYolSil">🗑️ Son yolu sil</button>
            <button type="button" class="btn btn-sm" id="fmKYolTemizle">🧹 Yolları temizle</button>
          </div>
        </div>
        <p class="fm-bilgi" id="fmKurulumBilgi" aria-live="polite"></p>
        <div class="fm-kurulum-ayar" id="fmKurulumAyar">
          <div class="fm-ayar-bas">
            <h3 class="fm-kurulum-bas">Dikim ayarları</h3>
            <span class="dim">Ağaçlar bu ölçülere göre otomatik yerleşir</span>
          </div>
          <div class="gw-ayar-grid fm-ayar-grid">
            <div class="field">
              <label for="fmKAgac">Ağaç aralığı (m)</label>
              <input type="number" id="fmKAgac" inputmode="decimal" min="${BOSLUK_MIN}" max="${BOSLUK_MAX}" step="0.5" value="${attr(g.spacing?.tree ?? 6)}">
              <div class="field-error" id="fmKAgacHata"></div>
            </div>
            <div class="field">
              <label for="fmKSira">Sıra aralığı (m)</label>
              <input type="number" id="fmKSira" inputmode="decimal" min="${BOSLUK_MIN}" max="${BOSLUK_MAX}" step="0.5" value="${attr(g.spacing?.row ?? 7)}">
              <div class="field-error" id="fmKSiraHata"></div>
            </div>
            <div class="field">
              <label for="fmKYon">Sıra yönü (derece)</label>
              <div class="gw-yon-satir">
                <input type="number" id="fmKYon" inputmode="decimal" min="0" max="359" step="1" value="0">
                <button type="button" class="btn btn-sm" id="fmKYonAyarla">En uzun kenara göre ayarla</button>
              </div>
              <div class="field-error" id="fmKYonHata"></div>
            </div>
            <div class="field">
              <label for="fmKKenar">Kenar boşluğu (m)</label>
              <input type="number" id="fmKKenar" inputmode="decimal" min="${BOSLUK_MIN}" max="${BOSLUK_MAX}" step="0.5" value="${attr(g.spacing?.margin ?? 2)}">
              <div class="field-error" id="fmKKenarHata"></div>
            </div>
            <div class="field">
              <label for="fmKHizalama">Sıra hizalama</label>
              <select id="fmKHizalama">
                <option value="eniyi" selected>En iyi sığdır (önerilen)</option>
                <option value="orta">Ortala</option>
                <option value="kose">Köşeye yasla</option>
              </select>
            </div>
            <div class="field">
              <label for="fmKYolPayi">Yol payı (m)</label>
              <input type="number" id="fmKYolPayi" inputmode="decimal" min="0" max="20" step="0.5" value="1">
              <div class="field-error" id="fmKYolPayiHata"></div>
            </div>
          </div>
          <p class="field-hint">0° doğu-batı yönündedir; açı saat yönünün tersine artar. Mevcut sıra düzeni, aşağıdaki otomatik dizilimle değiştirilir; aynı kodlu ağaçların kayıtları korunur.</p>
          <p class="fm-kurulum-onizleme" id="fmKOnizleme" aria-live="polite"></p>
        </div>

        <div class="btn-row mt-3">
          <button type="button" class="btn btn-primary btn-sm" id="fmKurulumKaydetBtn" disabled>🛰️ Uyduya geçir ve kaydet</button>
        </div>
        <p class="field-hint mt-3">Uydu görüntüsü ve yer arama için internet gerekir. Önce yeri bulun, sınırı (ve varsa yolu) çizin; önizlemede ağaçların yerleşimini görün.</p>`
        : `<p class="dim">Bu bahçenin uydu sınırı yok. Sınır eklemek için bahçe sahibi olmalısınız.</p>`}
      </div>` : ""}

      <div class="fm-harita-kap">
        <div class="fm-karo-uyari" id="fmKaroUyari" role="status" hidden>
          Uydu görüntüsü yüklenemedi (internet gerekli). Haritayı yine de kullanabilirsiniz.
        </div>
        <div id="fmHarita" class="fm-harita" aria-label="Uydu bahçe haritası"></div>
      </div>

      <div class="panel fm-bilgi" id="fmBilgi" aria-live="polite" hidden></div>
    </section>`;

  const el = {
    harita: container.querySelector("#fmHarita"),
    karoUyari: container.querySelector("#fmKaroUyari"),
    bilgi: container.querySelector("#fmBilgi"),
    ekleBtn: container.querySelector("#fmEkleBtn"),
    duzenleBtn: container.querySelector("#fmDuzenleBtn"),
    modBilgi: container.querySelector("#fmModBilgi"),
    duzenleBar: container.querySelector("#fmDuzenleBar"),
    iptalBtn: container.querySelector("#fmIptalBtn"),
    kaydetBtn: container.querySelector("#fmKaydetBtn"),
    aramaForm: container.querySelector("#fmAramaForm"),
    arama: container.querySelector("#fmArama"),
    araBtn: container.querySelector("#fmAraBtn"),
    konumBtn: container.querySelector("#fmKonumBtn"),
    sonuclar: container.querySelector("#fmSonuclar"),
    kurulumBilgi: container.querySelector("#fmKurulumBilgi"),
    geriAlBtn: container.querySelector("#fmGeriAlBtn"),
    temizleBtn: container.querySelector("#fmTemizleBtn"),
    kurulumKaydetBtn: container.querySelector("#fmKurulumKaydetBtn"),
    kModSinir: container.querySelector("#fmKModSinir"),
    kModYol: container.querySelector("#fmKModYol"),
    kSinirAraclar: container.querySelector("#fmKSinirAraclar"),
    kYolAraclar: container.querySelector("#fmKYolAraclar"),
    kYolBitir: container.querySelector("#fmKYolBitir"),
    kYolGeriAl: container.querySelector("#fmKYolGeriAl"),
    kYolSil: container.querySelector("#fmKYolSil"),
    kYolTemizle: container.querySelector("#fmKYolTemizle"),
    kAgac: container.querySelector("#fmKAgac"),
    kSira: container.querySelector("#fmKSira"),
    kYon: container.querySelector("#fmKYon"),
    kYonAyarla: container.querySelector("#fmKYonAyarla"),
    kKenar: container.querySelector("#fmKKenar"),
    kHizalama: container.querySelector("#fmKHizalama"),
    kYolPayi: container.querySelector("#fmKYolPayi"),
    kAgacHata: container.querySelector("#fmKAgacHata"),
    kSiraHata: container.querySelector("#fmKSiraHata"),
    kYonHata: container.querySelector("#fmKYonHata"),
    kKenarHata: container.querySelector("#fmKKenarHata"),
    kYolPayiHata: container.querySelector("#fmKYolPayiHata"),
    kOnizleme: container.querySelector("#fmKOnizleme"),
    modSinir: container.querySelector("#fmModSinir"),
    modYol: container.querySelector("#fmModYol"),
    dSinirAraclar: container.querySelector("#fmDSinirAraclar"),
    dYolAraclar: container.querySelector("#fmDYolAraclar"),
    dYolBitir: container.querySelector("#fmDYolBitir"),
    dYolGeriAl: container.querySelector("#fmDYolGeriAl"),
    dYolSil: container.querySelector("#fmDYolSil"),
    dYolTemizle: container.querySelector("#fmDYolTemizle"),
    duzenleIpucu: container.querySelector("#fmDuzenleIpucu")
  };

  /* ================================================================
   * HARİTA VE KARO KATMANI
   * ================================================================ */

  const map = L.map(el.harita, { attributionControl: true, zoomControl: true });
  map.attributionControl.setPrefix(false);

  const karoKatmani = L.tileLayer(KARO_ADRESI, {
    maxZoom: 19,
    // 19. seviyede Esri'nin görüntüsü olmayan yerlerde
    // "Map data not yet available" karosu geliyordu; 18. seviyenin
    // karoları büyütülerek gösterilir.
    maxNativeZoom: KARO_GERCEK_ZOOM,
    attribution: KARO_ATIF
  });
  karoKatmani.on("tileerror", () => { el.karoUyari.hidden = false; });

  let karoEklendi = false;
  function karoKatmaniniEkle() {
    if (karoEklendi || state.yokEdildi) return;
    karoEklendi = true;
    karoKatmani.addTo(map);
  }
  function cevrimdisiOldu() {
    el.karoUyari.hidden = false;
  }
  function cevrimiciOldu() {
    el.karoUyari.hidden = true;
    karoKatmaniniEkle();
  }
  window.addEventListener("offline", cevrimdisiOldu);
  window.addEventListener("online", cevrimiciOldu);
  // Çevrimdışı açılışta boşuna karo isteği yapma; uyarı hemen görünür.
  if (navigator.onLine) karoKatmaniniEkle();
  else cevrimdisiOldu();

  const agacKatmani = L.layerGroup().addTo(map);
  const koseKatmani = L.layerGroup().addTo(map);
  const yolKatmani = L.layerGroup().addTo(map);
  const onizlemeKatmani = L.layerGroup().addTo(map);
  let poligon = null;
  let koseIsaretleri = [];
  const isaretler = new Map();     // code → L.Marker

  /* ================================================================
   * YARDIMCILAR
   * ================================================================ */

  /** Güncel sınır tanımı (kaydedince GARDENS güncellenir). */
  function gecerliField() {
    return GARDENS[id]?.field || g.field;
  }

  function gecerliYerel() {
    return fieldToLocal(gecerliField());
  }

  function agacDurumRengi(tree) {
    const durum = statusOf(tree);
    const meta = STATUS_META[durum] || STATUS_META["Kayıtsız"];
    return meta.color;
  }

  /**
   * Ağacın harita konumu: belgede sonlu posX/posY varsa onlar;
   * yoksa ızgara sıra/sütununa göre sınır içinde yedek konum.
   */
  function agacKonumu(code, belge) {
    const yerel = gecerliYerel();
    if (belge && Number.isFinite(belge.posX) && Number.isFinite(belge.posY)) {
      return localToField(belge.posX, belge.posY, yerel.origin);
    }

    const p = parseCode(code);
    const guncel = GARDENS[id];
    const rows = Math.max(1, Number(guncel?.rows) || 1);
    const cols = Math.max(1, Number(guncel?.cols) || 1);
    const row = p?.row || 1;
    const col = p?.col || 1;
    const maxX = Math.max(0, ...yerel.corners.map((c) => c.x));
    const maxY = Math.max(0, ...yerel.corners.map((c) => c.y));
    const x = ((col - 0.5) / cols) * maxX;
    const y = ((rows - row + 0.5) / rows) * maxY;
    return localToField(x, y, yerel.origin);
  }

  function agacIkonu(tree) {
    const renk = agacDurumRengi(tree);
    return L.divIcon({
      className: "fm-agac-icon",
      html: `<span class="fm-agac" style="background:${attr(renk)}"></span>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      tooltipAnchor: [0, -10]
    });
  }

  function fitSinir() {
    const f = gecerliField();
    if (!f || !Array.isArray(f.corners) || !f.corners.length) return;
    const sinirlar = f.corners.map((c) => [c.lat, c.lng]);
    try {
      map.fitBounds(L.latLngBounds(sinirlar), { padding: [24, 24], maxZoom: 19 });
    } catch { /* önemsiz */ }
  }

  /* ================================================================
   * YOL ALANLARI
   * ================================================================ */

  function yolKopya(liste) {
    if (!Array.isArray(liste)) return [];
    return liste
      .map((yol) => (Array.isArray(yol) ? yol : yol?.corners))
      .filter((cs) => Array.isArray(cs) && cs.length >= 3)
      .map((cs) => ({ corners: cs.map((c) => ({ lat: c.lat, lng: c.lng })) }));
  }

  function yollarKayitli() {
    return yolKopya(gecerliField().roads);
  }

  /** Kayıtlı/taslak yolları ve çizilmekte olan yolu haritaya çizer. */
  function yollariCiz() {
    yolKatmani.clearLayers();
    if (state.kurulum || state.duzenleme) {
      for (const yol of state.yollar) {
        const ll = (yol.corners || []).map((c) => [c.lat, c.lng]);
        if (ll.length >= 3) {
          L.polygon(ll, { className: "fm-yol", interactive: false }).addTo(yolKatmani);
        }
      }
      const aktif = state.yolAktif.map((c) => [c.lat, c.lng]);
      if (aktif.length >= 2) {
        L.polyline(aktif, { className: "fm-yol-taslak", interactive: false }).addTo(yolKatmani);
      }
      if (aktif.length) {
        L.circleMarker(aktif[aktif.length - 1], {
          radius: 4, className: "fm-yol-nokta", interactive: false, weight: 2
        }).addTo(yolKatmani);
      }
    } else {
      for (const yol of yollarKayitli()) {
        const ll = yol.corners.map((c) => [c.lat, c.lng]);
        L.polygon(ll, { className: "fm-yol", interactive: false }).addTo(yolKatmani);
      }
    }
  }

  /** Kurulum/düzenleme modu düğmelerini ve panelleri eşitler. */
  function moduAyarla(mod) {
    state.mod = mod === "yol" ? "yol" : "sinir";
    const sinirMi = state.mod === "sinir";
    for (const [a, b] of [[el.kModSinir, el.kModYol], [el.modSinir, el.modYol]]) {
      if (!a || !b) continue;
      a.classList.toggle("fm-aktif", sinirMi);
      b.classList.toggle("fm-aktif", !sinirMi);
      a.setAttribute("aria-pressed", String(sinirMi));
      b.setAttribute("aria-pressed", String(!sinirMi));
    }
    for (const [p, g] of [[el.kSinirAraclar, el.kYolAraclar], [el.dSinirAraclar, el.dYolAraclar]]) {
      if (!p || !g) continue;
      p.classList.toggle("hidden", !sinirMi);
      g.classList.toggle("hidden", sinirMi);
    }
    if (el.duzenleIpucu) {
      el.duzenleIpucu.textContent = sinirMi
        ? "Köşeleri sürükleyin; eklemek için sınıra dokunun."
        : "Yolun kenarlarına sırayla dokunun; “Yolu bitir” ile tamamlayın.";
    }
    el.harita.classList.toggle("fm-imlec-yol", !sinirMi && (state.kurulum || state.duzenleme));
    if (state.mod === "yol") state.seciliKose = null;
    if (state.duzenleme) {
      koseIsaretleriniKur();
      poligonCizDuzenle();
      if (state.mod === "yol") bilgiGuncelle();
    } else if (state.kurulum) {
      koseIsaretleriniKur();
    }
    yollariCiz();
    if (state.kurulum) kurulumBilgiGuncelle();
  }

  function yolNoktaEkle(latlng) {
    if (state.yolAktif.length >= FIELD_MAX_YOL_KOSE) {
      toast(`Bir yolda en fazla ${FIELD_MAX_YOL_KOSE} nokta olabilir. “Yolu bitir”e basın.`, "warn");
      return;
    }
    state.yolAktif.push({ lat: latlng.lat, lng: latlng.lng });
    yollariCiz();
    if (state.kurulum) kurulumBilgiGuncelle();
  }

  /** Çizilmekte olan yolu tamamlar; 3'ten az nokta varsa tamamlamaz. */
  function yoluBitir(sessiz = false) {
    if (state.yolAktif.length < FIELD_MIN_YOL_KOSE) {
      if (state.yolAktif.length && !sessiz) {
        toast(`Yol için en az ${FIELD_MIN_YOL_KOSE} nokta işaretleyin.`, "warn");
      }
      return false;
    }
    if (state.yollar.length >= FIELD_MAX_YOL) {
      if (!sessiz) toast(`En fazla ${FIELD_MAX_YOL} yol işaretlenebilir.`, "warn");
      return false;
    }
    state.yollar.push({
      corners: state.yolAktif.map((c) => ({ lat: c.lat, lng: c.lng }))
    });
    state.yolAktif = [];
    yollariCiz();
    if (state.kurulum) kurulumBilgiGuncelle();
    if (!sessiz) toast(`Yol eklendi (${state.yollar.length} yol).`, "ok");
    return true;
  }

  /** Kayıt veya mod değişimi öncesi yarım kalan yolu kapatır. */
  function aktifYoluKapat() {
    if (!state.yolAktif.length) return;
    if (state.yolAktif.length >= FIELD_MIN_YOL_KOSE) {
      yoluBitir(true);
    } else {
      state.yolAktif = [];
      yollariCiz();
      toast("Yarım kalan yol iptal edildi.", "info");
    }
  }

  function yolGeriAl() {
    if (!state.yolAktif.length) return;
    state.yolAktif.pop();
    yollariCiz();
    if (state.kurulum) kurulumBilgiGuncelle();
  }

  function sonYoluSil() {
    if (!state.yollar.length) {
      toast("Silinecek yol yok.", "info");
      return;
    }
    state.yollar.pop();
    yollariCiz();
    if (state.kurulum) kurulumBilgiGuncelle();
  }

  function yollariTemizle() {
    if (!state.yollar.length && !state.yolAktif.length) return;
    state.yollar = [];
    state.yolAktif = [];
    yollariCiz();
    if (state.kurulum) kurulumBilgiGuncelle();
  }

  /* ================================================================
   * BİLGİ ÇUBUĞU
   * ================================================================ */

  function bilgiHtmlSeciliAgac() {
    const code = state.secili;
    if (!code) return "";
    const belge = state.trees.get(code) || null;
    const durum = statusOf(belge);
    const renk = agacDurumRengi(belge);
    const silebilir = sahip;
    const hastalik = belge?.disease ? hastalikBul(belge.disease) : null;
    return `
      <div class="fm-bilgi-satir">
        <span class="fm-durum-nokta" style="background:${attr(renk)}" aria-hidden="true"></span>
        <strong class="fm-kod">${esc(code)}</strong>
        <span class="badge">${esc(durum)}</span>
        ${hastalik ? `<span class="badge fm-hastalik-rozet">${esc(hastalik.ikon || "🐛")} ${esc(hastalik.ad)}</span>` : ""}
        <span class="grow"></span>
        <a class="btn btn-sm btn-primary" id="fmAgacKarti"
           href="#/agac/${attr(encodeURIComponent(code))}">Ağaç kartı</a>
        ${silebilir ? `<button type="button" class="btn btn-sm btn-danger" id="fmSilBtn">🗑️ Ağacı sil</button>` : ""}
      </div>
      ${sahip && !state.ekleme && !state.duzenleme
        ? `<p class="dim fm-ipucu">Bu ağaç seçili. Sürükleyerek taşıyabilirsiniz.</p>`
        : ""}`;
  }

  function bilgiHtmlSeciliKose() {
    if (!state.duzenleme || state.seciliKose === null) return "";
    if (!state.taslak || state.seciliKose >= state.taslak.length) return "";
    const no = state.seciliKose + 1;
    return `
      <div class="fm-bilgi-satir">
        <strong class="fm-kod">Köşe ${no}</strong>
        <span class="dim">${state.taslak.length} köşe</span>
        <span class="grow"></span>
        <button type="button" class="btn btn-sm btn-danger" id="fmKoseSilBtn">Bu köşeyi sil</button>
      </div>`;
  }

  function bilgiGuncelle() {
    let html = "";
    if (state.duzenleme) html = bilgiHtmlSeciliKose();
    else if (state.secili) html = bilgiHtmlSeciliAgac();
    el.bilgi.innerHTML = html;
    el.bilgi.hidden = !html;

    el.bilgi.querySelector("#fmSilBtn")?.addEventListener("click", agacSil);
    el.bilgi.querySelector("#fmKoseSilBtn")?.addEventListener("click", koseSil);
  }

  function seciliSiniflariniGuncelle() {
    for (const [code, marker] of isaretler) {
      const ikonEl = marker.getElement();
      if (ikonEl) ikonEl.classList.toggle("secili", state.secili === code);
    }
    koseIsaretleri.forEach((marker, i) => {
      const ikonEl = marker.getElement();
      if (ikonEl) ikonEl.classList.toggle("secili", state.seciliKose === i);
    });
  }

  /* ================================================================
   * SINIR POLİGONU VE KÖŞE İŞARETLERİ
   * ================================================================ */

  function poligonuKaldir() {
    if (poligon) {
      try { map.removeLayer(poligon); } catch { /* önemsiz */ }
      poligon = null;
    }
  }

  function poligonCizNormal() {
    poligonuKaldir();
    const noktalar = gecerliField().corners.map((c) => [c.lat, c.lng]);
    poligon = L.polygon(noktalar, {
      className: "fm-sinir",
      interactive: false
    }).addTo(map);
  }

  function poligonCizDuzenle() {
    poligonuKaldir();
    const noktalar = state.taslak.map((c) => [c.lat, c.lng]);
    poligon = L.polygon(noktalar, {
      className: "fm-sinir fm-sinir-duzenle",
      interactive: state.mod === "sinir"
    });
    if (state.mod === "sinir") poligon.on("click", kenaraTikla);
    poligon.addTo(map);
  }

  function koseIsaretleriniKur() {
    koseKatmani.clearLayers();
    koseIsaretleri = [];
    // Yol modunda köşe işaretleri gizlenir; yol noktası sınıra denk gelse
    // bile tıklama engellenmez.
    if (!state.taslak || state.mod === "yol") return;

    state.taslak.forEach((nokta, i) => {
      const ikon = L.divIcon({
        className: "fm-kose-icon" + (state.seciliKose === i ? " secili" : ""),
        html: `<span class="fm-kose-no">${i + 1}</span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
      const marker = L.marker([nokta.lat, nokta.lng], {
        icon: ikon,
        draggable: state.mod === "sinir",
        title: `Köşe ${i + 1}`
      });

      marker.on("drag", (ev) => {
        const ll = ev.target.getLatLng();
        if (!state.taslak || !state.taslak[i]) return;
        state.taslak[i] = { lat: ll.lat, lng: ll.lng };
        poligon?.setLatLngs(state.taslak.map((c) => [c.lat, c.lng]));
      });

      marker.on("dragend", (ev) => {
        const ll = ev.target.getLatLng();
        if (!state.taslak || !state.taslak[i]) return;
        state.taslak[i] = { lat: ll.lat, lng: ll.lng };
        poligon?.setLatLngs(state.taslak.map((c) => [c.lat, c.lng]));
        if (state.kurulum) kurulumBilgiGuncelle();
      });

      marker.on("click", (ev) => {
        if (ev?.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
        if (!state.duzenleme) return;
        state.seciliKose = i;
        seciliSiniflariniGuncelle();
        bilgiGuncelle();
      });

      koseKatmani.addLayer(marker);
      koseIsaretleri.push(marker);
    });
  }

  /** Tıklanan noktaya en yakın kenarın başlangıç indeksi (yerel düzlem). */
  function enYakinKenar(latlng) {
    const taslak = state.taslak || [];
    const n = taslak.length;
    if (n < 2) return 0;

    const yerel = fieldToLocal({ corners: taslak });
    const p = fieldPointToLocal(latlng, yerel.origin);
    let enIyiIndeks = 0;
    let enIyiMesafe = Infinity;

    for (let i = 0; i < n; i++) {
      const a = yerel.corners[i];
      const b = yerel.corners[(i + 1) % n];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const uzunlukKare = dx * dx + dy * dy;
      const t = uzunlukKare > 0
        ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / uzunlukKare))
        : 0;
      const qx = a.x + t * dx;
      const qy = a.y + t * dy;
      const mesafe = Math.hypot(p.x - qx, p.y - qy);
      if (mesafe < enIyiMesafe) {
        enIyiMesafe = mesafe;
        enIyiIndeks = i;
      }
    }
    return enIyiIndeks;
  }

  function kenaraTikla(e) {
    if (!state.duzenleme || !state.taslak) return;

    const hedef = e.originalEvent?.target;
    if (hedef && typeof hedef.closest === "function" &&
        hedef.closest(".fm-kose-icon, .fm-agac-icon")) return;

    if (state.taslak.length >= FIELD_MAX_KOSE) {
      toast(`En fazla ${FIELD_MAX_KOSE} köşe eklenebilir.`, "warn");
      return;
    }

    const baslangic = enYakinKenar(e.latlng);
    const yeniNokta = { lat: e.latlng.lat, lng: e.latlng.lng };
    state.taslak.splice(baslangic + 1, 0, yeniNokta);
    state.seciliKose = baslangic + 1;
    koseIsaretleriniKur();
    poligon?.setLatLngs(state.taslak.map((c) => [c.lat, c.lng]));
    bilgiGuncelle();
  }

  function koseSil() {
    if (!state.duzenleme || !state.taslak || state.seciliKose === null) return;
    if (state.taslak.length <= FIELD_MIN_KOSE) {
      toast(`Bahçe sınırı en az ${FIELD_MIN_KOSE} köşe olmalı.`, "warn");
      return;
    }
    state.taslak.splice(state.seciliKose, 1);
    state.seciliKose = null;
    koseIsaretleriniKur();
    poligon?.setLatLngs(state.taslak.map((c) => [c.lat, c.lng]));
    bilgiGuncelle();
  }

  /* ================================================================
   * AĞAÇ İŞARETLERİ
   * ================================================================ */

  function suruklemeAyarla() {
    for (const [code, marker] of isaretler) {
      if (!marker.dragging) continue;
      // Yalnız seçili ağaç sürüklenebilir. Önce ağaca dokunulur, sonra
      // sürüklenir; dokunmadan sürükleme haritayı kaydırır.
      if (sahip && !state.ekleme && !state.duzenleme && state.secili === code) {
        marker.dragging.enable();
      } else {
        marker.dragging.disable();
      }
    }
  }

  function agacSec(code) {
    if (state.duzenleme) return;
    state.secili = code;
    suruklemeAyarla();
    seciliSiniflariniGuncelle();
    bilgiGuncelle();
  }

  function agacSil() {
    const code = state.secili;
    if (!code || !sahip) return;

    confirmDialog(
      `${code} ağacını silmek istediğinize emin misiniz? ` +
      "Ağacın tüm kayıtları, fotoğrafları ve geçmişi de silinir. Bu işlem geri alınamaz.",
      { okText: "Evet, sil", cancelText: "Vazgeç", danger: true }
    ).then(async (onay) => {
      if (!onay) return;
      try {
        await store.deleteTree(code);
        const marker = isaretler.get(code);
        if (marker) {
          agacKatmani.removeLayer(marker);
          isaretler.delete(code);
        }
        if (state.secili === code) state.secili = null;
        seciliSiniflariniGuncelle();
        bilgiGuncelle();
        toast(`${code} silindi.`, "ok");
      } catch (err) {
        toast(err?.message || "Ağaç silinemedi.", "err");
      }
    }).catch(() => {});
  }

  function agacIsaretiniOlustur(code) {
    const belge = state.trees.get(code) || null;
    const konum = agacKonumu(code, belge);
    const marker = L.marker([konum.lat, konum.lng], {
      icon: agacIkonu(belge),
      title: code,
      draggable: sahip
    });
    marker._fmKonum = L.latLng(konum.lat, konum.lng);
    marker._fmEskiKonum = marker._fmKonum;
    marker._fmSurukleniyor = false;

    marker.bindTooltip(esc(code), {
      direction: "top",
      offset: [0, -12],
      className: "fm-tooltip"
    });

    marker.on("click", () => agacSec(code));

    marker.on("dragstart", () => {
      if (!sahip || state.ekleme || state.duzenleme) return;
      marker._fmSurukleniyor = true;
      marker._fmEskiKonum = marker._fmKonum || marker.getLatLng();
    });

    marker.on("dragend", async (ev) => {
      marker._fmSurukleniyor = false;
      const eskiKonum = marker._fmEskiKonum || marker.getLatLng();
      const ll = ev.target.getLatLng();
      const yerel = gecerliYerel();
      const p = fieldPointToLocal(ll, yerel.origin);
      const x = Math.min(FIELD_MAX_MESAFE, Math.max(0, p.x));
      const y = Math.min(FIELD_MAX_MESAFE, Math.max(0, p.y));

      const engeller = fieldRoadsLocal(gecerliField());
      if (noktaEngellerdeMi({ x, y }, engeller, ENGE_PAYI_VARSAYILAN)) {
        marker.setLatLng(eskiKonum);
        marker._fmKonum = eskiKonum;
        marker._fmEskiKonum = eskiKonum;
        toast(`${code} yol alanına taşınamaz.`, "warn");
        if (state.secili === code) bilgiGuncelle();
        return;
      }

      try {
        await store.setTreePosition(code, { x, y });
        marker._fmKonum = marker.getLatLng();
        marker._fmEskiKonum = marker._fmKonum;
        toast(`${code} taşındı.`, "ok");
        if (state.secili === code) bilgiGuncelle();
      } catch (err) {
        marker.setLatLng(eskiKonum);
        marker._fmKonum = eskiKonum;
        marker._fmEskiKonum = eskiKonum;
        toast(err?.message || "Ağaç taşınamadı.", "err");
        if (state.secili === code) bilgiGuncelle();
      }
    });

    agacKatmani.addLayer(marker);
    isaretler.set(code, marker);
  }

  /**
   * Canlı ağaç verisine göre işaretleri ekler/çıkarır ve renkleri tazeler.
   * Haritayı yeniden kurmaz.
   */
  function agaclariCiz(harita) {
    const haritaMap = harita instanceof Map ? harita : new Map();
    const kodlar = allCodes(id);
    const kume = new Set(kodlar);

    for (const [code, marker] of Array.from(isaretler.entries())) {
      if (kume.has(code)) continue;
      agacKatmani.removeLayer(marker);
      isaretler.delete(code);
      if (state.secili === code) state.secili = null;
    }

    for (const code of kodlar) {
      const belge = haritaMap.get(code) || null;
      const konum = agacKonumu(code, belge);
      let marker = isaretler.get(code);

      if (!marker) {
        agacIsaretiniOlustur(code);
        marker = isaretler.get(code);
      } else {
        if (!marker._fmSurukleniyor) {
          const eski = marker.getLatLng();
          if (Math.abs(eski.lat - konum.lat) > 1e-12 ||
              Math.abs(eski.lng - konum.lng) > 1e-12) {
            marker.setLatLng([konum.lat, konum.lng]);
          }
          marker._fmKonum = marker.getLatLng();
          marker._fmEskiKonum = marker._fmKonum;
        }
      }

      if (!marker) continue;

      const nokta = marker.getElement()?.querySelector(".fm-agac");
      if (nokta) nokta.style.background = agacDurumRengi(belge);
      marker.setTooltipContent(esc(code));
      marker.options.title = code;
      marker.getElement()?.setAttribute("title", code);
    }

    suruklemeAyarla();
    seciliSiniflariniGuncelle();
    bilgiGuncelle();
  }

  /* ================================================================
   * MODLAR
   * ================================================================ */

  function eklemeAyarla(ac) {
    if (!sahip) return;
    if (ac && state.duzenleme) duzenlemeAyarla(false);
    state.ekleme = !!ac;
    if (el.ekleBtn) {
      el.ekleBtn.classList.toggle("fm-aktif", state.ekleme);
      el.ekleBtn.setAttribute("aria-pressed", state.ekleme ? "true" : "false");
    }
    el.harita.classList.toggle("fm-imlec-capraz", state.ekleme);
    el.modBilgi.textContent = state.ekleme
      ? "Ağaç ekleme modu açık: boş bir yere dokunun."
      : "";
    el.modBilgi.hidden = !state.ekleme;
    suruklemeAyarla();
    bilgiGuncelle();
  }

  function duzenlemeAyarla(ac) {
    if (!sahip) return;
    const yeni = !!ac;
    if (yeni === state.duzenleme) return;

    if (yeni && state.ekleme) eklemeAyarla(false);
    if (yeni) aktifYoluKapat();

    state.duzenleme = yeni;
    state.secili = null;
    state.seciliKose = null;
    state.yolAktif = [];
    state.mod = "sinir";

    if (el.duzenleBtn) {
      el.duzenleBtn.classList.toggle("fm-aktif", state.duzenleme);
      el.duzenleBtn.setAttribute("aria-pressed", state.duzenleme ? "true" : "false");
    }
    el.duzenleBar.hidden = !state.duzenleme;

    if (state.duzenleme) {
      state.taslak = gecerliField().corners.map((c) => ({ lat: c.lat, lng: c.lng }));
      state.yollar = yollarKayitli();
      poligonCizDuzenle();
      koseIsaretleriniKur();
      fitSinir();
    } else {
      state.taslak = null;
      state.yollar = yollarKayitli();
      koseKatmani.clearLayers();
      koseIsaretleri = [];
      poligonCizNormal();
    }
    moduAyarla("sinir");
    suruklemeAyarla();
    seciliSiniflariniGuncelle();
    bilgiGuncelle();
  }

  async function sinirKaydet() {
    if (!sahip || !state.duzenleme || !state.taslak || state.islemde) return;

    let enKucukLat = Infinity;
    let enKucukLng = Infinity;
    for (const c of state.taslak) {
      if (c.lat < enKucukLat) enKucukLat = c.lat;
      if (c.lng < enKucukLng) enKucukLng = c.lng;
    }
    aktifYoluKapat();
    const ham = {
      origin: { lat: enKucukLat, lng: enKucukLng },
      corners: state.taslak.map((c) => ({ lat: c.lat, lng: c.lng }))
    };
    if (state.yollar.length) ham.roads = state.yollar;
    const dog = validateField(ham);
    if (dog.hata) {
      toast(dog.hata, "err");
      return;
    }

    state.islemde = true;
    try {
      await store.saveField(id, dog.field);
      state.yollar = yolKopya(dog.field.roads);
      state.yolAktif = [];
      yollariCiz();
      // Bahçe yayını ekranın yeniden çizilmesine yol açtıysa bu görünüm
      // temizlenmiş olur; kaldırılmış haritaya dokunmadan yalnız bildir.
      if (state.yokEdildi) {
        toast("Sınır güncellendi.", "ok");
        return;
      }
      state.duzenleme = false;
      state.taslak = null;
      state.secili = null;
      state.seciliKose = null;
      koseKatmani.clearLayers();
      koseIsaretleri = [];
      el.duzenleBar.hidden = true;
      if (el.duzenleBtn) {
        el.duzenleBtn.classList.remove("fm-aktif");
        el.duzenleBtn.setAttribute("aria-pressed", "false");
      }
      poligonCizNormal();
      agaclariCiz(state.trees);
      fitSinir();
      bilgiGuncelle();
      toast("Sınır güncellendi.", "ok");
    } catch (err) {
      toast(err?.message || "Sınır kaydedilemedi.", "err");
    } finally {
      state.islemde = false;
    }
  }

  /* ================================================================
   * UYDU SINIRI KURULUMU (field alanı olmayan bahçe)
   * ================================================================ */

  const kurulumArama = { sonuclar: [], jeton: 0 };

  function kurulumTaslakDogrula() {
    const t = state.taslak || [];
    if (t.length < FIELD_MIN_KOSE) {
      return { hata: `Sınır için en az ${FIELD_MIN_KOSE} köşe işaretleyin.` };
    }
    let enKucukLat = Infinity;
    let enKucukLng = Infinity;
    for (const c of t) {
      if (c.lat < enKucukLat) enKucukLat = c.lat;
      if (c.lng < enKucukLng) enKucukLng = c.lng;
    }
    const ham = {
      origin: { lat: enKucukLat, lng: enKucukLng },
      corners: t.map((c) => ({ lat: c.lat, lng: c.lng }))
    };
    if (state.yollar.length) ham.roads = state.yollar;
    return validateField(ham);
  }

  function kurulumBilgiGuncelle() {
    if (!state.kurulum || !el.kurulumBilgi) return;
    const t = state.taslak || [];
    const dog = kurulumTaslakDogrula();
    let metin = `Köşe: ${t.length} / ${FIELD_MAX_KOSE} · Yol: ${state.yollar.length} / ${FIELD_MAX_YOL}`;
    if (state.yolAktif.length) {
      metin += ` · Çizilen yol noktası: ${state.yolAktif.length} / ${FIELD_MAX_YOL_KOSE}`;
    }
    if (!dog.hata && dog.field) {
      const alan = fieldAreaM2(fieldToLocal(dog.field).corners);
      metin += ` · Alan: ${sayiYaz(alan)} m² (${sayiYaz(alan / 1000)} dönüm)`;
    } else if (dog.hata) {
      metin += ` · ${dog.hata}`;
    }
    el.kurulumBilgi.textContent = metin;
    kurulumOnizlemeGuncelle();
  }

  /* --- Uyduya geçirme: dikim ayarları + canlı dizilim önizlemesi --- */

  function kurulumSayiOku(deger) {
    const s = String(deger ?? "").trim().replace(",", ".");
    if (!s) return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function kurulumAyarlariniOku() {
    const hataYaz = (span, mesaj) => { if (span) span.textContent = mesaj || ""; };
    let gecerli = true;

    const agac = kurulumSayiOku(el.kAgac?.value);
    if (!(agac >= BOSLUK_MIN && agac <= BOSLUK_MAX)) {
      hataYaz(el.kAgacHata, "Ağaç aralığı 0,5 ile 50 metre arasında olmalı.");
      gecerli = false;
    } else hataYaz(el.kAgacHata, "");

    const sira = kurulumSayiOku(el.kSira?.value);
    if (!(sira >= BOSLUK_MIN && sira <= BOSLUK_MAX)) {
      hataYaz(el.kSiraHata, "Sıra aralığı 0,5 ile 50 metre arasında olmalı.");
      gecerli = false;
    } else hataYaz(el.kSiraHata, "");

    const yon = kurulumSayiOku(el.kYon?.value);
    if (!(Number.isFinite(yon) && yon >= 0 && yon <= 359)) {
      hataYaz(el.kYonHata, "Sıra yönü 0 ile 359 derece arasında olmalı.");
      gecerli = false;
    } else hataYaz(el.kYonHata, "");

    const kenar = kurulumSayiOku(el.kKenar?.value);
    if (!(kenar >= BOSLUK_MIN && kenar <= BOSLUK_MAX)) {
      hataYaz(el.kKenarHata, "Kenar boşluğu 0,5 ile 50 metre arasında olmalı.");
      gecerli = false;
    } else hataYaz(el.kKenarHata, "");

    const yolPayi = kurulumSayiOku(el.kYolPayi?.value);
    if (!(Number.isFinite(yolPayi) && yolPayi >= 0 && yolPayi <= 20)) {
      hataYaz(el.kYolPayiHata, "Yol payı 0 ile 20 metre arasında olmalı.");
      gecerli = false;
    } else hataYaz(el.kYolPayiHata, "");

    const hizalama = ["eniyi", "orta", "kose"].includes(el.kHizalama?.value)
      ? el.kHizalama.value : "eniyi";
    if (!gecerli) return { ok: false };
    return { ok: true, ayarlar: { agac, sira, yon, kenar, yolPayi, hizalama } };
  }

  function kurulumOnizlemeTemizle() {
    state.kurulumOnizleme = null;
    onizlemeKatmani.clearLayers();
  }

  /** Ayarlara göre ağaç dizilimini hesaplar, haritada gösterir. */
  function kurulumOnizlemeGuncelle() {
    if (!state.kurulum || state.yokEdildi || !el.kurulumKaydetBtn) return;
    kurulumOnizlemeTemizle();

    const t = state.taslak || [];
    const dog = kurulumTaslakDogrula();
    if (dog.hata || !dog.field) {
      if (el.kOnizleme) {
        el.kOnizleme.className = "fm-kurulum-onizleme";
        el.kOnizleme.textContent = t.length < FIELD_MIN_KOSE
          ? "Sınırı çizince ağaç yerleşimi burada önizlenir."
          : dog.hata;
      }
      el.kurulumKaydetBtn.disabled = true;
      return;
    }

    const local = fieldToLocal(dog.field);
    const yollarLocal = fieldRoadsLocal(dog.field);

    // Sıra yönü: kullanıcı kendisi değiştirmediyse en uzun kenara göre ayarla
    if (!state.kurulumYonDokunuldu && state.mod === "sinir") {
      const aci = enUzunKenarAcisi(local.corners);
      if (aci !== null && el.kYon && String(aci) !== el.kYon.value) {
        el.kYon.value = String(aci);
      }
    }

    const ayarSonuc = kurulumAyarlariniOku();
    if (!ayarSonuc.ok) {
      if (el.kOnizleme) {
        el.kOnizleme.className = "fm-kurulum-onizleme hata";
        el.kOnizleme.textContent = "Dikim ayarlarını düzeltin.";
      }
      el.kurulumKaydetBtn.disabled = true;
      return;
    }
    const a = ayarSonuc.ayarlar;

    const sonuc = dizilimUret({
      corners: local.corners,
      engeller: yollarLocal,
      hizalama: a.hizalama,
      engelPay: a.yolPayi,
      spacing: { tree: a.agac, row: a.sira, margin: a.kenar },
      rowDir: a.yon
    });
    if (sonuc.hata) {
      if (el.kOnizleme) {
        el.kOnizleme.className = "fm-kurulum-onizleme hata";
        el.kOnizleme.textContent = sonuc.hata;
      }
      el.kurulumKaydetBtn.disabled = true;
      return;
    }

    const noktalar = sonuc.noktalar;
    let rows = 0;
    let cols = 0;
    for (const n of noktalar) {
      if (n.sira > rows) rows = n.sira;
      if (n.sutun > cols) cols = n.sutun;
    }
    if (rows > SIRA_SINIRI || cols > SUTUN_SINIRI) {
      if (el.kOnizleme) {
        el.kOnizleme.className = "fm-kurulum-onizleme hata";
        el.kOnizleme.textContent = "Dizilim en fazla 99 sıra ve 99 sütun olabilir; aralıkları büyütün.";
      }
      el.kurulumKaydetBtn.disabled = true;
      return;
    }
    const kodSonuc = dizilimKodlari(id, noktalar, 1);
    if (kodSonuc.hata) {
      if (el.kOnizleme) {
        el.kOnizleme.className = "fm-kurulum-onizleme hata";
        el.kOnizleme.textContent = kodSonuc.hata;
      }
      el.kurulumKaydetBtn.disabled = true;
      return;
    }

    for (const n of noktalar) {
      const ll = localToField(n.x, n.y, local.origin);
      L.circleMarker([ll.lat, ll.lng], {
        radius: 4,
        className: "fm-onizleme-nokta",
        interactive: false,
        weight: 1
      }).addTo(onizlemeKatmani);
    }

    // Mevcut kayıtlı ağaçlardan yeni dizilime uyan / uymayanlar
    const yeniKodlar = new Set(kodSonuc.kodlar.map((k) => k.code));
    const mevcut = store.treesSnapshot();
    let korunan = 0;
    let kayip = 0;
    const kayipOrnek = [];
    for (const code of allCodes(id)) {
      if (isManual(code)) continue;
      const belge = mevcut.get(code);
      if (!belge || !isRecorded(belge)) continue;
      if (yeniKodlar.has(code)) korunan++;
      else {
        kayip++;
        if (kayipOrnek.length < 3) kayipOrnek.push(code);
      }
    }

    const alan = fieldAreaM2(local.corners);
    let metin = `Önizleme: ${noktalar.length} ağaç · ${rows} sıra × en fazla ${cols} sütun · ` +
      `ağaç başına ${sayiYaz(alan / Math.max(1, noktalar.length))} m²`;
    if (yollarLocal.length) {
      metin += ` · ${yollarLocal.length} yol için ${sonuc.engelAtlanan || 0} nokta dışarıda`;
    }
    if (korunan) metin += ` · ${korunan} kayıtlı ağaç korunur`;
    if (kayip) metin += ` · DİKKAT: ${kayip} kayıtlı ağaç (ör. ${kayipOrnek.join(", ")}) yeni dizilime sığmıyor`;
    if (el.kOnizleme) {
      el.kOnizleme.className = "fm-kurulum-onizleme" + (kayip ? " uyari" : "");
      el.kOnizleme.textContent = metin;
    }

    state.kurulumOnizleme = {
      noktalar: kodSonuc.kodlar,
      rows,
      cols,
      field: dog.field,
      ayarlar: a,
      toplam: noktalar.length,
      korunan,
      kayip,
      kayipOrnek
    };
    el.kurulumKaydetBtn.disabled = state.islemde;
  }

  function kurulumCiz() {
    poligonuKaldir();
    const t = state.taslak || [];
    if (t.length >= 2) {
      const noktalar = t.map((c) => [c.lat, c.lng]);
      poligon = t.length >= 3
        ? L.polygon(noktalar, { className: "fm-sinir fm-sinir-duzenle", interactive: false }).addTo(map)
        : L.polyline(noktalar, { className: "fm-sinir fm-sinir-duzenle", interactive: false }).addTo(map);
    }
    koseIsaretleriniKur();
    kurulumBilgiGuncelle();
  }

  function kurulumNoktaEkle(latlng) {
    if (!state.kurulum || !sahip) return;
    if (!state.taslak) state.taslak = [];
    if (state.taslak.length >= FIELD_MAX_KOSE) {
      toast(`En fazla ${FIELD_MAX_KOSE} köşe eklenebilir.`, "warn");
      return;
    }
    state.taslak.push({ lat: latlng.lat, lng: latlng.lng });
    kurulumCiz();
  }

  async function fmAra(q) {
    const sorgu = String(q ?? "").trim();
    if (!sorgu) {
      toast("Arama için bir yer adı yazın.", "warn");
      return;
    }
    const jeton = ++kurulumArama.jeton;
    if (el.sonuclar) el.sonuclar.innerHTML = `<p class="dim">Aranıyor…</p>`;
    if (el.araBtn) el.araBtn.disabled = true;
    try {
      const url = `${ARAMA_ADRESI}?format=json&limit=5&accept-language=tr&q=${encodeURIComponent(sorgu)}`;
      const cevap = await fetch(url, { headers: { Accept: "application/json" } });
      if (jeton !== kurulumArama.jeton || state.yokEdildi) return;
      if (!cevap.ok) throw new Error(`HTTP ${cevap.status}`);
      const veri = await cevap.json();
      if (jeton !== kurulumArama.jeton || state.yokEdildi) return;
      kurulumArama.sonuclar = (Array.isArray(veri) ? veri : []).slice(0, 5).map((r) => ({
        lat: Number(r?.lat),
        lon: Number(r?.lon),
        ad: String(r?.display_name || "")
      })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
      if (!kurulumArama.sonuclar.length) {
        if (el.sonuclar) el.sonuclar.innerHTML = `<p class="dim">Sonuç bulunamadı.</p>`;
        return;
      }
      if (el.sonuclar) {
        el.sonuclar.innerHTML = kurulumArama.sonuclar.map((s, i) =>
          `<button type="button" class="gw-sonuc" data-fm-sonuc="${i}">${esc(s.ad)}</button>`).join("");
      }
    } catch (err) {
      if (jeton !== kurulumArama.jeton || state.yokEdildi) return;
      kurulumArama.sonuclar = [];
      if (el.sonuclar) el.sonuclar.innerHTML = "";
      console.warn("[fieldMap] Arama yapılamadı:", err);
      toast("Arama yapılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.", "err");
    } finally {
      if (jeton === kurulumArama.jeton && !state.yokEdildi && el.araBtn) el.araBtn.disabled = false;
    }
  }

  async function kurulumKaydet() {
    if (!sahip || !state.kurulum || state.islemde) return;
    aktifYoluKapat();
    kurulumOnizlemeGuncelle();
    const o = state.kurulumOnizleme;
    if (!o) {
      toast(kurulumTaslakDogrula().hata || "Önce sınırı çizin ve dikim ayarlarını düzeltin.", "err");
      return;
    }
    const guncel = GARDENS[id];
    if (!guncel) return;

    const rowCounts = Array.from({ length: o.rows }, () => 0);
    const rowStarts = Array.from({ length: o.rows }, () => 1);
    for (const k of o.noktalar) {
      // Yeni dizilim eski bahçe tanımından büyük olabilir; parseCode sıra/sütunu
      // ESKİ tanıma göre sınırladığı için burada yalnızca kodu çözümleriz.
      const p = parseCodeFormat(k.code);
      if (!p || p.gardenId !== id) continue;
      rowCounts[p.row - 1] += 1;
      if (p.col < rowStarts[p.row - 1]) rowStarts[p.row - 1] = p.col;
    }

    const def = {
      id,
      name: guncel.name,
      rows: o.rows,
      cols: o.cols,
      rowCounts,
      rowStarts,
      dir: { ...guncel.dir },
      roadAfterRow: guncel.roadAfterRow || 0,
      spacing: { tree: o.ayarlar.agac, row: o.ayarlar.sira, margin: o.ayarlar.kenar },
      field: o.field
    };
    if (guncel.info) def.info = { ...guncel.info };

    // Kayıtlı ağaçlar varsa ne olacağını açıkça söyle ve onay al
    const toplamKayitli = o.korunan + o.kayip;
    if (toplamKayitli > 0) {
      let mesaj = `${guncel.name} uyduya geçirilecek: sınır kaydedilecek ve ağaçlar ` +
        `otomatik dizilimle yeniden yerleştirilecek.\n\n` +
        `Yeni dizilim: ${o.rows} sıra × en fazla ${o.cols} sütun = ${o.toplam} ağaç.`;
      if (o.korunan > 0) {
        mesaj += `\nMevcut ${toplamKayitli} kayıtlı ağaçtan ${o.korunan} tanesinin kaydı korunur.`;
      }
      if (o.kayip > 0) {
        mesaj += `\n\nDİKKAT: Yeni dizilime sığmayan ${o.kayip} kayıtlı ağacın ` +
          `(ör. ${o.kayipOrnek.join(", ")}) kaydı, geçmişi ve fotoğrafları SİLİNECEK. ` +
          `Bu işlem geri alınamaz.`;
      }
      const evet = await confirmDialog(mesaj, {
        okText: o.kayip > 0 ? "Evet, yine de geçir" : "Evet, uyduya geçir",
        cancelText: "Vazgeç",
        danger: o.kayip > 0
      });
      if (!evet) return;
    }

    state.islemde = true;
    if (el.kurulumKaydetBtn) el.kurulumKaydetBtn.disabled = true;
    try {
      const sonuc = await store.convertGardenToSatellite(id, def, o.noktalar);
      toast(
        `${guncel.name} uyduya geçirildi (${sonuc.trees} ağaç` +
        (sonuc.removed ? `, ${sonuc.removed} eski kayıt kaldırıldı` : "") + ").",
        "ok"
      );
    } catch (err) {
      toast(err?.message || "Bahçe uyduya geçirilemedi.", "err");
      state.islemde = false;
      if (!state.yokEdildi) kurulumOnizlemeGuncelle();
    }
  }

  /* ================================================================
   * HARİTA OLAYLARI
   * ================================================================ */

  map.on("click", async (e) => {
    const hedef = e.originalEvent?.target;
    const koseUstunde = hedef && typeof hedef.closest === "function" &&
      hedef.closest(".fm-kose-icon");

    if ((state.kurulum || state.duzenleme) && state.mod === "yol") {
      if (!sahip || state.islemde) return;
      if (hedef && typeof hedef.closest === "function" && hedef.closest(".fm-agac-icon")) return;
      yolNoktaEkle(e.latlng);
      return;
    }

    if (state.kurulum) {
      if (sahip && !state.islemde && !koseUstunde) kurulumNoktaEkle(e.latlng);
      return;
    }
    if (!sahip || !state.ekleme || state.duzenleme || state.islemde) return;

    if (hedef && typeof hedef.closest === "function" &&
        hedef.closest(".fm-agac-icon, .fm-kose-icon")) return;

    const yerel = gecerliYerel();
    const p = fieldPointToLocal(e.latlng, yerel.origin);

    if (noktaEngellerdeMi(p, fieldRoadsLocal(gecerliField()), ENGE_PAYI_VARSAYILAN)) {
      toast("Yol alanına ağaç eklenemez. Başka bir yer seçin.", "warn");
      return;
    }

    let kod = null;
    const satir = maxRows(id, { ekleme: true });
    const sutun = maxCols(id, { ekleme: true });
    for (let r = 1; r <= satir && !kod; r++) {
      for (let c = 1; c <= sutun; c++) {
        const aday = makeCode(id, r, c);
        if (isAddableCell(aday)) {
          kod = aday;
          break;
        }
      }
    }

    if (!kod) {
      toast("Bu bahçeye daha fazla ağaç eklenemez.", "warn");
      return;
    }

    state.islemde = true;
    try {
      await store.addManualTree(kod, { x: p.x, y: p.y });
      eklemeAyarla(false);
      toast(`${kod} eklendi.`, "ok");
    } catch (err) {
      toast(err?.message || "Ağaç eklenemedi.", "err");
    } finally {
      state.islemde = false;
    }
  });

  if (sahip && !kurulum) {
    el.ekleBtn?.addEventListener("click", () => eklemeAyarla(!state.ekleme));
    el.duzenleBtn?.addEventListener("click", () => {
      if (!state.duzenleme) duzenlemeAyarla(true);
    });
    el.iptalBtn?.addEventListener("click", () => {
      duzenlemeAyarla(false);
      fitSinir();
    });
    el.kaydetBtn?.addEventListener("click", () => { sinirKaydet(); });
    el.modSinir?.addEventListener("click", () => moduAyarla("sinir"));
    el.modYol?.addEventListener("click", () => moduAyarla("yol"));
    el.dYolBitir?.addEventListener("click", () => yoluBitir());
    el.dYolGeriAl?.addEventListener("click", yolGeriAl);
    el.dYolSil?.addEventListener("click", sonYoluSil);
    el.dYolTemizle?.addEventListener("click", yollariTemizle);
  }

  if (sahip && kurulum) {
    el.aramaForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      fmAra(el.arama?.value);
    });
    el.sonuclar?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-fm-sonuc]");
      if (!b) return;
      const s = kurulumArama.sonuclar[Number(b.dataset.fmSonuc)];
      if (!s) return;
      map.setView([s.lat, s.lon], 17);
      el.sonuclar.querySelectorAll(".gw-sonuc").forEach((x) => {
        x.classList.toggle("secili", x === b);
      });
    });
    el.konumBtn?.addEventListener("click", () => {
      if (!navigator.geolocation) {
        toast("Bu tarayıcı konum bilgisini desteklemiyor.", "warn");
        return;
      }
      el.konumBtn.disabled = true;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          el.konumBtn.disabled = false;
          if (state.yokEdildi) return;
          const lat = Number(pos?.coords?.latitude);
          const lng = Number(pos?.coords?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            toast("Konum alınamadı. Konum iznini ve konum servisini kontrol edin.", "warn");
            return;
          }
          map.setView([lat, lng], 17);
        },
        () => {
          el.konumBtn.disabled = false;
          if (state.yokEdildi) return;
          toast("Konum alınamadı. Konum iznini ve konum servisini kontrol edin.", "warn");
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    });
    el.geriAlBtn?.addEventListener("click", () => {
      if (!state.taslak?.length) return;
      state.taslak.pop();
      kurulumCiz();
    });
    el.temizleBtn?.addEventListener("click", () => {
      if (!state.taslak?.length) return;
      state.taslak = [];
      kurulumCiz();
    });
    el.kurulumKaydetBtn?.addEventListener("click", () => { kurulumKaydet(); });
    for (const inp of [el.kAgac, el.kSira, el.kKenar, el.kYolPayi]) {
      inp?.addEventListener("input", () => kurulumOnizlemeGuncelle());
    }
    el.kYon?.addEventListener("input", () => {
      state.kurulumYonDokunuldu = true;
      kurulumOnizlemeGuncelle();
    });
    el.kHizalama?.addEventListener("change", () => kurulumOnizlemeGuncelle());
    el.kYonAyarla?.addEventListener("click", () => {
      const dog = kurulumTaslakDogrula();
      if (!dog.field) {
        toast("Önce sınırı çizin (en az 3 köşe).", "warn");
        return;
      }
      const aci = enUzunKenarAcisi(fieldToLocal(dog.field).corners);
      if (aci === null) return;
      state.kurulumYonDokunuldu = true;
      if (el.kYon) el.kYon.value = String(aci);
      kurulumOnizlemeGuncelle();
    });
    el.kModSinir?.addEventListener("click", () => moduAyarla("sinir"));
    el.kModYol?.addEventListener("click", () => moduAyarla("yol"));
    el.kYolBitir?.addEventListener("click", () => yoluBitir());
    el.kYolGeriAl?.addEventListener("click", yolGeriAl);
    el.kYolSil?.addEventListener("click", sonYoluSil);
    el.kYolTemizle?.addEventListener("click", yollariTemizle);
  }

  /* ================================================================
   * BAŞLAT VE CANLI ABONELİK
   * ================================================================ */

  let cikis = null;
  if (kurulum) {
    state.taslak = [];
    state.yollar = [];
    state.yolAktif = [];
    map.setView([39.0, 35.0], 6);
    moduAyarla("sinir");
    kurulumBilgiGuncelle();
  } else {
    state.yollar = yollarKayitli();
    poligonCizNormal();
    fitSinir();
    yollariCiz();

    const hazir = store.treesSnapshot();
    state.trees = hazir instanceof Map ? hazir : new Map();
    agaclariCiz(state.trees);

    try {
      cikis = store.subscribeTrees((harita) => {
        if (state.yokEdildi) return;
        state.trees = harita instanceof Map ? harita : new Map();
        try {
          agaclariCiz(state.trees);
        } catch (err) {
          console.error("[fieldMap] Harita güncellenemedi:", err);
        }
      });
    } catch (err) {
      console.error("[fieldMap] Ağaç verisi dinlenemedi:", err);
    }
  }

  /* ================================================================
   * TEMİZLİK
   * ================================================================ */

  return function cleanup() {
    state.yokEdildi = true;
    try { cikis?.(); } catch { /* önemsiz */ }
    cikis = null;
    window.removeEventListener("offline", cevrimdisiOldu);
    window.removeEventListener("online", cevrimiciOldu);
    isaretler.clear();
    koseIsaretleri = [];
    try { map.remove(); } catch { /* önemsiz */ }
    container.innerHTML = "";
  };
}

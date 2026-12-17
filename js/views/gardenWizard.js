/**
 * views/gardenWizard.js — Uydu haritası tabanlı yeni bahçe sihirbazı
 * ------------------------------------------------------------------
 * #/bahce/yeni rotası. Tek ekranda 4 adım:
 *   1) Yeri bul   → Esri World Imagery + Nominatim arama + konum
 *   2) Sınırı çiz → haritaya tıklayarak köşe ekle / sürükle / geri al
 *   3) Ayarlar    → ad, aralıklar, sıra yönü, kenar boşluğu
 *   4) Önizleme   → otomatik dizilim önizlemesi ve kaydetme
 *
 * Leaflet proje içinde (vendor/leaflet) gelir; CDN yoktur. Harita
 * yalnızca bu ekran açıkken kurulur, sayfadan çıkılınca map.remove()
 * ile temizlenir.
 */

import * as store from "../store.js";
import { esc, attr, toast } from "../util.js";
import {
  nextGardenId, GARDEN_IDS, BAHCE_SINIRI, SIRA_SINIRI, SUTUN_SINIRI
} from "../layout.js";
import {
  BOSLUK_MIN, BOSLUK_MAX, dizilimUret, dizilimKodlari
} from "../planting.js";
import {
  fieldToLocal, localToField, fieldAreaM2, validateField
} from "../field.js";

/** Esri World Imagery karo adresi */
const KARO_ADRESI =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

/** Zorunlu atıf metni */
const KARO_ATIF =
  "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";

/** Nominatim arama adresi */
const ARAMA_ADRESI = "https://nominatim.openstreetmap.org/search";

const ADIMLAR = ["Yeri bul", "Sınırı çiz", "Ayarlar", "Önizleme"];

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

/** Türkçe klavye uyumlu sayı okuma (virgül de kabul edilir) */
function sayiOku(v) {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function sinirAraliktaMi(n) {
  return Number.isFinite(n) && n >= BOSLUK_MIN && n <= BOSLUK_MAX;
}

/**
 * Sihirbaz ekranı.
 * @param {Element} container
 * @param {object} [params]
 * @returns {Function} temizlik
 */
export default function render(container, params) {
  void params;

  if (!store.isOwner()) {
    container.innerHTML = `
      <div class="panel">
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">🔒</span>
          <h2>Yeni bahçe eklenemiyor</h2>
          <p>Bu ekranı yalnızca bahçe sahibi kullanabilir.</p>
          <a class="btn btn-primary mt-3" href="#/bahceler">Bahçelere dön</a>
        </div>
      </div>`;
    return () => {};
  }

  const L = window.L;
  if (!L) {
    container.innerHTML = `
      <div class="panel">
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">⚠️</span>
          <h2>Harita yüklenemedi</h2>
          <p>Harita kütüphanesi yüklenemedi. Sayfayı yenileyip tekrar deneyin.</p>
          <a class="btn btn-primary mt-3" href="#/bahceler">Bahçelere dön</a>
        </div>
      </div>`;
    return () => {};
  }

  const bahceId = nextGardenId();
  const varsayilanAd = bahceId ? `Bahçe ${bahceId.slice(1)}` : "Bahçe";

  const state = {
    adim: 1,
    id: bahceId,
    sinirlar: [],              // [{lat, lng}]
    ayarlar: { ad: varsayilanAd, agac: 6, sira: 7, yon: 0, kenar: 2 },
    ayarlarGecerli: true,
    onizleme: null,
    sonuclar: [],
    aramaJetonu: 0,
    kaydediliyor: false,
    yokEdildi: false
  };

  const adimHtml = ADIMLAR.map((ad, i) => `
    <li class="gw-adim" data-adim="${i + 1}">
      <span class="gw-adim-no">${i + 1}</span>
      <span class="gw-adim-ad">${esc(ad)}</span>
    </li>`).join("");

  container.innerHTML = `
    <section class="gw" aria-labelledby="gwBaslik">
      <div class="sayfa-basi">
        <h1 id="gwBaslik">Yeni bahçe ekle</h1>
        <p class="dim">Uydu haritasında bahçenizi bulun, sınırını çizin; ağaçlar otomatik yerleşsin.</p>
      </div>

      <ol class="gw-adimlar" id="gwAdimlar" aria-label="Sihirbaz adımları">${adimHtml}</ol>

      <div class="gw-uyari hidden" id="gwLimitUyari" role="alert"></div>

      <div class="panel gw-panel" id="gwAdim1">
        <form class="gw-arama" id="gwAramaForm" role="search" novalidate>
          <label class="field-label" for="gwArama">Yer ara</label>
          <div class="gw-arama-satir">
            <input type="search" id="gwArama" placeholder="İl, ilçe, köy veya mahalle" autocomplete="off">
            <button type="submit" class="btn btn-primary" id="gwAraBtn">Ara</button>
          </div>
        </form>
        <button type="button" class="btn mt-3" id="gwKonumBtn">📍 Konumumu bul</button>
        <div id="gwSonuclar" class="gw-sonuclar" aria-live="polite"></div>
        <p class="field-hint mt-3">Uydu görüntüsü ve yer arama için internet gerekir. İnternet yoksa da sınırı yine de çizebilirsiniz.</p>
      </div>

      <div class="gw-harita-kap">
        <div class="gw-karo-uyari hidden" id="gwKaroUyari" role="status">
          Uydu görüntüsü yüklenemedi (internet gerekli). Sınırı yine de çizebilirsiniz.
        </div>
        <div id="gwHarita" class="gw-harita" aria-label="Uydu haritası"></div>
      </div>

      <div class="panel gw-panel hidden" id="gwAdim2">
        <p class="gw-yonlendirme">Bahçenizin köşelerine haritada dokunarak sınırı çizin. Köşeleri sürükleyerek düzeltebilirsiniz.</p>
        <div class="btn-row">
          <button type="button" class="btn" id="gwGeriAl">↶ Son köşeyi geri al</button>
          <button type="button" class="btn" id="gwTemizle">🗑️ Sınırı temizle</button>
        </div>
        <p class="gw-bilgi" id="gwSinirBilgi" aria-live="polite"></p>
        <p class="field-error" id="gwSinirHata" role="alert"></p>
      </div>

      <div class="panel gw-panel hidden" id="gwAdim3">
        <div class="field">
          <label for="gwAd">Bahçe adı</label>
          <input type="text" id="gwAd" maxlength="40" value="${attr(varsayilanAd)}">
          <div class="field-error" id="gwAdHata"></div>
        </div>

        <div class="gw-ayar-grid">
          <div class="field">
            <label for="gwAgacAralik">Ağaç aralığı (m)</label>
            <input type="number" id="gwAgacAralik" inputmode="decimal"
                   min="${BOSLUK_MIN}" max="${BOSLUK_MAX}" step="0.5" value="6">
            <div class="field-error" id="gwAgacHata"></div>
          </div>
          <div class="field">
            <label for="gwSiraAralik">Sıra aralığı (m)</label>
            <input type="number" id="gwSiraAralik" inputmode="decimal"
                   min="${BOSLUK_MIN}" max="${BOSLUK_MAX}" step="0.5" value="7">
            <div class="field-error" id="gwSiraHata"></div>
          </div>
          <div class="field">
            <label for="gwYon">Sıra yönü (derece)</label>
            <div class="gw-yon-satir">
              <input type="number" id="gwYon" inputmode="decimal" min="0" max="359" step="1" value="0">
              <button type="button" class="btn btn-sm" id="gwYonAyarla">En uzun kenara göre ayarla</button>
            </div>
            <div class="field-error" id="gwYonHata"></div>
          </div>
          <div class="field">
            <label for="gwKenar">Kenar boşluğu (m)</label>
            <input type="number" id="gwKenar" inputmode="decimal"
                   min="${BOSLUK_MIN}" max="${BOSLUK_MAX}" step="0.5" value="2">
            <div class="field-error" id="gwKenarHata"></div>
          </div>
        </div>
        <p class="field-hint">0° doğu-batı yönündedir; açı saat yönünün tersine artar. Ağaçlar sıra yönü boyunca dizilir.</p>
      </div>

      <div class="panel gw-panel hidden" id="gwAdim4">
        <p class="gw-ozet" id="gwOzet" aria-live="polite"></p>
        <p class="field-error" id="gwOnizlemeHata" role="alert"></p>
        <p class="field-hint">Haritadaki noktalar ağaçların yerleşeceği konumlardır. Kaydetmeden önce "Geri" ile ayarları değiştirebilirsiniz.</p>
      </div>

      <div class="gw-alt">
        <button type="button" class="btn" id="gwGeriBtn">← Geri</button>
        <span class="grow"></span>
        <button type="button" class="btn btn-primary" id="gwIleriBtn">İleri →</button>
        <button type="button" class="btn btn-primary hidden" id="gwKaydetBtn">💾 Kaydet</button>
      </div>
    </section>`;

  const $ = (sel) => container.querySelector(sel);
  const el = {
    adimlar: $("#gwAdimlar"),
    limitUyari: $("#gwLimitUyari"),
    adim1: $("#gwAdim1"), adim2: $("#gwAdim2"),
    adim3: $("#gwAdim3"), adim4: $("#gwAdim4"),
    aramaForm: $("#gwAramaForm"), arama: $("#gwArama"), araBtn: $("#gwAraBtn"),
    konumBtn: $("#gwKonumBtn"), sonuclar: $("#gwSonuclar"),
    harita: $("#gwHarita"), karoUyari: $("#gwKaroUyari"),
    geriAl: $("#gwGeriAl"), temizle: $("#gwTemizle"),
    sinirBilgi: $("#gwSinirBilgi"), sinirHata: $("#gwSinirHata"),
    ad: $("#gwAd"), adHata: $("#gwAdHata"),
    agac: $("#gwAgacAralik"), agacHata: $("#gwAgacHata"),
    sira: $("#gwSiraAralik"), siraHata: $("#gwSiraHata"),
    yon: $("#gwYon"), yonHata: $("#gwYonHata"), yonAyarla: $("#gwYonAyarla"),
    kenar: $("#gwKenar"), kenarHata: $("#gwKenarHata"),
    ozet: $("#gwOzet"), onizlemeHata: $("#gwOnizlemeHata"),
    geriBtn: $("#gwGeriBtn"), ileriBtn: $("#gwIleriBtn"), kaydetBtn: $("#gwKaydetBtn")
  };

  /* ================================================================
   * HARİTA
   * ================================================================ */

  const map = L.map(el.harita, { attributionControl: true, zoomControl: true });
  map.attributionControl.setPrefix(false);
  map.setView([39.0, 35.0], 6);

  const karoKatmani = L.tileLayer(KARO_ADRESI, {
    maxZoom: 19,
    // Esri en yakın görüntüyü 18. seviyeye kadar verir; 19'da karo
    // istemek "Map data not yet available" karosu getiriyordu. 18'in
    // karoları büyütülerek gösterilir.
    maxNativeZoom: 18,
    attribution: KARO_ATIF
  });
  karoKatmani.on("tileerror", () => el.karoUyari.classList.remove("hidden"));

  let karoEklendi = false;
  function karoKatmaniniEkle() {
    if (karoEklendi || state.yokEdildi) return;
    karoEklendi = true;
    karoKatmani.addTo(map);
  }
  function cevrimdisiOldu() {
    el.karoUyari.classList.remove("hidden");
  }
  function cevrimiciOldu() {
    el.karoUyari.classList.add("hidden");
    karoKatmaniniEkle();
  }
  window.addEventListener("offline", cevrimdisiOldu);
  window.addEventListener("online", cevrimiciOldu);
  // Çevrimdışı açılışta boşuna karo isteği yapma; uyarı hemen görünür.
  if (navigator.onLine) karoKatmaniniEkle();
  else cevrimdisiOldu();

  const koseKatmani = L.layerGroup().addTo(map);
  const onizlemeKatmani = L.layerGroup().addTo(map);
  let poligon = null;

  /* ================================================================
   * SINIR (köşeler)
   * ================================================================ */

  /** Köşelerden geçerli `field` ve yerel düzlem hesabı çıkarır. */
  function sinirHesapla() {
    const latlngs = state.sinirlar;
    const sayi = latlngs.length;
    if (sayi < 3) {
      return {
        hata: sayi ? "Sınır için en az 3 köşe işaretleyin." : "",
        field: null, local: null, alan: 0, sayi
      };
    }
    let enKucukLat = Infinity;
    let enKucukLng = Infinity;
    for (const p of latlngs) {
      if (p.lat < enKucukLat) enKucukLat = p.lat;
      if (p.lng < enKucukLng) enKucukLng = p.lng;
    }
    const ham = {
      origin: { lat: enKucukLat, lng: enKucukLng },
      corners: latlngs.map((p) => ({ lat: p.lat, lng: p.lng }))
    };
    const dog = validateField(ham);
    if (dog.hata) {
      return { hata: dog.hata, field: null, local: null, alan: 0, sayi };
    }
    const local = fieldToLocal(dog.field);
    const alan = fieldAreaM2(local.corners);
    return { hata: "", field: dog.field, local, alan, sayi };
  }

  function sinirGuncelle() {
    const h = sinirHesapla();
    let bilgi = `Köşe: ${h.sayi} / 30`;
    if (h.sayi >= 3 && !h.hata) {
      bilgi += ` · Alan: ${sayiYaz(h.alan)} m² (${sayiYaz(h.alan / 1000)} dönüm)`;
    }
    el.sinirBilgi.textContent = bilgi;
    el.sinirHata.textContent = h.hata;
    guncelleDugmeler();
  }

  /** Köşe işaretlerini ve sınır poligonunu yeniden çizer. */
  function sinirCiz() {
    koseKatmani.clearLayers();
    if (poligon) {
      map.removeLayer(poligon);
      poligon = null;
    }
    const latlngs = state.sinirlar.map((p) => [p.lat, p.lng]);
    if (latlngs.length) {
      poligon = L.polygon(latlngs, {
        className: "gw-sinir",
        interactive: false,
        weight: 2
      }).addTo(map);
    }

    state.sinirlar.forEach((p, i) => {
      const icon = L.divIcon({
        className: "gw-kose-icon",
        html: `<span class="gw-kose-no">${i + 1}</span>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });
      const m = L.marker([p.lat, p.lng], {
        draggable: state.adim === 2,
        icon,
        keyboard: false,
        bubblingMouseEvents: false
      }).addTo(koseKatmani);

      m.on("dragend", () => {
        if (state.yokEdildi) return;
        const ll = m.getLatLng();
        state.sinirlar[i] = { lat: ll.lat, lng: ll.lng };
        sinirCiz();
      });
      m.on("click", (e) => {
        if (e?.originalEvent) L.DomEvent.stopPropagation(e.originalEvent);
      });
    });

    sinirGuncelle();
  }

  function koseEkle(latlng) {
    if (state.sinirlar.length >= 30) {
      el.sinirHata.textContent = "En fazla 30 köşe eklenebilir.";
      toast("En fazla 30 köşe eklenebilir.", "warn");
      return;
    }
    state.sinirlar.push({ lat: latlng.lat, lng: latlng.lng });
    sinirCiz();
  }

  map.on("click", (e) => {
    if (state.adim !== 2) return;
    const hedef = e.originalEvent?.target;
    if (hedef && typeof hedef.closest === "function" && hedef.closest(".gw-kose-icon")) return;
    koseEkle(e.latlng);
  });

  el.geriAl.addEventListener("click", () => {
    if (!state.sinirlar.length) return;
    state.sinirlar.pop();
    sinirCiz();
  });

  el.temizle.addEventListener("click", () => {
    if (!state.sinirlar.length) return;
    state.sinirlar = [];
    sinirCiz();
  });

  /* ================================================================
   * ADIM 1 — ARAMA / KONUM
   * ================================================================ */

  function sonuclariCiz() {
    if (!state.sonuclar.length) {
      el.sonuclar.innerHTML = `<p class="dim">Sonuç bulunamadı.</p>`;
      return;
    }
    el.sonuclar.innerHTML = state.sonuclar.map((s, i) => `
      <button type="button" class="gw-sonuc" data-sonuc="${i}">${esc(s.ad)}</button>`).join("");
  }

  async function ara(q) {
    const sorgu = String(q ?? "").trim();
    if (!sorgu) {
      toast("Arama için bir yer adı yazın.", "warn");
      return;
    }
    const jeton = ++state.aramaJetonu;
    el.sonuclar.innerHTML = `<p class="dim">Aranıyor…</p>`;
    el.araBtn.disabled = true;
    try {
      const url = `${ARAMA_ADRESI}?format=json&limit=5&accept-language=tr&q=${encodeURIComponent(sorgu)}`;
      const cevap = await fetch(url, { headers: { Accept: "application/json" } });
      if (jeton !== state.aramaJetonu || state.yokEdildi) return;
      if (!cevap.ok) throw new Error(`HTTP ${cevap.status}`);
      const veri = await cevap.json();
      if (jeton !== state.aramaJetonu || state.yokEdildi) return;
      if (!Array.isArray(veri) || !veri.length) {
        state.sonuclar = [];
        el.sonuclar.innerHTML = `<p class="dim">Sonuç bulunamadı.</p>`;
        return;
      }
      state.sonuclar = veri.slice(0, 5).map((r) => ({
        lat: Number(r?.lat),
        lon: Number(r?.lon),
        ad: String(r?.display_name || "")
      })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
      sonuclariCiz();
    } catch (err) {
      if (jeton !== state.aramaJetonu || state.yokEdildi) return;
      state.sonuclar = [];
      el.sonuclar.innerHTML = "";
      console.warn("[wizard] Arama yapılamadı:", err);
      toast("Arama yapılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.", "err");
    } finally {
      if (jeton === state.aramaJetonu && !state.yokEdildi) el.araBtn.disabled = false;
    }
  }

  el.aramaForm.addEventListener("submit", (e) => {
    e.preventDefault();
    ara(el.arama.value);
  });

  el.sonuclar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sonuc]");
    if (!b) return;
    const s = state.sonuclar[Number(b.dataset.sonuc)];
    if (!s) return;
    map.setView([s.lat, s.lon], 17);
    el.sonuclar.querySelectorAll(".gw-sonuc").forEach((x) => {
      x.classList.toggle("secili", x === b);
    });
  });

  el.konumBtn.addEventListener("click", () => {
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

  /* ================================================================
   * ADIM 3 — AYARLAR
   * ================================================================ */

  function ayarlariDogrula() {
    let gecerli = true;

    const ad = el.ad.value.trim();
    el.adHata.textContent = ad ? "" : "Bahçe adı boş olamaz.";
    if (!ad) gecerli = false;

    const agac = sayiOku(el.agac.value);
    if (!sinirAraliktaMi(agac)) {
      el.agacHata.textContent = `Ağaç aralığı 0,5 ile 50 metre arasında olmalı.`;
      gecerli = false;
    } else {
      el.agacHata.textContent = "";
    }

    const sira = sayiOku(el.sira.value);
    if (!sinirAraliktaMi(sira)) {
      el.siraHata.textContent = `Sıra aralığı 0,5 ile 50 metre arasında olmalı.`;
      gecerli = false;
    } else {
      el.siraHata.textContent = "";
    }

    const yon = sayiOku(el.yon.value);
    if (!(Number.isFinite(yon) && yon >= 0 && yon <= 359)) {
      el.yonHata.textContent = "Sıra yönü 0 ile 359 derece arasında olmalı.";
      gecerli = false;
    } else {
      el.yonHata.textContent = "";
    }

    const kenar = sayiOku(el.kenar.value);
    if (!sinirAraliktaMi(kenar)) {
      el.kenarHata.textContent = `Kenar boşluğu 0,5 ile 50 metre arasında olmalı.`;
      gecerli = false;
    } else {
      el.kenarHata.textContent = "";
    }

    state.ayarlar = { ad, agac, sira, yon, kenar };
    state.ayarlarGecerli = gecerli;
    guncelleDugmeler();
    return gecerli;
  }

  [el.ad, el.agac, el.sira, el.yon, el.kenar].forEach((inp) => {
    inp.addEventListener("input", () => ayarlariDogrula());
  });

  el.yonAyarla.addEventListener("click", () => {
    const h = sinirHesapla();
    if (!h.field) {
      toast("Önce sınırı çizin (en az 3 köşe).", "warn");
      return;
    }
    const cs = fieldToLocal(h.field).corners;
    let enUzun = -1;
    let aci = 0;
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i];
      const b = cs[(i + 1) % cs.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const uzunluk = Math.hypot(dx, dy);
      if (uzunluk > enUzun) {
        enUzun = uzunluk;
        aci = (Math.atan2(dy, dx) * 180) / Math.PI;
      }
    }
    if (!(enUzun > 0)) {
      toast("Sınır çizili değil.", "warn");
      return;
    }
    let derece = Math.round(aci) % 360;
    if (derece < 0) derece += 360;
    el.yon.value = String(derece);
    ayarlariDogrula();
  });

  /* ================================================================
   * ADIM 4 — ÖNİZLEME
   * ================================================================ */

  function onizlemeyiTemizle() {
    onizlemeKatmani.clearLayers();
    state.onizleme = null;
    el.ozet.textContent = "";
    el.onizlemeHata.textContent = "";
  }

  function onizlemeHesapla() {
    onizlemeyiTemizle();

    const h = sinirHesapla();
    if (!h.field) {
      el.onizlemeHata.textContent = h.hata || "Önce sınırı çizin.";
      return;
    }
    if (!ayarlariDogrula()) {
      el.onizlemeHata.textContent = "Ayarlar geçersiz. Geri dönüp düzeltin.";
      return;
    }
    if (!state.id) {
      el.onizlemeHata.textContent = `En fazla ${BAHCE_SINIRI} bahçe tanımlanabilir.`;
      return;
    }
    if (!state.ayarlar.ad) {
      el.onizlemeHata.textContent = "Bahçe adı boş olamaz.";
      return;
    }

    const sonuc = dizilimUret({
      corners: h.local.corners,
      spacing: {
        tree: state.ayarlar.agac,
        row: state.ayarlar.sira,
        margin: state.ayarlar.kenar
      },
      rowDir: state.ayarlar.yon
    });
    if (sonuc.hata) {
      el.onizlemeHata.textContent = sonuc.hata;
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
      el.onizlemeHata.textContent = "Dizilim en fazla 99 sıra ve 99 sütun olabilir; aralıkları büyütün.";
      return;
    }

    const kodSonuc = dizilimKodlari(state.id, noktalar, 1);
    if (kodSonuc.hata) {
      el.onizlemeHata.textContent = kodSonuc.hata;
      return;
    }

    for (const n of noktalar) {
      const ll = localToField(n.x, n.y, h.local.origin);
      L.circleMarker([ll.lat, ll.lng], {
        radius: 4,
        className: "gw-agac-nokta",
        interactive: false,
        weight: 1
      }).addTo(onizlemeKatmani);
    }

    el.ozet.textContent =
      `${noktalar.length} ağaç yerleşecek (${rows} sıra × en fazla ${cols} sütun)`;

    state.onizleme = {
      hazir: true,
      noktalar,
      kodlar: kodSonuc.kodlar,
      rows,
      cols,
      field: h.field
    };
  }

  /* ================================================================
   * ADIM GEÇİŞİ / DÜĞMELER
   * ================================================================ */

  function guncelleDugmeler() {
    for (let i = 1; i <= 4; i++) {
      const li = el.adimlar.querySelector(`[data-adim="${i}"]`);
      if (!li) continue;
      li.classList.toggle("aktif", i === state.adim);
      li.classList.toggle("tamam", i < state.adim);
      if (i === state.adim) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    }

    let ileriGerekli = true;
    if (state.adim === 2) ileriGerekli = !!sinirHesapla().field;
    else if (state.adim === 3) ileriGerekli = state.ayarlarGecerli;

    el.geriBtn.disabled = state.kaydediliyor || state.adim === 1;
    el.ileriBtn.disabled = state.kaydediliyor || !ileriGerekli;
    el.kaydetBtn.disabled = state.kaydediliyor || !(state.onizleme?.hazir);

    const limitDolu = !state.id || GARDEN_IDS.length >= BAHCE_SINIRI;
    if (limitDolu) {
      el.limitUyari.textContent = `En fazla ${BAHCE_SINIRI} bahçe tanımlanabilir. Kaydetmek için önce bir bahçeyi silin.`;
      el.limitUyari.classList.remove("hidden");
    } else {
      el.limitUyari.textContent = "";
      el.limitUyari.classList.add("hidden");
    }
  }

  function arayuzuGuncelle() {
    el.adim1.classList.toggle("hidden", state.adim !== 1);
    el.adim2.classList.toggle("hidden", state.adim !== 2);
    el.adim3.classList.toggle("hidden", state.adim !== 3);
    el.adim4.classList.toggle("hidden", state.adim !== 4);
    el.geriBtn.classList.toggle("hidden", state.adim === 1);
    el.ileriBtn.classList.toggle("hidden", state.adim === 4);
    el.kaydetBtn.classList.toggle("hidden", state.adim !== 4);
    guncelleDugmeler();
  }

  function adimDegistir(hedef) {
    if (hedef === state.adim || hedef < 1 || hedef > 4) return;
    if (hedef > state.adim) {
      if (state.adim === 2 && !sinirHesapla().field) return;
      if (state.adim === 3 && !ayarlariDogrula()) return;
    }
    if (state.adim === 4) onizlemeyiTemizle();

    state.adim = hedef;
    if (state.sinirlar.length) sinirCiz();
    else sinirGuncelle();
    if (hedef === 4) onizlemeHesapla();
    arayuzuGuncelle();
  }

  el.geriBtn.addEventListener("click", () => {
    if (state.kaydediliyor) return;
    adimDegistir(state.adim - 1);
  });

  el.ileriBtn.addEventListener("click", () => {
    if (state.kaydediliyor) return;
    if (state.adim === 2 && !sinirHesapla().field) return;
    if (state.adim === 3 && !ayarlariDogrula()) return;
    adimDegistir(state.adim + 1);
  });

  /* ================================================================
   * KAYDET
   * ================================================================ */

  async function kaydet() {
    if (state.kaydediliyor) return;
    const o = state.onizleme;
    if (state.adim !== 4 || !o?.hazir) return;
    if (!state.id) {
      toast(`En fazla ${BAHCE_SINIRI} bahçe tanımlanabilir.`, "warn");
      return;
    }

    const ad = state.ayarlar.ad.trim().slice(0, 40);
    const rowCounts = Array.from({ length: o.rows }, () => 0);
    const rowStarts = Array.from({ length: o.rows }, () => 1);
    const enKucukSutun = Array.from({ length: o.rows }, () => Infinity);
    for (const n of o.noktalar) {
      const r = n.sira - 1;
      rowCounts[r] += 1;
      if (n.sutun < enKucukSutun[r]) enKucukSutun[r] = n.sutun;
    }
    for (let r = 0; r < o.rows; r++) {
      rowStarts[r] = Number.isFinite(enKucukSutun[r]) ? enKucukSutun[r] : 1;
    }

    const def = {
      id: state.id,
      name: ad,
      rows: o.rows,
      cols: o.cols,
      rowCounts,
      rowStarts,
      dir: { top: "KUZEY", bottom: "GÜNEY", left: "BATI", right: "DOĞU" },
      roadAfterRow: 0,
      field: {
        origin: { lat: o.field.origin.lat, lng: o.field.origin.lng },
        corners: o.field.corners.map((c) => ({ lat: c.lat, lng: c.lng }))
      }
    };

    state.kaydediliyor = true;
    guncelleDugmeler();

    try {
      await store.createGarden(def, o.kodlar);
      toast(`${def.name} oluşturuldu (${o.noktalar.length} ağaç).`, "ok");
      location.hash = `#/bahce/${def.id}`;
    } catch (err) {
      state.kaydediliyor = false;
      guncelleDugmeler();
      toast(err?.message || "Bahçe kaydedilemedi.", "err");
    }
  }

  el.kaydetBtn.addEventListener("click", kaydet);

  /* ================================================================
   * BAŞLANGIÇ / TEMİZLİK
   * ================================================================ */

  sinirGuncelle();
  ayarlariDogrula();
  arayuzuGuncelle();

  return function temizle() {
    state.yokEdildi = true;
    state.aramaJetonu++;
    window.removeEventListener("offline", cevrimdisiOldu);
    window.removeEventListener("online", cevrimiciOldu);
    try { map.remove(); } catch { /* önemsiz */ }
  };
}

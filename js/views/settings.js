/**
 * views/settings.js — Ayarlar
 * ------------------------------------------------------------------
 * Bu ekran uygulamanın "yönetim odası"dır:
 *   - Hesap bilgisi (yerel kullanıcı adı) ve sıfırlama
 *   - Görünüm (tema)
 *   - Eski sürümden veri aktarma
 *   - Yedek al / yedekten geri yükle
 *   - Uygulamayı telefona kurma
 *   - Depolama bilgisi
 *
 * Veriyle ilgili her işlem store.js üzerinden yapılır; burada
 * localStorage'a doğrudan YAZILMAZ. (Tek istisna: eski prototip
 * verisinin kaç kayıt içerdiğini SAYMAK için yapılan salt-okuma.)
 */

import * as store from "../store.js";
import {
  esc, toast, confirmDialog, promptDialog,
  downloadFile, todayLocalIso, debounce
} from "../util.js";
import {
  getTheme, setTheme,
  canInstall, promptInstall, onInstallChange, isStandalone
} from "../app.js";
import { fmtBytes } from "../photos.js";
import { totalTrees } from "../layout.js";

/** Eski prototip verisinin anahtarı (yalnızca saymak için okunur) */
const ESKI_ANAHTAR = "fistikDB";

/**
 * Eski sürümde kaç kayıt var? (bozuk veri uygulamayı çökertmesin)
 * @returns {{agac:number, faaliyet:number}|null}
 */
function eskiVeriOzeti() {
  let ham = null;
  try { ham = localStorage.getItem(ESKI_ANAHTAR); } catch { return null; }
  if (!ham) return null;
  try {
    const v = JSON.parse(ham);
    const agac = v?.trees && typeof v.trees === "object" ? Object.keys(v.trees).length : 0;
    const faaliyet = Array.isArray(v?.activities) ? v.activities.length : 0;
    if (!agac && !faaliyet) return null;
    return { agac, faaliyet };
  } catch {
    // Bozuk veri: kullanıcıya yine de haber verelim
    return { agac: 0, faaliyet: 0, bozuk: true };
  }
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
  container.innerHTML = `
    <div class="sayfa-basi">
      <h1>Ayarlar</h1>
      <p>Hesap, veri saklama, yedekleme ve görünüm ayarları.</p>
    </div>

    <section class="panel" id="pHesap" aria-labelledby="hHesap">
      <div class="bolum-basi"><h2 id="hHesap">Hesap</h2></div>
      <div id="hesapIcerik"></div>
    </section>

    <section class="panel" aria-labelledby="hTema">
      <div class="bolum-basi"><h2 id="hTema">Görünüm</h2></div>
      <div class="ayar-satir">
        <span class="ayar-bilgi">
          <span class="ayar-ad">Tema</span>
          <span class="ayar-aciklama">Güneşte "Açık", akşam "Koyu" daha rahat okunur.</span>
        </span>
        <span class="ayar-eylem">
          <span class="segment" id="temaSegment" role="group" aria-label="Tema seçimi">
            <button type="button" data-tema="system">Sistem</button>
            <button type="button" data-tema="light">Açık</button>
            <button type="button" data-tema="dark">Koyu</button>
          </span>
        </span>
      </div>
    </section>

    <section class="panel hidden" id="pEski" aria-labelledby="hEski">
      <div class="bolum-basi"><h2 id="hEski">Eski sürümdeki veriler</h2></div>
      <div id="eskiIcerik"></div>
    </section>

    <section class="panel" aria-labelledby="hYedek">
      <div class="bolum-basi"><h2 id="hYedek">Yedekleme</h2></div>
      <div class="kutu kutu-uyari">
        <strong>Verinizi ara sıra yedekleyin.</strong>
        Telefon değişirse, tarayıcı verileri temizlenirse veya bir kaza olursa
        yedek dosyası olmadan kayıtlar geri getirilemez.
      </div>
      <div class="ayar-satir">
        <span class="ayar-bilgi">
          <span class="ayar-ad">Yedek al</span>
          <span class="ayar-aciklama">Bütün ağaçlar, geçmiş, hastalık kayıtları,
            fotoğraflar ve faaliyetler tek bir JSON dosyasına indirilir.</span>
        </span>
        <span class="ayar-eylem">
          <button type="button" class="btn btn-primary" id="yedekAl">⬇️ Yedek al</button>
        </span>
      </div>
      <div class="ayar-satir">
        <span class="ayar-bilgi">
          <span class="ayar-ad">Yedekten geri yükle</span>
          <span class="ayar-aciklama">Dosyadaki kayıtlar mevcut verinin ÜZERİNE eklenir;
            aynı ağacın alanları yedekteki değerlerle güncellenir.</span>
        </span>
        <span class="ayar-eylem">
          <button type="button" class="btn" id="yedekYukle">⬆️ Dosya seç</button>
          <input type="file" id="yedekDosya" class="gizli-dosya"
                 accept="application/json,.json" tabindex="-1" aria-hidden="true">
        </span>
      </div>
    </section>

    <section class="panel" aria-labelledby="hKur">
      <div class="bolum-basi"><h2 id="hKur">Uygulamayı telefona kur</h2></div>
      <div id="kurIcerik"></div>
    </section>

    <section class="panel" aria-labelledby="hDepo">
      <div class="bolum-basi"><h2 id="hDepo">Depolama</h2></div>
      <div id="depoIcerik"></div>
    </section>`;

  /* ================================================================
   * 1) HESAP
   * ============================================================== */

  function hesabiCiz() {
    const kap = container.querySelector("#hesapIcerik");
    const u = store.currentUser();

    if (!u) {
      kap.innerHTML = `<div class="empty-state"><p class="mb-0">Oturum bilgisi bulunamadı.</p></div>`;
      return;
    }

    const bas = (u.displayName || "?").trim()[0] || "?";

    kap.innerHTML = `
      <div class="uye-satir mb-3">
        <span class="avatar-btn" aria-hidden="true">${esc(bas.toLocaleUpperCase("tr-TR"))}</span>
        <span class="uye-orta">
          <span class="uye-ad">${esc(u.displayName || "Kullanıcı")}</span>
          <span class="uye-alt">Bu cihazda yerel kullanıcı</span>
        </span>
      </div>

      <div class="kutu kutu-bilgi">
        Bu cihazda gerçek bir hesap yoktur. Buraya yazdığınız isim, kayıtların
        "kim güncelledi" bilgisinde görünür.
      </div>

      <div class="btn-row">
        <button type="button" class="btn" id="adDegistir">✏️ Adı değiştir</button>
        <button type="button" class="btn btn-danger" id="cikisYap">Kullanıcıyı sıfırla</button>
      </div>`;

    kap.querySelector("#adDegistir")?.addEventListener("click", async () => {
      const yeni = await promptDialog("Kayıtlarda görünecek adınız:", u.displayName || "");
      if (yeni === null) return;
      const ad = yeni.trim();
      if (!ad) { toast("İsim boş olamaz.", "warn"); return; }
      try {
        await store.registerEmail(u.email || "", "", ad);
        toast("İsim güncellendi.", "ok");
        hesabiCiz();
      } catch (err) {
        console.error("[ayarlar] İsim güncellenemedi:", err);
        toast(err?.message || "İsim güncellenemedi.", "err");
      }
    });

    kap.querySelector("#cikisYap")?.addEventListener("click", async () => {
      const soru = "Bu cihazdaki kullanıcı adı sıfırlansın mı? Bahçe kayıtlarınız SİLİNMEZ.";
      if (!(await confirmDialog(soru, { okText: "Evet", cancelText: "Vazgeç" }))) return;
      try {
        await store.signOutUser();
        toast("Kullanıcı bilgisi sıfırlandı.", "ok");
        hesabiCiz();
      } catch (err) {
        console.error("[ayarlar] Çıkış hatası:", err);
        toast(err?.message || "Çıkış yapılamadı.", "err");
      }
    });
  }

  /* ================================================================
   * 2) TEMA
   * ============================================================== */

  const temaSegment = container.querySelector("#temaSegment");

  function temayiIsaretle() {
    const secili = getTheme();
    temaSegment.querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.tema === secili));
    });
  }

  temaSegment.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tema]");
    if (!b) return;
    setTheme(b.dataset.tema);
    temayiIsaretle();
  });

  temayiIsaretle();

  /* ================================================================
   * 3) ESKİ VERİYİ İÇE AKTAR
   * ============================================================== */

  function eskiVeriyiCiz() {
    const panel = container.querySelector("#pEski");
    const kap = container.querySelector("#eskiIcerik");

    if (!store.hasLegacyData()) { panel.classList.add("hidden"); return; }
    const ozet = eskiVeriOzeti();
    panel.classList.remove("hidden");

    const aktarildi = store.legacyImported?.() === true;

    kap.innerHTML = `
      <div class="kutu kutu-bilgi">
        <strong>Eski sürümün kayıtları bu cihazda duruyor.</strong>
        ${ozet && !ozet.bozuk
          ? `<b>${ozet.agac}</b> ağaç, <b>${ozet.faaliyet}</b> faaliyet bulundu.`
          : "Kayıtlar okunabilir durumda değil; yine de aktarmayı deneyebilirsiniz."}
      </div>
      ${aktarildi ? `<div class="kutu kutu-tamam">Bu veriler daha önce bir kez aktarıldı.
        Tekrar aktarırsanız kayıtlar üst üste eklenebilir.</div>` : ""}
      <p class="dim">Aktarma sırasında eski kayıtlar SİLİNMEZ; yerinde durmaya devam eder.
        Ağaç kartlarındaki fotoğraflar çok büyükse bazıları aktarılamayabilir.</p>
      <button type="button" class="btn btn-primary" id="eskiAktar">📥 Eski verileri içe aktar</button>`;

    kap.querySelector("#eskiAktar").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const onay = await confirmDialog(
        "Eski sürümdeki kayıtlar bu uygulamaya aktarılsın mı?",
        { okText: "Aktar", cancelText: "Vazgeç" }
      );
      if (!onay) return;

      btn.disabled = true;
      const eski = btn.textContent;
      btn.textContent = "Aktarılıyor…";
      try {
        const sonuc = await store.importLegacy();
        toast(`${sonuc.trees} ağaç, ${sonuc.activities} faaliyet aktarıldı.`, "ok");
        eskiVeriyiCiz();
        depoyuCiz();
      } catch (err) {
        console.error("[ayarlar] Eski veri aktarılamadı:", err);
        toast(err?.message || "Eski veriler aktarılamadı.", "err");
      } finally {
        btn.disabled = false;
        btn.textContent = eski;
      }
    });
  }

  /* ================================================================
   * 7) YEDEK AL / GERİ YÜKLE
   * ============================================================== */

  const yedekAlBtn = container.querySelector("#yedekAl");
  const yedekYukleBtn = container.querySelector("#yedekYukle");
  const yedekDosya = container.querySelector("#yedekDosya");

  yedekAlBtn.addEventListener("click", async () => {
    yedekAlBtn.disabled = true;
    const eski = yedekAlBtn.textContent;
    yedekAlBtn.textContent = "Hazırlanıyor…";
    try {
      // Çok ağaçlı bahçelerde yedek alma uzun sürebilir: kullanıcı ilerlemeyi görsün
      const veri = await store.exportBackup((yuzde, bilgi) => {
        yedekAlBtn.textContent = `Hazırlanıyor… %${yuzde}${bilgi ? " · " + bilgi : ""}`;
      });
      const ad = `fistik-yedek-${todayLocalIso()}.json`;
      downloadFile(ad, JSON.stringify(veri), "application/json;charset=utf-8");
      toast(`Yedek indirildi: ${ad}`, "ok");
    } catch (err) {
      console.error("[ayarlar] Yedek alınamadı:", err);
      toast(err?.message || "Yedek alınamadı.", "err");
    } finally {
      yedekAlBtn.disabled = false;
      yedekAlBtn.textContent = eski;
    }
  });

  yedekYukleBtn.addEventListener("click", () => yedekDosya.click());

  yedekDosya.addEventListener("change", async () => {
    const dosya = yedekDosya.files && yedekDosya.files[0];
    yedekDosya.value = "";                    // aynı dosya tekrar seçilebilsin
    if (!dosya) return;

    let metin;
    try {
      metin = await dosyaOku(dosya);
    } catch (err) {
      console.error("[ayarlar] Dosya okunamadı:", err);
      toast("Dosya okunamadı. Başka bir dosya deneyin.", "err");
      return;
    }

    let veri;
    try {
      veri = JSON.parse(metin);
    } catch (err) {
      console.error("[ayarlar] Yedek bozuk:", err);
      toast("Bu dosya geçerli bir yedek değil (JSON okunamadı).", "err");
      return;
    }

    let dogrulanmis;
    try {
      dogrulanmis = store.dogrulaYedek(veri);
    } catch (err) {
      console.error("[ayarlar] Yedek doğrulanamadı:", err);
      toast(err?.message || "Yedek dosyası okunamadı.", "err");
      return;
    }
    const ozet = dogrulanmis.ozet;

    const onay = await confirmDialog(
      `Yedekte ${ozet.trees} ağaç, ${ozet.activities} faaliyet ve ${ozet.photos} fotoğraf var.` +
      (ozet.skipped ? ` ${ozet.skipped} kayıt atlanacak.` : "") +
      ` Bu kayıtlar mevcut verinin üzerine yüklensin mi?`,
      { okText: "Yükle", cancelText: "Vazgeç", danger: true }
    );
    if (!onay) return;

    yedekYukleBtn.disabled = true;
    const eskiMetin = yedekYukleBtn.textContent;
    yedekYukleBtn.textContent = "Yükleniyor…";
    try {
      const sonuc = await store.importBackup(veri);
      const atlanan = sonuc?.skipped ? ` (${sonuc.skipped} kayıt atlandı)` : "";
      toast(`${sonuc.trees} ağaç, ${sonuc.activities} faaliyet, ${sonuc.photos} fotoğraf geri yüklendi${atlanan}.`, "ok");
      depoyuCiz();
    } catch (err) {
      console.error("[ayarlar] Yedek yüklenemedi:", err);
      toast(err?.message || "Yedek yüklenemedi.", "err");
    } finally {
      yedekYukleBtn.disabled = false;
      yedekYukleBtn.textContent = eskiMetin;
    }
  });

  /** Dosyayı metin olarak okur; hata durumunda söz (promise) reddedilir. */
  function dosyaOku(dosya) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ""));
      r.onerror = () => reject(r.error || new Error("Dosya okunamadı."));
      r.onabort = () => reject(new Error("Dosya okuma iptal edildi."));
      r.readAsText(dosya);
    });
  }

  /* ================================================================
   * 8) TELEFONA KUR
   * ============================================================== */

  function kurulumuCiz() {
    const kap = container.querySelector("#kurIcerik");

    if (isStandalone()) {
      kap.innerHTML = `<div class="kutu kutu-tamam">
        <strong>Uygulama kurulu.</strong>
        Şu anda ana ekrandaki kısayoldan çalışıyorsunuz.</div>`;
      return;
    }

    if (canInstall()) {
      kap.innerHTML = `
        <div class="ayar-satir">
          <span class="ayar-bilgi">
            <span class="ayar-ad">Ana ekrana ekle</span>
            <span class="ayar-aciklama">Uygulama tarayıcı sekmesi yerine kendi
              simgesiyle açılır; tarlada daha hızlı erişirsiniz.</span>
          </span>
          <span class="ayar-eylem">
            <button type="button" class="btn btn-primary" id="kurBtn">📲 Telefona kur</button>
          </span>
        </div>`;
      kap.querySelector("#kurBtn").addEventListener("click", async () => {
        const kabul = await promptInstall();
        if (!kabul) toast("Kurulum yapılmadı. İstediğiniz zaman tekrar deneyebilirsiniz.", "info");
        kurulumuCiz();
      });
      return;
    }

    kap.innerHTML = `
      <p class="dim">Tarayıcınız şu an kurulum penceresi açmıyor. Elle ekleyebilirsiniz:</p>
      <ul class="adimlar">
        <li><b>iPhone (Safari):</b> Paylaş düğmesi → “Ana Ekrana Ekle”.</li>
        <li><b>Android (Chrome):</b> Sağ üstteki ⋮ menüsü → “Uygulamayı yükle”.</li>
      </ul>`;
  }

  /* ================================================================
   * 9) DEPOLAMA BİLGİSİ
   * ============================================================== */

  let depoTahminiDenendi = false;

  function depoyuCiz() {
    const kap = container.querySelector("#depoIcerik");
    if (!kap) return;   // görünüm bu arada başka ekranla değişmiş olabilir
    const b = store.storageInfo() || {};

    // Cihaz tahmini henüz gelmediyse bir kez iste; gelince paneli tazele.
    if ((b.deviceUsedBytes === null || b.deviceUsedBytes === undefined)
      && !depoTahminiDenendi) {
      depoTahminiDenendi = true;
      store.refreshStorageInfo()
        .then(() => {
          if (container.isConnected && container.querySelector("#depoIcerik")) depoyuCiz();
        })
        .catch((err) => {
          console.warn("[ayarlar] Depolama bilgisi tazelenemedi:", err);
        });
    }

    const satirlar = [
      ["Haritadaki toplam ağaç", String(b.totalTrees ?? totalTrees())],
      ["Kayıt açılmış ağaç", String(b.treeCount ?? 0)]
    ];

    if (b.deviceUsedBytes !== null && b.deviceUsedBytes !== undefined) {
      satirlar.push(["Bu cihazda kullanılan yer", fmtBytes(b.usedBytes || 0)]);
    }
    if ((b.photoBytes || 0) > 0) {
      satirlar.push(["Bunun fotoğraflara ayrılanı", fmtBytes(b.photoBytes)]);
    }

    kap.innerHTML = `
      <dl class="bilgi-liste">
        ${satirlar.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}
      </dl>
      <p class="dim mt-3 mb-0">
        Kayıtlar bu cihazın tarayıcı veritabanında tutulur. Fotoğraflar
        küçültülüp sıkıştırılarak cihazda saklanır. Kullanılabilir alanı
        tarayıcı yönetir; düzenli yedek almanız önerilir.</p>`;
  }

  /* ================================================================
   * KUR & ABONELİKLER
   * ============================================================== */

  hesabiCiz();
  eskiVeriyiCiz();
  kurulumuCiz();
  depoyuCiz();

  // Ağaç sayısı değişince depolama bilgisi güncel kalsın
  const depoTazele = debounce(depoyuCiz, 300);
  const agacCikis = store.subscribeTrees(() => depoTazele());

  // Oturum değişirse (kullanıcı sıfırlandı, isim güncellendi) hesap kutusu tazelensin.
  const authCikis = store.onAuth(() => {
    hesabiCiz();
  });

  // Kurulabilirlik durumu sonradan da değişebilir
  const kurulumCikis = onInstallChange(() => kurulumuCiz());

  return function temizle() {
    depoTazele.cancel?.();
    agacCikis?.();
    authCikis?.();
    kurulumCikis?.();
  };
}

/**
 * sw.js — Service Worker (çevrimdışı çalışma katmanı)
 * ==================================================================
 *
 * NE İŞE YARAR?
 *   Tarlada internet çekmediğinde uygulamanın yine de açılmasını
 *   sağlar. Uygulamanın "kabuğu" (index.html, css, js, ikonlar)
 *   telefonun kendi hafızasına alınır.
 *
 * KURAL:
 *   - Aynı kaynaktan gelen GET istekleri bu sürümün önbelleğinden verilir.
 *   - Sayfa istekleri (HTML) önce bu sürümün kabuk önbelleğinden verilir;
 *     önbellekte yoksa ağdan alınır ve önbelleğe yazılır.
 *   - Başka kaynağa giden isteklere karışılmaz.
 *
 * SÜRÜM YÜKSELTME:
 *   ELLE YAPILIR: aşağıdaki CACHE_VERSION değeri değiştirilir. Bir dosya
 *   değiştiğinde sürüm de değişmeli ki tarayıcı yeni kabuğu kursun.
 *
 * TUTARLILIK:
 *   Bir sürümün bütün dosyaları (html, css, js) kurulumda birlikte
 *   indirilir ve o sürüm boyunca önbellekten verilir. Yeni sürüm hazır
 *   olunca sayfaya haber verilir, kullanıcı "Güncelle" deyince (ya da
 *   uygulamayı kapatıp açınca) geçilir.
 */

/* ==================================================================
 * 1) SÜRÜM VE ÖNBELLEK ADLARI
 * ================================================================ */

/** Sürüm yükseltmek için bu değeri elle değiştirin. */
const CACHE_VERSION = "s-firebase-siz-21";

/** Uygulama kabuğu önbelleği (sürüm değişince yenisi kurulur). */
const KABUK_CACHE = `fistik-kabuk-${CACHE_VERSION}`;

/** Bu service worker'a ait tüm önbellekler bu ön ekle başlar. */
const ONEK = "fistik-";

/** Silinmemesi gereken önbellekler. */
const KORUNAN = [KABUK_CACHE];


/* ==================================================================
 * 2) UYGULAMA KABUĞU — kurulumda indirilecek dosyalar
 *    (proje kökündeki gerçek dosyalara göre yazılmıştır)
 * ================================================================ */

const KABUK_DOSYALARI = [
  "./",
  "./index.html",
  "./manifest.webmanifest",

  // Stil dosyalarının HEPSİ — biri eksik kalırsa uygulama çevrimdışı
  // açıldığında biçimsiz görünür.
  "./css/base.css",
  "./css/shell.css",
  "./css/map.css",
  "./css/card.css",
  "./css/reports.css",
  "./css/wizard.css",
  "./css/fieldMap.css",
  "./css/tasarim.css",

  // Çekirdek betikler
  "./js/app.js",
  "./js/util.js",
  "./js/layout.js",
  "./js/planting.js",
  "./js/field.js",
  "./js/diseases.js",
  "./js/photos.js",
  "./js/db.js",
  "./js/backup.js",
  "./js/store.js",
  "./js/backends/local-backend.js",

  // Görünümler ihtiyaç anında (dinamik import ile) yüklenir; çevrimdışı
  // da açılabilmeleri için kurulumda önbelleğe alınırlar.
  "./js/views/home.js",
  "./js/views/gardens.js",
  "./js/views/map.js",
  "./js/views/treeCard.js",
  "./js/views/trees.js",
  "./js/views/calendar.js",
  "./js/views/notes.js",
  "./js/views/help.js",
  "./js/views/activity.js",
  "./js/views/reports.js",
  "./js/views/settings.js",
  "./js/views/gardenWizard.js",
  "./js/views/fieldMap.js",
  "./js/views/diagnosis.js",

  // Harita kütüphanesi (proje içinde, CDN yok)
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/images/marker-icon.png",
  "./vendor/leaflet/images/marker-icon-2x.png",
  "./vendor/leaflet/images/marker-shadow.png",
  "./vendor/leaflet/images/layers.png",
  "./vendor/leaflet/images/layers-2x.png",

  "./icons/icon-512.png",
  "./icons/icon-192.png",
  "./icons/icon-maskable-512.png",
  "./icons/icon-maskable-192.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/favicon-16.png"
];


/* ==================================================================
 * 3) YARDIMCILAR
 * ================================================================ */

/** İstek bir sayfa açılışı mı? (adres çubuğuna girme, uygulamayı açma) */
function sayfaIstegiMi(request) {
  return (
    request.mode === "navigate" ||
    (request.method === "GET" &&
      (request.headers.get("accept") || "").includes("text/html"))
  );
}


/* ==================================================================
 * 4) KURULUM — kabuğu önbelleğe al
 * ================================================================ */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(KABUK_CACHE);

      // Dosyaları TEK TEK ekliyoruz. cache.addAll() kullanılsaydı
      // tek bir dosya bulunamadığında kurulumun tamamı iptal olur ve
      // uygulama çevrimdışı hiç açılmazdı.
      await Promise.all(
        KABUK_DOSYALARI.map(async (yol) => {
          try {
            // cache: "reload" → tarayıcının eski kopyasını değil,
            // sunucudaki güncel dosyayı alır.
            const istek = new Request(yol, { cache: "reload" });
            const cevap = await fetch(istek);
            if (cevap && cevap.ok) {
              await cache.put(yol, cevap);
            } else {
              console.warn("[sw] Önbelleğe alınamadı:", yol, cevap && cevap.status);
            }
          } catch (e) {
            console.warn("[sw] Önbelleğe alınamadı:", yol, e && e.message);
          }
        })
      );

      // Zaten çalışan bir sürüm var mı? Varsa bu bir GÜNCELLEMEDİR:
      // sayfayı zorla yenilemek yerine haber veriyoruz, kullanıcı
      // uygun bir anda "Güncelle" deyince devreye gireceğiz.
      const guncellemeMi = Boolean(self.registration && self.registration.active);
      if (guncellemeMi) {
        await tumSayfalaraHaberVer({
          type: "YENI_SURUM_HAZIR",
          version: CACHE_VERSION
        });
      } else {
        // İlk kurulum: bekletmeye gerek yok.
        await self.skipWaiting();
      }
    })()
  );
});


/* ==================================================================
 * 5) ETKİNLEŞME — eski önbellekleri temizle
 * ================================================================ */

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const adlar = await caches.keys();
      await Promise.all(
        adlar
          // "fistik-..." ile başlayıp bu sürüme ait olmayan her önbellek
          // silinir (ör. eski kurulumdan kalan fistik-sdk-v1).
          .filter((ad) => ad.startsWith(ONEK) && !KORUNAN.includes(ad))
          .map((ad) => caches.delete(ad))
      );

      // Sayfa artık önbellekten açıldığı için ön-yükleme kullanılmıyor.
      // Eski sürüm açtıysa kapatılır (yoksa her açılışta boşa istek gider).
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.disable();
        } catch (_) { /* önemli değil */ }
      }

      // Açık sekmeleri hemen bu sürüme bağla
      await self.clients.claim();

      await tumSayfalaraHaberVer({
        type: "SURUM_ETKIN",
        version: CACHE_VERSION
      });
    })()
  );
});


/* ==================================================================
 * 6) İSTEK YAKALAMA
 * ================================================================ */

self.addEventListener("fetch", (event) => {
  const request = event.request;

  // Sadece GET. POST/PUT gibi istekler önbelleğe alınmaz.
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }

  // http(s) dışındaki şemalara (chrome-extension: vb.) karışma
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Başka kaynağa giden isteklere HİÇ KARIŞMA
  if (url.origin !== self.location.origin) return;

  // Sayfa açılışı (HTML) → önce bu sürümün kabuk önbelleği
  if (sayfaIstegiMi(request)) {
    event.respondWith(sayfaAc(request));
    return;
  }

  // Aynı kaynaktan gelen diğer GET istekleri → bu sürümün önbelleği
  event.respondWith(surumdenVer(request));
});


/* ------------------------------------------------------------------
 * Strateji A — SAYFA (HTML, önbellek öncelikli)
 * Önce bu sürümün kabuk önbelleğindeki index.html verilir. Önbellekte
 * yoksa sayfa ağdan alınır ve önbelleğe yazılır. Ağ yoksa ve önbellekte
 * de yoksa çevrimdışı sayfası döner.
 * ---------------------------------------------------------------- */
async function sayfaAc(request) {
  const cache = await caches.open(KABUK_CACHE);

  const kayitli =
    (await cache.match("./index.html")) ||
    (await cache.match("./"));
  if (kayitli) return kayitli;

  try {
    const cevap = await fetch(request, { cache: "no-cache" });
    if (cevap && cevap.ok) {
      cache.put("./index.html", cevap.clone()).catch(() => {});
      return cevap;
    }
    if (cevap) return cevap;
  } catch (_) { /* çevrimdışı: aşağıda 503 döner */ }

  return new Response(
    cevrimdisiSayfasi(),
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}


/* ------------------------------------------------------------------
 * Strateji B — SÜRÜMDEN VER (css/js/ikonlar)
 * Kurulumda indirilen kopya verilir; arkada tek tek TAZELENMEZ (sürüm
 * karışmasın). Listede olmayan bir dosya ilk istendiğinde ağdan alınıp
 * bu sürümün önbelleğine eklenir.
 * ---------------------------------------------------------------- */
async function surumdenVer(request) {
  const cache = await caches.open(KABUK_CACHE);
  const kayitli = await cache.match(request, { ignoreSearch: true });
  if (kayitli) return kayitli;

  try {
    // Tarayıcının kendi (1 saatlik) önbelleğindeki eski kopyayı değil,
    // sunucudaki güncel dosyayı al
    const cevap = await fetch(request, { cache: "no-cache" });
    if (cevap && cevap.ok && cevap.type !== "opaque") {
      cache.put(request, cevap.clone()).catch(() => {});
    }
    return cevap;
  } catch (_) {
    return new Response("", { status: 504, statusText: "Çevrimdışı" });
  }
}


/* ==================================================================
 * 7) SAYFA İLE HABERLEŞME
 * ================================================================ */

/** Açık tüm sekmelere mesaj gönderir. */
async function tumSayfalaraHaberVer(mesaj) {
  const sayfalar = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true
  });
  for (const sayfa of sayfalar) {
    try { sayfa.postMessage(mesaj); } catch (_) { /* yoksay */ }
  }
}

self.addEventListener("message", (event) => {
  const veri = event.data;
  const tur = typeof veri === "string" ? veri : veri && veri.type;

  // Sayfa "güncellemeyi şimdi uygula" dedi
  if (tur === "SKIP_WAITING" || tur === "GUNCELLE") {
    self.skipWaiting();
    return;
  }

  // Sayfa sürüm numarasını soruyor
  if (tur === "SURUM_SOR") {
    const port = event.ports && event.ports[0];
    const cevap = { type: "SURUM", version: CACHE_VERSION };
    if (port) port.postMessage(cevap);
    else tumSayfalaraHaberVer(cevap);
    return;
  }
});


/* ==================================================================
 * 8) İNTERNET YOKKEN VE ÖNBELLEK DE BOŞKEN GÖSTERİLEN SAYFA
 * ================================================================ */

function cevrimdisiSayfasi() {
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bağlantı yok</title>
<style>
 body{margin:0;font-family:system-ui,Arial,sans-serif;background:#f4f7f2;color:#202820;
      display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}
 .kutu{background:#fff;border-radius:16px;padding:28px;max-width:420px;
       box-shadow:0 2px 14px rgba(0,0,0,.08);text-align:center}
 h1{font-size:20px;margin:0 0 10px;color:#2f6b3b}
 p{line-height:1.6;margin:0 0 16px}
 button{background:#2f6b3b;color:#fff;border:0;border-radius:10px;
        padding:12px 20px;font-size:16px;cursor:pointer}
</style></head><body>
<div class="kutu">
  <h1>Uygulama açılamadı</h1>
  <p>İnternet bağlantısı yok ve uygulama bu telefona henüz tam olarak
     kaydedilmemiş. Bir kez internete bağlanıp uygulamayı açtıktan sonra
     tarlada internetsiz de çalışacaktır.</p>
  <button onclick="location.reload()">Tekrar dene</button>
</div>
</body></html>`;
}

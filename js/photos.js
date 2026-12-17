/**
 * photos.js — Fotoğraf küçültme ve sıkıştırma
 * ------------------------------------------------------------------
 * Telefonla çekilen bir fotoğraf 3-6 MB olabilir. Bu haliyle
 * saklanırsa:
 *   - cihaz depolaması ve IndexedDB kotasını tek fotoğrafta doldurur,
 *   - MAX_PHOTO_BYTES (900 KB) sınırını aşar ve kayıt reddedilir.
 *
 * Bu yüzden her fotoğraf kaydedilmeden ÖNCE burada:
 *   1. En uzun kenarı maxEdge'e indirilir,
 *   2. JPEG olarak sıkıştırılır,
 *   3. Hâlâ büyükse kalite kademe kademe düşürülür,
 *   4. Kalite dibe vurduysa boyut da küçültülüp tekrar denenir.
 *
 * EXIF yönü: Telefonlar fotoğrafı çoğu zaman yan çekip "yönü şu"
 * diye bir etiket koyar. createImageBitmap(..., {imageOrientation:
 * 'from-image'}) bu etikete uyar; yoksa fotoğraf yan kaydedilirdi.
 */

/** JPEG üretiyoruz: hem küçük hem her yerde açılıyor */
const MIME = "image/jpeg";

/** Kalite merdiveni — sırayla denenir */
const KALITE_KADEMELERI = [0.72, 0.62, 0.52, 0.44, 0.36, 0.3];

/** Boyut küçültme merdiveni (maxEdge çarpanı) */
const BOYUT_KADEMELERI = [1, 0.8, 0.62, 0.5];

/**
 * data:URL'in yaklaşık kaç bayt olduğunu hesaplar.
 * base64, 4 karakterde 3 bayt taşır; sondaki "=" dolgu sayılmaz.
 * @param {string} dataUrl
 * @returns {number}
 */
export function dataUrlBytes(dataUrl) {
  if (typeof dataUrl !== "string") return 0;
  const i = dataUrl.indexOf(",");
  if (i === -1) return 0;
  const b64 = dataUrl.slice(i + 1);
  const dolgu = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - dolgu);
}

/**
 * Girdiyi (File / Blob / data:URL metni) çizilebilir bir görsele çevirir.
 * @param {File|Blob|string} girdi
 * @returns {Promise<{kaynak:CanvasImageSource, w:number, h:number, kapat:Function}>}
 */
async function gorseliAc(girdi) {
  // data:URL metni geldiyse önce Blob'a çevir (eski yedekleri içe
  // aktarırken bu yol kullanılır)
  let blob = girdi;
  if (typeof girdi === "string") {
    if (!girdi.startsWith("data:image/")) {
      throw new Error("Geçersiz fotoğraf verisi.");
    }
    const yanit = await fetch(girdi);      // data: URL — ağ isteği değildir
    blob = await yanit.blob();
  }

  if (!(blob instanceof Blob)) {
    throw new Error("Fotoğraf dosyası okunamadı.");
  }
  if (blob.type && !blob.type.startsWith("image/")) {
    throw new Error("Seçilen dosya bir resim değil.");
  }

  // 1. Tercih: createImageBitmap — EXIF yönünü düzeltir, hızlıdır
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return {
        kaynak: bmp,
        w: bmp.width,
        h: bmp.height,
        kapat: () => bmp.close?.()
      };
    } catch {
      // Bazı eski tarayıcılar imageOrientation seçeneğini bilmez;
      // aşağıdaki yedek yola düşeriz.
    }
  }

  // 2. Yedek: <img> ile yükle (modern tarayıcılar burada da EXIF'e uyar)
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Fotoğraf açılamadı. Dosya bozuk olabilir."));
      el.src = url;
    });
    return {
      kaynak: img,
      w: img.naturalWidth || img.width,
      h: img.naturalHeight || img.height,
      kapat: () => URL.revokeObjectURL(url)
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Verilen ölçüde bir canvas hazırlar ve görseli üzerine çizer. */
function tuvaleCiz(kaynak, w, h) {
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  const ctx = cv.getContext("2d");
  // Küçültürken yumuşak sonuç
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // JPEG'de saydamlık yok; arkayı beyaz yapalım ki siyah lekeler olmasın
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(kaynak, 0, 0, cv.width, cv.height);
  return cv;
}

/**
 * Fotoğrafı saklanabilir boyuta indirir.
 *
 * @param {File|Blob|string} file  Dosya, Blob veya data:URL
 * @param {{maxEdge?:number, quality?:number, maxBytes?:number}} [ayar]
 * @returns {Promise<{dataUrl:string, w:number, h:number, bytes:number}>}
 */
export async function compressImage(file, ayar = {}) {
  const maxEdge = Number(ayar.maxEdge) > 0 ? Number(ayar.maxEdge) : 1280;
  const quality = Number(ayar.quality) > 0 ? Number(ayar.quality) : 0.72;
  const maxBytes = Number(ayar.maxBytes) > 0 ? Number(ayar.maxBytes) : 700000;

  const gorsel = await gorseliAc(file);

  try {
    if (!gorsel.w || !gorsel.h) {
      throw new Error("Fotoğrafın boyutları okunamadı.");
    }

    // İlk kalite denemesi kullanıcının verdiği değerden başlasın
    const kaliteler = [quality, ...KALITE_KADEMELERI.filter((q) => q < quality)];

    let sonuc = null;

    for (const carpan of BOYUT_KADEMELERI) {
      const hedefKenar = Math.max(320, Math.round(maxEdge * carpan));

      // Oranı koruyarak ölçekle (fotoğrafı asla büyütme)
      const olcek = Math.min(1, hedefKenar / Math.max(gorsel.w, gorsel.h));
      const w = Math.round(gorsel.w * olcek);
      const h = Math.round(gorsel.h * olcek);

      const cv = tuvaleCiz(gorsel.kaynak, w, h);

      for (const q of kaliteler) {
        const dataUrl = cv.toDataURL(MIME, q);
        const bytes = dataUrlBytes(dataUrl);

        // En son üretileni sakla: hiçbir kademe sınırın altına
        // inemezse en küçüğünü döndürürüz
        if (!sonuc || bytes < sonuc.bytes) {
          sonuc = { dataUrl, w, h, bytes };
        }
        if (bytes <= maxBytes) {
          return { dataUrl, w, h, bytes };
        }
      }
    }

    // Buraya düştüysek sınırın altına inemedik ama elimizdeki en
    // küçük sürümü veriyoruz; kaydeden taraf boyutu ayrıca kontrol eder.
    if (sonuc) {
      console.warn(
        `[photos] Fotoğraf hedef boyuta indirilemedi. ` +
        `Sonuç: ${Math.round(sonuc.bytes / 1024)} KB (hedef ${Math.round(maxBytes / 1024)} KB).`
      );
      return sonuc;
    }

    throw new Error("Fotoğraf sıkıştırılamadı.");
  } finally {
    gorsel.kapat?.();
  }
}

/**
 * Listelerde gösterilecek kare küçük resim üretir.
 * Görsel ortadan kırpılır (kenarları kesilir, oranı bozulmaz).
 *
 * @param {string} dataUrl  compressImage'in ürettiği data:URL
 * @param {number} [size=160]
 * @returns {Promise<string>} data:URL
 */
export async function makeThumb(dataUrl, size = 160) {
  const kenar = Number(size) > 0 ? Math.round(Number(size)) : 160;
  const gorsel = await gorseliAc(dataUrl);

  try {
    const { w, h } = gorsel;
    if (!w || !h) throw new Error("Küçük resim üretilemedi.");

    // Ortadan kare kırpma
    const kare = Math.min(w, h);
    const sx = Math.round((w - kare) / 2);
    const sy = Math.round((h - kare) / 2);

    const cv = document.createElement("canvas");
    cv.width = kenar;
    cv.height = kenar;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, kenar, kenar);
    ctx.drawImage(gorsel.kaynak, sx, sy, kare, kare, 0, 0, kenar, kenar);

    return cv.toDataURL(MIME, 0.6);
  } finally {
    gorsel.kapat?.();
  }
}

/**
 * Dosya seçiciden gelen bir dosyayı tek adımda kayda hazır hale getirir:
 * sıkıştırılmış görsel + küçük resim.
 *
 * @param {File|Blob|string} file
 * @param {{maxEdge?:number, quality?:number, maxBytes?:number, thumbSize?:number}} [ayar]
 * @returns {Promise<{dataUrl:string, thumb:string, w:number, h:number, bytes:number}>}
 */
export async function prepareForSave(file, ayar = {}) {
  const buyuk = await compressImage(file, ayar);
  const thumb = await makeThumb(buyuk.dataUrl, ayar.thumbSize || 160);
  return { ...buyuk, thumb };
}

/**
 * Bir metnin gerçekten resim data:URL'i olup olmadığını doğrular.
 * Kayıtlı veriden gelen src değerleri <img>'e verilmeden önce
 * buradan geçirilmelidir (bozuk/zararlı içerik engellenir).
 * @param {*} v
 * @returns {boolean}
 */
export function isImageDataUrl(v) {
  return typeof v === "string" && /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(v);
}

/**
 * <img src> için güvenli değer döndürür; geçersizse "" verir.
 * @param {*} v
 * @returns {string}
 */
export function safeImageSrc(v) {
  return isImageDataUrl(v) ? v : "";
}

/** Bayt sayısını "820 KB" gibi okunaklı metne çevirir. */
export function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

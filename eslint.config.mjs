/**
 * eslint.config.mjs — tanımsız değişken avcısı
 * ==================================================================
 * NEDEN VAR?
 *   "node --check" yalnızca SÖZDİZİMİNE bakar. Var olmayan bir
 *   değişkeni kullanmak sözdizimi hatası değildir; hata ancak o kod
 *   satırı tarayıcıda ÇALIŞTIĞINDA ortaya çıkar ve o ekran açılmaz.
 *   Nitekim "Bahçeler" sayfası tam olarak böyle bir yüzden
 *   (gardenTotal(id) — oysa değişkenin adı bahceId) açılmıyordu.
 *
 * NASIL ÇALIŞTIRILIR?  Proje klasöründe:
 *     npx eslint js sw.js
 *   Hiçbir çıktı vermezse temiz demektir.
 *
 * Bilerek DAR tutulmuştur: biçim/stil kuralları yok, yalnızca
 * uygulamayı gerçekten kıran hatalar. Ek paket kurulumu gerektirmez.
 */

/** Tarayıcıda ve service worker'da hazır bulunan isimler */
const tarayiciGloballeri = {
  window: "readonly", document: "readonly", navigator: "readonly",
  location: "readonly", history: "readonly", localStorage: "readonly",
  sessionStorage: "readonly", console: "readonly", fetch: "readonly",
  setTimeout: "readonly", clearTimeout: "readonly",
  setInterval: "readonly", clearInterval: "readonly",
  requestAnimationFrame: "readonly", cancelAnimationFrame: "readonly",
  queueMicrotask: "readonly", structuredClone: "readonly",
  Request: "readonly", Response: "readonly", Headers: "readonly",
  URL: "readonly", URLSearchParams: "readonly",
  TextEncoder: "readonly", TextDecoder: "readonly",
  btoa: "readonly", atob: "readonly", DOMParser: "readonly",
  Blob: "readonly", File: "readonly", FileReader: "readonly", FormData: "readonly",
  Image: "readonly", ImageBitmap: "readonly", createImageBitmap: "readonly",
  OffscreenCanvas: "readonly", AbortController: "readonly", AbortSignal: "readonly",
  Event: "readonly", CustomEvent: "readonly", Element: "readonly", Node: "readonly",
  HTMLElement: "readonly", DocumentFragment: "readonly", MutationObserver: "readonly",
  IntersectionObserver: "readonly", ResizeObserver: "readonly",
  matchMedia: "readonly", getComputedStyle: "readonly", alert: "readonly",
  caches: "readonly", indexedDB: "readonly", crypto: "readonly", performance: "readonly",
  // service worker (sw.js)
  self: "readonly", clients: "readonly", skipWaiting: "readonly",
  registration: "readonly", ExtendableEvent: "readonly", FetchEvent: "readonly"
};

export default [
  {
    files: ["**/*.js"],
    ignores: ["yedek/**", "node_modules/**"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: tarayiciGloballeri
    },
    rules: {
      "no-undef": "error",          // en önemlisi: tanımsız değişken
      "no-dupe-keys": "error",      // aynı nesnede iki kez aynı alan
      "no-dupe-args": "error",
      "no-const-assign": "error",
      "no-unreachable": "error",    // return'den sonra kalan ölü kod
      "no-self-assign": "error",
      "no-obj-calls": "error",
      "use-isnan": "error"
    }
  }
];

/**
 * views/reports.js — Raporlar ekranı  (#/rapor)
 * ------------------------------------------------------------------
 * NE YAPAR
 *   Tanımlı bahçelerdeki tüm ağaçları listeler, filtreler, sayar ve
 *   dışa aktarır. Grafikler harici kütüphane olmadan, saf SVG ile
 *   çizilir. Hiç bahçe yoksa boş durum paneli gösterilir.
 *
 * ESKİ SÜRÜMDE NE YANLIŞTI, BURADA NASIL DÜZELTİLDİ
 *   1. Eski rapor yalnızca "kaydı açılmış" ağaçları sayıyordu; büyük
 *      bahçede "Listelenen ağaç: 12" yazıyordu. Burada liste
 *      haritanın GEOMETRİSİNDEN üretilir (layout.allCodes), kaydı
 *      olmayan ağaç "Kayıtsız" durumuyla listeye girer. Böylece
 *      "bahçenin ne kadarı tarandı" sorusu da yanıtlanır.
 *   2. Kullanıcı metinleri hiç kaçırılmadan innerHTML'e basılıyordu
 *      (kalıcı XSS). Burada ekrana giden her dinamik değer util.esc()
 *      / util.attr() içinden geçer.
 *   3. Rapordan bir ağaca gidince filtre kayboluyordu. Burada filtreler
 *      adres çubuğuna (hash) yazılır: geri gelince filtre yerinde
 *      durur, bağlantı paylaşılabilir.
 *   4. Faaliyetler ve ölçümler hiçbir raporda görünmüyordu. Ölçümler
 *      (dikim yılı, hasat, puan) artık filtrelenebilir ve CSV'ye çıkar;
 *      faaliyet raporu ise faaliyet ekranındadır.
 *
 * BAŞKA BİR DOSYAYA DOKUNMAZ: yalnızca util / layout / store okur.
 */

import {
  esc, attr, fmtDate, fmtDateTime, relTime, toast, debounce,
  downloadFile, toCsv, qs, qsa, slug, todayLocalIso,
  sayfayaBol, sayfalamaHtml
} from "../util.js";

import {
  GARDENS, GARDEN_IDS,
  STATUSES, STATUSES_WITH_NONE, STATUS_NONE, statusMeta,
  GENDERS, GRAFTS, PRODUCTS,
  allCodes, gardenTotal, totalTrees, parseCode, ordinalInRow,
  statusOf, genderOf, isRecorded
} from "../layout.js";

import { subscribeTrees } from "../store.js";

/* ==================================================================
 * 0) SABİTLER
 * ================================================================ */

/** "Tümü" filtre değeri */
const HEPSI = "ALL";

/** "Bilgi girilmemiş" filtre değeri (aşı/ürün alanları için) */
const BOS = "__BOS__";

/** Tabloda bir seferde basılan satır sayısı (telefonu yormasın) */
const SAYFA = 50;

/** "Sorunlu" sayılan durumlar — sıra bazlı sağlık raporu bunları toplar */
const SORUNLU_DURUMLAR = ["Zayıf", "Hastalıklı", "Kuruma Başladı", "Kurudu", "Söküldü"];

/** Bir sıra bu orandan fazla sorunluysa listede öne çıkarılır */
const RISK_ORANI = 0.25;

/** Ağaç listesi sütunları (sıralama bu tanımdan çalışır) */
const SUTUNLAR = [
  { alan: "code",       ad: "Ağaç kodu",      tip: "metin" },
  { alan: "garden",     ad: "Bahçe",          tip: "metin" },
  { alan: "row",        ad: "Sıra",           tip: "sayi"  },
  { alan: "agac",       ad: "Sıradaki no",    tip: "sayi"  },
  { alan: "status",     ad: "Durum",          tip: "durum" },
  { alan: "gender",     ad: "Cinsiyet",       tip: "cinsiyet" },
  { alan: "grafted",    ad: "Aşı",            tip: "asi"   },
  { alan: "product",    ad: "Ürün",           tip: "urun"  },
  { alan: "plantYear",  ad: "Dikim yılı",     tip: "sayi"  },
  { alan: "harvestKg",  ad: "Hasat (kg)",     tip: "sayi"  },
  { alan: "score",      ad: "Puan",           tip: "sayi"  },
  { alan: "photoCount", ad: "Foto",           tip: "sayi"  },
  { alan: "updatedAt",  ad: "Son güncelleme", tip: "tarih" }
];

/** Ürün seviyeleri için çubuk sınıfı (renkler reports.css'te tokenlardan türetilir) */
const URUN_SINIF = ["pr-0", "pr-1", "pr-2", "pr-3", "pr-4"];

/* ==================================================================
 * 1) SAYI / METİN YARDIMCILARI
 * ================================================================ */

const sayiBicim = new Intl.NumberFormat("tr-TR");
const ondalikBicim = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

/** 1234 → "1.234" */
function sayi(n) {
  const v = Number(n);
  return Number.isFinite(v) ? sayiBicim.format(v) : "0";
}

/** 12.34 → "12,3" */
function ondalik(n) {
  const v = Number(n);
  return Number.isFinite(v) ? ondalikBicim.format(v) : "0";
}

/**
 * Payı toplama oranlayıp "%12" verir.
 * Yuvarlama YALAN SÖYLEMEZ: 99/100 "%100" değil "%99" olur; sıfırdan
 * büyük ama çok küçük oranlar da "%0" yerine "%0,2" gibi gösterilir.
 */
function yuzde(pay, toplam) {
  if (!toplam) return "%0";
  const o = (Number(pay) / Number(toplam)) * 100;
  if (!Number.isFinite(o) || o <= 0) return "%0";
  if (o >= 100) return "%100";
  if (o < 1) return "%" + ondalikBicim.format(Number(o.toFixed(1)));
  return "%" + Math.min(99, Math.round(o));
}

/** Oran (0-1) — grafik genişlikleri için */
function oran(pay, toplam) {
  if (!toplam) return 0;
  const o = Number(pay) / Number(toplam);
  return Number.isFinite(o) ? Math.max(0, Math.min(1, o)) : 0;
}

/**
 * Aramada kullanılan sadeleştirme.
 * "Kuruma Başladı" → "kuruma basladi" ; "B1-S01-A01" → "b1 s01 a01"
 * Böylece kullanıcı Türkçe karakter yazmadan da bulabilir.
 */
function sadelestir(s) {
  const ham = String(s ?? "");
  if (!ham.trim()) return "";
  const sade = slug(ham).replaceAll("-", " ");
  // slug() harf içermeyen girdiler için "yok" döndürür. Arama kutusuna
  // "?" yazan kullanıcıya "Ürün yok" kayıtlarını göstermeyelim.
  if (sade === "yok" && !/yok/i.test(ham)) return "";
  return sade;
}

/** Boş değerleri "—" olarak gösterir (tabloda hizalı dursun) */
function gosterVeyaTire(v) {
  return (v === null || v === undefined || v === "") ? "—" : String(v);
}

/** Her grafiğe benzersiz id (aynı sayfada başlık/desc çakışmasın) */
let idSayaci = 0;
function yeniId(on = "rp") {
  idSayaci += 1;
  return `${on}-${idSayaci}`;
}

/* ==================================================================
 * 2) FİLTRELER — durum, adres çubuğu (hash) ile senkron
 * ================================================================ */

const F_VARSAYILAN = Object.freeze({
  bahce: HEPSI,
  durum: HEPSI,
  cinsiyet: HEPSI,
  asi: HEPSI,
  urun: HEPSI,
  foto: false,       // sadece fotoğraflı
  kayitli: false,    // sadece kayıtlı
  favori: false,     // sadece favoriler
  yilMin: "",
  yilMax: "",
  ara: "",
  sirala: "code",
  yon: "asc",
  sirakir: false     // çapraz tabloyu sıralara kır
});

/** Hash'teki sorgu bölümünü okur:  #/rapor?bahce=B1&durum=Zayıf */
function sorguParametreleri(params) {
  // app.js ileride hazır bir sorgu verirse onu kullanırız
  if (params && params.query instanceof URLSearchParams) return params.query;
  if (params && params.query && typeof params.query === "object") {
    return new URLSearchParams(params.query);
  }
  const h = String(location.hash || "");
  const i = h.indexOf("?");
  return new URLSearchParams(i === -1 ? "" : h.slice(i + 1));
}

/** Filtreleri adresten okur; tanımsız/bozuk değerleri varsayılana çevirir */
function filtreleriOku(params) {
  const q = sorguParametreleri(params);
  const f = { ...F_VARSAYILAN };

  const secim = (anahtar, gecerliler, varsayilan) => {
    const v = q.get(anahtar);
    return v && gecerliler.includes(v) ? v : varsayilan;
  };
  const bayrak = (anahtar) => q.get(anahtar) === "1";
  const yil = (anahtar) => {
    const v = String(q.get(anahtar) || "").trim();
    return /^\d{4}$/.test(v) ? v : "";
  };

  f.bahce    = secim("bahce", [HEPSI, ...GARDEN_IDS], HEPSI);
  f.durum    = secim("durum", [HEPSI, ...STATUSES_WITH_NONE], HEPSI);
  f.cinsiyet = secim("cinsiyet", [HEPSI, ...GENDERS], HEPSI);
  f.asi      = secim("asi", [HEPSI, BOS, ...GRAFTS], HEPSI);
  f.urun     = secim("urun", [HEPSI, BOS, ...PRODUCTS], HEPSI);
  f.foto     = bayrak("foto");
  f.kayitli  = bayrak("kayit");
  f.favori   = bayrak("favori");
  f.yilMin   = yil("yilmin");
  f.yilMax   = yil("yilmax");
  f.ara      = String(q.get("ara") || "").slice(0, 60);
  f.sirala   = secim("sirala", SUTUNLAR.map((s) => s.alan), "code");
  f.yon      = secim("yon", ["asc", "desc"], "asc");
  f.sirakir  = bayrak("sirakir");

  return f;
}

/**
 * Filtreleri adres çubuğuna yazar.
 * history.replaceState kullanırız: hashchange TETİKLENMEZ, yani
 * yönlendirici sayfayı baştan çizmez, kullanıcı yerini kaybetmez.
 * Varsayılan değerler adrese yazılmaz — bağlantı kısa ve okunaklı kalır.
 */
function filtreleriYaz(f) {
  const q = new URLSearchParams();
  if (f.bahce !== HEPSI) q.set("bahce", f.bahce);
  if (f.durum !== HEPSI) q.set("durum", f.durum);
  if (f.cinsiyet !== HEPSI) q.set("cinsiyet", f.cinsiyet);
  if (f.asi !== HEPSI) q.set("asi", f.asi);
  if (f.urun !== HEPSI) q.set("urun", f.urun);
  if (f.foto) q.set("foto", "1");
  if (f.kayitli) q.set("kayit", "1");
  if (f.favori) q.set("favori", "1");
  if (f.yilMin) q.set("yilmin", f.yilMin);
  if (f.yilMax) q.set("yilmax", f.yilMax);
  if (f.ara) q.set("ara", f.ara);
  if (f.sirala !== "code") q.set("sirala", f.sirala);
  if (f.yon !== "asc") q.set("yon", f.yon);
  if (f.sirakir) q.set("sirakir", "1");

  const yol = String(location.hash || "#/rapor").split("?")[0] || "#/rapor";
  const metin = q.toString();
  const yeni = metin ? `${yol}?${metin}` : yol;

  if (yeni !== location.hash) {
    try {
      history.replaceState(null, "", yeni);
    } catch {
      // Bazı ortamlarda (file://) replaceState kısıtlı olabilir; filtre
      // yine de çalışır, sadece adres güncellenmez.
    }
  }
}

/** Varsayılandan farklı kaç filtre var? (rozet için) */
function aktifFiltreSayisi(f) {
  let n = 0;
  for (const [k, v] of Object.entries(F_VARSAYILAN)) {
    if (k === "sirala" || k === "yon" || k === "sirakir") continue;
    if (f[k] !== v) n++;
  }
  return n;
}

/** Yazdırma çıktısında görünecek filtre özeti */
function filtreOzetMetni(f) {
  const parcalar = [];
  parcalar.push(f.bahce === HEPSI ? "Tüm bahçeler" : GARDENS[f.bahce].name);
  if (f.durum !== HEPSI) parcalar.push("Durum: " + f.durum);
  if (f.cinsiyet !== HEPSI) parcalar.push("Cinsiyet: " + f.cinsiyet);
  if (f.asi !== HEPSI) parcalar.push("Aşı: " + (f.asi === BOS ? "bilgi girilmemiş" : f.asi));
  if (f.urun !== HEPSI) parcalar.push("Ürün: " + (f.urun === BOS ? "bilgi girilmemiş" : f.urun));
  if (f.foto) parcalar.push("Sadece fotoğraflı");
  if (f.kayitli) parcalar.push("Sadece kayıtlı");
  if (f.favori) parcalar.push("Sadece favoriler");
  if (f.yilMin || f.yilMax) parcalar.push(`Dikim yılı: ${f.yilMin || "…"} – ${f.yilMax || "…"}`);
  if (f.ara) parcalar.push(`Arama: "${f.ara}"`);
  return parcalar.join(" · ");
}

/* ==================================================================
 * 3) VERİ ÜRETİMİ
 * ================================================================ */

/**
 * Haritanın geometrisinden TÜM ağaçların satırını üretir.
 * Kaydı olmayan ağaç da listeye girer (durumu "Kayıtsız").
 * @param {Map<string,object>} agaclar
 * @returns {object[]}
 */
function satirlariUret(agaclar) {
  const liste = [];
  const kaynak = agaclar instanceof Map ? agaclar : new Map();

  for (const gid of GARDEN_IDS) {
    for (const code of allCodes(gid)) {
      const t = kaynak.get(code) || null;
      const p = parseCode(code);
      liste.push({
        code,
        garden: gid,
        gardenAd: GARDENS[gid].name,
        row: p.row,
        col: p.col,
        agac: ordinalInRow(gid, p.row, p.col),   // sıra içindeki gerçek numara
        status: statusOf(t),                     // kayıt yoksa "Kayıtsız"
        gender: genderOf(t),                     // kayıt yoksa "Belirlenmedi"
        grafted: t?.grafted ?? null,
        product: t?.product ?? null,
        plantYear: t?.plantYear ?? null,
        rootstock: t?.rootstock ?? null,
        variety: t?.variety ?? null,
        spacing: t?.spacing ?? null,
        height: t?.height ?? null,
        trunk: t?.trunk ?? null,
        crown: t?.crown ?? null,
        gps: t?.gps ?? null,
        score: (t?.score === 0 || t?.score) ? Number(t.score) : null,
        harvestKg: (t?.harvestKg === 0 || t?.harvestKg) ? Number(t.harvestKg) : null,
        notes: t?.notes ?? null,
        photoCount: Number(t?.photoCount) || 0,
        favorite: !!t?.favorite,
        updatedAt: t?.updatedAt ?? null,
        updatedBy: t?.updatedBy ?? null,
        kayitli: isRecorded(t)
      });
    }
  }
  return liste;
}

/** Arama için satırın taranacak metni (bir kez üretilip saklanır) */
function aramaMetni(s) {
  if (s.__ara === undefined) {
    s.__ara = sadelestir([
      s.code, s.gardenAd, s.status, s.gender, s.grafted, s.product,
      s.notes, s.rootstock, s.variety, s.spacing, s.gps,
      `sira ${s.row}`, `agac ${s.agac}`
    ].filter(Boolean).join(" "));
  }
  return s.__ara;
}

/** Filtreleri uygular */
function filtrele(satirlar, f) {
  const aranan = f.ara ? sadelestir(f.ara) : "";
  const yilMin = f.yilMin ? Number(f.yilMin) : null;
  const yilMax = f.yilMax ? Number(f.yilMax) : null;

  return satirlar.filter((s) => {
    if (f.bahce !== HEPSI && s.garden !== f.bahce) return false;
    if (f.durum !== HEPSI && s.status !== f.durum) return false;
    if (f.cinsiyet !== HEPSI && s.gender !== f.cinsiyet) return false;

    if (f.asi !== HEPSI) {
      if (f.asi === BOS) { if (s.grafted) return false; }
      else if (s.grafted !== f.asi) return false;
    }
    if (f.urun !== HEPSI) {
      if (f.urun === BOS) { if (s.product) return false; }
      else if (s.product !== f.urun) return false;
    }

    if (f.foto && !s.photoCount) return false;
    if (f.kayitli && !s.kayitli) return false;
    if (f.favori && !s.favorite) return false;

    if (yilMin !== null || yilMax !== null) {
      if (s.plantYear === null || s.plantYear === undefined) return false;
      if (yilMin !== null && s.plantYear < yilMin) return false;
      if (yilMax !== null && s.plantYear > yilMax) return false;
    }

    if (aranan && !aramaMetni(s).includes(aranan)) return false;
    return true;
  });
}

/** Sıralama anahtarı: {bos:boolean, v:number|string} */
function siralamaAnahtari(s, alan, tip) {
  const v = s[alan];
  const bos = (v === null || v === undefined || v === "");

  switch (tip) {
    case "durum":    return { bos: false, v: STATUSES_WITH_NONE.indexOf(s.status) };
    case "cinsiyet": return { bos: false, v: GENDERS.indexOf(s.gender) };
    case "asi":      return { bos, v: bos ? 0 : GRAFTS.indexOf(v) };
    case "urun":     return { bos, v: bos ? 0 : PRODUCTS.indexOf(v) };
    case "sayi":     return { bos, v: bos ? 0 : Number(v) };
    case "tarih":    return { bos, v: bos ? "" : String(v) };
    default:         return { bos, v: bos ? "" : String(v) };
  }
}

/** Sıralar. Boş değerler yön ne olursa olsun EN SONA gider. */
function sirala(satirlar, f) {
  const sutun = SUTUNLAR.find((s) => s.alan === f.sirala) || SUTUNLAR[0];
  const carpan = f.yon === "desc" ? -1 : 1;

  return satirlar.slice().sort((a, b) => {
    const ka = siralamaAnahtari(a, sutun.alan, sutun.tip);
    const kb = siralamaAnahtari(b, sutun.alan, sutun.tip);

    if (ka.bos !== kb.bos) return ka.bos ? 1 : -1;      // boşlar sonda
    if (!ka.bos) {
      if (typeof ka.v === "number" && typeof kb.v === "number") {
        if (ka.v !== kb.v) return (ka.v - kb.v) * carpan;
      } else {
        const c = String(ka.v).localeCompare(String(kb.v), "tr");
        if (c !== 0) return c * carpan;
      }
    }
    // Eşitlikte her zaman kod sırası — liste zıplamasın
    return a.code.localeCompare(b.code, "tr");
  });
}

/** Bir liste için tüm sayımları çıkarır */
function sayimlar(satirlar) {
  const s = {
    toplam: satirlar.length,
    kayitli: 0,
    durum: {},
    cinsiyet: {},
    asi: {},
    urun: {},
    fotografli: 0,
    favori: 0,
    hasatToplam: 0,
    hasatliAgac: 0,
    puanToplam: 0,
    puanliAgac: 0
  };

  for (const d of STATUSES_WITH_NONE) s.durum[d] = 0;
  for (const g of GENDERS) s.cinsiyet[g] = 0;
  for (const g of [...GRAFTS, BOS]) s.asi[g] = 0;
  for (const u of [...PRODUCTS, BOS]) s.urun[u] = 0;

  for (const r of satirlar) {
    s.durum[r.status] = (s.durum[r.status] || 0) + 1;
    s.cinsiyet[r.gender] = (s.cinsiyet[r.gender] || 0) + 1;
    s.asi[r.grafted || BOS] = (s.asi[r.grafted || BOS] || 0) + 1;
    s.urun[r.product || BOS] = (s.urun[r.product || BOS] || 0) + 1;

    if (r.kayitli) s.kayitli++;
    if (r.photoCount) s.fotografli++;
    if (r.favorite) s.favori++;
    if (r.harvestKg !== null && Number.isFinite(r.harvestKg)) {
      s.hasatToplam += r.harvestKg;
      s.hasatliAgac++;
    }
    if (r.score !== null && Number.isFinite(r.score)) {
      s.puanToplam += r.score;
      s.puanliAgac++;
    }
  }
  return s;
}

/* ==================================================================
 * 4) SVG GRAFİKLER  (harici kütüphane YOK)
 *
 * Erişilebilirlik: her grafiğin <title> ve <desc>'i vardır, ayrıca
 * altında sayıların YAZIYLA göründüğü bir liste bulunur. Ekran
 * okuyucu kullanan biri de, grafiği göremeyen biri de aynı bilgiye
 * ulaşır.
 * ================================================================ */

/**
 * Yatay çubuk grafik.
 * @param {{baslik:string, veriler:Array<{etiket:string,deger:number,sinif:string}>, toplam:number, birim?:string}} ayar
 */
function cubukGrafik({ baslik, veriler, toplam, birim = "ağaç" }) {
  const bId = yeniId("baslik");
  const dId = yeniId("aciklama");

  const satirYuk = 30;
  const genislik = 320;
  const yukseklik = Math.max(satirYuk, veriler.length * satirYuk) + 4;

  const enBuyuk = veriler.reduce((m, v) => Math.max(m, v.deger), 0) || 1;

  const cubuklar = veriler.map((v, i) => {
    const y = i * satirYuk;
    const w = Math.max(v.deger > 0 ? 2 : 0, Math.round(oran(v.deger, enBuyuk) * genislik));
    return `
      <text class="rp-svg-etiket" x="0" y="${y + 11}">${esc(v.etiket)}</text>
      <text class="rp-svg-deger" x="${genislik}" y="${y + 11}" text-anchor="end">${esc(sayi(v.deger))} · ${esc(yuzde(v.deger, toplam))}</text>
      <rect class="rp-track" x="0" y="${y + 16}" width="${genislik}" height="9" rx="4.5"></rect>
      ${w ? `<rect class="rp-bar ${attr(v.sinif)}" x="0" y="${y + 16}" width="${w}" height="9" rx="4.5"></rect>` : ""}
    `;
  }).join("");

  const aciklama = veriler
    .map((v) => `${v.etiket}: ${sayi(v.deger)} ${birim} (${yuzde(v.deger, toplam)})`)
    .join(", ");

  return `
    <svg class="rp-grafik-svg" viewBox="0 0 ${genislik} ${yukseklik}"
         role="img" aria-labelledby="${bId} ${dId}" preserveAspectRatio="xMinYMin meet">
      <title id="${bId}">${esc(baslik)}</title>
      <desc id="${dId}">${esc(aciklama || "Gösterilecek veri yok.")}</desc>
      ${cubuklar}
    </svg>`;
}

/**
 * Halka (donut) grafik.
 * @param {{baslik:string, veriler:Array<{etiket:string,deger:number,sinif:string}>, toplam:number, ortaEtiket:string}} ayar
 */
function halkaGrafik({ baslik, veriler, toplam, ortaEtiket }) {
  const bId = yeniId("baslik");
  const dId = yeniId("aciklama");

  const R = 42;
  const CEVRE = 2 * Math.PI * R;
  let kayma = 0;

  const dilimler = veriler.map((v) => {
    if (!v.deger || !toplam) return "";
    const uzunluk = (v.deger / toplam) * CEVRE;
    const parca = `
      <circle class="rp-donut ${attr(v.sinif)}" cx="60" cy="60" r="${R}" fill="none"
              stroke-width="16"
              stroke-dasharray="${uzunluk.toFixed(2)} ${(CEVRE - uzunluk).toFixed(2)}"
              stroke-dashoffset="${(-kayma).toFixed(2)}"
              transform="rotate(-90 60 60)"></circle>`;
    kayma += uzunluk;
    return parca;
  }).join("");

  const aciklama = toplam
    ? veriler.map((v) => `${v.etiket}: ${sayi(v.deger)} (${yuzde(v.deger, toplam)})`).join(", ")
    : "Gösterilecek veri yok.";

  return `
    <svg class="rp-halka-svg" viewBox="0 0 120 120" role="img"
         aria-labelledby="${bId} ${dId}" preserveAspectRatio="xMidYMid meet">
      <title id="${bId}">${esc(baslik)}</title>
      <desc id="${dId}">${esc(aciklama)}</desc>
      <circle class="rp-donut-track" cx="60" cy="60" r="${R}" fill="none" stroke-width="16"></circle>
      ${dilimler}
      <text class="rp-halka-sayi" x="60" y="58" text-anchor="middle">${esc(sayi(toplam))}</text>
      <text class="rp-halka-alt" x="60" y="72" text-anchor="middle">${esc(ortaEtiket)}</text>
    </svg>`;
}

/** Grafiğin yazıyla karşılığı: renk noktası + etiket + sayı + yüzde */
function grafikAciklamaListesi(veriler, toplam) {
  return `
    <ul class="rp-legend">
      ${veriler.map((v) => `
        <li class="rp-legend-item">
          <span class="rp-legend-nokta ${attr(v.sinif)}" aria-hidden="true"></span>
          <span class="rp-legend-ad">${esc(v.etiket)}</span>
          <span class="rp-legend-sayi">${esc(sayi(v.deger))}</span>
          <span class="rp-legend-yuzde">${esc(yuzde(v.deger, toplam))}</span>
        </li>`).join("")}
    </ul>`;
}

/* ==================================================================
 * 5) BÖLÜM ÜRETİCİLERİ
 * ================================================================ */

/** Özet kart şeridi */
function ozetHtml(sy, f) {
  const kapsam = f.bahce === HEPSI ? totalTrees() : gardenTotal(f.bahce);

  const kartlar = [
    { ad: "Listelenen ağaç", deger: sayi(sy.toplam), alt: `Bahçedeki ${sayi(kapsam)} ağacın ${yuzde(sy.toplam, kapsam)}'i`, sinif: "" },
    { ad: "Kayıt girilmiş", deger: sayi(sy.kayitli), alt: `Kalan ${sayi(sy.toplam - sy.kayitli)} ağaç henüz taranmadı`, sinif: "" },
    ...STATUSES.map((d) => ({
      ad: d,
      deger: sayi(sy.durum[d] || 0),
      alt: yuzde(sy.durum[d] || 0, sy.toplam),
      sinif: "st-" + statusMeta(d).cssKey
    })),
    { ad: "Kayıtsız", deger: sayi(sy.durum[STATUS_NONE] || 0), alt: yuzde(sy.durum[STATUS_NONE] || 0, sy.toplam), sinif: "st-none" },
    { ad: "Aşısız", deger: sayi(sy.asi["Aşısız"] || 0), alt: yuzde(sy.asi["Aşısız"] || 0, sy.toplam), sinif: "" },
    { ad: "Dişi", deger: sayi(sy.cinsiyet["Dişi"] || 0), alt: yuzde(sy.cinsiyet["Dişi"] || 0, sy.toplam), sinif: "gn-female" },
    { ad: "Erkek", deger: sayi(sy.cinsiyet["Erkek"] || 0), alt: yuzde(sy.cinsiyet["Erkek"] || 0, sy.toplam), sinif: "gn-male" },
    { ad: "Belirlenmedi", deger: sayi(sy.cinsiyet["Belirlenmedi"] || 0), alt: yuzde(sy.cinsiyet["Belirlenmedi"] || 0, sy.toplam), sinif: "gn-unknown" },
    {
      ad: "Toplam hasat",
      deger: ondalik(sy.hasatToplam) + " kg",
      alt: sy.hasatliAgac ? `${sayi(sy.hasatliAgac)} ağaçta kayıt var` : "Henüz hasat girilmedi",
      sinif: ""
    },
    {
      ad: "Ortalama durum puanı",
      deger: sy.puanliAgac ? ondalik(sy.puanToplam / sy.puanliAgac) : "—",
      alt: sy.puanliAgac ? `${sayi(sy.puanliAgac)} ağaçta puan var` : "Henüz puan girilmedi",
      sinif: ""
    }
  ];

  return `
    <div class="rp-ozet">
      ${kartlar.map((k) => `
        <div class="rp-stat ${attr(k.sinif)}">
          <span class="rp-stat-ad">${esc(k.ad)}</span>
          <strong class="rp-stat-deger">${esc(k.deger)}</strong>
          <span class="rp-stat-alt">${esc(k.alt)}</span>
        </div>`).join("")}
    </div>`;
}

/** Çapraz tablo: satır = bahçe (istenirse sıra), sütun = durum */
function caprazHtml(satirlar, f) {
  // Gruplama anahtarı
  const gruplar = new Map();
  for (const r of satirlar) {
    const anahtar = f.sirakir ? `${r.garden}|${r.row}` : r.garden;
    if (!gruplar.has(anahtar)) {
      gruplar.set(anahtar, {
        ad: f.sirakir ? `${GARDENS[r.garden].name} · ${r.row}. sıra` : GARDENS[r.garden].name,
        garden: r.garden,
        row: r.row,
        sayim: Object.fromEntries(STATUSES_WITH_NONE.map((d) => [d, 0])),
        toplam: 0
      });
    }
    const g = gruplar.get(anahtar);
    g.sayim[r.status] = (g.sayim[r.status] || 0) + 1;
    g.toplam++;
  }

  const liste = Array.from(gruplar.values()).sort(
    (a, b) => a.garden.localeCompare(b.garden, "tr") || a.row - b.row
  );

  if (!liste.length) {
    return `<p class="dim">Bu filtrelerle gösterilecek satır yok.</p>`;
  }

  const genelToplam = liste.reduce((t, g) => t + g.toplam, 0);
  const genelSayim = Object.fromEntries(STATUSES_WITH_NONE.map((d) => [d, 0]));
  for (const g of liste) for (const d of STATUSES_WITH_NONE) genelSayim[d] += g.sayim[d];

  const hucre = (adet, toplam) => `
    <td class="num">
      <span class="rp-hucre-sayi">${esc(sayi(adet))}</span>
      <span class="rp-hucre-yuzde">${esc(yuzde(adet, toplam))}</span>
    </td>`;

  return `
    <div class="tablewrap">
      <table class="table rp-capraz">
        <caption class="sr-only">Bahçe ve duruma göre ağaç sayıları</caption>
        <thead>
          <tr>
            <th scope="col">${f.sirakir ? "Bahçe / Sıra" : "Bahçe"}</th>
            ${STATUSES_WITH_NONE.map((d) => `<th scope="col" class="num">${esc(d)}</th>`).join("")}
            <th scope="col" class="num">Toplam</th>
          </tr>
        </thead>
        <tbody>
          ${liste.map((g) => `
            <tr>
              <th scope="row" class="nowrap">${esc(g.ad)}</th>
              ${STATUSES_WITH_NONE.map((d) => hucre(g.sayim[d], g.toplam)).join("")}
              <td class="num"><strong>${esc(sayi(g.toplam))}</strong></td>
            </tr>`).join("")}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Genel toplam</th>
            ${STATUSES_WITH_NONE.map((d) => hucre(genelSayim[d], genelToplam)).join("")}
            <td class="num"><strong>${esc(sayi(genelToplam))}</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>`;
}

/** Dağılım grafikleri: durum, cinsiyet, ürün */
function grafiklerHtml(sy) {
  const durumVeri = STATUSES_WITH_NONE.map((d) => ({
    etiket: d,
    deger: sy.durum[d] || 0,
    sinif: "st-" + statusMeta(d).cssKey
  }));

  const cinsiyetVeri = [
    { etiket: "Dişi", deger: sy.cinsiyet["Dişi"] || 0, sinif: "gn-female" },
    { etiket: "Erkek", deger: sy.cinsiyet["Erkek"] || 0, sinif: "gn-male" },
    { etiket: "Belirlenmedi", deger: sy.cinsiyet["Belirlenmedi"] || 0, sinif: "gn-unknown" }
  ];

  const urunVeri = [
    ...PRODUCTS.map((u, i) => ({ etiket: u, deger: sy.urun[u] || 0, sinif: URUN_SINIF[i] || "pr-0" })),
    { etiket: "Bilgi girilmemiş", deger: sy.urun[BOS] || 0, sinif: "st-none" }
  ];

  return `
    <div class="rp-grafikler">
      <section class="rp-grafik" aria-label="Durum dağılımı">
        <h3>Durum dağılımı</h3>
        ${cubukGrafik({ baslik: "Ağaç durumu dağılımı", veriler: durumVeri, toplam: sy.toplam })}
      </section>

      <section class="rp-grafik" aria-label="Cinsiyet dağılımı">
        <h3>Cinsiyet dağılımı</h3>
        <div class="rp-halka-kutu">
          ${halkaGrafik({
            baslik: "Cinsiyet dağılımı",
            veriler: cinsiyetVeri,
            toplam: sy.toplam,
            ortaEtiket: "ağaç"
          })}
          ${grafikAciklamaListesi(cinsiyetVeri, sy.toplam)}
        </div>
      </section>

      <section class="rp-grafik" aria-label="Ürün durumu dağılımı">
        <h3>Ürün durumu</h3>
        ${cubukGrafik({ baslik: "Ürün durumu dağılımı", veriler: urunVeri, toplam: sy.toplam })}
      </section>
    </div>`;
}

/**
 * Sıra bazlı sağlık raporu.
 * DİKKAT: Bu bölüm yalnızca BAHÇE seçimini dikkate alır. Diğer
 * filtreler uygulansaydı "3. sırada 2 sorunlu ağaç var" gibi bir
 * sonuç, sıranın gerçek durumunu değil filtrenin sonucunu gösterirdi.
 */
function siraRaporuHtml(tumSatirlar, f, siraSirasi) {
  const kapsam = tumSatirlar.filter((r) => f.bahce === HEPSI || r.garden === f.bahce);

  const gruplar = new Map();
  for (const r of kapsam) {
    const anahtar = `${r.garden}|${r.row}`;
    if (!gruplar.has(anahtar)) {
      gruplar.set(anahtar, {
        garden: r.garden, row: r.row,
        toplam: 0, saglikli: 0, sorunlu: 0, kayitsiz: 0
      });
    }
    const g = gruplar.get(anahtar);
    g.toplam++;
    if (r.status === "Sağlıklı") g.saglikli++;
    else if (r.status === STATUS_NONE) g.kayitsiz++;
    else if (SORUNLU_DURUMLAR.includes(r.status)) g.sorunlu++;
  }

  const liste = Array.from(gruplar.values());
  if (!liste.length) {
    return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">🌱</span>
            <p>Gösterilecek sıra bulunamadı.</p></div>`;
  }

  liste.sort((a, b) => {
    if (siraSirasi === "sira") {
      return a.garden.localeCompare(b.garden, "tr") || a.row - b.row;
    }
    // Varsayılan: en sorunlu sıra en üstte
    const oa = oran(a.sorunlu, a.toplam);
    const ob = oran(b.sorunlu, b.toplam);
    if (ob !== oa) return ob - oa;
    if (b.sorunlu !== a.sorunlu) return b.sorunlu - a.sorunlu;
    return a.garden.localeCompare(b.garden, "tr") || a.row - b.row;
  });

  const miniCubuk = (g) => {
    const s = oran(g.saglikli, g.toplam) * 100;
    const p = oran(g.sorunlu, g.toplam) * 100;
    const k = Math.max(0, 100 - s - p);
    const metin = `Sağlıklı ${g.saglikli}, sorunlu ${g.sorunlu}, kayıtsız ${g.kayitsiz}`;
    return `
      <svg class="rp-mini" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="${attr(metin)}">
        <rect class="rp-bar st-healthy" x="0" y="0" width="${s.toFixed(2)}" height="10"></rect>
        <rect class="rp-bar st-sick" x="${s.toFixed(2)}" y="0" width="${p.toFixed(2)}" height="10"></rect>
        <rect class="rp-bar st-none" x="${(s + p).toFixed(2)}" y="0" width="${k.toFixed(2)}" height="10"></rect>
      </svg>`;
  };

  return `
    <div class="tablewrap">
      <table class="table rp-siralar">
        <caption class="sr-only">Sıra bazlı sağlık durumu</caption>
        <thead>
          <tr>
            <th scope="col">Sıra</th>
            <th scope="col" class="num">Ağaç</th>
            <th scope="col" class="num">Sağlıklı</th>
            <th scope="col" class="num">Sorunlu</th>
            <th scope="col" class="num">Kayıtsız</th>
            <th scope="col">Dağılım</th>
          </tr>
        </thead>
        <tbody>
          ${liste.map((g) => {
            const riskli = g.toplam > 0 && oran(g.sorunlu, g.toplam) >= RISK_ORANI;
            return `
            <tr class="${riskli ? "rp-riskli" : ""}">
              <th scope="row" class="nowrap">
                ${esc(GARDENS[g.garden].name)} · ${esc(g.row)}. sıra
                ${riskli ? `<span class="badge badge-danger">Dikkat</span>` : ""}
              </th>
              <td class="num">${esc(sayi(g.toplam))}</td>
              <td class="num">${esc(sayi(g.saglikli))}</td>
              <td class="num"><strong>${esc(sayi(g.sorunlu))}</strong> <span class="rp-hucre-yuzde">${esc(yuzde(g.sorunlu, g.toplam))}</span></td>
              <td class="num">${esc(sayi(g.kayitsiz))}</td>
              <td class="rp-mini-hucre">${miniCubuk(g)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>`;
}

/** Ağaç listesi tablosu (parçalı yüklenir) */
function listeHtml(satirlar, f, sayfa) {
  if (!satirlar.length) {
    return `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">🔍</span>
        <h3>Bu filtrelere uyan ağaç yok</h3>
        <p>Filtreleri gevşetip tekrar deneyin.</p>
        <button type="button" class="btn" data-eylem="temizle">Filtreleri temizle</button>
      </div>`;
  }

  const sb = sayfayaBol(satirlar, sayfa, SAYFA);
  const parca = sb.parca;

  const basliklar = SUTUNLAR.map((s) => {
    const aktif = f.sirala === s.alan;
    const yonAd = aktif ? (f.yon === "asc" ? "ascending" : "descending") : "none";
    const ok = aktif ? (f.yon === "asc" ? "▲" : "▼") : "";
    return `
      <th scope="col" aria-sort="${yonAd}" class="${s.tip === "sayi" ? "num" : ""}">
        <button type="button" class="rp-sirala" data-alan="${attr(s.alan)}"
                title="${attr(s.ad + " sütununa göre sırala")}">
          ${esc(s.ad)}<span class="rp-ok" aria-hidden="true">${ok}</span>
        </button>
      </th>`;
  }).join("");

  const govde = parca.map((r) => {
    const dm = statusMeta(r.status);
    return `
      <tr data-kod="${attr(r.code)}" tabindex="-1">
        <td class="nowrap">
          <button type="button" class="rp-kod" data-kod="${attr(r.code)}">${esc(r.code)}</button>
          ${r.favorite ? `<span class="rp-yildiz" title="Favori" aria-label="Favori">★</span>` : ""}
        </td>
        <td class="nowrap">${esc(r.gardenAd)}</td>
        <td class="num">${esc(r.row)}</td>
        <td class="num">${esc(r.agac)}</td>
        <td class="nowrap">
          <span class="rp-durum st-${attr(dm.cssKey)}">
            <span aria-hidden="true">${esc(dm.icon)}</span> ${esc(r.status)}
          </span>
        </td>
        <td class="nowrap">${esc(r.gender)}</td>
        <td class="nowrap">${esc(gosterVeyaTire(r.grafted))}</td>
        <td class="nowrap">${esc(gosterVeyaTire(r.product))}</td>
        <td class="num">${esc(gosterVeyaTire(r.plantYear))}</td>
        <td class="num">${esc(r.harvestKg === null ? "—" : ondalik(r.harvestKg))}</td>
        <td class="num">${esc(gosterVeyaTire(r.score))}</td>
        <td class="num">${r.photoCount ? esc(sayi(r.photoCount)) : "—"}</td>
        <td class="nowrap" title="${attr(r.updatedAt ? fmtDateTime(r.updatedAt) : "")}">
          ${r.updatedAt ? esc(relTime(r.updatedAt)) : "—"}
        </td>
      </tr>`;
  }).join("");

  return `
    <div class="tablewrap rp-liste-kutu">
      <table class="table rp-liste">
        <caption class="sr-only">Filtreye uyan ağaçlar. Satıra dokununca ağaç kartı açılır.</caption>
        <thead><tr>${basliklar}</tr></thead>
        <tbody>${govde}</tbody>
      </table>
    </div>
    <div class="rp-liste-alt">
      <p class="dim">
        ${esc(sayi(sb.bas))}–${esc(sayi(sb.bit))} arası gösteriliyor (toplam ${esc(sayi(satirlar.length))} ağaç).
      </p>
      ${sayfalamaHtml(sb.sayfa, sb.toplamSayfa)}
    </div>`;
}

/* ==================================================================
 * 6) DIŞA AKTARIM
 * ================================================================ */

const CSV_BASLIKLAR = [
  { key: "code", label: "Ağaç kodu" },
  { key: "gardenAd", label: "Bahçe" },
  { key: "row", label: "Sıra" },
  { key: "agac", label: "Sıradaki no" },
  { key: "col", label: "Izgara sütunu" },
  { key: "status", label: "Durum" },
  { key: "gender", label: "Cinsiyet" },
  { key: "grafted", label: "Aşı durumu" },
  { key: "product", label: "Ürün durumu" },
  { key: "plantYear", label: "Dikim yılı" },
  { key: "rootstock", label: "Anaç" },
  { key: "variety", label: "Aşı çeşidi" },
  { key: "spacing", label: "Dikim mesafesi" },
  { key: "height", label: "Boy (m)" },
  { key: "trunk", label: "Gövde çapı (cm)" },
  { key: "crown", label: "Taç genişliği (m)" },
  { key: "gps", label: "GPS" },
  { key: "score", label: "Durum puanı" },
  { key: "harvestKg", label: "Hasat (kg)" },
  { key: "photoCount", label: "Fotoğraf sayısı" },
  { key: "favoriMetin", label: "Favori" },
  { key: "notes", label: "Not" },
  { key: "guncellemeMetin", label: "Son güncelleme" },
  { key: "updatedBy", label: "Güncelleyen" }
];

function csvIndir(satirlar) {
  if (!satirlar.length) {
    toast("Dışa aktarılacak ağaç yok. Önce filtreleri gevşetin.", "warn");
    return;
  }
  try {
    // Excel'in Türkçe yerel ayarı ondalık ayıracı olarak VİRGÜL bekler.
    // "12.5" yazarsak hücre metin (hatta tarih) sayılır ve toplama girmez.
    const trSayi = (v) =>
      (v === null || v === undefined || v === "") ? "" : String(v).replace(".", ",");

    const veri = satirlar.map((r) => ({
      ...r,
      height: trSayi(r.height),
      trunk: trSayi(r.trunk),
      crown: trSayi(r.crown),
      harvestKg: trSayi(r.harvestKg),
      favoriMetin: r.favorite ? "Evet" : "",
      guncellemeMetin: r.updatedAt ? fmtDateTime(r.updatedAt) : ""
    }));
    const icerik = toCsv(veri, CSV_BASLIKLAR);
    downloadFile(`fistik-agac-raporu-${todayLocalIso()}.csv`, icerik, "text/csv;charset=utf-8");
    toast(`${sayi(satirlar.length)} ağaç CSV olarak indirildi.`, "ok");
  } catch (err) {
    console.error("[rapor] CSV üretilemedi:", err);
    toast("Dosya indirilemedi. Tarayıcı indirmeyi engellemiş olabilir.", "err");
  }
}

/* ==================================================================
 * 7) EKRAN KABUĞU
 * ================================================================ */

function secenekler(liste, secili, ekler = []) {
  return [...ekler, ...liste.map((v) => ({ deger: v, ad: v }))]
    .map((o) => `<option value="${attr(o.deger)}"${o.deger === secili ? " selected" : ""}>${esc(o.ad)}</option>`)
    .join("");
}

function kabukHtml(f) {
  return `
  <div class="wrap rp-sayfa">

    <div class="row-between mb-3" data-noprint>
      <h1 class="mb-0">📊 Raporlar</h1>
      <div class="btn-row">
        <button type="button" class="btn" data-eylem="csv">⬇ CSV indir</button>
        <button type="button" class="btn" data-eylem="yazdir">🖨 Yazdır / PDF</button>
      </div>
    </div>

    <!-- ----------------------------- FİLTRELER ----------------------------- -->
    <section class="panel rp-filtre" role="group" aria-label="Rapor filtreleri" data-noprint>
      <div class="panel-head">
        <h2 class="mb-0">Filtreler <span class="badge" id="rpFiltreRozet">0 filtre</span></h2>
        <button type="button" class="btn btn-sm" data-eylem="temizle">Filtreleri temizle</button>
      </div>

      <div class="rp-filtre-grid">
        <label class="field">
          <span>Bahçe</span>
          <select id="rpBahce">
            ${secenekler([], f.bahce, [
              { deger: HEPSI, ad: "Tüm bahçeler" },
              ...GARDEN_IDS.map((id) => ({ deger: id, ad: `${GARDENS[id].name} (${gardenTotal(id)} ağaç)` }))
            ])}
          </select>
        </label>

        <label class="field">
          <span>Durum</span>
          <select id="rpDurum">${secenekler(STATUSES_WITH_NONE, f.durum, [{ deger: HEPSI, ad: "Tümü" }])}</select>
        </label>

        <label class="field">
          <span>Cinsiyet</span>
          <select id="rpCinsiyet">${secenekler(GENDERS, f.cinsiyet, [{ deger: HEPSI, ad: "Tümü" }])}</select>
        </label>

        <label class="field">
          <span>Aşı durumu</span>
          <select id="rpAsi">
            ${secenekler(GRAFTS, f.asi, [{ deger: HEPSI, ad: "Tümü" }, { deger: BOS, ad: "Bilgi girilmemiş" }])}
          </select>
        </label>

        <label class="field">
          <span>Ürün durumu</span>
          <select id="rpUrun">
            ${secenekler(PRODUCTS, f.urun, [{ deger: HEPSI, ad: "Tümü" }, { deger: BOS, ad: "Bilgi girilmemiş" }])}
          </select>
        </label>

        <label class="field">
          <span>Dikim yılı (en erken)</span>
          <input type="number" id="rpYilMin" inputmode="numeric" min="1900" max="2200"
                 placeholder="örn. 1995" value="${attr(f.yilMin)}">
        </label>

        <label class="field">
          <span>Dikim yılı (en geç)</span>
          <input type="number" id="rpYilMax" inputmode="numeric" min="1900" max="2200"
                 placeholder="örn. 2020" value="${attr(f.yilMax)}">
        </label>

        <label class="field rp-ara">
          <span>Ara (kod, not, anaç, çeşit…)</span>
          <input type="search" id="rpAra" placeholder="örn. B1-S14 veya kuruma"
                 value="${attr(f.ara)}" autocomplete="off">
        </label>
      </div>

      <div class="rp-filtre-alt">
        <label class="check-row">
          <input type="checkbox" id="rpFoto"${f.foto ? " checked" : ""}>
          <span>Sadece fotoğraflı</span>
        </label>
        <label class="check-row">
          <input type="checkbox" id="rpKayitli"${f.kayitli ? " checked" : ""}>
          <span>Sadece kayıtlı ağaçlar</span>
        </label>
        <label class="check-row">
          <input type="checkbox" id="rpFavori"${f.favori ? " checked" : ""}>
          <span>Sadece favoriler</span>
        </label>
      </div>
      <p class="field-hint">
        Filtreler adres çubuğuna yazılır; bu sayfayı yer imine ekleyebilir
        veya bağlantısını paylaşabilirsiniz.
      </p>
    </section>

    <!-- --------------------------- RAPOR GÖVDESİ --------------------------- -->
    <div class="print-area rp-govde">

      <div class="rp-yazdir-baslik">
        <h2>Fıstık Bahçesi — Ağaç Raporu</h2>
        <p id="rpYazdirOzet" class="dim"></p>
      </div>

      <section class="panel" aria-label="Özet">
        <h2>Özet</h2>
        <div id="rpOzet"><div class="skeleton skeleton-card"></div></div>
      </section>

      <section class="panel" aria-label="Bahçe ve durum çapraz tablosu">
        <div class="panel-head">
          <h2 class="mb-0">Bahçe × Durum</h2>
          <label class="check-row" data-noprint>
            <input type="checkbox" id="rpSirakir"${f.sirakir ? " checked" : ""}>
            <span>Sıralara ayır</span>
          </label>
        </div>
        <div id="rpCapraz"><div class="skeleton skeleton-card"></div></div>
      </section>

      <section class="panel" aria-label="Dağılım grafikleri">
        <h2>Dağılımlar</h2>
        <div id="rpGrafikler"><div class="skeleton skeleton-card"></div></div>
      </section>

      <section class="panel" aria-label="Sıra bazlı sağlık raporu">
        <div class="panel-head">
          <h2 class="mb-0">Sıra bazlı sağlık</h2>
          <div class="chip-row" data-noprint>
            <button type="button" class="chip" data-siraduzen="sorun" aria-pressed="true">Sorunlu sıralar önce</button>
            <button type="button" class="chip" data-siraduzen="sira" aria-pressed="false">Sıra düzeni</button>
          </div>
        </div>
        <p class="field-hint">
          Bu bölüm yalnızca <strong>bahçe</strong> seçimini dikkate alır; diğer
          filtreler uygulanmaz. Böylece sıranın gerçek durumu görünür.
          “Sorunlu” = Zayıf, Hastalıklı, Kuruma Başladı, Kurudu, Söküldü.
        </p>
        <div id="rpSiralar"><div class="skeleton skeleton-card"></div></div>
      </section>

      <section class="panel" aria-label="Ağaç listesi">
        <div class="panel-head">
          <h2 class="mb-0">Ağaç listesi</h2>
          <span class="dim" id="rpListeSayi"></span>
        </div>
        <div id="rpListe"><div class="skeleton skeleton-card"></div></div>
      </section>

    </div>
  </div>`;
}

/* ==================================================================
 * 8) GÖRÜNÜM
 * ================================================================ */

/**
 * @param {HTMLElement} container
 * @param {object} [params]
 * @returns {Function} cleanup
 */
export default function render(container, params) {
  const durum = {
    filtre: filtreleriOku(params),
    agaclar: null,          // Map | null (null = henüz yüklenmedi)
    tumSatirlar: [],
    sayfa: 1,
    siraDuzen: "sorun",     // "sorun" | "sira"
    hata: null
  };

  container.innerHTML = kabukHtml(durum.filtre);

  /* --- Filtre alanlarını mevcut duruma göre ayarla --------------- */
  const el = {
    bahce: qs("#rpBahce", container),
    durum: qs("#rpDurum", container),
    cinsiyet: qs("#rpCinsiyet", container),
    asi: qs("#rpAsi", container),
    urun: qs("#rpUrun", container),
    yilMin: qs("#rpYilMin", container),
    yilMax: qs("#rpYilMax", container),
    ara: qs("#rpAra", container),
    foto: qs("#rpFoto", container),
    kayitli: qs("#rpKayitli", container),
    favori: qs("#rpFavori", container),
    sirakir: qs("#rpSirakir", container),
    rozet: qs("#rpFiltreRozet", container),
    ozet: qs("#rpOzet", container),
    capraz: qs("#rpCapraz", container),
    grafikler: qs("#rpGrafikler", container),
    siralar: qs("#rpSiralar", container),
    liste: qs("#rpListe", container),
    listeSayi: qs("#rpListeSayi", container),
    yazdirOzet: qs("#rpYazdirOzet", container)
  };

  el.bahce.value = durum.filtre.bahce;
  el.durum.value = durum.filtre.durum;
  el.cinsiyet.value = durum.filtre.cinsiyet;
  el.asi.value = durum.filtre.asi;
  el.urun.value = durum.filtre.urun;

  /* --- Hesaplama ve çizim ---------------------------------------- */

  /** Filtreli + sıralı liste (her çizimde bir kez hesaplanır) */
  let filtreliListe = [];

  function ciz() {
    const f = durum.filtre;

    // Yükleniyor durumu
    if (durum.agaclar === null) {
      const iskelet = `<div class="skeleton skeleton-card"></div>`;
      el.ozet.innerHTML = iskelet;
      el.capraz.innerHTML = iskelet;
      el.grafikler.innerHTML = iskelet;
      el.siralar.innerHTML = iskelet;
      el.liste.innerHTML = `<p class="dim"><span class="spinner" aria-hidden="true"></span> Ağaçlar yükleniyor…</p>`;
      el.listeSayi.textContent = "";
      return;
    }

    // Hata durumu
    if (durum.hata) {
      const mesaj = `
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">⛔</span>
          <h3>Rapor hazırlanamadı</h3>
          <p>${esc(durum.hata)}</p>
        </div>`;
      el.ozet.innerHTML = mesaj;
      el.capraz.innerHTML = "";
      el.grafikler.innerHTML = "";
      el.siralar.innerHTML = "";
      el.liste.innerHTML = "";
      return;
    }

    if (GARDEN_IDS.length === 0) {
      el.ozet.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">🌱</span>
          <h3>Henüz bahçe yok</h3>
          <p>Raporlar için önce Bahçeler ekranından bir bahçe tanımlayın.</p>
          <a class="btn btn-primary" href="#/bahceler">Bahçeleri aç</a>
        </div>`;
      el.capraz.innerHTML = "";
      el.grafikler.innerHTML = "";
      el.siralar.innerHTML = "";
      el.liste.innerHTML = "";
      el.listeSayi.textContent = "0 ağaç";
      el.yazdirOzet.textContent =
        `${filtreOzetMetni(f)} · 0 ağaç · ${fmtDate(new Date())}`;
      const n = aktifFiltreSayisi(f);
      el.rozet.textContent = n ? `${n} filtre etkin` : "filtre yok";
      el.rozet.classList.toggle("badge-brand", n > 0);
      return;
    }

    filtreliListe = sirala(filtrele(durum.tumSatirlar, f), f);
    const sy = sayimlar(filtreliListe);

    el.ozet.innerHTML = ozetHtml(sy, f);
    el.capraz.innerHTML = caprazHtml(filtreliListe, f);
    el.grafikler.innerHTML = grafiklerHtml(sy);
    el.siralar.innerHTML = siraRaporuHtml(durum.tumSatirlar, f, durum.siraDuzen);
    el.liste.innerHTML = listeHtml(filtreliListe, f, durum.yazdirTumu ? 0 : durum.sayfa);

    el.listeSayi.textContent = `${sayi(filtreliListe.length)} ağaç`;
    el.yazdirOzet.textContent =
      `${filtreOzetMetni(f)} · ${sayi(filtreliListe.length)} ağaç · ${fmtDate(new Date())}`;

    const n = aktifFiltreSayisi(f);
    el.rozet.textContent = n ? `${n} filtre etkin` : "filtre yok";
    el.rozet.classList.toggle("badge-brand", n > 0);
  }

  const cizGec = debounce(ciz, 60);

  /** Filtre değişti: adresi güncelle, listeyi başa sar, yeniden çiz */
  function filtreDegisti() {
    durum.sayfa = 1;
    filtreleriYaz(durum.filtre);
    ciz();
  }

  /* --- Olay bağlantıları ----------------------------------------- */

  const baglar = [];
  function bagla(hedef, olay, fn) {
    if (!hedef) return;
    hedef.addEventListener(olay, fn);
    baglar.push(() => hedef.removeEventListener(olay, fn));
  }

  bagla(el.bahce, "change", () => { durum.filtre.bahce = el.bahce.value; filtreDegisti(); });
  bagla(el.durum, "change", () => { durum.filtre.durum = el.durum.value; filtreDegisti(); });
  bagla(el.cinsiyet, "change", () => { durum.filtre.cinsiyet = el.cinsiyet.value; filtreDegisti(); });
  bagla(el.asi, "change", () => { durum.filtre.asi = el.asi.value; filtreDegisti(); });
  bagla(el.urun, "change", () => { durum.filtre.urun = el.urun.value; filtreDegisti(); });
  bagla(el.foto, "change", () => { durum.filtre.foto = el.foto.checked; filtreDegisti(); });
  bagla(el.kayitli, "change", () => { durum.filtre.kayitli = el.kayitli.checked; filtreDegisti(); });
  bagla(el.favori, "change", () => { durum.filtre.favori = el.favori.checked; filtreDegisti(); });
  bagla(el.sirakir, "change", () => { durum.filtre.sirakir = el.sirakir.checked; filtreDegisti(); });

  const yilDegisti = debounce(() => {
    const temizle = (v) => (/^\d{4}$/.test(String(v).trim()) ? String(v).trim() : "");
    durum.filtre.yilMin = temizle(el.yilMin.value);
    durum.filtre.yilMax = temizle(el.yilMax.value);
    filtreDegisti();
  }, 400);
  bagla(el.yilMin, "input", yilDegisti);
  bagla(el.yilMax, "input", yilDegisti);

  const aramaDegisti = debounce(() => {
    durum.filtre.ara = String(el.ara.value || "").slice(0, 60);
    filtreDegisti();
  }, 250);
  bagla(el.ara, "input", aramaDegisti);
  bagla(el.ara, "search", aramaDegisti);   // "x" ile temizleyince de çalışsın

  /* Tıklamaların hepsi tek yerden: buton içi HTML yeniden çizilse de
     dinleyici kaybolmaz (olay yetkilendirme). */
  bagla(container, "click", (e) => {
    const hedef = e.target instanceof Element ? e.target : null;
    if (!hedef) return;

    // --- Ağaç kartına git ---
    const satir = hedef.closest("tr[data-kod]");
    if (satir) {
      location.hash = "#/agac/" + satir.dataset.kod;
      return;
    }

    // --- Sayfa düğmeleri ---
    const sayfaBtn = hedef.closest("[data-sayfa]");
    if (sayfaBtn) {
      durum.sayfa = Number(sayfaBtn.dataset.sayfa) || 1;
      el.liste.innerHTML = listeHtml(filtreliListe, durum.filtre, durum.sayfa);
      el.liste.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    // --- Sütun sıralama ---
    const siralaBtn = hedef.closest(".rp-sirala");
    if (siralaBtn) {
      const alan = siralaBtn.dataset.alan;
      if (durum.filtre.sirala === alan) {
        durum.filtre.yon = durum.filtre.yon === "asc" ? "desc" : "asc";
      } else {
        durum.filtre.sirala = alan;
        durum.filtre.yon = "asc";
      }
      durum.sayfa = 1;
      filtreleriYaz(durum.filtre);
      ciz();
      return;
    }

    // --- Sıra raporu düzeni ---
    const duzenBtn = hedef.closest("[data-siraduzen]");
    if (duzenBtn) {
      durum.siraDuzen = duzenBtn.dataset.siraduzen;
      qsa("[data-siraduzen]", container).forEach((b) => {
        b.setAttribute("aria-pressed", String(b.dataset.siraduzen === durum.siraDuzen));
      });
      el.siralar.innerHTML = siraRaporuHtml(durum.tumSatirlar, durum.filtre, durum.siraDuzen);
      return;
    }

    // --- Diğer eylemler ---
    const eylemBtn = hedef.closest("[data-eylem]");
    if (!eylemBtn) return;

    switch (eylemBtn.dataset.eylem) {
      case "temizle":
        durum.filtre = { ...F_VARSAYILAN };
        el.bahce.value = HEPSI;
        el.durum.value = HEPSI;
        el.cinsiyet.value = HEPSI;
        el.asi.value = HEPSI;
        el.urun.value = HEPSI;
        el.yilMin.value = "";
        el.yilMax.value = "";
        el.ara.value = "";
        el.foto.checked = false;
        el.kayitli.checked = false;
        el.favori.checked = false;
        el.sirakir.checked = false;
        filtreDegisti();
        toast("Filtreler temizlendi.", "info");
        break;

      case "csv":
        csvIndir(filtreliListe);
        break;

      case "yazdir":
        // Yazdırma penceresi açılmadan önce son hâli çizili olsun;
        // yalnız açık sayfa değil, bütün liste basılsın
        durum.yazdirTumu = true;
        ciz();
        window.addEventListener("afterprint", () => { durum.yazdirTumu = false; ciz(); }, { once: true });
        setTimeout(() => window.print(), 60);
        break;
    }
  });

  /* --- Veri aboneliği -------------------------------------------- */

  const aboneCikis = subscribeTrees((agaclar) => {
    try {
      durum.agaclar = agaclar instanceof Map ? agaclar : new Map();
      durum.tumSatirlar = satirlariUret(durum.agaclar);
      durum.hata = null;
    } catch (err) {
      console.error("[rapor] Veri işlenemedi:", err);
      durum.hata = "Ağaç verileri okunurken bir sorun oluştu. Sayfayı yenileyip tekrar deneyin.";
    }
    cizGec();
  });

  ciz();   // önce yükleniyor iskeletini göster

  /* --- Temizlik --------------------------------------------------- */
  return function cleanup() {
    try { aboneCikis?.(); } catch { /* önemsiz */ }
    cizGec.cancel?.();
    yilDegisti.cancel?.();
    aramaDegisti.cancel?.();
    baglar.forEach((c) => { try { c(); } catch { /* önemsiz */ } });
    baglar.length = 0;
  };
}

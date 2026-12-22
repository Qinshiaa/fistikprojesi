# 🌰 Fıstık Bahçesi Takip

Antep fıstığı bahçesi için, **tarlada telefondan** kullanılmak üzere
yazılmış takip uygulamasıdır. **Local-first, offline-first bir PWA'dır:**
veri yalnız bu cihazda tutulur, uygulama internetsiz çalışır.
Kurulum, giriş, hesap ve Firebase yoktur.

**Yeni kurulum boş başlar:** hiç bahçe ve hiç ağaç yoktur. **Bahçeler >
Yeni bahçe ekle** iki seçenek sunar:

- **🛰️ Uydu haritasından ekle** — sihirbaz: uydu haritasında bahçenizi
  bulur, sınırını köşe köşe çizersiniz, ağaç aralığı / sıra aralığı /
  sıra yönü / kenar boşluğunu, sıra hizalamasını (köşe / orta / en iyi
  sığdır) ve yol payını girersiniz; bahçe içindeki yolları "Yol çiz"
  moduyla işaretlersiniz. Ağaçlar otomatik dizilir (yol alanlarına ağaç
  konmaz) ve her ağacın konumu (`posX`/`posY`) saklanır. İsteğe bağlı
  bahçe bilgileri (sulama, toprak, çeşit, dikim yılı, not) da sorulur.
- **🔲 Haritasız ekle** — sıra sayısı, sıradaki ağaç sayısı, yönler ve
  yol elle girilir. Haritasız bahçeye sonradan **🛰️ Uydu sınırı ekle**
  bağlantısıyla (`#/bahce/:id/uydu`) uydu sınırı eklenebilir; mevcut
  ağaçlar sınır içinde ızgara sırasına göre gösterilir.

Ölçüleri düzenlemek ve bahçeyi silmek de Bahçeler ekranından yapılır.

Uydu haritası sınırı (`field`) olan bahçelerde `#/bahce/:id` uydu haritasını
açar; `field` alanı olmayan eski bahçeler ızgara haritasını kullanmaya devam
eder. Uydu bahçe görünümünde sahip ağaçları sürükleyerek taşıyabilir, boş bir
yere dokunarak elle ağaç ekleyebilir, ağaçları silebilir ve bahçe
sınırını düzenleyip kaydedebilir.

**Ağaç kodu:** `B1-S01-A01` → *bahçe – sıra (2 hane) – ağaç/sütun (2 hane)*

**Bahçe yaşam döngüsü:** Bahçeler ekranından yeni bahçe eklenebilir, bir
bahçenin sıra sayısı, sıradaki ağaç sayısı (sıra sıra da girilebilir),
yönleri ve yol şeridi değiştirilebilir. Bir bahçe, ağaçları ve bütün
kayıtlarıyla birlikte silinebilir (son bahçe dahil). Silme akışı:
"🗑️ Bahçeyi sil" düğmesi, silinecek ağaç / kayıtlı ağaç / faaliyet
sayılarını gösteren bir onay penceresi açar. Kayıtlı ağaç veya faaliyet
varsa ayrıca bahçe adının tam olarak yazılması istenir; yanlış ad,
vazgeçme ya da hata durumunda hiçbir şey silinmez. Silme işlemi
**geri alınamaz**: o bahçenin ağaç belgeleri, geçmişi, sağlık kayıtları,
fotoğrafları, faaliyetleri, bahçe tanımı ve varsa eski parsel görüntüleri
cihazdan kaldırılır; başka bahçenin verisine dokunulmaz. Ölçüler
IndexedDB'de (`settings` deposu, `gardens` anahtarı) saklanır ve yedeğe
dahildir. Küçültme sonrası haritanın dışında kalan kayıtlar **silinmez**,
yalnızca gizlenir.

**Eski parsel sistemi kaldırıldı:** Fotoğraf yükleyip ölçek kalibrasyonu
yapmaya dayalı eski parsel düzenleyicisi (`#/parsel/:id`) ve haritadaki
parsel görüntüsü katmanı kaldırıldı. Bahçe tanımı `parcel` alanı
taşımaz; eski kayıtlarda bu alan varsa yüklenirken yok sayılır, hata
verilmez ve ağaçlar korunur. Yerine **uydu haritası tabanlı bahçe
sihirbazı** (`#/bahce/yeni`) geldi: Leaflet 1.9.4 proje içinde
(`vendor/leaflet/`) gelir, CDN kullanılmaz. Sihirbaz Esri World Imagery
uydu karolarını ve yer aramada Nominatim'i kullanır; bu dış istekler
yalnızca bahçe bulunurken internet gerektirir. Uygulamanın geri kalanı
çevrimdışı çalışır.

**Yedek uyumluluğu:** Güncel biçim v6'dır. v5, v4 yedekleri, B1/B2
bahçelerini içeren eski v3 yedekleri (`gardens: null` ya da B1/B2
tanımlı), v2 yedekleri ve eski prototip yedeği yüklenmeye devam eder.
`gardens` alanı olmayan bir yedekte B1/B2 kodu varsa B1/B2 bahçe
tanımları otomatik geri gelir. v5 yedeklerindeki `parcelImages` alanı
varsa da olmasa da hata verilmez; içeriği okunmaz ve geri yüklenmez.
v6 yedeğinde `parcelImages` yoktur. `gardens` içindeki bahçeler uydu
haritası sınırını isteğe bağlı `field` alanıyla (`{origin:{lat,lng},
corners:[{lat,lng},...]}`) taşıyabilir; bu alan doğrulanır ve korunur,
`field` alanı olmayan eski v6/v5 yedekleri aynen yüklenir. v7 ve sonrası
yedekler "daha yeni sürüm" diye reddedilir.

---

## NE YAPAR?

- **Yeni bahçe sihirbazı:** Uydu haritasında yer arama, "Konumumu bul",
  haritaya dokunarak sınır çizme (köşe sürükleme, geri al, temizle),
  "🛣️ Yol çiz" moduyla bahçe içindeki yol alanlarını işaretleme,
  aralık / sıra yönü / hizalama / yol payı ayarları, isteğe bağlı bahçe
  bilgileri (sulama, toprak, çeşit, dikim yılı, not), ağaç dizilimi
  önizlemesi ve kaydetme.
- **Haritasız bahçe ve sonradan uydu sınırı:** Yeni bahçe eklerken
  "🔲 Haritasız ekle" seçilirse ölçüler elle girilir. Sonradan bahçenin
  "🛰️ Uydu sınırı ekle" bağlantısı (`#/bahce/:id/uydu`) açılıp sınır
  çizilerek uydu görünümüne geçilir.
- **Uydu bahçe görünümü:** `field` alanı olan bahçelerde `#/bahce/:id`
  Esri World Imagery uydu haritasını, sınır poligonunu ve tüm ağaçları
  gösterir. Sahip, önce dokunduğu (seçtiği) ağacı sürükleyerek taşıyabilir (`posX`/`posY`), boş bir
  yere dokunarak `manual` ağaç ekleyebilir, elle eklediği ağacı onayla
  silebilir, sınır köşelerini ve yolları düzenleyip kaydedebilir. Yol
  alanlarına ağaç eklenemez ve ağaçlar yol alanına taşınamaz.
- **Harita:** Bahçenin gerçek yerleşimini ızgara olarak ekranda gösterir; her
  ağaç durumuna göre renklenir. Hücreye dokununca o ağacın kartı açılır.
  Izgara haritası `#/bahce/:id/izgara` adresinden her bahçede açılır; `field`
  alanı olan bahçelerde ızgara ekranının üstünde "🛰️ Uydu görünümü" bağlantısı
  bulunur.
- **Bahçe silme:** Bir bahçe, ağaçları, kayıtları, fotoğrafları ve
  faaliyetleriyle birlikte onay alınarak silinebilir.
- **Ağaç kartı:** Durum, cinsiyet, aşı, ürün durumu tek dokunuşla;
  dikim yılı, anaç, aşı çeşidi, dikim mesafesi, boy, gövde çapı, taç
  genişliği, GPS, durum puanı, hasat (kg), not ve fotoğraflar.
- **Sağlık kaydı:** Hastalık / zararlı / besin eksikliği / kuruma gözlemleri; tür, durum, hastalık ve belirtiler listeden seçilir, tarihçesiyle birlikte saklanır.
- **Faaliyetler:** Sulama, gübreleme, ilaçlama, budama, sürüm, ot
  mücadelesi, hasat, aşılama — kaydedilir **ve listelenir**.
- **Raporlar:** Bahçe / durum / aşı / ürün / cinsiyet filtreleri,
  kayıtsız ağaçlar dahil kapsama oranı.
- **Yedekleme:** Verinin tamamı tek bir JSON dosyasına aktarılır ve
  doğrulanarak geri yüklenir.
- **Çevrimdışı:** Tarlada çekim yokken de çalışır.

---

## BAHÇE SİLME

Bahçeler ekranındaki her bahçe panelinde (yalnız sahip için) **"🗑️ Bahçeyi
sil"** düğmesi vardır. Bahçe ölçüleri düzenleyicisindeki "🗑️ Bahçeyi sil"
düğmesi de aynı akışı kullanır.

1. Ağaç verisi henüz yüklenmediyse uyarı verilir ve silme yapılmaz.
2. Bahçenin ağaç sayısı, kayıtlı ağaç sayısı ve faaliyet sayısı hesaplanır.
   Faaliyet kayıtları okunamazsa uyarı verilir ve silme yapılmaz.
3. Onay penceresi bahçe adını, silinecek ağaç sayısını, kayıtlı ağaç
   sayısını ve faaliyet sayısını gösterir; "Bu işlem geri alınamaz."
   cümlesini içerir. Düğme "Evet, sil"dir; vazgeçilirse hiçbir şey silinmez.
4. Kayıtlı ağaç veya faaliyet varsa ayrıca bahçe adının yazılması istenir.
   Yazılan metin (baştaki/sondaki boşluklar kırpılmış) bahçe adıyla tam
   eşleşmezse silme yapılmaz ve uyarı gösterilir.
5. Onaylanırsa o bahçenin depodaki ağaç belgeleri, geçmişi, sağlık
   kayıtları, fotoğrafları (IDB ve bellek önbelleği), faaliyetleri, bahçe
   tanımı ve varsa eski `parcelImages` kayıtları silinir. Başka bahçenin
   verisine dokunulmaz. Silme başarısız olursa Türkçe hata mesajı gösterilir.

**Otomatik dizilim modülü:** `js/planting.js` saf bir modül olarak kalır.
`dizilimUret(alan, ayar)` artık ölçek kalibrasyonu istemez; girdisi
köşeleri **metre** cinsinden düzlem koordinatı olan bir poligondur
(`{ corners: [{x, y}], spacing: {tree, row, margin}, rowDir }`). Hata
mesajları (en az 3 köşe, ağaç/sıra aralığı 0,5–50 m, kenar payı, sıra yönü
0–359, en fazla 999 ağaç, dizilim oluşmadı) ve `B1-S01-A01` kod kuralı
korunur. Modülü uydu haritası sihirbazı (`#/bahce/yeni`) kullanır; sınır
  `js/field.js` ile coğrafi konumdan yerel metre düzlemine çevrilir.
  Dizilim `engeller` (yol poligonları) ve `hizalama` (kose / orta / eniyi)
  seçeneklerini de destekler; yol içine ya da `engelPay` kadar yakınına
  ağaç konmaz. Varsayılan hizalama eski davranışı (`kose`) korur.


## UYDU BAHÇE GÖRÜNÜMÜ (`#/bahce/:id`)

`field` alanı olan bahçelerde `#/bahce/:id` uydu haritasını açar; `field`
olmayan eski bahçelerde aynı rota ızgara haritasını açar. Izgara haritası
`#/bahce/:id/izgara` adresinden her bahçede açılabilir; `field` varsa ızgara
ekranının üstünde "🛰️ Uydu görünümü" bağlantısı görünür.

- **Yol alanları:** Sınır kaydındaki `field.roads` dizisi, her biri en az
  3 köşeli yol poligonlarını taşır. Uydu haritasında yollar turuncu
  gösterilir; "Sınırı düzenle" ve uydu sınırı ekleme ekranında "Yol çiz"
  modu ile eklenir/silinir. "Ağaç ekle" modunda yol üzerine dokunmak
  engellenir; sürüklenen ağaç yol alanına bırakılamaz.
- **Ağaç taşıma:** Sahip işaretleri sürükler; `store.setTreePosition(code, {x, y})`
  (arka uç `setTreePosition`) `posX`/`posY` değerini 2 ondalığa yuvarlayıp
  kalıcı yazar ve geçmişe "Harita konumu güncellendi" kaydı düşer.
- **Ağaç ekleme/silme:** "➕ Ağaç ekle" modunda boş bir yere dokununca
  `isAddableCell` kuralına uyan ilk kod bulunur ve `store.addManualTree` ile
  `manual:true` ağaç eklenir. Seçili her ağaçta (elle eklenen ya da temel
  yerleşim) **"🗑️ Ağacı sil"** düğmesi vardır; onaydan sonra ağaç,
  geçmişi, hastalık kayıtları ve fotoğraflarıyla birlikte silinir. Elle
  eklenen ağacın belgesi tümden kaldırılır; temel yerleşim ağacının belgesi
  `removed:true` mezar taşına dönüşür ve ağaç harita, ızgara, rapor ve
  toplamlardan kalıcı olarak çıkar. Silinen hücreye yeni ağaç eklenemez.
  Ağaç kartındaki **"🗑 Ağacı sil"** düğmesi de aynı `store.deleteTree`
  akışını kullanır.
- **Sınır düzenleme:** "✏️ Sınırı düzenle" modunda köşeler sürüklenir, poligon
  kenarına dokununca en yakın kenara köşe eklenir (en fazla 30), seçili köşe
  silinebilir (en az 3). "İptal" değişiklikleri atar; "💾 Sınırı kaydet"
  `validateField` sonrası `store.saveField(gardenId, field)` (arka uç
  `saveField`) çağırır. Sınır kaydı ağaçları yeniden dizmez; yalnız
  `posX`/`posY` alanı sonlu olan bu bahçe ağaçlarını coğrafi konumlarını
  koruyarak yeni `origin`e göre kaydırır. Yeni sınır 10 km dışında ağaç
  bırakıyorsa kayıt yapılmaz. Haritasız bahçeye ilk kez sınır eklenirken
  (`#/bahce/:id/uydu`) mevcut ağaçların konumu değişmez (`saveField`
  `field` alanı olmayan bahçeyi de kabul eder).
- **Karo yakınlaştırması:** Esri World Imagery en yakın karoyu 18.
  seviyede verir; harita en fazla 19. seviyeye yaklaşır ve 19'da 18.
  seviye karoları büyütülür. Böylece "Map data not yet available"
  karosu istenmez.
- Çevrimdışıyken karo katmanı eklenmez ve uyarı şeridi görünür; harita,
  seçim ve düzenleme işlemleri çalışmaya devam eder. Tüm ekranlarda olduğu
  gibi ağaç ve sınır değişiklikleri yalnız bu cihazda saklanır.

## VERİ NEREDE?

Uygulama tek modlu, **local-first** çalışır. Veri bu cihazda kalır;
hiçbir sunucuya gönderilmez. Dış ağ isteği yeni bahçe sihirbazında (Esri
World Imagery uydu karoları ve Nominatim yer arama isteği) ve uydu bahçe
görünümünde (`#/bahce/:id`, yalnız Esri World Imagery uydu karoları)
yapılır. Bu istekler internet gerektirir; uygulamanın geri kalanı
çevrimdışı çalışır.

| Veri | Nerede |
|---|---|
| Ağaçlar, geçmiş, hastalık, faaliyetler, ayarlar (`meta`, `user`, `gardens`) | IndexedDB — `fistik` veritabanı, sürüm 3 |
| Fotoğraflar | IndexedDB `photos` deposu — `Blob` olarak (küçük resim dahil) |
| Eski parsel görüntüleri | IndexedDB `parcelImages` deposu — yalnız geriye dönük uyumluluk için durur; yeni kayıt yazılmaz. Bir bahçe silinince o bahçeye ait eski kayıtlar da silinir. |
| Tema ve harita görünüm ayarları | `localStorage` |
| Eski sürüm verisi ve göç | `localStorage` (`fistik.v2.*` anahtarları, `fistikDB` prototip verisi) |

**IndexedDB depoları (sürüm 3):**

| Depo | Anahtar | İçerik |
|---|---|---|
| `trees` | `code` | Ağaç belgesi |
| `history` | `id` (`code` indeksi) | Ağaç değişiklik geçmişi |
| `health` | `id` (`code` indeksi) | Hastalık / kuruma kayıtları |
| `activities` | `id` | Bahçe faaliyetleri |
| `settings` | `key` | `meta`, `user`, `gardens` |
| `photos` | `id` (`code` indeksi) | Fotoğraf ve küçük resim `Blob`'ları |
| `parcelImages` | `id` (`gardenId` indeksi) | Eski parsel uydu görüntüsü `Blob`'ları (geriye dönük uyumluluk; yeni kayıt yazılmaz) |

IndexedDB kullanılamıyorsa (çok eski tarayıcı / kısıtlı gizli kip)
veri `localStorage`'da tutulur. Eski sürümden kalan `fistik.v2.*`
verisi ilk açılışta bir kez IndexedDB'ye kopyalanır; kaynak anahtarlar
silinmez.

**Önemli:** Tarayıcı verileri temizlenirse veya telefon değişirse veri
kaybolur. Düzenli yedek alın.

---

## YEDEKLEME

Yedekleme Ayarlar ekranından yapılır.

- **Tek dosya:** `fistik-yedek-YYYY-AA-GG.json`
- **Biçim v6:**
  ```json
  {
    "format": "fistik-yedek",
    "schemaVersion": 6,
    "exportedAt": "ISO tarih",
    "appName": "Fıstık Bahçesi Takip",
    "farmId": "fistik-bahcesi",
    "source": "local",
    "data": {
      "trees": {}, "history": {}, "health": {},
      "activities": [], "members": [], "invites": [], "gardens": []
    },
    "photos": {
      "B1-S01-A01": [
        { "id": "...", "ts": "...", "note": null, "bytes": 1234, "by": "...",
          "image": { "mime": "image/jpeg", "base64": "..." },
          "thumb": { "mime": "image/jpeg", "base64": "..." } }
      ]
    }
  }
  ```
  `members` ve `invites` biçim gereği boş dizidir; geri yüklemede
  dikkate alınmaz. `gardens` tanımlı bahçelerin dizisidir; bahçe yoksa
  boş dizidir (`[]`). Bahçeler `parcel` alanı olmadan kopyalanır; eski
  yedeklerdeki `parcel` alanı yok sayılır ve yeni yedeğe yazılmaz.
  Uydu haritası sihirbazıyla eklenen bahçelerde isteğe bağlı `field`
  alanı (`{ "origin": { "lat": ..., "lng": ... }, "corners": [ ... ] }`)
  bulunur ve yedeğe aynen yazılır. Eski
  yedeklerde `gardens` `null` olabilir; yedekte B1/B2 kodu varsa B1/B2
  tanımları geri yüklenir. v6 yedeğinde `parcelImages` alanı yoktur;
  v5/v4 yedeklerindeki `parcelImages` alanı (varsa da olmasa da) hata
  verilmez, okunmaz ve geri yüklenmez. `data.trees` içindeki ağaç
  kayıtlarında otomatik dizilim konumu `posX` / `posY` (metre, sistem
  alanı) da korunur; yedekten yüklenince ağaç konumları geri gelir.
- **Doğrulamalı geri yükleme:** Dosya önce baştan sona doğrulanır.
  Geçersizse hiçbir şey yazılmaz. Geçerli kayıtlar mevcut verinin
  üzerine birleştirilir; atlanan kayıt varsa onay penceresi ve başarı
  bildirimi toplam sayıyı gösterir.
- **Eski yedekler:** v5, v4, v3, B1/B2 bahçeli v3, v2 yedekleri ve eski
  prototip yedeği yüklenebilir (hepsi güncel biçime çevrilerek kabul
  edilir; prototip verisi otomatik olarak yeni biçime çevrilir).
  v5 yedeklerindeki `parcelImages` yok sayılır; görüntüler geri yüklenmez.
  v7 ve sonrası yedekler "Bu yedek daha yeni bir sürümle alınmış.
  Uygulamayı güncelleyip tekrar deneyin." mesajıyla reddedilir.
- **Bozuk dosya:** JSON okunamıyorsa, biçim/sürüm tanınmıyorsa veya
  zorunlu alanlar eksikse dosya reddedilir.

---

## GÜNCELLEME

- Uygulama açıkken yeni bir service worker sürümü kurulursa sayfa
  **"Yeni sürüm hazır — Güncelle"** sorusunu gösterir.
- Kullanıcı onaylayınca yeni sürüm devreye girer, sayfa yenilenir.
  **Veri kaybı olmaz:** veriler IndexedDB'de, yedekler dosyada kalır.
- Güncelleme yalnızca uygulama kabuğunu (html, css, js, ikonlar)
  değiştirir.
- **Geliştirici kuralı:** `sw.js` içindeki `CACHE_VERSION` değeri her
  dosya değişikliğinde **elle yükseltilir** (güncel sürüm
  `s-firebase-siz-21`; ör. `s-firebase-siz-21` → `s-firebase-siz-22`). Aksi
  halde tarayıcı eski kabuğu önbellekten vermeye devam eder.

---

## YEREL ÇALIŞTIRMA

> ⚠️ **`index.html` dosyasına çift tıklamayın.** Uygulama ES modülleri
> kullanır; `file://` protokolünde modüller ve service worker
> çalışmaz, ekran boş kalır.

Kök klasörde bir statik sunucu çalıştırın:

```bash
npx serve .
```

veya

```bash
python -m http.server 8080
```

Tarayıcıda `http://localhost:3000` (serve) veya
`http://localhost:8080` (python) adresini açın.

Service worker ve PWA kurulumu yalnızca **HTTPS** ya da **localhost**
üzerinde çalışır.

---

## BARINDIRMA

Herhangi bir statik dosya sunucusu veya statik barındırma yeterlidir.
Klasördeki dosyaları olduğu gibi koyun; derleme adımı yoktur.
Örnek ücretsiz seçenekler: GitHub Pages, Netlify. Hiçbir hesap zorunlu
değildir; yalnızca yerelde kullanmak için yukarıdaki yerel sunucu
yeterlidir. Yayına açılan adres HTTPS sunmalıdır.

---

## DOSYA YAPISI

```
fistikprojesi/
├── index.html                   Uygulama kabuğu (tek sayfa)
├── sw.js                        Service worker (çevrimdışı önbellek)
├── manifest.webmanifest         PWA tanımı: ad, ikonlar, kısayollar
├── eslint.config.mjs            ESLint yapılandırması
├── .gitignore
├── README.md                    Bu dosya
├── KURULUM.md                   Yerel kullanım ve yayınlama kılavuzu
│
├── css/
│   ├── base.css                 Tasarım tokenları + ortak bileşenler
│   ├── shell.css                Kabuk: açılış, başlık, gezinme, ayarlar
│   ├── map.css                  Bahçe haritası ızgarası
│   ├── card.css                 Ağaç kartı
│   ├── reports.css              Raporlar ve faaliyet ekranı
│   ├── wizard.css               Uydu haritalı bahçe ekleme sihirbazı
│   ├── fieldMap.css             Uydu bahçe görünümü
│   └── tasarim.css              Uygulama geneli tasarım katmanı (koyu yeşil kabuk, kartlar, yeni sayfalar)
│   (js/views: trees.js = Ağaçlar, calendar.js = Takvim, notes.js = Notlar, help.js = Yardım)
│
├── js/
│   ├── app.js                   Kabuk + hash yönlendirici + service worker
│   ├── layout.js                Bahçe geometrisi, sabit listeler, şema
│   ├── planting.js              Otomatik ağaç dizilimi (saf modül, ölçeksiz poligon)
│   ├── field.js                 Sınır dönüşümü, alan ve doğrulama (saf modül)
│   ├── util.js                  Ortak yardımcılar (esc/attr, tarih, toast…)
│   ├── photos.js                Fotoğraf küçültme/sıkıştırma, küçük resim
│   ├── db.js                    IndexedDB katmanı (sürüm 3)
│   ├── backup.js                Yedek v6 hazırlama ve doğrulama
│   ├── store.js                 TEK veri erişim noktası (yerel + yedek)
│   ├── backends/
│   │   └── local-backend.js     Tek arka uç: cihaz içi veri
│   └── views/                   Ekranlar — her biri render(container, params)
│       ├── home.js              #/            Ana sayfa (özet)
│       ├── gardens.js           #/bahceler    Bahçe listesi
│       ├── gardenWizard.js      #/bahce/yeni  Uydu haritalı bahçe ekleme
│       ├── map.js               #/bahce/B1[/izgara]  Izgara ağaç haritası
│       ├── fieldMap.js          #/bahce/B1    Uydu bahçe görünümü
│       ├── treeCard.js          #/agac/KOD    Ağaç kartı
│       ├── activity.js          #/faaliyet    Faaliyet kayıtları
│       ├── reports.js           #/rapor       Raporlar
│       └── settings.js          #/ayarlar     Ayarlar
│
├── vendor/
│   └── leaflet/                 Leaflet 1.9.4 (leaflet.js, leaflet.css,
│                                LICENSE, images/*) — proje içinde, CDN yok
│
├── icons/
│   ├── icon-192.png, icon-512.png
│   ├── icon-maskable-192.png, icon-maskable-512.png
│   ├── apple-touch-icon.png
│   ├── favicon-16.png, favicon-32.png
│   └── fistikk.png             Uygulama logosu (README simgesi)
│
└── yedek/
    └── index-orijinal.html      İlk prototip (referans; yayına dahil edilmez)
```

---

## VERİ MODELİ ÖZETİ

### Ağaç belgesi alanları (`js/layout.js` → `TREE_FIELDS`)

| Alan | Tip | Açıklama |
|---|---|---|
| `code`, `garden`, `row`, `col` | sistem | Koddan türetilir, elle değişmez |
| `status` | enum | Sağlıklı, Zayıf, Hastalıklı, Kuruma Başladı, Kurudu, Söküldü |
| `gender` | enum | Dişi, Erkek, Belirlenmedi |
| `grafted` | enum | Aşılı, Aşısız, Yeni Aşılandı |
| `product` | enum | Ürün yok, Az, Orta, İyi, Çok iyi |
| `plantYear` | tam sayı | 1900–2200 |
| `rootstock`, `variety`, `spacing` | metin | En fazla 120 karakter |
| `height`, `crown` | sayı | metre (0–100) |
| `trunk` | sayı | santimetre (0–500) |
| `gps` | metin | En fazla 80 karakter |
| `score` | tam sayı | Durum puanı 0–100 |
| `harvestKg` | sayı | Hasat, kg (0–10000) |
| `notes` | metin | En fazla 250 karakter |
| `favorite` | doğru/yanlış | Yıldızlı ağaç |
| `photoCount` | sistem | Fotoğraf sayısı |
| `updatedAt`, `updatedBy` | sistem | ISO tarih + kullanıcı adı |
| `manual`, `addedAt`, `addedBy` | sistem | Haritaya elle eklenen ağaç |
| `posX`, `posY` | sistem, sayı | Otomatik dizilim ağacının ve uydu haritasında taşınan ağacın düzlem koordinatı (metre, 0–10000). Otomatik dizilim, `addManualTree`, `setTreePosition` ve `saveField` yazar; normal kayıt ve toplu güncelleme yazamaz. |
| `removed` | sistem, doğru/yanlış | Silinmiş temel yerleşim ağacının mezar taşı işareti (`true`). Yalnızca `deleteTree` yazar; işaretli belge ekranlara verilmez ve yedekte korunur. |

**Boş = kayıt yok.** Şemadan geçen boş değerler `null` olur; hiçbir alan
"varsayılan" bir değerle doldurulmaz. Kayıt açılmamış ağaç haritada ve
raporlarda **"Kayıtsız"** sayılır (bu sanal bir durumdur, `status`
alanına yazılmaz).

### Bahçe tanımı

Bahçe tanımı `id`, `name`, `rows`, `cols`, `rowCounts`, `rowStarts`,
`dir` ve `roadAfterRow` alanlarından oluşur; `parcel` alanı taşımaz.
Uydu haritası sihirbazıyla eklenen bahçelerde isteğe bağlı `field`
alanı da bulunur: `{ origin: { lat, lng }, corners: [{ lat, lng }, ...],
roads?: [{ corners: [{ lat, lng }, ...] }] }`. `roads` yalnız varsa yazılır;
her yol en az 3, en fazla 30 köşedir (en fazla 20 yol). Alan hesaplanır,
saklanmaz; sınır en az 3, en fazla 30 köşedir ve en fazla 10 km
kapsamındadır. Bahçe tanımına isteğe bağlı `info` alanı eklenebilir:
`{ sulama, toprak, cesit, yil, not }`; boş değerler atılır, eski
kayıtlarda bulunmaz. Eski kayıtlarda `parcel` alanı varsa yüklenirken yok
sayılır. `field.roads` ve `info` yedekte doğrulanarak korunur (yedek biçim
sürümü v6 olarak kalır).

### Sabit listeler

Tümü `js/layout.js` içinde tek yerde tanımlıdır; ekranlar buradan okur.

- **Durum:** Sağlıklı · Zayıf · Hastalıklı · Kuruma Başladı · Kurudu · Söküldü *(+ sanal "Kayıtsız")*
- **Cinsiyet:** Dişi · Erkek · Belirlenmedi
- **Aşı:** Aşılı · Aşısız · Yeni Aşılandı
- **Ürün:** Ürün yok · Az · Orta · İyi · Çok iyi
- **Faaliyet:** Sulama · Gübreleme · İlaçlama · Budama · Sürüm / Toprak İşleme · Ot Mücadelesi · Hasat · Aşılama · Diğer
- **Kapsam:** Tüm bahçe · Belirli sıralar · Belirli bölge · Seçilen ağaçlar
- **Sağlık kayıt türü:** Hastalık · Zararlı · Besin Eksikliği · Kuruma
- **Sağlık durumu (hastalık, zararlı, besin eksikliği):** Belirti görüldü · Hafif · Orta · Şiddetli · İyileşti
- **Sağlık durumu (kuruma):** Kuruma başladı · İlerliyor · Tamamen kurudu · İyileşti

### Sınırlar

| Sınır | Değer | Nerede |
|---|---|---|
| Not uzunluğu | 250 karakter | `NOTE_MAX` |
| Kısa metin (anaç, çeşit, aralık) | 120 karakter | `METIN_MAX` |
| Fotoğraf boyutu | 900.000 bayt üst sınır (yeni fotoğraflar ~250 KB'a sıkıştırılır) | `MAX_PHOTO_BYTES`, `FOTO_HEDEF_BAYT` |
| Ağaç başına fotoğraf | 12 | `MAX_PHOTOS_PER_TREE` |
| Fotoğraf en uzun kenar | 1280 piksel | `treeCard.js` |
| Geçmiş sayfa boyutu | 50 kayıt | `HISTORY_PAGE` |
| Ağaç başına saklanan geçmiş | 200 kayıt | `HISTORY_KEEP` |

---

## KAPSAM DIŞI ÖZELLİKLER

Bu sürümde aşağıdaki özellikler **yoktur**. Daha önceki sürümde
bulunuyorlardı, bu sürümde kaldırılmıştır ve yerlerine yeni bir özellik
planlanmamıştır:

- **Paylaşım** (birden çok kullanıcı aynı bahçeyi kullanamaz)
- **Roller** (owner / editor / viewer yoktur)
- **Davetler**
- **Hesaplar / oturum açma**
- **Bulut depolama ve cihazlar arası eşitleme**

Uygulama bu cihazdaki yerel kullanıcı adını saklar. **Yerel kullanıcı adı**
kayıtlarda "kim güncelledi" bilgisinde (`updatedBy`, `by`) görünür;
Ayarlar ekranından değiştirilebilir. Bir hesap değildir; giriş ve şifre
yoktur.

Yedek dosyasındaki `members` ve `invites` alanları yalnızca biçim
uyumluluğu için boş dizidir.

---

## GELİŞTİRME NOTLARI

**Derleme adımı yoktur.** Ne webpack, ne npm install, ne TypeScript.
Dosyaları düzenleyip kaydedin, tarayıcıyı yenileyin. Yeni npm bağımlılığı
eklenmez.

### Kontroller

```bash
node --check js/app.js
npx eslint js sw.js
```

### Değişiklik yaparken

1. **Bahçe geometrisi ve sabit listeler tek kaynaktan gelir:**
   `js/layout.js`. Ağaç sayıları elle yazılmaz, `rowCounts` dizisinden
   hesaplanır. Yeni kurulumda bahçe yoktur; bahçe tanımları uygulamadaki
   **Bahçeler** ekranından girilir. Eski B1/B2 tanımları yalnızca
   `legacyGardenDefs()` içinde, eski yedek uyumluluğu için durur.
2. **Veriye doğrudan dokunmayın.** Ağaç, bahçe, geçmiş, hastalık,
   fotoğraf ve faaliyet verisi IndexedDB'ye (gerektiğinde `localStorage`'a)
   yalnızca `js/store.js` ve onun tek arka ucu `js/backends/local-backend.js`
   üzerinden yazılır. Ekranlardan yalnız tema (`app.js` → `setTheme`) ve
   ızgara haritası görünüm tercihleri (`map.js` → `fistik.map.zoom`,
   `fistik.map.desen`) `localStorage`'a yazılır.
3. **HTML'e değer basarken kaçış fonksiyonlarını kullanın**
   (`js/util.js`): metin içeriği için **`esc()`**, öznitelik için
   **`attr()`**.
4. **Tarihler makine-okunur saklanır** (`nowIso()` / `ts`), ekranda
   gösterirken tek bir biçimlendirme fonksiyonundan geçirilir.
5. **Service worker sürümü:** Her dosya değişikliğinde `sw.js` içindeki
   `CACHE_VERSION` değerini elle yükseltin.

### Service worker davranışı (`sw.js`)

| İstek türü | Strateji | Neden |
|---|---|---|
| Sayfa açılışı (HTML) | Önce bu sürümün kabuk önbelleği (`./index.html`, sonra `./`); yoksa ağdan al ve önbelleğe yaz | Bir sürüm boyunca karışık dosya verilmesin; çevrimdışı açılsın |
| `css` / `js` / ikon / manifest | Bu sürümün önbelleğinden ver | Kurulumda indirilen kopya kullanılsın |
| Başka kaynak | Karışma | Sihirbazın ve uydu bahçe görünümünün Esri karo / Nominatim isteklerine karışmaz |

`KABUK_DOSYALARI` listesi 43 girdidir (42 dosya + `./`). Listede
olmayan `vendor/leaflet/LICENSE` ve `icons/fistikk.png` çevrimdışı
çalışma için gerekli değildir.

Önbellekte sayfa yoksa ve ağ da yoksa 503 durumlu çevrimdışı sayfası
gösterilir. Etkinleşmede `fistik-` ile başlayıp bu sürüme ait olmayan
tüm önbellekler silinir. Yeni sürüm hazır olduğunda service worker
sayfaya `YENI_SURUM_HAZIR` mesajı yollar; sayfa kullanıcıya "Güncelle"
sorar ve onayda `SKIP_WAITING` mesajını geri gönderir.

### Gizlilik

- Veri bu cihazda kalır; uygulama bahçe verisini dış sunucuya göndermez.
- Ağ normalde yalnızca kendi dosyalarını (uygulama kabuğu) sunucudan
  almak için kullanılır. Yeni bahçe sihirbazında, bahçe bulunurken Esri
  World Imagery uydu karoları ve Nominatim yer arama isteği yapılır;
  arama metni Nominatim'e gider. Uydu bahçe görünümünde (`#/bahce/:id`)
  yalnız Esri World Imagery uydu karoları istenir. Bu istekler internet
  gerektirir ve bahçe verisi göndermez.
- Uygulamadan alınan JSON yedekleri kişisel bahçe verisi içerir;
  `.gitignore`'daki `yedekler/` ve `*.yedek.json` satırları bu yüzden
  vardır.

---

## İLGİLİ DOSYALAR

- **[KURULUM.md](KURULUM.md)** — Yerel kullanım, yayınlama, telefona
  kurma, yedekleme, sorun giderme.

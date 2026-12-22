# KURULUM KILAVUZU — Yerel Kullanım ve Yayınlama

Fıstık Bahçesi Takip tek modlu, local-first, offline-first bir PWA'dır.
Kurulum, giriş, hesap ve bulut servisi gerektirmez. Veri yalnızca
kullandığınız cihazda tutulur.

Bu kılavuz iki şeyi anlatır: uygulamayı kendi bilgisayarınızda/telefonunuzda
açmak ve dosyaları bir statik sunucuya koyup yayınlamak.

---

## 1) Klasörü yerel sunucuyla açma

Uygulama ES modülleri kullanır. **`index.html` dosyasına çift tıklamayın**;
`file://` protokolünde modüller ve service worker çalışmaz.

Kök klasörde bir terminal açın ve şunlardan birini çalıştırın:

```bash
npx serve .
```

veya

```bash
python -m http.server 8080
```

- `npx serve .` → tarayıcıda `http://localhost:3000` adresini açın.
- `python -m http.server 8080` → tarayıcıda `http://localhost:8080`
  adresini açın.

Durdurmak için terminalde **Ctrl + C**.

---

## 2) Statik bir sunucuya / barındırmaya koyma

Klasördeki dosyaları olduğu gibi herhangi bir statik dosya sunucusuna
veya statik barındırmaya koyun. Derleme adımı yoktur.

- Adres **HTTPS** sunmalıdır. Service worker ve PWA kurulumu yalnızca
  HTTPS ya da `localhost` üzerinde çalışır.
- `file://` ile açılamaz.
- Ücretsiz statik barındırma seçenekleri: GitHub Pages, Netlify gibi.
  Hiçbir hesap zorunlu değildir; yalnızca yerelde kullanmak için 1.
  adımdaki yerel sunucu yeterlidir.
- `yedek/` klasörünü ve `*.md` belgelerini siteye koymanız gerekmez.

---

## 3) Telefona PWA olarak kurma

Uygulama telefona kurulduğunda normal bir uygulama gibi görünür: ana
ekranda simgesi olur, tam ekran açılır ve internetsiz çalışır.

### Android (Chrome)

1. Chrome'u açın, sitenin adresini yazın.
2. Sayfa tam açılsın, birkaç saniye bekleyin (uygulama kendini telefona
   kaydeder).
3. Ekranın altında **"Uygulamayı yükle"** şeridi çıkarsa ona basın.
4. Çıkmazsa: sağ üstteki **⋮ (üç nokta)** > **"Uygulamayı yükle"**
   (bazı sürümlerde **"Ana ekrana ekle"**).
5. Açılan kutuda **"Yükle"** deyin.
6. Ana ekranda simge belirir. Bundan sonra hep buradan açın.

**Kısayollar:** Ana ekrandaki simgeye uzun basarsanız iki kısayol çıkar —
**Bahçeler**, **Yeni faaliyet**.

### iPhone / iPad (Safari)

> iPhone'da mutlaka **Safari** kullanın. Diğer tarayıcılar "ana ekrana
> ekleme" özelliğini aynı şekilde sunmaz.

1. **Safari**'yi açın, sitenin adresini yazın.
2. Ekranın altındaki **Paylaş** simgesine basın.
3. Listeyi aşağı kaydırıp **"Ana Ekrana Ekle"** seçeneğine dokunun.
4. Sağ üstteki **"Ekle"** düğmesine basın.
5. Ana ekranda simge belirir.

---

## 4) Tarlaya çıkmadan önce: internette bir kez açın

İlk açılışta uygulama boş başlar (henüz bahçe yoktur). **Bahçeler >
Yeni bahçe ekle** iki seçenek sunar: **🛰️ Uydu haritasından ekle**
sihirbazıyla uydu haritasında yerinizi arayın, sınırını köşe köşe çizin,
ağaç/sıra aralığı, sıra yönü ve kenar boşluğunu girip önizleyin ve
kaydedin; ya da **🔲 Haritasız ekle** ile sıra ve ağaç sayılarını elle
girin. Haritasız bahçeye sonradan Bahçeler ekranındaki **🛰️ Uydu
sınırı ekle** bağlantısından (`#/bahce/<id>/uydu`) uydu sınırı eklenebilir. Sihirbazın uydu görüntüsü
(Esri World Imagery) ve yer arama (Nominatim) için internet gerekir;
internet yoksa da sınırı çizebilirsiniz ve harita üzerinde uyarı
şeridi görünür. Bahçeyi kaydettikten sonra haritayı açın.

Uygulamayı **evde, internete bağlıyken bir kez açın** ve içinde biraz
gezinin (haritayı açın, bir ağaca girin). Böylece uygulama kabuğunun
(html, css, js, ikonlar) tamamını telefona indirir.

Sonra bir deneme yapın: uçak modunu açın, uygulamayı kapatıp yeniden
açın ve haritanın açıldığını doğrulayın. Çevrimdışıyken kayıt girip
fotoğraf ekleyebilirsiniz; veri hep cihazda kalır.

### Uydu haritalı bahçe ekleme (eski parsel sistemi kaldırıldı)

Fotoğraf yükleyip ölçek kalibrasyonu yapmaya dayalı eski parsel
düzenleyicisi kaldırıldı. Yerine **Bahçeler > Yeni bahçe ekle** ile
açılan 4 adımlı sihirbaz geldi: **Yeri bul → Sınırı çiz → Ayarlar →
Önizleme**. Leaflet 1.9.4 proje içinde (`vendor/leaflet/`) gelir; CDN
kullanılmaz. Uydu karoları Esri World Imagery'den, yer arama sonuçları
Nominatim'den alınır; bu dış istekler yalnızca bahçe bulunurken internet
ister. Uygulamanın geri kalanı çevrimdışı çalışır. Eski bahçe
kayıtlarındaki parsel bilgisi yüklenirken yok sayılır; ağaçlar ve diğer
veriler korunur. "Ölçüleri düzenle" ve "Bahçeyi sil" aynen çalışmaya
devam eder.

Bahçeyi kaydettikten sonra `#/bahce/<id>` (ör. `#/bahce/B1`) uydu
görünümünü açar: sınır poligonu ve ağaç işaretleri Esri uydu görüntüsü
üzerinde görünür. Önce dokunduğunuz ağacı sürükleyerek taşıyabilir, "➕ Ağaç ekle" ile
boş bir yere dokunarak elle ağaç ekleyebilir, elle eklediğiniz ağacı
onayla silebilir ve "✏️ Sınırı düzenle" ile köşeleri ve yolları düzenleyip
"💾 Sınırı kaydet" ile kaydedebilirsiniz. Sihirbazda ve sınır ekleme/
düzenleme ekranında "🛣️ Yol çiz" moduyla bahçe içindeki yol alanları
işaretlenir; bu alanlara ağaç konmaz. Sihirbaz ayrıca sıra hizalaması,
yol payı ve isteğe bağlı bahçe bilgilerini (sulama, toprak, çeşit,
dikim yılı, not) sorar. Sınır kaydı ağaçları yeniden
dizmaz; yalnız konumu kayıtlı (`posX`/`posY`) ağaçları yeni sınır
başlangıcına göre kaydırır. Bu işlemler `store.setTreePosition` ve
`store.saveField` (arka uçta aynı adlı fonksiyonlar) üzerinden yapılır.
Uydu görünümü yalnız Esri karo isteği yapar; internet yoksa karo katmanı
eklenmez ve uyarı şeridi görünür, düzenleme yine çalışır. Izgara
haritasını her zaman `#/bahce/<id>/izgara` adresinden açabilirsiniz;
`field` alanı olmayan eski bahçelerde `#/bahce/<id>` yine ızgarayı açar;
uydu sınırı eklemek için `#/bahce/<id>/uydu` adresini kullanın.

### Bahçe silme

Bahçeler ekranındaki **"🗑️ Bahçeyi sil"** düğmesi (ve ölçüler
düzenleyicisindeki aynı düğme) bir bahçeyi ağaçları, geçmişi, sağlık
kayıtları, fotoğrafları, faaliyetleri ve bahçe tanımıyla birlikte siler.
Onay penceresi bahçe adını, ağaç sayısını, kayıtlı ağaç sayısını ve
faaliyet sayısını gösterir; **"Bu işlem geri alınamaz."** uyarısı vardır.
Kayıtlı ağaç veya faaliyet varsa ayrıca bahçe adının tam olarak yazılması
istenir; yanlış ad ya da vazgeçmede hiçbir şey silinmez. Başka bahçenin
verisi etkilenmez.

## 5) İlk yedek ve geri yükleme

Veri yalnızca bu cihazda tutulur. Tarayıcı verisi temizlenirse veya
telefon değişirse veri kaybolur. Bu yüzden düzenli yedek alın.

### Yedek alma

1. **Ayarlar > Yedekleme** bölümüne gidin.
2. **"Yedek al"** düğmesine basın.
3. İnen `fistik-yedek-YYYY-AA-GG.json` dosyasını güvenli bir yere
   kopyalayın (ör. başka bir cihaz veya bulut sürücüsü).

### Geri yükleme

1. **Ayarlar > Yedekleme** bölümünde **"Dosya seç"** düğmesine basın.
2. Yedek dosyasını seçin.
3. Onay penceresindeki özeti kontrol edip **"Yükle"** deyin.
4. Kayıtlar mevcut verinin üzerine birleştirilir. Atlanan kayıt varsa
   onay penceresi ve başarı bildirimi bunu gösterir.

Güncel yedek biçimi v6'dır; v6 yedeğinde `parcelImages`
alanı yoktur. v5, v4, v2 yedekleri, eski v3 yedekleri (B1/B2 bahçeli ya
da `gardens: null` dahil) ve eski prototip yedeği de yüklenebilir;
yedekler güncel biçime (v6) çevrilerek kabul edilir. v5
yedeklerindeki `parcelImages` alanı (varsa da olmasa da) hata verilmez,
okunmaz ve geri yüklenmez. v7 ve sonrası yedekler "daha yeni sürüm"
mesajıyla reddedilir. Yedek v6, otomatik dizilim ağaçlarının
`posX`/`posY` konumlarını ve bahçelerin isteğe bağlı uydu haritası
sınırı `field` alanını da taşır; `field` alanı olmayan eski v6/v5
yedekleri aynen yüklenir. IndexedDB'deki `parcelImages`
deposu yalnız geriye dönük uyumluluk için durur; yeni kayıt yazılmaz.
Bozuk ya da yanlış biçimli dosya reddedilir; mevcut verinize dokunulmaz.

---

## 6) Yeni sürüm yayınlama

1. Değişen dosyaları güncelleyin (ör. `js/`, `css/`, `index.html`).
2. `sw.js` içindeki `CACHE_VERSION` değerini **elle** yükseltin
   (güncel sürüm `s-firebase-siz-21`; ör. `s-firebase-siz-21` →
   `s-firebase-siz-22`).
3. Dosyaları sunucuya/barındırmaya yükleyin.
4. Kullanıcı uygulamayı açtığında yeni service worker kurulur ve sayfa
   **"Yeni sürüm hazır — Güncelle"** sorusunu gösterir.
5. Kullanıcı onaylayınca yeni sürüm devreye girer. **Veri korunur.**

---

## 7) Sorun giderme

### Telefonda eski sürüm görünüyor

1. Uygulamadaki **"Yeni sürüm hazır — Güncelle"** uyarısına basın.
2. Uyarı çıkmıyorsa uygulamayı tamamen kapatın (arka plandan da silin)
   ve yeniden açın.
3. Hâlâ eskiyse Android'de **Ayarlar > Uygulamalar > Chrome >
   Depolama > Önbelleği temizle**; iPhone'da ana ekrandaki simgeyi
   silip 3. adımdaki kurulumu tekrarlayın.
4. Geliştirici tarafında: `sw.js` içindeki `CACHE_VERSION` gerçekten
   yükseltildi mi ve dosyalar yüklendi mi kontrol edin.

### Uygulama çevrimdışı açılmıyor

- Uygulamayı internete bağlıyken en az bir kez açıp gezinmiş olmalısınız
  (4. adım).
- Tarayıcı verileri/önbelleği silinmiş olabilir; internete bağlanıp bir
  kez daha açın.
- Adres HTTPS ya da `localhost` olmalıdır.

### `file://` ile açınca ekran boş

`index.html` dosyasına çift tıklamayın. 1. adımdaki gibi yerel bir
sunucu kullanın.

### "Quota exceeded" / depolama dolu

- Telefon depolaması dolmuş olabilir. Gereksiz fotoğrafları veya eski
  kayıtları silin.
- Fotoğraflar sıkıştırılarak saklanır; buna rağmen sığmayan eklenemez.
- Bazı fotoğrafları silip tekrar deneyin.

### Fotoğraf eklenmiyor

Uygulama fotoğrafı kaydetmeden önce küçültür (en uzun kenar ~1280
piksel, hedef ~250 KB). Sınırı aşan fotoğraf reddedilir. Ağaç başına en
fazla **12 fotoğraf** saklanır. Kamera çözünürlüğünü düşürüp tekrar
deneyin.

### Bozuk yedek reddedildi

Dosya okunabilir bir Fıstık Bahçesi yedeği değilse ya da yapısı
bozuksa uygulama dosyayı reddeder ve mevcut veriye dokunmaz. Doğru
dosyayı seçtiğinizden emin olun; yedek dosyasını bir düzenleyiciyle
elle değiştirmeyin.

### Tarayıcı verisi silinince veri gitti

Veri yalnızca bu cihazın tarayıcı verisinde tutulur. Tarayıcı verisi
temizlendiğinde veya telefon değiştiğinde veri geri gelmez; yalnızca
yedek dosyasıyla geri yüklenir. Bu yüzden düzenli yedek alın.

---

## HIZLI KONTROL LİSTESİ

- [ ] Klasörü yerel sunucuyla açtım (`npx serve .` veya
      `python -m http.server 8080`); `file://` kullanmadım.
- [ ] (Yayın için) Adres HTTPS sunuyor.
- [ ] Telefona PWA olarak kurdum (Android Chrome / iPhone Safari).
- [ ] Evde internete bağlıyken bir kez açıp gezdim; uçak modunda
      açıldığını denedim.
- [ ] İlk yedeği aldım ve bir yere kopyaladım.
- [ ] Gerektiğinde yedekten geri yüklemeyi denedim.
- [ ] Yeni sürümde `sw.js` içindeki `CACHE_VERSION` değerini yükselttim.

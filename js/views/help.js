/**
 * views/help.js — YARDIM
 * ------------------------------------------------------------------
 * Kısa kılavuz, sık sorulan sorular, klavye kısayolları ve sürüm bilgisi.
 */

export default function render(container) {
  container.innerHTML = `
    <div class="sayfa-basi">
      <h1>Yardım</h1>
      <p>Fıstık Bahçesi Takip Sistemi'ni kullanma kılavuzu ve sık sorulan sorular.</p>
    </div>

    <div class="yd-izgara">
      <section class="panel yd-kart">
        <div class="panel-head"><h2>Hızlı Başlangıç</h2></div>
        <ol class="yd-liste">
          <li><strong>Bahçeler:</strong> Yeni bahçe ekleyin; uydu görüntüsü üzerinden sınırı ve varsa yolları çizin veya hazır ızgara düzeni kullanın. Yol alanlarına ağaç yerleşmez.</li>
          <li><strong>Harita:</strong> Sıra ve ağaçlara tıklayın. Ağaca tıklayınca ağaç kartı açılır; sağ paneldeki “Detaylı Kart” da aynı kartı açar.</li>
          <li><strong>Ağaç Kartı:</strong> Cinsiyet, durum, aşı ve ürün bilgisini tek dokunuşla güncelleyin; not ve fotoğraf ekleyin. Sağlık sekmesinde kayıt türünü ve durumu seçin; hastalık, zararlı ve belirtileri yazmak yerine listeden işaretleyin.</li>
          <li><strong>Ağaçlar:</strong> Tüm ağaçları arayın, filtreleyin, CSV indirin ve toplu güncelleme yapın.</li>
          <li><strong>Yedek:</strong> Üst bardaki “Verileri Yedekle” düğmesi tüm kayıtları JSON dosyası olarak indirir.</li>
        </ol>
      </section>

      <section class="panel yd-kart">
        <div class="panel-head"><h2>Sayfalar</h2></div>
        <dl class="yd-sayfalar">
          <div><dt>Ana Sayfa</dt><dd>Özet sayılar, durum dağılımı, son güncellemeler ve bahçe kartları.</dd></div>
          <div><dt>Bahçeler</dt><dd>Bahçe ekleme, düzenleme, silme ve haritaya geçiş.</dd></div>
          <div><dt>Ağaçlar</dt><dd>Aranabilir tablo, filtre, sıralama, toplu işlem, CSV ve sayfalama. “Hastalıklı ağaçlar” düğmesi yalnız hastalıklı ağaçları süzer; satırdaki “Hastalık giderildi” düğmesi hastalığı kaldırır ve ağacı sağlıklı yapar.</dd></div>
          <div><dt>Hastalık Teşhisi</dt><dd>Ağaçta görülen belirtileri seçin; uyabilecek hastalık, zararlı ve besin eksikliği sıralanır.</dd></div>
          <div><dt>Harita</dt><dd>Sıra/sütun ızgarası, seçili ağaç özeti, durum özeti, filtre ve aralık kaydırıcıları.</dd></div>
          <div><dt>Faaliyetler</dt><dd>İlaçlama, gübreleme, budama, sulama, aşılama ve hasat kayıtları.</dd></div>
          <div><dt>Raporlar</dt><dd>Durum dağılımı, aylık eğilimler ve dışa aktarma.</dd></div>
          <div><dt>Takvim</dt><dd>Faaliyetlerin aylık görünümü ve günlük ayrıntı paneli.</dd></div>
          <div><dt>Notlar</dt><dd>Ağaç notları kartları, arama, sabitleme ve hızlı not ekleme.</dd></div>
          <div><dt>Ayarlar</dt><dd>Tema, genel ayarlar, yedekleme ve geri yükleme.</dd></div>
        </dl>
      </section>

      <section class="panel yd-kart">
        <div class="panel-head"><h2>Sık Sorulan Sorular</h2></div>
        <details class="yd-soru" open>
          <summary>Verilerim nerede saklanıyor?</summary>
          <p>Bu sürüm cihaz-öncelikli çalışır. Kayıtlar tarayıcının yerel veritabanında (IndexedDB) tutulur ve internet olmadan da açılır.</p>
        </details>
        <details class="yd-soru">
          <summary>Yedek nasıl alınır ve geri yüklenir?</summary>
          <p>Üst bardaki “Verileri Yedekle” düğmesi JSON dosyası indirir. Geri yüklemek için Ayarlar → Yedekleme bölümünü kullanın.</p>
        </details>
        <details class="yd-soru">
          <summary>Bir ağacı nasıl silerim?</summary>
          <p>Ağaç kartını açıp “Ağacı sil” düğmesini kullanın. Silme işlemi onay ister ve geri alınamaz.</p>
        </details>
        <details class="yd-soru">
          <summary>Durum renkleri ne anlama geliyor?</summary>
          <p>Sağlıklı (yeşil), Zayıf (sarı), Hastalıklı (kırmızı), Kuruma Başladı (turuncu), Kurudu (siyah), Söküldü (gri), Kayıtsız (açık gri) ve Aşısız (mor). Renkler harita, tablo, lejant ve raporlarda aynı kaynaktan gelir.</p>
        </details>
        <details class="yd-soru">
          <summary>Çevrimdışı kullanabilir miyim?</summary>
          <p>Evet. Uygulama ilk açılıştan sonra çevrimdışı önbelleğe alınır; tarla gibi internet olmayan yerlerde çalışır.</p>
        </details>
      </section>

      <section class="panel yd-kart">
        <div class="panel-head"><h2>Klavye Kısayolları</h2></div>
        <table class="yd-kisayol">
          <thead><tr><th>Kısayol</th><th>İşlev</th></tr></thead>
          <tbody>
            <tr><td><kbd>Ctrl</kbd> + <kbd>←</kbd></td><td>Önceki ağaç (ağaç kartında)</td></tr>
            <tr><td><kbd>Ctrl</kbd> + <kbd>→</kbd></td><td>Sonraki ağaç (ağaç kartında)</td></tr>
            <tr><td><kbd>Esc</kbd></td><td>Açık pencereyi / menüyü kapat</td></tr>
            <tr><td><kbd>Tab</kbd></td><td>Sonraki odaklanabilir öğe</td></tr>
            <tr><td><kbd>Enter</kbd></td><td>Seçili öğeyi aç / onayla</td></tr>
            <tr><td>Ok tuşları</td><td>Haritada ağaçlar arasında gezin</td></tr>
          </tbody>
        </table>
      </section>

      <section class="panel yd-kart yd-surum">
        <div class="panel-head"><h2>Sürüm Bilgisi</h2></div>
        <p><strong>Fıstık Bahçesi Takip Sistemi</strong> — v20.0</p>
        <p class="dim">Yerel-öncelikli (local-first) PWA · Çevrimdışı çalışır · Veriler cihazda saklanır.</p>
        <p class="dim">© 2026 Fıstık Bahçesi Takip. Tüm hakları saklıdır.</p>
      </section>
    </div>
  `;
}

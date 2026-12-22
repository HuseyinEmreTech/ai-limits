# AI Limitleri

GNOME Shell üst çubuğunda Claude, OpenCode Go ve Antigravity kullanım limitlerini gösteren küçük bir eklenti. Üst çubukta her etkin kaynağın en dolu penceresinin yüzdesi yazar, dil Ayarlar'dan seçilir (ör. `Claude %16  Go %30`); menüde pencereler, ilerleme çubukları, sıfırlanma zamanları ve son görülme zamanı bulunur.

## Sayılar nereden geliyor?

- **Claude (5 saat ve Hafta):** Ağ ve kimlik bilgisi kullanılmaz. Değerler yalnızca T3 Code'un yerel günlüklerinden (`~/.t3/userdata/logs/provider/*.log` ve döndürülmüş dosyaları) okunur. `~/.claude/.credentials.json` okunmaz. Veriler yalnızca Claude T3 Code'da kullanıldığında güncellenir; menüde son görülme zamanı gösterilir. Günlük dosyalarının yalnızca son 512 KB'ı (gerekirse 4 MB'a kadar) en yeni 12 dosya için okunur.
- **OpenCode Go (5 saat, Hafta, Ay):** Resmi `https://opencode.ai/inference/go/v1/usage` uç noktası kullanılır. API anahtarı Ayarlar penceresinde girilir ve yalnızca GNOME anahtar halkasında (libsecret) saklanır. İstekler 5 dakikada bir ve menü açıldığında (dakikada en fazla bir kez) yapılır.
- **Antigravity:** Google başka programların bu kotayı okumasına izin vermiyor; yalnızca bilgi satırı gösterilir.

## Kurulum

1. Depoyu bir klasöre kopyalayın ve şemayı derleyin:
   ```sh
   glib-compile-schemas schemas/
   ```
2. Klasörü `~/.local/share/gnome-shell/extensions/ai-limits@huseyinemretech.github.io` altına kopyalayın.
3. Oturumu kapatıp açın (Wayland'da kabuğu yeniden başlatmak gerekir) ve eklentiyi etkinleştirin:
   ```sh
   gnome-extensions enable ai-limits@huseyinemretech.github.io
   ```
4. OpenCode Go için **Ayarlar** penceresinden kişisel API anahtarınızı girin (anahtar `https://opencode.ai/console` adresinden oluşturulur).

Testler: `gjs -m tests/run.js`

## Lisans

GPL-2.0-or-later. Bkz. [LICENSE](LICENSE).

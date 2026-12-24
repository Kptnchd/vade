# Vade
Kişisel harcama takibi. Kayıtlar tarayıcının yerel deposunda durur, belgeler cihazda okunur.

- `npm install`, `npm run dev`: geliştirme
- `npm test`: hesaplama ve aktarma testleri
- `npm run build`: yayın dosyaları (`dist/`), `npm run build:tek`: tek HTML dosyası (`dist-tek/`)

`src/domain` hesaplamalar, `src/parsers` belge okuyucular, `src/screens` ekranlar. Bütün tutarlar kuruş ve tam sayıdır. Bakiye ve borç, yüklenen son belgeden başlayıp sonraki işlemlerle hesaplanır.

Resim olarak kaydedilmiş dökümler tarayıcıda çalışan yazı tanımayla (Tesseract) okunur; dosyaları bu siteden iner, belge hiçbir yere gönderilmez.

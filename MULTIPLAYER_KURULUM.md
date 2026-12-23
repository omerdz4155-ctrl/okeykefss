# 17 Açar Okey — Ücretsiz Online Multiplayer Kurulum ve Yayına Alma Rehberi

Bu proje **Firebase Realtime Database (Ücretsiz Spark Plan — kredi kartı gerekmez)** ile gerçek zamanlı çok oyunculu (multiplayer) altyapıya hazırdır.

- Oda kodu (`#482917`) veya davet linki (`?oda=482917`) ile arkadaşların farklı telefon/bilgisayarlardan aynı odaya bağlanabilir.
- Bekleme odasında **sürükle-bırak ile eş değiştirme** tüm cihazlarda anında senkronize olur.
- Her oyuncu kendini masanın altında, eşini karşısında görür; ıstaka dizilimi sıfır gecikmeyle korunur.
- Bir arkadaşının interneti koparsa Firebase `onDisconnect()` sayesinde **anında Bot devralır**, oyun bölünmez ve arkadaşın geri döndüğünde kendi koltuğunu geri alır.

---

## Adım 1: Ücretsiz Firebase Realtime Database Oluştur (3 Dakika)

1. [Firebase Console](https://console.firebase.google.com/) adresine Google hesabınla gir ve **Add project (Proje ekle)** butonuna tıkla.
2. Proje adı ver (örn. `okey-17-acar`), Google Analytics'i kapatabilirsin → **Create project**.
3. Sol menüden **Build → Realtime Database** bölümüne gir → **Create Database** tıkla.
4. Konum olarak **Belgium (`europe-west1`)** seç (Türkiye'ye en düşük ping!), başlangıç kuralı olarak **Start in test mode** seç → **Enable**.
5. **Rules (Kurallar)** sekmesine geçip aşağıdaki kuralları yapıştır ve **Publish** de:

```json
{
  "rules": {
    "rooms": {
      "$roomCode": {
        ".read": true,
        ".write": true
      }
    }
  }
}
```

6. Sol üstteki dişli simgesinden **Project settings (Proje ayarları)** → aşağıda **Your apps** bölümünde **`</>` (Web)** ikonuna tıkla, bir uygulama adı yaz (örn. `okey-web`) → **Register app**.
7. Ekranda çıkan `firebaseConfig` bilgilerini kopyala.

---

## Adım 2: Bilgisayarında Test Et (`.env` Dosyası)

Proje klasöründe `.env.example` dosyasını `.env` olarak kopyala ve Firebase'den aldığın değerleri yapıştır:

```env
VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=okey-17-acar.firebaseapp.com
VITE_FIREBASE_DATABASE_URL=https://okey-17-acar-default-rtdb.europe-west1.firebasedatabase.app
VITE_FIREBASE_PROJECT_ID=okey-17-acar
VITE_FIREBASE_STORAGE_BUCKET=okey-17-acar.firebasedatabase.app
VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef123456
```

Ardından dev sunucusunu yeniden başlat:

```bash
npm run dev
```

Giriş ekranının sol üstünde **`ONLINE (FIREBASE)`** yeşil rozetini gördüğün anda gerçek zamanlı multiplayer aktif demektir!

---

## Adım 3: Ücretsiz Yayına Alma (Vercel — Önerilen, 2 Dakika)

1. Projeyi GitHub'da bir repoya yükle (`.gitignore` `.env` dosyasını otomatik gizler).
2. [vercel.com](https://vercel.com/) adresine GitHub ile ücretsiz giriş yap.
3. **Add New → Project** deyip reponu seç (Framework otomatik **Vite** olarak algılanır).
4. **Environment Variables** kısmına yukarıdaki 7 `VITE_FIREBASE_*` değişkenini tek tek ekle.
5. **Deploy** butonuna tıkla! 1 dakika içinde sana `https://okey-17-acar.vercel.app` gibi ücretsiz HTTPS linkin hazır olur.
6. Linki arkadaşlarına gönder — biri **Oda Kur** desin, diğerleri oda kodunu veya **Davet Linkini** açıp masaya otursun!

### Alternatif: Netlify (Sürükle-Bırak ile)
1. `.env` dosyanı doldurduktan sonra `npm run build` çalıştır.
2. [app.netlify.com/drop](https://app.netlify.com/drop) sayfasına oluşan `dist/` klasörünü sürükleyip bırak — anında canlı link alırsın!

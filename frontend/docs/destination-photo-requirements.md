# TRIPLY — Destinasyon fotoğrafları: backend'den beklenenler

**Kimin için:** backend geliştiricisi (Person 2)
**Durum:** öneri. Frontend tarafında geçici çözüm uygulandı; backend'de hiçbir şey değiştirilmedi.

## Sorun

`GET /api/v1/destinations/:slug/images`, Unsplash'te yalnızca `"<şehir> <ülke>"` sorgusuyla arama yapıyor (`images.service.ts`). Unsplash sonuçları konuma göre doğrulanmadığı için bazen yakındaki başka bir yerin fotoğrafı ilk sırada geliyor. Örnek (Aralık 2026):

| Slug      | İlk sonuç (altText)                           | Sorun                           |
| --------- | --------------------------------------------- | ------------------------------- |
| `antalya` | "A white lighthouse with a flag on top of it" | Alanya feneri, Antalya değil    |
| `izmir`   | "Three seagulls flying over a body of water…" | Tanınır bir İzmir simgesi değil |
| `kayseri` | "A brightly lit building at night"            | Belirsiz                        |

## Frontend'deki geçici çözüm

1. **Seçilmiş simge fotoğrafları** (`frontend/src/features/destinations/curatedPhotos.ts`)
   - Antalya, İstanbul, İzmir, Kayseri, Budapeşte, Paris ve Roma için Wikimedia Commons'tan elle seçilmiş birer simge fotoğrafı ilk sırada gösteriliyor: Kaleiçi, Ayasofya, Saat Kulesi, Erciyes, Parlamento, Eyfel ve Kolezyum.
   - Yazar ve lisans, her dosyanın Commons sayfasından doğrulandı ve fotoğrafın altında gösteriliyor (CC BY / CC BY-SA / kamu malı).
2. **Sıralama:** diğer şehirlerde Unsplash sonuçlarından altText'inde şehir adı veya bilinen bir simge geçenler öne alınıyor.
3. **Yedek:** fotoğraf yoksa mevcut degrade arka plan gösteriliyor.

Bu çözüm yalnızca listedeki şehirleri kapsıyor. Kalıcı çözüm backend'de.

## İstenenler

1. **Simge tabanlı sorgu**
   - Şehir başına isteğe bağlı bir arama ipucu ekleyin (ör. `cities.photo_query`: `"Kaleiçi Antalya"`, `"Galata Tower Istanbul"`, `"Izmir Clock Tower"`, `"Mount Erciyes Kayseri"`).
   - Önce bu sorgu, sonuç yoksa `"<şehir> <ülke>"` denenmeli.
   - Önbellek anahtarı sorguya göre olduğu için mevcut önbellek yapısı aynen çalışır.
2. **Konum doğrulama (isteğe bağlı)**
   - Unsplash'in `GET /photos/:id` yanıtındaki `location.city` / `location.country` / `location.position` alanlarıyla şehir dışından gelen fotoğraflar elenebilir. Örneğin fotoğrafın konumu şehir koordinatına 30 km'den uzaksa sona alınabilir.
   - Bu, fotoğraf başına ek bir istek demek ve ücretsiz kotada (≈50 istek/saat) dikkat ister. Yalnızca ilk 1–2 sonuç için ve önbellekle birlikte önerilir.
3. **Seçilmiş görsel alanı (isteğe bağlı)**
   - `city_images` tablosuna (database-architecture.md) elle seçilmiş görseller eklenebilir: `url`, `author`, `license`, `license_url`, `source_url`, `source = 'TRIPLY'`.
   - Yanıtta Unsplash sonuçlarından önce gelmeli. Bu hazır olunca frontend'deki `curatedPhotos.ts` kaldırılabilir.
4. **Yanıt biçimi değişmemeli.** Yeni bir sağlayıcı eklenirse her öğede şu alanlar bulunmalı: `provider`, `attribution`, `license`, `licenseUrl` (veya `null`), `sourceUrl`. Frontend, Unsplash dışındaki fotoğraflar için yazar · lisans · kaynak bilgisini gösterir.

Ücretli servis veya yeni anahtar gerekmez. Unsplash anahtarı yalnızca backend'de kalır.

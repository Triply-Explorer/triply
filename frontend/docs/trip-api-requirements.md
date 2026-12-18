# TRIPLY — Frontend'in Trip API'den beklentileri

**Kimin için:** backend geliştiricisi (Person 2)
**Hazırlayan:** frontend (Person 1)
**Durum:** Backend'de §7.3 ve §7.6–§7.10 var (backend/docs/api-contract.md): gün gün plan (duraklar, notlar, sıralama), durak fotoğrafları, üyeler ve davetler, paylaşım linki, PDF ve hesap silme. Frontend `features/trips/api.ts` listeyi `TripSummary` biçimine çeviriyor (`name` → `title`, `destinations` → `cities`, `role` ve `ownerName` API'den, `memberCount` = 0). Planlayıcı `features/trips/TripPlanner.tsx`, herkese açık sayfa `pages/SharedTripPage.tsx` (`/shared/<token>`). Aşağıdaki öneriler (boş tarihler) hâlâ açık.

Bu belge yeni bir tasarım değildir. `backend/docs/api-contract.md` §8.4 ile `backend/docs/database-architecture.md` §4.3'te zaten planlanmış olan Trip alanından, **dashboard ve "Plan a trip" akışının ilk sürümü için gereken en küçük parçayı** ve beklenen JSON alanlarını belirtir. Genel kurallar (zarf `{ success, data, meta }`, camelCase, `YYYY-MM-DD` tarihler, boş alanların `null` olarak gelmesi, `404 RESOURCE_NOT_FOUND` gizlilik kuralı) api-contract §1–§3'teki gibidir.

## 1. Frontend'deki mevcut durum

| Konu                                 | Durum                                                                                                                                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard "My trips" kartı           | Profesyonel boş durum ("No trips yet") ve **Plan a trip** düğmesi. Sahte veri yok.                                                                                                |
| "Plan a trip" (HOME ve şehir paneli) | Keşif/arama akışını açar. Şehir panelinde "Trip planning is coming soon" bilgisi ve şehri kaydetme önerisi gösterilir.                                                            |
| Kod                                  | `frontend/src/features/trips/types.ts` (`TripSummary`, `TripCity`, `TripRole`, `tripStatus`), `frontend/src/features/trips/api.ts` (`fetchTrips`, `TRIPS_API_AVAILABLE = false`). |
| Açma                                 | Endpoint hazır olduğunda `TRIPS_API_AVAILABLE` `true` yapılır ve yanıt doğrulaması eklenir.                                                                                       |

## 2. Öncelikli endpoint'ler (ilk sürüm)

Hepsi oturum ister (`Authorization: Bearer <access token>`). Yanıtlarda `Cache-Control: no-store` bulunur.

| #   | Endpoint                                                            | Yetki     | Frontend'de kullanıldığı yer                         |
| --- | ------------------------------------------------------------------- | --------- | ---------------------------------------------------- |
| 1   | `GET /api/v1/trips`                                                 | 🔐        | Dashboard "My trips" kartı, globe üzerindeki rota    |
| 2   | `POST /api/v1/trips`                                                | 🔐        | "Plan a trip" → yeni gezi (isteğe bağlı ilk şehirle) |
| 3   | `GET /api/v1/trips/:tripId`                                         | 🔐 üye    | Gezi detay ekranı (sonraki aşama)                    |
| 4   | `PATCH /api/v1/trips/:tripId` · `DELETE /api/v1/trips/:tripId`      | 🔐 sahip  | Başlık/tarih düzenleme, silme                        |
| 5   | `POST /api/v1/trips/:tripId/cities` · `DELETE …/cities/:tripCityId` | 🔐 editör | Şehir panelinden "Add to trip"                       |
| 6   | `PUT /api/v1/trips/:tripId/cities/order`                            | 🔐 editör | Rota sıralama                                        |

Gün, durak, fotoğraf, PDF, üyelik ve paylaşım endpoint'leri (api-contract §8.4–§8.5) ilk sürüm için gerekli değildir.

### 2.1 `GET /api/v1/trips`

Kullanıcının sahibi olduğu ve ortak olduğu geziler.

- Sorgu: `page` (varsayılan 1), `limit` (varsayılan 20, en fazla 50).
- Sıralama: tarihi olan geziler `startDate` artan; tarihsizler (`null`) en sonda, `updatedAt` azalan.
- `200`, koleksiyon zarfı ve `meta` (page, limit, total, totalPages).

```json
{
  "success": true,
  "data": [
    {
      "id": "6f1c…",
      "title": "Spring in Central Europe",
      "description": null,
      "startDate": "2027-04-10",
      "endDate": "2027-04-18",
      "role": "OWNER",
      "memberCount": 1,
      "cities": [
        {
          "id": "a91e…",
          "destinationId": "budapest",
          "name": "Budapest",
          "country": "Hungary",
          "countryCode": "HU",
          "latitude": 47.4979,
          "longitude": 19.0402,
          "position": 0,
          "arrivalDate": "2027-04-10",
          "departureDate": "2027-04-13"
        }
      ],
      "createdAt": "2026-12-13T10:00:00.000Z",
      "updatedAt": "2026-12-13T10:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

Notlar:

- `cities`, `position` sırasına göre gelir. Kart ve globe rotası için yalnızca bu alanlar yeterlidir; günler ve duraklar burada **gelmemelidir** (liste hafif kalsın).
- `destinationId`, katalogdaki şehir **slug**'ıdır (`GET /destinations/:slug` ile aynı). Frontend fotoğrafı bununla `GET /destinations/:slug/images` üzerinden alır, bu yüzden ayrıca kapak görseli alanı gerekmez.
- `role`: `trips.owner_id` için `OWNER`, `trip_members.role` için `EDITOR` veya `VIEWER`.
- `memberCount`: sahip dışındaki ortak sayısı.
- **Durum alanı gerekmez.** `planning / upcoming / ongoing / completed` değerini frontend tarihlerden ve kullanıcının yerel gününden hesaplar (`tripStatus`).

### 2.2 `POST /api/v1/trips`

```json
{
  "title": "Spring in Central Europe",
  "description": null,
  "startDate": null,
  "endDate": null,
  "destinationId": "budapest"
}
```

- `title` zorunludur, 1–100 karakter. `description` en fazla 2000 karakter.
- `startDate` ve `endDate` ya ikisi birlikte `null` ya da ikisi birlikte dolu olmalı; ayrıca `endDate >= startDate`.
- `destinationId` isteğe bağlıdır. Verilirse `position = 0` olan ilk `trip_cities` satırı da aynı işlemde oluşturulur. Bu, "Plan a trip"in bir şehir panelinden tek istekle çalışmasını sağlar.
- Yanıt: `201` ve `data` içinde §2.1'deki `TripSummary` biçimi.
- Hatalar: `400 VALIDATION_ERROR` (`details[]` alan bazında), `404 DESTINATION_NOT_FOUND` (bilinmeyen slug), `401`.

### 2.3 `POST /api/v1/trips/:tripId/cities`

```json
{ "destinationId": "prague", "arrivalDate": null, "departureDate": null, "position": null }
```

- `position: null` şehri rotanın sonuna ekler.
- Yanıt: `201`, `data` = güncel `TripSummary` (frontend kartı ve rotayı tek yanıtla yeniler).
- `VIEWER` rolündeki üye için `403 FORBIDDEN`. Erişimi olmayan kullanıcı için `404 RESOURCE_NOT_FOUND`.

### 2.4 `PUT /api/v1/trips/:tripId/cities/order`

```json
{ "tripCityIds": ["a91e…", "c02b…", "d77f…"] }
```

- Liste, gezinin tüm şehir kimliklerini tam olarak bir kez içermelidir; aksi halde `400 VALIDATION_ERROR`.
- Yanıt: `200`, güncel `TripSummary`.

## 3. Frontend'in istemci davranışı (bilgi için)

- POST, PUT, PATCH ve DELETE istekleri **hiç tekrar denenmez**. Yalnızca GET, `503 DATABASE_UNAVAILABLE` alınınca bir kez tekrar denenir. Bu yüzden POST'ların idempotent olması gerekmez, ama çift tıklamaya karşı frontend düğmeyi kilitler.
- Her istek `X-Requested-With: XMLHttpRequest` ve `credentials: 'include'` ile gider; `401` gelirse access token bir kez yenilenip istek bir kez tekrarlanır (favorites ile aynı).
- Dashboard'da "My trips" kartı ilk 3 geziyi, globe ise en yakın gezinin rotasını gösterecek.

## 4. Açık sorular (backend kararı)

1. `GET /trips` yanıtına bir sonraki aşamada `dayCount` (gün sayısı) eklenebilir mi? Kartta "8 days · 3 cities" gibi bir satır için kullanılabilir; zorunlu değil.
2. Gezisi olan bir şehir için şehir panelinde "In your trip: …" göstermek istersek, ayrı bir `GET /trips?destination=budapest` filtresi mi yoksa listeyi istemcide süzmek mi tercih edilir? Frontend için ikisi de olur.
3. Konuk (oturumsuz) kullanıcının "Plan a trip" ile başlattığı taslak, giriş yapınca hesaba aktarılacak mı? Şimdilik frontend oturumsuz kullanıcıya giriş penceresini açacak.

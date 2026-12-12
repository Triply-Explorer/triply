# TRIPLY — External API Research

| | |
|---|---|
| **Status** | Research for team review (Stage 6) — no implementation |
| **Verification date** | 2026-12-12 (all official pages listed below were fetched on this date) |
| **Owner** | Person 2 (backend & database) |
| **Related documents** | [external-api-architecture.md](external-api-architecture.md) · [data-sourcing-strategy.md](data-sourcing-strategy.md) · [database-architecture.md](database-architecture.md) · [api-contract.md](api-contract.md) |

---

## Contents

1. [Method and reliability markers](#1-method-and-reliability-markers)
2. [Open data licenses vs. hosted API policies](#2-open-data-licenses-vs-hosted-api-policies)
3. [Summary matrix](#3-summary-matrix)
4. [Provider profiles](#4-provider-profiles)
5. [Provider selection per feature](#5-provider-selection-per-feature)
6. [Route calculation vs. stop-order optimization](#6-route-calculation-vs-stop-order-optimization)
7. [Unverified information and open questions](#7-unverified-information-and-open-questions)
8. [Sources](#8-sources)

---

## 1. Method and reliability markers

- Every fact below was taken from the provider's **official** website, documentation, terms or
  pricing page on **2026-12-12**. No account was created, no API key was requested and no
  paid service was used. Prices, quotas and policies change: re-check them before relying on
  them in production or in the final presentation.
- Markers used in the tables:

| Marker | Meaning |
|---|---|
| ✅ **Verified** | Stated on the official page cited in §8 on the verification date. |
| ⚠️ **Unverified** | Not found on the pages read, the page could not be rendered, or official pages contradict each other. Must be checked before use. |
| 💬 **Assessment** | Our own engineering judgment, not a provider statement. |

- "Free" in this document always means *the provider's free tier as published*, not a promise
  that it will stay free.

---

## 2. Open data licenses vs. hosted API policies

Two different things are often confused. TRIPLY must respect **both**:

| Layer | What it governs | Examples |
|---|---|---|
| **Data license** | What we may do with the *data* (copy, store, modify, redistribute) and how we must attribute it. | OpenStreetMap data — ODbL. GeoNames — CC BY 4.0. Wikipedia/Wikivoyage text — CC BY-SA 4.0. Wikidata — CC0. Open-Meteo data — CC BY 4.0. |
| **Service usage policy / API terms** | How we may use a *particular server* that hands out the data (rate, identification, commercial use, caching of responses). | OSM tile and Nominatim policies (1 req/s, no autocomplete). OSRM demo server (non-commercial, 1 req/s). Geoapify, Unsplash, REST Countries terms. |

Consequences:

- OSM data is openly licensed, but the **public OSM servers** (tiles, Nominatim, Overpass) are
  donated community infrastructure with strict policies. A commercial provider built on OSM
  (Geoapify) sells *access*, not the data; its own terms apply **in addition to** ODbL
  attribution.
- Open data can also be **downloaded and self-hosted** (GeoNames dumps, OSM extracts,
  OSRM, openrouteservice, Frankfurter). For a two-person project, self-hosting servers is out of
  scope; downloading static files at seed time is in scope.

---

## 3. Summary matrix

Legend: 🔑 key required · 📝 account required · 💳 card required · ✅ verified · ⚠️ unverified.

| # | Provider | Main use for TRIPLY | Key / account | Free usage (official) | Commercial on free tier | Attribution | Storing results | Fit |
|---|---|---|---|---|---|---|---|---|
| 1 | REST Countries | Country metadata | 🔑📝 ✅ | 1,000 req/month; 20 req/10 s ✅ | No: free tier for "evaluation, prototyping, and personal projects" ✅ | Required ✅ | **Max 3 days** ✅ | ❌ Not recommended |
| 2 | GeoNames (dumps) | City/country seed data | None for downloads | Static files ✅ | Yes ✅ | CC BY 4.0 ✅ | Allowed ✅ | ⭐ Primary (seed) |
| 2b | GeoNames (web services) | On-demand city search, time zones | 📝 username ✅ | 10,000 credits/day, 1,000/hour ✅ | Yes ✅ | Required ✅ | Allowed (CC BY) ✅ | Fallback |
| 3 | Open-Meteo | Weather, city geocoding | None ✅ | <10,000/day, 5,000/h, 600/min, 300,000/month ✅ | **No** (education allowed) ✅ | CC BY 4.0 ✅ | ⚠️ not stated | ⭐ Primary |
| 4 | Wikipedia / Wikimedia | Descriptions, images, geosearch | None; descriptive User-Agent ✅ | 200 req/min with compliant UA ✅ | Yes (open licenses) ✅ | CC BY-SA 4.0 text; per-file for images ✅ | Allowed under license ✅ | ⭐ Primary |
| 5 | Wikivoyage | Travel guide content, references | None; User-Agent ✅ | Same as Wikimedia ✅ | Yes ✅ | CC BY-SA 4.0 ✅ | Allowed under license ✅ | Secondary |
| 6 | Unsplash | Destination photos | 🔑📝 ✅ | Demo 50 req/h, production 1,000 req/h ✅ | Yes ✅ | Photographer + Unsplash links ✅ | **Hotlinking required** ✅ | ⭐ Primary (images) |
| 7 | Pexels | Destination photos | 🔑📝 ✅ | 200 req/h, 20,000/month ✅ | Yes ✅ | Link to Pexels ✅ | ⚠️ not stated | ⚠️ New keys paused |
| 8 | Geoapify | Places, autocomplete, routing, matrix | 🔑📝, **no card** ✅ | 3,000 credits/day, up to 5 req/s ✅ | Yes (pricing FAQ) ✅ / "with some limitations" (terms) ⚠️ | Geoapify + OSM mandatory on free plan ✅ | "Cache/store results with no limits" (Places docs) ✅ | ⭐ Primary (POI, search, routing) |
| 9 | OSM public servers | Tiles, Nominatim, Overpass | None; identifying UA ✅ | Nominatim **max 1 req/s** ✅ | Overpass main instance: commercial use against policy ✅ | ODbL ✅ | Nominatim: results **must** be cached ✅ | Fallback only |
| 10 | OpenTripMap | Attractions | 📝 ✅ | 5,000 req/day, 10 req/s ✅ | **No** ✅ | ODbL ✅ | Allowed ✅ | Fallback; maintenance ⚠️ |
| 11 | openrouteservice | Routing, VROOM optimization | 🔑📝 ✅ (signup) | ⚠️ Plans page not readable | ⚠️ | ⚠️ | ⚠️ | Alternative |
| 12 | OSRM demo server | Routing, matrix, trip | None ✅ | **Max 1 req/s** ✅ | **No** ("reasonable, non-commercial") ✅ | OSM ✅ | ⚠️ | Fallback |
| 13 | Mapbox | Maps, geocoding, directions | 🔑📝 ✅; card ⚠️ | 50,000 map loads, 100,000 temporary geocoding/month ✅ | Yes | ⚠️ not in ToS | Temporary geocoding **cannot be stored** ✅ | Not recommended |
| 14 | Google Places (New) | POI | 🔑📝 + billing enabled ✅ | Per-SKU monthly caps (10K/5K/1K) ✅ | Yes | Google Maps logo ✅ | Only `place_id` indefinitely; lat/lng ≤ 30 days ✅ | ❌ Not recommended |
| 15 | Frankfurter | Currency rates | None ✅ | "No quotas", abuse rate limiting ✅ | Yes ✅ | Not required ✅ | "Keep them as long as you like" ✅ | ⭐ Primary |
| 16a | MapLibre GL JS + OpenFreeMap | Map rendering (frontend) | None ✅ | "No limits" (public instance) ✅ | Yes ✅ | Required (auto in MapLibre) ✅ | Offline ≤3,000 tiles/50 MB ✅ | ⭐ Primary (map) |
| 16b | mledoze/countries | Country seed data | None (GitHub) ✅ | Static file | Yes (ODbL) ✅ | ODbL ✅ | Allowed ✅ | ⭐ Primary (seed) |
| 16c | ExchangeRate-API (Open Access) | Currency fallback | None ✅ | Rate limited; 429 for 20 min ✅ | Yes ✅ | **Required** ✅ | Cache allowed; **no redistribution** ✅ | Fallback |

---

## 4. Provider profiles

Each profile uses the same fields. "—" means not applicable.

### 4.1 REST Countries

| Field | Finding |
|---|---|
| Functionality | Country metadata: ISO codes (`codes.alpha_2/alpha_3`), names, region, subregion, capitals with coordinates, time zones (UTC offsets), currencies, languages, population, flags (`flag.emoji`, `url_svg`, `url_png`). ✅ |
| API version | **v5** at `https://api.restcountries.com/countries/v5`. v1–v4 are deprecated and "were fully open: no API keys"; the project has ended support for them. ✅ |
| API key / registration | **Required**: "Every endpoint requires an API key" (Bearer token); account sign-up. The ToS requires sign-up and dashboard use "by a human, not an AI agent". ✅ |
| Free usage | Free plan **1,000 requests per month**; 429 when "sustained traffic exceeds 20 requests per 10 seconds". Paid plans start at "50,000 requests/mo". ✅ |
| Credit card | ⚠️ Not stated for the free plan. |
| Commercial / educational | Free tier "meant for evaluation, prototyping, and personal projects"; commercial use on paid plans. Educational use not explicitly addressed. ✅ / ⚠️ |
| Attribution | Required in public products: credit "REST Countries" with a link. ✅ |
| Storage / caching | Cache "for a maximum of three (3) days"; no storing, archiving or mirroring beyond that; no full one-time download for offline use. ✅ |
| Coverage | All countries. ✅ |
| Reliability | 💬 Commercial service. Its older open versions were retired, so its policies have already changed once. |
| Integration complexity | Low. |
| **Suitability** | ❌ **Not recommended.** Country data is **reference data that TRIPLY must store permanently** (it is the `countries` table and foreign key target). The 3-day caching limit makes REST Countries legally unsuitable as a seed source. Use the open datasets in §4.16b and §4.2 instead. **This reverses the example given in `database-architecture.md` §5.19.** |
| Docs | https://restcountries.com/docs · https://restcountries.com/legal/terms-of-service · https://restcountries.com/plans |

### 4.2 GeoNames

| Field | Finding |
|---|---|
| Functionality | (a) **Downloadable dumps**: `cities500` (ca 185,000), `cities1000` (ca 130,000), `cities5000` (ca 50,000), `cities15000` (ca 25,000) with `geonameid`, `name`, `asciiname`, `alternatenames`, coordinates, feature class/code, country code, admin codes, population, **IANA `timezone`**. (b) **Web services**: `searchJSON`, `timezoneJSON` and many others. ✅ |
| API key / registration | Web services: free account; "The `username` parameter is required on every request"; do not use `demo`. Dumps: public download. ✅ |
| Free usage | Web services: "**10,000 credits** daily limit per application … the hourly limit is 1000 credits"; a credit is one request for most services. ✅ |
| Credit card | ⚠️ Not mentioned. 💬 None expected for the free account. |
| Commercial / educational | "commercial usage is allowed". ✅ |
| Attribution | CC BY 4.0: "give credit to GeoNames … with a link". ✅ |
| Storage / caching | Allowed under CC BY 4.0. ✅ |
| Coverage | Worldwide gazetteer. ✅ |
| Reliability | Free services are "as is" without SLA; premium SLA available; funded by donations. ✅ 💬 Free web services suit an occasional fallback but not the hot path. |
| HTTPS | ⚠️ Only `http://api.geonames.org` appears in the pages read. HTTPS availability must be verified before use from the backend. |
| Integration complexity | Dumps: moderate (tab-separated file parsing in a seed script). Web services: low. |
| **Suitability** | ⭐ **Primary source for city seed data** (dumps). Web services as a **fallback** for on-demand search and time zones. |
| Docs | https://www.geonames.org/export/ · https://www.geonames.org/export/ws-overview.html · https://download.geonames.org/export/dump/readme.txt |

### 4.3 Open-Meteo

| Field | Finding |
|---|---|
| Functionality | Current conditions (`current`), hourly and daily forecasts up to **16 days** (default 7), WMO weather codes, sunrise/sunset, `timezone=auto`. **Geocoding API** (`geocoding-api.open-meteo.com/v1/search`, up to 100 results) based on GeoNames, returning `timezone`, `country_code`, `population`, `admin1`. Historical and climate APIs exist. ✅ |
| API key / registration | Not required for the free tier; `apikey` "Only required to commercial use". ✅ |
| Free usage | "Less than 10'000 API calls per day, 5'000 per hour and 600 per minute", "300.000 calls / month"; per IP and application. ✅ |
| Credit card | Not required for the free tier. ✅ |
| Commercial / educational | Free API **non-commercial only**. Explicitly qualifying: private or non-profit apps "that do not have subscriptions or advertising" and "Use in educational content". ✅ 💬 TRIPLY as a university project qualifies; adding ads or subscriptions would require a paid plan. |
| Attribution | CC BY 4.0: "Weather data by Open-Meteo.com" with a link **next to the displayed data**. ✅ |
| Storage / caching | ⚠️ No explicit rule found. 💬 Short-lived caching is consistent with CC BY 4.0 data. |
| Historical API plan | ⚠️ Pricing page contradicts itself (free in table vs. "require the Professional API Plan" in FAQ). Not needed by TRIPLY's MVP. |
| Coverage | 💬 Global forecast models (global coverage not restated on pages read). |
| Reliability | 💬 No SLA for free use. Widely used; failures must only hide the weather widget. |
| Integration complexity | Very low (single GET, no key). |
| **Suitability** | ⭐ **Primary for weather; secondary for city geocoding.** |
| Docs | https://open-meteo.com/en/docs · https://open-meteo.com/en/terms · https://open-meteo.com/en/licence · https://open-meteo.com/en/docs/geocoding-api |

### 4.4 Wikipedia / Wikimedia APIs (incl. Commons and Wikidata)

| Field | Finding |
|---|---|
| Functionality | REST page summary `/{lang}.wikipedia.org/api/rest_v1/page/summary/{title}` returning `extract`, `description`, `thumbnail`, `originalimage`, `coordinates`, `content_urls`, `wikibase_item` (Wikidata ID). ✅ Action API `list=geosearch`: radius 10–10,000 m, limit 1–500. ✅ Wikidata: structured data, CC0. ✅ |
| API key / registration | Not required. A **descriptive User-Agent is mandatory**: `<client>/<version> (<contact>) <library>/<version>`; requests with missing or generic agents get HTTP 403. ✅ |
| Rate limits (new in 2026) | Unidentified 10 req/min; unauthenticated with compliant User-Agent **200 req/min**; authenticated established editors 2,000 req/min. Max **3 concurrent** requests. Honour `Retry-After` on 429. "New in 2026 and are subject to experimentation and change." ✅ |
| Credit card | — |
| Commercial / educational | Permitted by the open licenses. ✅ |
| Attribution | Text: CC BY-SA 4.0 with a link to the article and a license notice; modified text must stay under CC BY-SA. Images: **each file has its own license** on its Commons page. ✅ |
| Storage / caching | Allowed under the licenses (with attribution and share-alike for text). Commons hotlinking "is also possible, but is not recommended". ✅ |
| Wikidata Query Service | 60-second query timeout; 5 parallel queries per IP. **WDQS v1 available through June 2027**, possible degradation from February 2027; geospatial features not supported in v2. ✅ |
| Coverage | Global, multilingual. Article quality varies. 💬 |
| Reliability | ⚠️ The REST API (`/api/rest_v1/`) is marked status "Unclear" in the Wikimedia API catalog because its backend (RESTBase) is being deprecated. The Action API is stable. 💬 Wrap behind our own client so the endpoint can be swapped. |
| Integration complexity | Low (summary), moderate (Commons license metadata). |
| **Suitability** | ⭐ **Primary for city descriptions and fallback images**; Wikidata as an identity bridge (QIDs). Avoid WDQS in the request path. |
| Docs | https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits · https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy · https://www.mediawiki.org/wiki/API:Etiquette · https://en.wikipedia.org/wiki/Wikipedia:Reusing_Wikipedia_content · https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia · https://www.wikidata.org/wiki/Wikidata:Licensing |

### 4.5 Wikivoyage

| Field | Finding |
|---|---|
| Functionality | Travel guides via the standard MediaWiki API at `https://en.wikivoyage.org/w/api.php`. Articles have sections such as **See, Do, Buy, Eat (Budget / Mid-range / Splurge), Drink, Sleep, Stay safe, Go next** (verified on the Izmir article). GeoData is installed on all Wikivoyage sites. ✅ |
| API key / registration | None; same User-Agent and rate rules as Wikimedia. ✅ |
| Free usage | Reuse guide recommends "no more than one page every 30 seconds" for crawling; dumps for full copies. ✅ |
| Attribution / license | CC BY-SA 4.0; attribute authors (link to page); modified content under the same license; images have their own licenses. ✅ |
| Storage / caching | Allowed under the license. ✅ |
| Reliability / quality | 💬 Content is prose written for humans. "Eat" lists **restaurants**, not structured dish data, so automatic extraction of "traditional foods" is unreliable. |
| Integration complexity | Moderate to high (section parsing). |
| **Suitability** | Secondary: a **"Read more on Wikivoyage" link** and editorial reference for curated food and attraction content. Not a structured data source. |
| Docs | https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft · https://en.wikivoyage.org/wiki/Wikivoyage:How_to_re-use_Wikivoyage_guides |

### 4.6 Unsplash

| Field | Finding |
|---|---|
| Functionality | Photo search and retrieval; dynamically resizable image URLs. ✅ |
| API key / registration | Account + registered application; **Access Key** sent as `Authorization: Client-ID …`. ✅ |
| Free usage | **Demo**: 50 requests/hour ("perfect for … educational purposes"). **Production** (after approval): 1,000 requests/hour. Image file requests to `images.unsplash.com` do not count. ✅ |
| Production approval | Requires meeting API guidelines and terms, screenshots, accurate title and description; timeline ⚠️ not stated. ✅ |
| Credit card | ⚠️ Not stated. 💬 The API is described as free. |
| Commercial / educational | Allowed. Unsplash "may … charge a technology fee" to heavy-use businesses. ✅ |
| Attribution | **Each time an image is displayed**: credit the photographer and Unsplash, link to the photographer's profile, links with `?utm_source=<app>&utm_medium=referral`. ✅ |
| Storage / caching | Image URLs returned by the API **must be hotlinked** (no re-hosting); keep the `ixid` parameter when resizing. A request to `download_location` is required only for download-like actions. Explicit rule on caching API JSON ⚠️ not found. ✅ |
| Other restrictions | No "Unsplash" in app name; do not replicate Unsplash's core experience; keys must stay server-side ("use a proxy"). ✅ |
| Coverage | 💬 Excellent for famous destinations, weaker for small towns. |
| Integration complexity | Low–moderate (attribution UI). |
| **Suitability** | ⭐ **Primary for curated destination galleries**, used through a **one-off curation script** that stores selected photo references, not per page view (§5). |
| Docs | https://unsplash.com/documentation · https://help.unsplash.com/en/articles/2511245-unsplash-api-guidelines · https://unsplash.com/api-terms · https://unsplash.com/license |

### 4.7 Pexels

| Field | Finding |
|---|---|
| Functionality | Photo and video search. ✅ |
| API key / registration | Account; `Authorization: <key>`. **Conflict:** the docs say keys are issued instantly, but the API overview page states "**New API key issuance is currently paused**". ✅ (conflict) |
| Free usage | 200 requests/hour and 20,000/month; higher limits free on request if terms are met. ✅ |
| Attribution | API guidelines: show "a prominent link to Pexels" and credit photographers; the general license says attribution is not required. ✅ (conflict — follow the stricter API rule) |
| Storage / caching | ⚠️ Not stated; terms forbid "Bulk, large-scale or systematic copying". ✅ |
| **Suitability** | ⚠️ **Fallback only if the team already holds a key.** Not part of the plan because a new key cannot currently be obtained. |
| Docs | https://www.pexels.com/api/documentation/ · https://www.pexels.com/api/ · https://www.pexels.com/terms-of-service/ |

### 4.8 Geoapify

| Field | Finding |
|---|---|
| Functionality | Geocoding, reverse geocoding, **address autocomplete**, **Places API** (400+ categories from OpenStreetMap, e.g. `catering.restaurant`, `entertainment.museum`), Place Details, **Routing**, **Route Matrix**, **Route Planner** (optimization), isolines, map tiles, static maps, time zone. ✅ |
| API key / registration | Account + API key (sent as a query parameter). ✅ |
| Free usage | **3,000 credits/day**, up to 5 requests/second; limits are "soft" ("we do not throttle when you go over the limits") but Geoapify may suspend service on consistent overuse. ✅ |
| Credit costs | Places: 1 credit per request up to 20 results, +1 per additional 20. Geocoding / autocomplete: 1 credit. Routing: waypoints − 1 credits (+1 per 500 km over 500 km). Route Matrix: `max(S,T) × min(S,T,10)`. Route Planner: `n²` for n < 10 locations, `n × 10` otherwise. Map tiles: 0.25 credit per tile. ✅ |
| Credit card | "**No credit card required**". ✅ |
| Commercial / educational | Pricing FAQ: free plan usable "for commercial websites, apps, and business projects, including in production". The terms (v5, 2024-02-02) say "with some limitations" in production. ⚠️ Minor wording conflict; irrelevant for a non-commercial student project. |
| Attribution | **Mandatory on the free plan**: "Powered by Geoapify" link **and** OpenStreetMap attribution. ✅ |
| Storage / caching | Places docs: "**Cache/store results with no limits**". Terms do not restrict it. ✅ |
| Other rules | Splitting requests across multiple accounts to stay in a cheaper plan is forbidden. ✅ |
| Coverage | Global (OpenStreetMap). 💬 POI completeness varies by region. |
| Integration complexity | Low (REST + JSON/GeoJSON). |
| **Suitability** | ⭐ **Primary for places, autocomplete, routing and travel-time matrices.** One key covers several features. |
| Docs | https://www.geoapify.com/pricing/ · https://www.geoapify.com/pricing-details/ · https://www.geoapify.com/term-and-conditions/ · https://apidocs.geoapify.com/ |

💬 **Budget check** (3,000 credits/day): a city page's places section (≤ 20 results) costs 1 credit
before caching. A 10-stop optimization matrix costs 10 × 10 = 100 credits. Map tiles from
Geoapify (0.25 credit each) would quickly exhaust the budget, so **tiles come from
OpenFreeMap**, not Geoapify.

### 4.9 OpenStreetMap public servers (tiles, Nominatim, Overpass)

| Field | Finding |
|---|---|
| Data license | ODbL. Attribution "OpenStreetMap" (or "© OpenStreetMap contributors") with a link to `openstreetmap.org/copyright`, typically in a map corner. Routing engines and geocoders that use OSM data must credit OSM. ✅ |
| Tiles (`tile.openstreetmap.org`) | Identifying User-Agent; Referer from web pages; honour cache headers (or cache ≥ 7 days); **no bulk download/prefetch, no offline use**; "there is no SLA"; access may be "blocked without prior notice". ✅ |
| Nominatim | "**an absolute maximum of 1 request per second**"; identifying User-Agent/Referer; **autocomplete strictly forbidden**; systematic or bulk queries forbidden; "**Results must be cached on your side**"; apps should use a proxy with caching. ✅ |
| Overpass (`overpass-api.de`) | "for use by the OSM community only"; "Usage in commercial apps and websites is against the usage policy in pretty much all cases"; public servers "can often become overloaded". Daily quotas ⚠️ not stated on the page read. ✅ |
| Key / account | None. ✅ |
| **Suitability** | Fallback only. **Never call Nominatim per keystroke.** Overpass is acceptable for a **one-off curation script**, not for page views. |
| Docs | https://www.openstreetmap.org/copyright · https://osmfoundation.org/wiki/Licence/Attribution_Guidelines · https://operations.osmfoundation.org/policies/tiles/ · https://operations.osmfoundation.org/policies/nominatim/ · https://wiki.openstreetmap.org/wiki/Overpass_API |

### 4.10 OpenTripMap

| Field | Finding |
|---|---|
| Functionality | Place list, Place Details, autosuggest; "over 10 million tourist attractions"; sources: OSM, Wikidata, Wikipedia and Russian government datasets. ✅ |
| Key / registration | Account required. ✅ (key wording ⚠️ — docs page did not render) |
| Free usage | "5 000 requests / day", "10 requests / second", **"Non-commercial use"**. ✅ |
| Storage | "You can pre-fetch, index, store, or cache data". ODbL. ✅ |
| Reliability | ⚠️ Every page footer reads "© 2019 OpenTripMap"; no changelog or update date found. The free tier comes with "no obligation to continue providing service", and inactive accounts may be deleted. Operator: UpMaps LLC. ✅ |
| **Suitability** | Optional fallback for attractions. 💬 Maintenance status is uncertain, so it is not a primary dependency. |
| Docs | https://dev.opentripmap.org/product · https://dev.opentripmap.org/price · https://dev.opentripmap.org/legal/short-offer |

### 4.11 openrouteservice (HeiGIT)

| Field | Finding |
|---|---|
| Functionality | Directions, matrix, isochrones, POIs, geocoding, **Optimization (VROOM-based)**. Per-request maxima ✅: Matrix "3.500 (e.g. 50 x 50) per request"; Optimization "Routes 50", "Vehicles 3"; POI search radius 2 km. |
| Key / registration | Account and API key (HeiGIT account). |
| Free quotas | ⚠️ **Unverified.** Plan and terms pages now redirect to `account.heigit.org`, which renders only with JavaScript; no text could be read. A web search snippet attributed the Standard plan to "2,000 [Directions] per day and 40 per minute" and matrix/isochrones 500/day, but this could not be confirmed on the page itself. Self-hosted instances have no quotas. |
| Commercial / attribution / card | ⚠️ Unverified on the date of research. |
| **Suitability** | Alternative for routing and VROOM optimization if quotas are confirmed. Not in the primary plan because its terms could not be verified. |
| Docs | https://openrouteservice.org/ · https://giscience.github.io/openrouteservice/hosted-api-restrictions |

### 4.12 OSRM (Project OSRM demo server and FOSSGIS server)

| Field | Finding |
|---|---|
| Functionality | `route`, `table` (duration/distance matrix), `trip` (TSP: brute force below 10 waypoints, farthest-insertion heuristic from 10), `nearest`, `match`. Car, foot and bike profiles worldwide on `routing.openstreetmap.de`. ✅ |
| Key / registration | None. ✅ |
| Usage policy | "Do not exceed 1 request per second"; "reasonable, non-commercial use-cases"; "No guarantees wrt. uptime"; FOSSGIS: valid User-Agent, attribution, "No scraping, no heavy usage"; data updated about every two days. ✅ |
| Trip constraints | `roundtrip=false` only supports `source=first&destination=last`. ✅ |
| **Suitability** | **Fallback** for routing and matrices in a non-commercial student demo, throttled to 1 req/s. Self-hostable if ever needed. |
| Docs | https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server · https://routing.openstreetmap.de/about.html · http://project-osrm.org/docs/v5.24.0/api/ |

### 4.13 Mapbox

| Field | Finding |
|---|---|
| Free tiers | GL JS "Up to 50,000" map loads/month; Temporary Geocoding "Up to 100,000"; Directions "Up to 100,000"; Optimization "Up to 100,000"; Search Box (preview) 500 sessions / 50,000 requests. ✅ |
| Storage | Temporary geocoding results "cannot be stored or cached"; **Permanent Geocoding has no free tier**. ✅ |
| Key / account | Account and access token on every request; users must be **18+**. ✅ |
| Credit card | ⚠️ Not stated on pages read. |
| Attribution | ⚠️ Not in the ToS text read; ToS forbids removing proprietary notices. |
| **Suitability** | ❌ Not recommended: geocoding results cannot be stored (TRIPLY stores places into trips), account age restriction, and the open stack covers the same needs. |
| Docs | https://www.mapbox.com/pricing · https://www.mapbox.com/legal/tos |

### 4.14 Google Places API (New)

| Field | Finding |
|---|---|
| Free usage | Per-SKU monthly free caps: Essentials 10,000, Pro 5,000, Enterprise 1,000 (e.g. Place Details Essentials 10,000; Text/Nearby Search Pro 5,000). The former USD 200 monthly credit was replaced. ✅ |
| Billing | "Make sure that billing is enabled for your Cloud project." A Maps Demo Key allows prototyping without billing (daily limits). ✅ Credit card ⚠️ not stated explicitly. |
| Storage | `place_id` may be stored indefinitely; latitude/longitude "for up to 30 consecutive calendar days"; other content only as expressly permitted; no bulk pre-fetching. ✅ |
| Attribution | Google Maps logo; photos and reviews need author attribution. ✅ |
| **Suitability** | ❌ Not recommended: requires a billing-enabled project, and its caching rules conflict with saving places into trips (`places` table). Confirms decision D7 from Stage 5. |
| Docs | https://developers.google.com/maps/billing-and-pricing/pricing · https://developers.google.com/maps/documentation/places/web-service/policies · https://developers.google.com/maps/get-started |

### 4.15 Frankfurter

| Field | Finding |
|---|---|
| Functionality | Latest, historical and time-series rates; single pair; currency list. Base URL `https://api.frankfurter.dev/v2/` (v1 deprecated but "remains available indefinitely"). **No conversion endpoint** (we compute conversions). ✅ |
| Data | "219 currencies and 39 other assets" from "112 central banks and other official sources"; ECB rates at `/v2/providers/ecb/rates`. **TRY, USD, EUR, GBP, JPY confirmed** in `/v2/currencies`. ✅ |
| Key / registration | "You don't need an API key." ✅ |
| Free usage | "There are no quotas"; rate limiting only against abuse. ✅ |
| Commercial use | "Yes, including in paid products". ✅ |
| Attribution | "No, but it's appreciated." ✅ |
| Caching | "Yes, and keep them as long as you like." ✅ |
| Reliability | Open source (MIT), self-hostable with Docker. Rates "update throughout the day". ✅ |
| **Suitability** | ⭐ **Primary for currency conversion** (planned enhancement). |
| Docs | https://frankfurter.dev/ · https://github.com/lineofflight/frankfurter |

### 4.16 Alternatives

#### 4.16a MapLibre GL JS + OpenFreeMap (map display)

- **MapLibre GL JS**: open-source library for web maps; no key of its own. ✅ (License text ⚠️ not on
  the page read.)
- **OpenFreeMap** public instance: "completely free: there are no limits on the number of map
  views or requests. There's no registration, no user database, no API keys"; commercial use
  "Yes"; **attribution required** (added automatically by MapLibre); no SLA. ✅
- 💬 Best fit for TRIPLY's 2D maps (trip day map, place pins). The 3D globe stays in the
  frontend's existing rendering stack. This is a **frontend** decision for Person 1; the backend is
  not involved in tiles.
- Docs: https://maplibre.org/ · https://openfreemap.org/

#### 4.16b mledoze/countries (country seed data)

- Static dataset on GitHub, **ODbL-1.0**, with `cca2`, `cca3`, `ccn3`, names (common, official,
  native), `translations`, `region`, `subregion`, `capital`, `latlng`, `currencies`, `languages`,
  `flag` (emoji), `borders`, `area`, `independent`, `unMember`. ✅
- **Flags (images) are not under ODbL.** No time zones and no population fields. "Not all entities
  in this project are independent countries". ✅
- 💬 Combined with GeoNames (time zones per city, continent codes), it covers the `countries`
  table without any runtime API. Flag emoji can also be **computed locally** from the ISO code
  (Unicode regional indicator symbols), so no flag API is needed.
- Docs: https://github.com/mledoze/countries

#### 4.16c ExchangeRate-API Open Access (currency fallback)

- `https://open.er-api.com/v6/latest/USD`, no key, updates once per day, rate limited (429 for
  20 minutes). **Attribution required** ("Rates By Exchange Rate API"); caching allowed;
  **redistribution not allowed**. ✅
- Docs: https://www.exchangerate-api.com/docs/free

---

## 5. Provider selection per feature

Criteria (same weight order for every feature): **(1)** usable free without card or paid plan,
**(2)** storage/caching rights match how TRIPLY uses the data, **(3)** clear license and
attribution, **(4)** worldwide coverage, **(5)** Node.js integration effort, **(6)** reliability.

| Feature | Primary | Fallback strategy | Rejected (reason) |
|---|---|---|---|
| Country metadata & flags | **Seed** from mledoze/countries (ODbL) + GeoNames country info (CC BY); flag emoji computed locally | Static data needs no runtime fallback | REST Countries (3-day cache limit, 1,000 req/month, key) |
| Global city discovery | **Seed** from GeoNames `cities15000` dump (filtered, see data-sourcing §4) | On demand: Open-Meteo Geocoding → GeoNames `searchJSON` | Nominatim (no autocomplete, 1 req/s); Mapbox (no storage) |
| City coordinates & time zones | GeoNames dump (stored in `cities`) | Open-Meteo Geocoding (`timezone`), GeoNames `timezoneJSON` | — |
| Local time | **Computed locally** (`Intl.DateTimeFormat` + IANA zone) | — | Time APIs (unnecessary) |
| City descriptions | Curated text for featured cities (DB) | Wikipedia REST summary (cached, attributed) → computed one-liner ("A city in Türkiye") | Wikivoyage (prose parsing) |
| Destination images | Unsplash (curated once via script, hotlinked references stored) | Wikipedia `originalimage`/Commons → no image placeholder | Pexels (keys paused); Google (billing) |
| Current weather | Open-Meteo `current` | Hide widget (graceful degradation) | Paid weather APIs (keys, cards) — ⚠️ not researched |
| Weather forecast | Open-Meteo daily (≤ 16 days) | Hide widget | — |
| Attractions & landmarks | Curated `places` + Geoapify Places (`tourism.*`) | Wikipedia geosearch (notable landmarks) → OpenTripMap | Google Places (storage); Overpass at runtime (policy) |
| Museums & restaurants | Geoapify Places (`entertainment.museum`, `catering.restaurant`) | Curated `places`; Overpass only in a curation script | Google Places |
| Traditional local foods | **Curated** `local_foods` seed, written by the team with Wikipedia/Wikidata references | Link to Wikivoyage "Eat" section | Automatic Wikivoyage parsing (unstructured, restaurants not dishes) |
| Map display (2D) | MapLibre GL JS + OpenFreeMap (frontend) | OSM standard tiles within the tile policy | Mapbox (account 18+, token); Geoapify tiles (credit cost) |
| Address & place search | Geoapify Autocomplete (proxied, debounced, cached) | Open-Meteo Geocoding (cities only); Nominatim on **submit only**, 1 req/s | Nominatim autocomplete (forbidden) |
| Route calculation | Geoapify Routing | OSRM FOSSGIS server (1 req/s) → straight-line estimate | Mapbox; Google |
| Multi-stop optimization | **Own solver** (exact ≤ 8 stops, nearest neighbour + 2-opt above) over a travel-time matrix from Geoapify Route Matrix | OSRM `table` → haversine distance matrix | Geoapify Route Planner (n² credits, black box); ORS (quotas unverified) |
| Currency conversion | Frankfurter v2 | ExchangeRate-API Open Access → hide conversion | Keyed FX APIs |

---

## 6. Route calculation vs. stop-order optimization

These are **different problems** and are deliberately separated:

| | Route calculation | Stop-order optimization |
|---|---|---|
| Question | "How do I get from A → B → C *in this order*?" | "In which order should I visit A, B, C to minimise travel time?" |
| Input | Ordered waypoints + travel mode | Unordered stops + fixed start (and optional fixed end) |
| Output | Distance, duration, geometry (polyline), legs | A permutation of the stops (+ estimated saving) |
| Computational nature | Shortest path on a road graph (provider's job) | Travelling Salesman / path problem (NP-hard in general) |
| TRIPLY approach | Provider call (Geoapify Routing / OSRM) | **Matrix from provider + our own solver** |
| Persisted? | No — computed on demand, short cache | No — returned as a suggestion; the user applies it via the normal reorder endpoint (database-architecture §5.9) |

💬 Why our own solver: a day itinerary has few stops (typically ≤ 12). Brute force is exact up
to about 8 stops (8! = 40,320 permutations); nearest neighbour + 2-opt is near-optimal beyond
that. One matrix request is all the provider cost. The algorithm stays provider-independent and
is a strong technical demonstration for the final project. This **upgrades** Stage 5's
"nearest-neighbour over coordinates" with real travel times while keeping the same API flow.

---

## 7. Unverified information and open questions

| # | Item | Why unverified | Action |
|---|---|---|---|
| U1 | openrouteservice free quotas, terms, attribution | Plans/ToS pages render only with JavaScript | Check manually in a browser before considering ORS |
| U2 | GeoNames web services over HTTPS | Only `http://` examples on the pages read | Verify before using web services from the backend |
| U3 | Open-Meteo caching/storage rules | Not stated in terms/licence | Short TTL caching only; ask Open-Meteo if long-term storage is needed |
| U4 | Open-Meteo historical API plan | Pricing page contradicts itself | Not needed for MVP |
| U5 | Geoapify free-plan commercial wording | Pricing FAQ vs. terms differ | Irrelevant for a non-commercial project |
| U6 | Pexels key availability | Docs vs. overview page conflict ("paused") | Do not plan on Pexels |
| U7 | Unsplash production approval timeline; card | Not stated | Apply early if production limits are needed (demo 50 req/h is enough with curation) |
| U8 | Wikipedia REST API longevity | Catalog status "Unclear" (RESTBase deprecation) | Isolate behind a client; Action API is the fallback |
| U9 | Open-Meteo Geocoding `id` = GeoNames ID | Field documented only as "Unique ID"; data "based on GeoNames" | Verify with a known city (e.g. compare Izmir) before relying on it for deduplication |
| U10 | GeoNames `countryInfo.txt` fields (continent, capital, currency) | Dump directory not read this stage | Verify when writing the seed script |
| U11 | Geoapify Places raw OSM identifiers (`osm_type`, `osm_id`) in responses | Not shown on pages read | Verify field names before implementing deduplication |
| U12 | Mapbox / Google credit-card requirements | Not stated on pages read | Not needed (providers not recommended) |
| U13 | Geographic coverage claims | Mostly not restated on pages | 💬 assessed as global for all recommended providers |
| U14 | Weather alternatives (e.g. MET Norway) | Not researched | Only if Open-Meteo terms change |

---

## 8. Sources

All fetched 2026-12-12.

| Provider | Official URLs |
|---|---|
| REST Countries | https://restcountries.com/ · https://restcountries.com/docs · https://restcountries.com/docs/countries/api-versions · https://restcountries.com/plans · https://restcountries.com/legal/terms-of-service |
| GeoNames | https://www.geonames.org/export/ · https://www.geonames.org/export/ws-overview.html · https://www.geonames.org/export/web-services.html · https://download.geonames.org/export/dump/readme.txt · https://www.geonames.org/about.html |
| Open-Meteo | https://open-meteo.com/en/docs · https://open-meteo.com/en/terms · https://open-meteo.com/en/pricing · https://open-meteo.com/en/licence · https://open-meteo.com/en/docs/geocoding-api |
| Wikimedia | https://www.mediawiki.org/wiki/Wikimedia_APIs · https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits · https://www.mediawiki.org/wiki/API:Etiquette · https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy · https://en.wikipedia.org/api/rest_v1/page/summary/Izmir · https://www.mediawiki.org/wiki/API:Geosearch · https://en.wikipedia.org/w/api.php?action=help&modules=query%2Bgeosearch · https://en.wikipedia.org/wiki/Wikipedia:Reusing_Wikipedia_content · https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia · https://www.wikidata.org/wiki/Wikidata:Licensing · https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual |
| Wikivoyage | https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft · https://en.wikivoyage.org/wiki/Wikivoyage:How_to_re-use_Wikivoyage_guides · https://en.wikivoyage.org/wiki/Izmir · https://en.wikivoyage.org/w/api.php |
| Unsplash | https://unsplash.com/documentation · https://help.unsplash.com/en/articles/2511245-unsplash-api-guidelines · https://help.unsplash.com/en/articles/3887917-when-should-i-apply-for-a-higher-rate-limit · https://unsplash.com/api-terms · https://unsplash.com/license |
| Pexels | https://www.pexels.com/api/documentation/ · https://www.pexels.com/api/ · https://www.pexels.com/license/ · https://www.pexels.com/terms-of-service/ |
| Geoapify | https://www.geoapify.com/pricing/ · https://www.geoapify.com/pricing-details/ · https://www.geoapify.com/term-and-conditions/ · https://apidocs.geoapify.com/ · https://apidocs.geoapify.com/docs/places/ · https://apidocs.geoapify.com/docs/route-planner/ |
| OpenStreetMap | https://www.openstreetmap.org/copyright · https://osmfoundation.org/wiki/Licence/Attribution_Guidelines · https://operations.osmfoundation.org/policies/tiles/ · https://operations.osmfoundation.org/policies/nominatim/ · https://wiki.openstreetmap.org/wiki/Overpass_API |
| OpenTripMap | https://dev.opentripmap.org/product · https://dev.opentripmap.org/price · https://dev.opentripmap.org/legal/short-offer |
| openrouteservice | https://giscience.github.io/openrouteservice/hosted-api-restrictions · https://giscience.github.io/openrouteservice/frequently-asked-questions · (unreadable: https://account.heigit.org/info/plans, https://account.heigit.org/info/tos) |
| OSRM | https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server · http://project-osrm.org/docs/v5.24.0/api/ · https://routing.openstreetmap.de/about.html |
| Mapbox | https://www.mapbox.com/pricing · https://www.mapbox.com/legal/tos |
| Google | https://mapsplatform.google.com/pricing/ · https://developers.google.com/maps/billing-and-pricing/pricing · https://developers.google.com/maps/get-started · https://developers.google.com/maps/documentation/places/web-service/policies |
| Frankfurter | https://frankfurter.dev/ · https://api.frankfurter.dev/v2/currencies · https://github.com/lineofflight/frankfurter |
| Alternatives | https://maplibre.org/ · https://openfreemap.org/ · https://github.com/mledoze/countries · https://www.exchangerate-api.com/docs/free |

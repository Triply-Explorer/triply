/**
 * Photos for the Discover cards, from Wikimedia (public APIs, no key, CORS with origin=*).
 *
 * A wrong photo is worse than none, so a photo is only used when it can be tied to the card:
 * - a place: a Wikidata item within 250 m of it whose name matches (see `nameScore`) and that
 *   has an image (P18, always a Wikimedia Commons file);
 * - a dish: the free page image of the Wikipedia article its source link points to (not a
 *   disambiguation page).
 * Anything else resolves to null and the card shows its category placeholder. Every photo
 * carries its author, licence and Commons page, which the card must show (CC BY / BY-SA).
 */

import { useApiData } from '../../../lib/api/useApiData.ts'

export interface CardPhoto {
  /** About 960 px wide. */
  src: string
  /** A 60 px version of the same file for the blurred preview, when one can be built. */
  preview: string | null
  width: number
  height: number
  credit: string
  license: string | null
  licenseUrl: string | null
  /** The file's description page (author and licence in full). */
  sourceUrl: string
  /** Wikidata's short description of the matched place ("mosque in Istanbul, Turkey"). */
  description: string | null
}

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php'
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
const IMAGE_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org'])
const SEARCH_RADIUS_M = 250
const PHOTO_WIDTH = 960
const PREVIEW_WIDTH = 60
/** Label languages compared with a place's name (OSM names are local or English). */
const LABEL_LANGUAGES =
  'en|mul|tr|fr|de|es|it|pt|nl|hu|el|pl|cs|ro|bg|hr|sr|ru|uk|ar|he|fa|ja|zh|ko|sv|da|nb|fi'
const STORAGE_PREFIX = 'triply.cardPhoto.v1.'
/**
 * Wikimedia's API rules (mediawiki.org/wiki/Wikimedia_APIs/Rate_limits): at most 3 requests
 * at once, 200 a minute for a browser user, and respect Retry-After on a 429. This page keeps
 * well under that: 3 at once, 120 a minute, and a pause after any 429.
 */
const MAX_PARALLEL = 3
const MAX_PER_MINUTE = 120

type Json = Record<string, unknown>

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/* ---------------------------------------------------------------- requests */

let running = 0
const waiting: (() => void)[] = []
const startedAt: number[] = []
let pausedUntil = 0

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Waits until a request may start under the per-minute budget and any Retry-After pause. */
async function awaitBudget(): Promise<void> {
  for (;;) {
    const now = Date.now()
    while (startedAt.length > 0 && now - startedAt[0] > 60_000) startedAt.shift()
    if (now < pausedUntil) await sleep(pausedUntil - now)
    else if (startedAt.length >= MAX_PER_MINUTE) await sleep(60_000 - (now - startedAt[0]) + 50)
    else break
  }
  startedAt.push(Date.now())
}

/** GET a MediaWiki API, within the limits above. */
async function mediaWiki(base: string, params: Record<string, string>): Promise<Json> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
  running += 1
  try {
    await awaitBudget()
    const url = new URL(base)
    for (const [key, value] of Object.entries({
      ...params,
      format: 'json',
      formatversion: '2',
      origin: '*',
    })) {
      url.searchParams.set(key, value)
    }
    const response = await fetch(url, {
      headers: { 'Api-User-Agent': 'TRIPLY/1.0 (trip planner)' },
    })
    if (response.status === 429 || response.status === 503) {
      const seconds = Number(response.headers.get('Retry-After'))
      pausedUntil = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 30) * 1000
    }
    if (!response.ok) throw new Error(`Wikimedia answered ${response.status}`)
    const body: unknown = await response.json()
    if (!isJson(body)) throw new Error('Wikimedia sent an unexpected response')
    return body
  } finally {
    running -= 1
    waiting.shift()?.()
  }
}

function pagesOf(body: Json): Json[] {
  const query = body.query
  return isJson(query) && Array.isArray(query.pages) ? query.pages.filter(isJson) : []
}

/* ------------------------------------------------------------ name matching */

/** Building types in several languages, folded to one word each. */
const TYPE_WORDS: Record<string, string> = {
  museum: 'museum',
  museo: 'museum',
  musee: 'museum',
  museu: 'museum',
  muze: 'museum',
  muzesi: 'museum',
  mosque: 'mosque',
  camii: 'mosque',
  cami: 'mosque',
  camisi: 'mosque',
  mescidi: 'mosque',
  church: 'church',
  kilisesi: 'church',
  kilise: 'church',
  chiesa: 'church',
  eglise: 'church',
  iglesia: 'church',
  kirche: 'church',
  basilica: 'church',
  cathedral: 'church',
  cathedrale: 'church',
  duomo: 'church',
  tomb: 'tomb',
  turbe: 'tomb',
  turbesi: 'tomb',
  mausoleum: 'tomb',
  kabri: 'tomb',
  kabir: 'tomb',
  palace: 'palace',
  saray: 'palace',
  sarayi: 'palace',
  palazzo: 'palace',
  palais: 'palace',
  palacio: 'palace',
  bath: 'bath',
  baths: 'bath',
  hamam: 'bath',
  hamami: 'bath',
  terme: 'bath',
  cistern: 'cistern',
  sarnic: 'cistern',
  sarnici: 'cistern',
  tower: 'tower',
  kule: 'tower',
  kulesi: 'tower',
  tour: 'tower',
  torre: 'tower',
  turm: 'tower',
  castle: 'castle',
  kale: 'castle',
  kalesi: 'castle',
  castello: 'castle',
  chateau: 'castle',
  burg: 'castle',
  bridge: 'bridge',
  kopru: 'bridge',
  koprusu: 'bridge',
  ponte: 'bridge',
  pont: 'bridge',
  bazaar: 'bazaar',
  carsi: 'bazaar',
  carsisi: 'bazaar',
  market: 'bazaar',
  column: 'column',
  sutun: 'column',
  sutunu: 'column',
  monument: 'monument',
  aniti: 'monument',
  anit: 'monument',
  memorial: 'monument',
  gate: 'gate',
  kapi: 'gate',
  kapisi: 'gate',
  porta: 'gate',
  fountain: 'fountain',
  cesme: 'fountain',
  cesmesi: 'fountain',
  sadirvan: 'fountain',
  fontana: 'fountain',
  madrasa: 'madrasa',
  medrese: 'madrasa',
  medresesi: 'madrasa',
  caravanserai: 'caravanserai',
  kervansaray: 'caravanserai',
  kervansarayi: 'caravanserai',
  han: 'caravanserai',
  hani: 'caravanserai',
  complex: 'complex',
  kulliye: 'complex',
  kulliyesi: 'complex',
  synagogue: 'synagogue',
  sinagogu: 'synagogue',
  monastery: 'monastery',
  manastir: 'monastery',
  manastiri: 'monastery',
  school: 'school',
  mektep: 'school',
  mektebi: 'school',
  okul: 'school',
  okulu: 'school',
  cafe: 'cafe',
  kahve: 'cafe',
  kahvesi: 'cafe',
  restaurant: 'restaurant',
  lokanta: 'restaurant',
  lokantasi: 'restaurant',
}
const STOP_WORDS = new Set([
  'the',
  'of',
  'and',
  'a',
  'an',
  'al',
  'el',
  'la',
  'le',
  'les',
  'de',
  'del',
  'della',
  'di',
  'du',
  'des',
  'der',
  'die',
  'das',
  'von',
  've',
  'ile',
  'st',
  'saint',
  'san',
  'santa',
])

interface Words {
  names: Set<string>
  types: Set<string>
}

function words(text: string): Words {
  const folded = text
    .toLocaleLowerCase('en')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
  const names = new Set<string>()
  const types = new Set<string>()
  for (const word of folded.split(/[^\p{L}\p{N}]+/u)) {
    if (word === '' || STOP_WORDS.has(word)) continue
    const type = TYPE_WORDS[word]
    if (type === undefined) names.add(word)
    else types.add(type)
  }
  return { names, types }
}

/**
 * How well a label names the same place (0 = not at all, 1 = same name). Proper-name words
 * must overlap by at least 60% (Jaccard) and, when both name a building type, the types must
 * agree: "Fatih Mosque" matches "Fatih Camii" but not "Fatih Camii Şadırvanı" (a fountain)
 * or the "Tomb of Fatih Sultan Mehmet".
 */
export function nameScore(name: string, label: string, labelTypes?: Set<string>): number {
  const a = words(name)
  const b = words(label)
  // The item's type comes from all its names: an alias without one ("Şehzade Mehmet") still
  // belongs to a mosque, which must not illustrate the Şehzade Mehmet caravanserai.
  const types = labelTypes ?? b.types
  if (a.types.size > 0 && types.size > 0 && ![...a.types].some((type) => types.has(type))) {
    return 0
  }
  let shared = 0
  for (const word of a.names) if (b.names.has(word)) shared += 1
  if (shared === 0) return 0
  const score = shared / (a.names.size + b.names.size - shared)
  // A typed name against an item of unknown type: only an exact name is trusted
  // ("Şehzade Mehmet Kervansarayı" is not the "Şehzade Mehmet Sıbyan Mektebi").
  if (a.types.size > 0 && types.size === 0) return score === 1 ? score : 0
  return score >= 0.6 ? score : 0
}

/* ------------------------------------------------------------- Commons files */

function stripQuery(url: string): string {
  const parsed = new URL(url)
  parsed.search = ''
  return parsed.toString()
}

function isImageUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && IMAGE_HOSTS.has(url.hostname)
  } catch {
    return false
  }
}

/** The 60 px thumbnail of a Commons/Wikipedia file, from its original URL (bitmaps only). */
function previewUrl(original: string): string | null {
  const url = new URL(original)
  const match = /^\/wikipedia\/([^/]+)\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)$/.exec(url.pathname)
  if (match === null || !/\.(jpe?g|png|webp)$/i.test(match[4])) return null
  const [, wiki, a, ab, file] = match
  return `https://upload.wikimedia.org/wikipedia/${wiki}/thumb/${a}/${ab}/${file}/${PREVIEW_WIDTH}px-${file}`
}

function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function metaValue(meta: Json, key: string): string | null {
  const entry = meta[key]
  return isJson(entry) && typeof entry.value === 'string' && entry.value.trim() !== ''
    ? plainText(entry.value)
    : null
}

/** URL, size, author and licence of one file (asked on the wiki it was found on). */
async function fileInfo(api: string, file: string, description: string | null) {
  const body = await mediaWiki(api, {
    action: 'query',
    titles: `File:${file}`,
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    iiurlwidth: String(PHOTO_WIDTH),
    iiextmetadatafilter: 'Artist|Credit|LicenseShortName|LicenseUrl',
    iiextmetadatalanguage: 'en',
  })
  const info = pagesOf(body)[0]?.imageinfo
  const image = Array.isArray(info) && isJson(info[0]) ? info[0] : null
  if (image === null || !isImageUrl(image.thumburl) || !isImageUrl(image.url)) return null
  if (typeof image.descriptionurl !== 'string') return null
  const meta = isJson(image.extmetadata) ? image.extmetadata : {}
  const license = metaValue(meta, 'LicenseShortName')
  // No licence on record: the photo cannot be credited properly, so it is not used.
  if (license === null) return null
  const photo: CardPhoto = {
    src: stripQuery(image.thumburl),
    preview: previewUrl(stripQuery(image.url)),
    width: typeof image.thumbwidth === 'number' ? image.thumbwidth : PHOTO_WIDTH,
    height: typeof image.thumbheight === 'number' ? image.thumbheight : PHOTO_WIDTH,
    credit: (metaValue(meta, 'Artist') ?? metaValue(meta, 'Credit') ?? 'Unknown author').slice(
      0,
      80,
    ),
    license,
    licenseUrl: (() => {
      const value = metaValue(meta, 'LicenseUrl')
      return value?.startsWith('https://') || value?.startsWith('http://') ? value : null
    })(),
    sourceUrl: image.descriptionurl,
    description,
  }
  return photo
}

/* ------------------------------------------------------------------ lookups */

interface Candidate {
  id: string
  file: string
  rank: number
}

async function lookupPlacePhoto(name: string, latitude: number, longitude: number) {
  const search = () =>
    mediaWiki(WIKIDATA_API, {
      action: 'query',
      generator: 'geosearch',
      ggscoord: `${latitude}|${longitude}`,
      ggsradius: String(SEARCH_RADIUS_M),
      ggslimit: '20',
      prop: 'pageimages',
      piprop: 'name',
    })
  let nearby = await search()
  // The nearby search now and then answers empty where items exist: ask once more.
  if (pagesOf(nearby).length === 0) {
    await sleep(800)
    nearby = await search()
  }
  const candidates: Candidate[] = pagesOf(nearby).flatMap((page) =>
    typeof page.title === 'string' &&
    /^Q\d+$/.test(page.title) &&
    typeof page.pageimage === 'string'
      ? [
          {
            id: page.title,
            file: page.pageimage,
            rank: typeof page.index === 'number' ? page.index : 99,
          },
        ]
      : [],
  )
  if (candidates.length === 0) return null

  const terms = await mediaWiki(WIKIDATA_API, {
    action: 'wbgetentities',
    ids: candidates.map((item) => item.id).join('|'),
    props: 'labels|aliases|descriptions',
    languages: LABEL_LANGUAGES,
  })
  const entities = isJson(terms.entities) ? terms.entities : {}
  let best: { candidate: Candidate; score: number; description: string | null } | null = null
  for (const candidate of candidates) {
    const entity = entities[candidate.id]
    if (!isJson(entity)) continue
    const labels: string[] = []
    const collect = (group: unknown) => {
      if (!isJson(group)) return
      for (const value of Object.values(group)) {
        for (const term of Array.isArray(value) ? value : [value]) {
          if (isJson(term) && typeof term.value === 'string') labels.push(term.value)
        }
      }
    }
    collect(entity.labels)
    collect(entity.aliases)
    const itemTypes = new Set(labels.flatMap((label) => [...words(label).types]))
    const score = Math.max(0, ...labels.map((label) => nameScore(name, label, itemTypes)))
    if (score === 0) continue
    // Best name first; between equally good names, the nearest item.
    if (
      best === null ||
      score > best.score ||
      (score === best.score && candidate.rank < best.candidate.rank)
    ) {
      const descriptions = isJson(entity.descriptions) ? entity.descriptions : {}
      const english = descriptions.en
      const description =
        isJson(english) && typeof english.value === 'string' ? english.value : null
      best = { candidate, score, description }
    }
  }
  if (best === null) return null
  const description =
    best.description === null
      ? null
      : best.description.charAt(0).toLocaleUpperCase('en') + best.description.slice(1)
  return fileInfo(COMMONS_API, best.candidate.file, description)
}

/** The wiki and article title a food's source link points to (an article or a "go" search). */
function wikipediaArticle(sourceUrl: string): { api: string; title: string } | null {
  try {
    const url = new URL(sourceUrl)
    if (url.protocol !== 'https:' || !/^[a-z-]+\.wikipedia\.org$/.test(url.hostname)) return null
    const path = decodeURIComponent(url.pathname)
    let title: string | null = null
    if (path === '/wiki/Special:Search' || path === '/w/index.php') {
      title = url.searchParams.get('search') ?? url.searchParams.get('title')
    } else if (path.startsWith('/wiki/')) {
      title = path.slice('/wiki/'.length).replace(/_/g, ' ')
    }
    if (title === null || title.trim() === '' || title.includes(':')) return null
    return { api: `https://${url.hostname}/w/api.php`, title: title.trim() }
  } catch {
    return null
  }
}

async function lookupFoodPhoto(sourceUrl: string) {
  const article = wikipediaArticle(sourceUrl)
  if (article === null) return null
  const body = await mediaWiki(article.api, {
    action: 'query',
    titles: article.title,
    redirects: '1',
    prop: 'pageimages|pageprops',
    piprop: 'name',
    pilicense: 'free',
    ppprop: 'disambiguation',
  })
  const page = pagesOf(body)[0]
  if (page === undefined || page.missing === true || typeof page.pageimage !== 'string') return null
  if (isJson(page.pageprops) && 'disambiguation' in page.pageprops) return null
  return fileInfo(article.api, page.pageimage, null)
}

/* -------------------------------------------------------------------- cache */

const memory = new Map<string, Promise<CardPhoto | null>>()

function cached(key: string, lookup: () => Promise<CardPhoto | null>): Promise<CardPhoto | null> {
  const known = memory.get(key)
  if (known !== undefined) return known
  try {
    const stored = window.sessionStorage.getItem(STORAGE_PREFIX + key)
    if (stored !== null) {
      const result = Promise.resolve(JSON.parse(stored) as CardPhoto | null)
      memory.set(key, result)
      return result
    }
  } catch {
    // Storage blocked: look the photo up again.
  }
  const request = lookup().then((photo) => {
    // Only found photos outlive the page: Wikidata's nearby search now and then answers
    // empty, and "no photo" should not stick for the whole session because of that.
    if (photo !== null) {
      try {
        window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(photo))
      } catch {
        // Storage full: kept in memory for this page only.
      }
    }
    return photo
  })
  // A failed request is not remembered: the card simply tries again next time.
  request.catch(() => memory.delete(key))
  memory.set(key, request)
  return request
}

export function placePhoto(place: {
  id: string
  name: string
  latitude: number
  longitude: number
}): Promise<CardPhoto | null> {
  return cached(`place.${place.id}`, () =>
    lookupPlacePhoto(place.name, place.latitude, place.longitude),
  )
}

/**
 * The Commons file name of an upload.wikimedia.org URL, original or thumbnail:
 * …/commons/a/ab/Name.jpg and …/commons/thumb/a/ab/Name.jpg/960px-Name.jpg both give Name.jpg.
 */
export function commonsFileName(imageUrl: string): string | null {
  try {
    const url = new URL(imageUrl)
    if (url.protocol !== 'https:' || url.hostname !== 'upload.wikimedia.org') return null
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'wikipedia' || parts[1] !== 'commons') return null
    const rest = parts[2] === 'thumb' ? parts.slice(3) : parts.slice(2)
    const name = rest.length >= 3 && /^[0-9a-f]$/.test(rest[0]) ? rest[2] : null
    return name === null || name === '' ? null : decodeURIComponent(name).replace(/_/g, ' ')
  } catch {
    return null
  }
}

/**
 * A dish's photo: the Commons file curated for it (its author and licence read from Commons),
 * else the free page image of the Wikipedia article its source link points to, else none.
 */
export function foodPhoto(food: {
  id: string
  sourceUrl: string | null
  imageUrl?: string | null
}): Promise<CardPhoto | null> {
  const { sourceUrl } = food
  const file = food.imageUrl ? commonsFileName(food.imageUrl) : null
  if (file !== null) return cached(`food.${food.id}`, () => fileInfo(COMMONS_API, file, null))
  if (sourceUrl === null) return Promise.resolve(null)
  return cached(`food.${food.id}`, () => lookupFoodPhoto(sourceUrl))
}

/** The photo of one card, looked up once `key` is set (null: not yet, e.g. off screen). */
export function useCardPhoto(key: string | null, load: () => Promise<CardPhoto | null>) {
  const result = useApiData(key, () => load().then((photo) => ({ photo })))
  return {
    photo: result.data?.photo ?? null,
    /** False while the lookup runs; true once it found a photo, found none or failed. */
    settled: key !== null && (result.data !== null || result.error !== null),
  }
}

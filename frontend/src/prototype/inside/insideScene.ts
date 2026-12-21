import type { StockPhoto, WindowCategory } from '../cabin/cabinViews.ts'
import windowMask from './cabin-window-mask.png'

/**
 * The scene of the "Inside the journey" prototype. The cabin is one real photograph of a
 * wide-body business cabin; its seven passenger windows are cut out of it by a mask keyed
 * from the photo itself (only the bright glass, never the seats in front of it), so the sky
 * behind them can move. Five of those windows are the five categories. Nothing here depends
 * on the city.
 */

const CABIN_FILE =
  'Air_New_Zealand%27s_new_777-300ER_interior_-_Business_Premier_Cabin._-_Flickr_-_PhillipC_%282%29.jpg'
const CABIN_THUMB = (width: number) =>
  `https://upload.wikimedia.org/wikipedia/commons/thumb/8/89/${CABIN_FILE}/${width}px-${CABIN_FILE}`

/** A Boeing 777-300ER business cabin, daylight at the windows (Commons, CC BY 2.0). */
export const CABIN_PHOTO: StockPhoto & { width: number; height: number; mask: string } = {
  // Desktops get the 3840 px rendition (≈ 0.95 MB), phones the 1920 px one (≈ 0.32 MB).
  src: CABIN_THUMB(
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches ? 3840 : 1920,
  ),
  width: 4288,
  height: 2848,
  mask: windowMask,
  credit: 'Phillip Capper',
  license: 'CC BY 2.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
  sourceUrl:
    "https://commons.wikimedia.org/wiki/File:Air_New_Zealand's_new_777-300ER_interior_-_Business_Premier_Cabin._-_Flickr_-_PhillipC_(2).jpg",
}

export interface CabinWindow {
  category: WindowCategory
  title: string
  italic: string
  /** The glass of the real window, as fractions of the photo (measured on the 3840 px file). */
  x: number
  y: number
  w: number
  h: number
}

/**
 * Five of the cabin's seven windows, fore to aft along the far wall. Where a seat hides the
 * lower part of a glass, its height continues the row's shape.
 */
export const CABIN_WINDOWS: CabinWindow[] = [
  {
    category: 'museum',
    title: 'Museums',
    italic: 'collections',
    x: 0.3758,
    y: 0.1204,
    w: 0.0516,
    h: 0.1058,
  },
  {
    category: 'historic',
    title: 'Historic Places',
    italic: 'monuments',
    x: 0.4677,
    y: 0.1121,
    w: 0.0468,
    h: 0.0957,
  },
  {
    category: 'restaurant',
    title: 'Restaurants',
    italic: 'tables',
    x: 0.5471,
    y: 0.1098,
    w: 0.0474,
    h: 0.0956,
  },
  {
    category: 'cafe',
    title: 'Cafés',
    italic: 'slow afternoons',
    x: 0.6227,
    y: 0.1062,
    w: 0.0422,
    h: 0.09,
  },
  {
    category: 'food',
    title: 'Local Foods',
    italic: 'flavours',
    x: 0.688,
    y: 0.1047,
    w: 0.0427,
    h: 0.087,
  },
]

/** The height of the window row in the photo: the horizon outside is kept level with it. */
export const WINDOW_ROW_Y =
  CABIN_WINDOWS.reduce((sum, item) => sum + item.y, 0) / CABIN_WINDOWS.length

/** Where the camera looks: a point of the photo (fractions) and a zoom over "cover" size. */
export interface Shot {
  cx: number
  /** A fraction, or a CSS custom property holding one (the near shot differs on phones). */
  cy: number | string
  /** CSS custom property holding the zoom, so phones and desktops can frame differently. */
  zoom: string
}

const ROW_MID_X = (CABIN_WINDOWS[0].x + CABIN_WINDOWS[CABIN_WINDOWS.length - 1].x) / 2

/** The window the film opens on: the clearest glass of the row. */
export const OPENING_WINDOW = 2

export const SHOTS = {
  /** Looking out: one window fills the frame, the cabin is a dark blur around it. */
  outside: {
    cx: CABIN_WINDOWS[OPENING_WINDOW].x,
    cy: CABIN_WINDOWS[OPENING_WINDOW].y,
    zoom: 'var(--in-z-pane)',
  },
  /** The whole cabin: seats, beds, the window row. */
  wide: { cx: 0.5, cy: 0.5, zoom: 'var(--in-z-wide)' },
  /** At the window side: the row across the upper frame, seat backs below. */
  near: { cx: ROW_MID_X, cy: 'var(--in-near-cy)', zoom: 'var(--in-z-near)' },
} satisfies Record<string, Shot>

/** Phones: the same window-side shot, slid along the wall to one window. */
export function nearShotAt(item: CabinWindow): Shot {
  return { ...SHOTS.near, cx: item.x }
}

/** Into a window: the glass grows past the frame and only the sky is left. */
export function diveShot(item: CabinWindow): Shot {
  return { cx: item.x, cy: item.y, zoom: 'calc(var(--in-z-pane) * 3)' }
}

/* ------------------------------------------------------- the intro, once per trip */

const INTRO_KEY = 'triply.inside.intro.v1'
/** After this long the full intro plays again. */
const INTRO_MEMORY_MS = 1000 * 60 * 60 * 12

function readSeen(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(INTRO_KEY)
    const parsed: unknown = raw === null ? {} : JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** Whether this trip's full intro was seen recently (then a short version plays). */
export function introSeen(tripKey: string): boolean {
  const at = readSeen()[tripKey]
  return typeof at === 'number' && Date.now() - at < INTRO_MEMORY_MS
}

export function rememberIntro(tripKey: string): void {
  try {
    const seen = readSeen()
    seen[tripKey] = Date.now()
    window.localStorage.setItem(INTRO_KEY, JSON.stringify(seen))
  } catch {
    // Storage full or blocked: the full intro simply plays again next time.
  }
}

export function forgetIntro(tripKey: string): void {
  try {
    const seen = readSeen()
    delete seen[tripKey]
    window.localStorage.setItem(INTRO_KEY, JSON.stringify(seen))
  } catch {
    // Nothing to forget.
  }
}

/**
 * Soft cloud wisps, generated by the browser once (fractal noise, tileable) and then only
 * moved: no image download, and cheap to animate because it is a plain texture.
 */
export function wispTexture(seed: number, density: number): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='1400' height='700'><filter id='f' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='0.0028 0.0062' numOctaves='5' seed='${seed}' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 ${density} ${(-density / 2.2).toFixed(2)}'/></filter><rect width='100%' height='100%' filter='url(%23f)'/></svg>`
  return `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, "'")}")`
}

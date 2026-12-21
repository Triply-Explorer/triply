import { useEffect, useRef, useState } from 'react'
import { ArrowRightIcon } from '../../../components/icons.tsx'
import { PhotoCredit } from '../../dashboard/DestinationPhoto.tsx'
import { useDestinationPhotos } from '../../destinations/media.ts'
import { STATUS_LABEL, tripCountdown, tripDays } from '../tripInsights.ts'
import { useTrips } from '../tripsContext.ts'
import {
  type Trip,
  type TripDestination,
  canEditTrip,
  formatTripDates,
  tripStatus,
} from '../types.ts'
import { type MomentKind, type StoryMoment, useCityStory } from './cityStory.ts'
import { mjGlassButton, mjSmallGlassButton } from './midnightUi.tsx'
import { TripPhoto, TripPhotoCredit } from './TripCard.tsx'
import './journeyFilm.css'

/**
 * My Trips' film: the user's own trips as one continuous shot, driven by the scroll.
 *
 * The section is tall; inside it a full-screen stage stays pinned (position: sticky) while the
 * page scrolls through it. The scroll position, and nothing else, is the film's clock: every
 * frame of the stage is a function of how far the section has been scrolled, so scrolling down
 * plays it forwards, scrolling up rewinds it, at whatever speed the user scrolls.
 *
 * Each trip is one scene over its real photo:
 * 1. the camera pushes into the photo while the trip, its city, country, dates and a few facts
 *    arrive on the left;
 * 2. "the soul of the city": while the city's name stays, a large frame on the right plays the
 *    city's moments one after another (its local flavours, its history, its landmarks: see
 *    cityStory.ts for where they come from), each one a camera move of its own, flowing into
 *    the next through a breath of amber light. On a trip with several cities the name and the
 *    backdrop change from one city to the next;
 * 3. the scene recedes into a framed photograph while the next trip is revealed behind it,
 *    through the same light and mist; after the last trip the camera pulls back, the letterbox
 *    opens and the collection below follows on.
 *
 * The timeline is fixed when the film mounts (a set number of moments per city), so the page
 * never jumps while the moments' content is still being gathered.
 *
 * One passive scroll listener and one requestAnimationFrame write transforms and opacities
 * straight onto the elements (no React render per frame; only the current trip is state).
 * Photos and moments are fetched only once a trip comes near. Not rendered with
 * prefers-reduced-motion (the caller's choice); `lite` (phones, modest devices) moves less and
 * drops the mist and grain.
 */

/** The parts of one trip's scene, in scenes (1 = one scene length of scroll). */
const INTRO = 0.55
const MOMENT = 0.5
const OUTRO = 0.32
/** The pull-back after the last trip. */
const TAIL = 0.6
/** At most this many of a trip's cities get their own moments (the rest stay in the chips). */
const MAX_CITIES = 4
/** A few camera targets, so consecutive scenes do not push into the same spot. */
const FOCUS = ['52% 44%', '62% 40%', '40% 56%', '56% 62%', '45% 38%']

/**
 * At most this many moments per city: five for a single city, four each for two (room for a
 * second local product, e.g. Aydın's figs beside its dish), two each for three, one each beyond.
 * A city gets fewer when it has less verified content (cityStory.ts).
 */
function momentsPerCity(cities: number): number {
  return cities <= 1 ? 5 : cities === 2 ? 4 : cities === 3 ? 2 : 1
}

/** Found moments, per trip and city: `${trip.id}:${city.id}`. */
type FoundCounts = Record<string, number>
const cityKey = (trip: Trip, city: TripDestination) => `${trip.id}:${city.id}`

interface CityPlan {
  city: TripDestination
  /** Index of its first moment in the trip. */
  first: number
  count: number
  /** The most it may have (gathered for). */
  max: number
}

interface TripPlan {
  trip: Trip
  /** Where the trip starts on the film's clock. */
  start: number
  length: number
  cities: CityPlan[]
  moments: number
}

/** The timeline: a city keeps its most moments until its own are found, then has as many. */
function planFilm(trips: Trip[], found: FoundCounts): { plans: TripPlan[]; total: number } {
  let start = 0
  const plans = trips.map((trip) => {
    const stops = trip.destinations.slice(0, MAX_CITIES)
    const each = momentsPerCity(stops.length)
    let first = 0
    const cities = stops.map((city) => {
      const count = Math.max(1, Math.min(each, found[cityKey(trip, city)] ?? each))
      const plan = { city, first, count, max: each }
      first += count
      return plan
    })
    // A trip with no city yet still has its frame: one honest moment that says so.
    const moments = Math.max(1, first)
    const length = INTRO + moments * MOMENT + OUTRO
    const plan = { trip, start, length, cities, moments }
    start += length
    return plan
  })
  return { plans, total: start }
}

/** Scroll length of one scene, in svh: shorter with many trips. */
function sceneLength(count: number, lite: boolean): number {
  const base = lite ? 90 : 110
  return count > 6 ? Math.round(base * 0.75) : base
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const ease = (t: number) => t * t * (3 - 2 * t)
/** 0 before `a`, 1 after `b`, eased in between. */
const ramp = (t: number, a: number, b: number) => ease(clamp01((t - a) / (b - a)))
/** A soft bump: 1 at `center`, 0 at `width` either side. */
const bump = (t: number, center: number, width: number) =>
  ease(clamp01(1 - Math.abs(t - center) / width))
const pad = (value: number) => String(value).padStart(2, '0')

function placeLine(trip: Trip): string {
  const countries = [...new Set(trip.destinations.map((stop) => stop.country))]
  if (countries.length === 0) return ''
  if (countries.length <= 2) return countries.join(' · ')
  return `${countries.slice(0, 2).join(' · ')} +${countries.length - 2}`
}

/* ------------------------------------------------------------------ pieces */

/** The backdrop of a trip's second, third… city (the same photo My Trips shows for it). */
function CityBackdrop({ city }: { city: TripDestination }) {
  const photos = useDestinationPhotos(city.cityId, city.name)
  const photo = photos.data?.[1] ?? photos.data?.[0] ?? null
  if (photo === null) return <div aria-hidden="true" className="mt-nophoto absolute inset-0" />
  return (
    <>
      <img
        src={photo.url}
        alt=""
        decoding="async"
        className="absolute inset-0 size-full object-cover"
        style={photo.position === null ? undefined : { objectPosition: photo.position }}
      />
      <div className="mt-film-credit mt-film-citycredit pointer-events-none absolute right-0 px-4 text-right text-[0.7rem] text-white/70 [&_a]:pointer-events-auto">
        <PhotoCredit photo={photo} className="truncate" />
      </div>
    </>
  )
}

/** One moment in the frame on the right: its photo (or its words alone) and three lines. */
/** Each kind of moment has its own small mark beside its category (and its own colour, CSS). */
const KIND_MARKS: Record<MomentKind, string> = {
  // A fig leaf / a sprig.
  food: 'M12 21c0-6 0-9 4-13M12 13c-4 0-7-2.5-7-7 4 0 7 2.5 7 7zM12 10c0-4 2.5-6.5 7-6.5 0 4-2.5 6.5-7 6.5z',
  // Columns under a pediment.
  history: 'M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18',
  // A tower.
  landmark: 'M9 21V9l3-5 3 5v12M7 21h10M9 13h6',
  // A mountain with a sun.
  nature: 'M3 20 9.5 9l4 6.5L16 12l5 8H3zM17.5 7.5a1.6 1.6 0 1 0 0-.01',
  // A frame.
  city: 'M4 6h16v12H4zM4 15l4.5-4 3.5 3 3-2.5L20 15',
  none: 'M12 3v4M12 17v4M3 12h4M17 12h4',
}

/** A trip with no city: nothing to tell yet, and where to add one. */
function noCityMoment(trip: Trip): StoryMoment {
  return {
    kind: 'none',
    category: 'No city yet',
    name: trip.name,
    detail: 'This trip has no destination',
    description:
      'Add a city to the trip and its story plays here: local products, history and nature.',
    photo: null,
  }
}

function MomentSlot({
  moment,
  action,
}: {
  moment: StoryMoment | null
  action?: { label: string; onClick: () => void }
}) {
  const photo = moment?.photo ?? null
  return (
    <div data-soul-slot="" data-kind={moment?.kind} className="mt-soul-slot" style={{ opacity: 0 }}>
      <div data-soul-camera="" className="mt-soul-camera">
        {photo !== null ? (
          <img
            src={photo.src}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-cover"
            style={photo.position === null ? undefined : { objectPosition: photo.position }}
          />
        ) : (
          <div aria-hidden="true" className="mt-nophoto absolute inset-0">
            {moment !== null && moment.kind === 'food' && (
              <span className="mt-display mt-italic mt-soul-initial">{moment.name.charAt(0)}</span>
            )}
          </div>
        )}
        {moment === null && (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-white/[0.05] motion-safe:animate-pulse"
          />
        )}
      </div>
      <div aria-hidden="true" className="mt-soul-shade" />
      <div className="mt-soul-words">
        <p
          data-soul-text=""
          className="mt-soul-category flex items-center gap-2.5 text-[0.66rem] font-extrabold tracking-[0.3em] uppercase"
        >
          <span aria-hidden="true" className="mt-soul-rule h-px w-6" />
          {moment != null && (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={KIND_MARKS[moment.kind]} />
            </svg>
          )}
          {moment?.category ?? 'Gathering the city'}
        </p>
        <p
          data-soul-text=""
          className="mt-display text-[clamp(1.7rem,2.6vw,2.6rem)] leading-[1.02] font-medium text-white"
        >
          {moment?.name ?? '\u00a0'}
        </p>
        <div data-soul-text="" className="flex flex-col gap-1.5">
          {moment?.detail != null && (
            <p className="mt-italic text-[0.98rem] text-[#FFD2AD]">{moment.detail}</p>
          )}
          {moment?.description != null && (
            <p className="line-clamp-3 max-w-[34rem] text-[0.86rem] leading-6 text-white/80">
              {moment.description}
            </p>
          )}
          {action !== undefined && (
            <button
              type="button"
              onClick={action.onClick}
              className={`${mjSmallGlassButton} mt-2 self-start`}
            >
              {action.label}
              <ArrowRightIcon className="size-4" strokeWidth="2.6" />
            </button>
          )}
        </div>
      </div>
      {photo !== null && (
        <div className="mt-soul-credit absolute top-3 right-4 max-w-[70%] truncate text-right text-[0.64rem] text-white/65">
          {photo.destination !== null ? (
            <PhotoCredit photo={photo.destination} className="truncate" />
          ) : (
            <a
              href={photo.sourceUrl ?? undefined}
              target="_blank"
              rel="noreferrer"
              className="underline decoration-white/30 underline-offset-2 hover:text-white"
            >
              <span className="sr-only">Photo: </span>© {photo.credit}
              {photo.license !== null && ` · ${photo.license}`}
            </a>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A city's moments: `count` slots (the film's timeline), filled once they are found. How many
 * were found goes back to the film, which then gives the city just that much time.
 */
function CityMoments({
  plan,
  active,
  onFound,
}: {
  plan: CityPlan
  active: boolean
  onFound: (count: number) => void
}) {
  const moments = useCityStory(plan.city, plan.max, active)
  const found = moments?.length ?? null
  useEffect(() => {
    if (found !== null) onFound(found)
    // Only a new count is news; the callback is the film's and stays the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found])
  return (
    <>
      {Array.from({ length: plan.count }, (_, index) => (
        <MomentSlot key={index} moment={moments?.[index] ?? null} />
      ))}
    </>
  )
}

/* -------------------------------------------------------------------- film */

interface SceneNodes {
  frame: HTMLElement
  camera: HTMLElement
  dim: HTMLElement
  texts: HTMLElement[]
  titles: HTMLElement[]
  backdrops: HTMLElement[]
  credit: HTMLElement | null
  soul: HTMLElement | null
  flash: HTMLElement | null
  slots: { element: HTMLElement; camera: HTMLElement; texts: HTMLElement[] }[]
}

export function JourneyFilm({
  trips,
  lite,
  onOpen,
}: {
  trips: Trip[]
  lite: boolean
  onOpen: (trip: Trip, cover: HTMLElement | null) => void
}) {
  const rootRef = useRef<HTMLElement>(null)
  // The trip on screen, and the furthest one reached (its moments, and the next trip's, are
  // gathered from then on and kept).
  const [{ current, reach }, setPosition] = useState({ current: 0, reach: 0 })
  const [found, setFound] = useState<FoundCounts>({})
  const planner = useTrips()
  const { plans, total } = planFilm(trips, found)
  const count = trips.length
  const length = sceneLength(count, lite)
  const shape = plans
    .map((plan) => `${plan.trip.id}:${plan.cities.map((city) => city.count).join('.')}`)
    .join(',')
  // Where in the film the viewer is (trip and time into it), to stay there when it changes length.
  const anchorRef = useRef<{ index: number; t: number } | null>(null)

  useEffect(() => {
    const root = rootRef.current
    if (root === null) return
    const scroller = root.closest<HTMLElement>('[role="region"]')
    if (scroller === null) return
    const { plans: film, total: end } = planFilm(trips, found)
    // A city's moments were found and the film changed length: the viewer stays where they were
    // (the same trip, as far into it), instead of the page jumping under them.
    const anchor = anchorRef.current
    const anchored = anchor === null ? undefined : film[anchor.index]
    if (anchor !== null && anchored !== undefined) {
      const box = root.getBoundingClientRect()
      const view = scroller.getBoundingClientRect()
      const travel = Math.max(1, box.height - view.height)
      const at = anchored.start + Math.min(anchor.t, anchored.length)
      scroller.scrollTop += box.top - view.top + (at / (end + TAIL)) * travel
    }
    const scenes: SceneNodes[] = [...root.querySelectorAll<HTMLElement>('[data-film-scene]')].map(
      (frame) => ({
        frame,
        camera: frame.querySelector<HTMLElement>('[data-film-camera]') ?? frame,
        dim: frame.querySelector<HTMLElement>('[data-film-dim]') ?? frame,
        texts: [...frame.querySelectorAll<HTMLElement>('[data-film-text]')],
        titles: [...frame.querySelectorAll<HTMLElement>('[data-film-city]')],
        backdrops: [...frame.querySelectorAll<HTMLElement>('[data-film-backdrop]')],
        credit: frame.querySelector<HTMLElement>('[data-film-credit]'),
        soul: frame.querySelector<HTMLElement>('[data-film-soul]'),
        flash: frame.querySelector<HTMLElement>('[data-film-flash]'),
        slots: [...frame.querySelectorAll<HTMLElement>('[data-soul-slot]')].map((element) => ({
          element,
          camera: element.querySelector<HTMLElement>('[data-soul-camera]') ?? element,
          texts: [...element.querySelectorAll<HTMLElement>('[data-soul-text]')],
        })),
      }),
    )
    const pick = (name: string) => root.querySelector<HTMLElement>(`[data-film="${name}"]`)
    const mist = pick('mist')
    const light = pick('light')
    const bars = [pick('bar-top'), pick('bar-bottom')]
    const fill = pick('fill')
    const opening = pick('opening')
    // The reel and the skip button go with the pull-back.
    const fades = [pick('reel'), pick('skip')]
    const last = film.length - 1
    const push = lite ? 0.12 : 0.3
    const shrink = lite ? 0.3 : 0.42
    let shown = -1
    let furthest = 0
    let frameId = 0

    const update = () => {
      frameId = 0
      const box = root.getBoundingClientRect()
      const view = scroller.getBoundingClientRect()
      const travel = Math.max(1, box.height - view.height)
      // The film's clock: how many scene lengths have been scrolled through (0 … end + TAIL).
      const progress = (view.top - box.top) / travel
      const u = clamp01(progress) * (end + TAIL)

      scenes.forEach((scene, index) => {
        const plan = film[index]
        if (plan === undefined) return
        const t = u - plan.start
        const L = plan.length
        const isLast = index === last
        const visible = t > -0.3 && (isLast || t < L + 0.02)
        scene.frame.style.visibility = visible ? 'visible' : 'hidden'
        if (!visible) return
        // Coming in (revealed behind the scene before it): slightly close, a little dark.
        const arrive = index === 0 ? 1 : ramp(t, -0.26, 0)
        // Its own shot: the camera pushes into the photo for the whole scene.
        const zoom = (1 + 0.16 * (1 - arrive)) * (1 + push * ramp(t, 0, isLast ? L + 0.15 : L))
        const drift = (index % 2 === 0 ? 1 : -1) * 1.6 * ramp(t, 0, L)
        scene.camera.style.transform = `translate3d(${drift.toFixed(2)}%, 0, 0) scale(${zoom.toFixed(4)})`
        scene.dim.style.opacity = (0.7 * (1 - arrive)).toFixed(3)
        // Leaving: the scene recedes into a framed photograph (the last one: the pull-back).
        const away = isLast ? ramp(t, L, L + TAIL * 0.9) : ramp(t, L - 0.24, L)
        const fade = isLast ? 0.62 * ramp(t, L + TAIL * 0.35, L + TAIL) : ramp(t, L - 0.1, L + 0.01)
        scene.frame.style.transform = `translate3d(0, ${(-5 * away).toFixed(2)}%, 0) scale(${(1 - shrink * away).toFixed(4)})`
        scene.frame.style.borderRadius = `${(34 * away).toFixed(1)}px`
        scene.frame.style.opacity = (1 - fade).toFixed(3)
        // The words on the left arrive one after another, stay, then leave upwards.
        const leave = isLast ? ramp(t, L - 0.05, L + 0.12) : ramp(t, L - 0.36, L - 0.22)
        scene.texts.forEach((text, step) => {
          const start = (index === 0 ? 0.1 : 0.04) + step * 0.09
          const arrived = ramp(t, start, start + 0.14)
          text.style.opacity = (arrived * (1 - leave)).toFixed(3)
          text.style.transform = `translate3d(0, ${((1 - arrived) * 30 - leave * 26).toFixed(1)}px, 0)`
        })

        // From one city of the trip to the next: its name and its backdrop.
        let backdrop = 0
        plan.cities.forEach((city, k) => {
          const at = INTRO + city.first * MOMENT
          const next = plan.cities[k + 1]
          const enter = k === 0 ? 1 : ramp(t, at - 0.06, at + 0.1)
          const exit =
            next === undefined
              ? 0
              : ramp(t, INTRO + next.first * MOMENT - 0.14, INTRO + next.first * MOMENT - 0.02)
          const title = scene.titles[k]
          if (title !== undefined) {
            title.style.opacity = (enter * (1 - exit)).toFixed(3)
            title.style.transform = `translate3d(0, ${((1 - enter) * 26 - exit * 22).toFixed(1)}px, 0)`
          }
          const layer = k > 0 ? scene.backdrops[k - 1] : undefined
          if (layer !== undefined) {
            const showing = ramp(t, at - 0.14, at + 0.06)
            layer.style.opacity = showing.toFixed(3)
            backdrop = Math.max(backdrop, showing)
          }
        })
        if (scene.credit !== null) scene.credit.style.opacity = (1 - backdrop).toFixed(3)

        // The soul of the city: the frame on the right and its moments.
        if (scene.soul !== null) {
          // The frame belongs to the hero: it is there as the trip arrives (the first trip: as
          // the opening words make way), already showing the city's first moment.
          const open = (index === 0 ? ramp(t, 0.03, 0.16) : ramp(t, -0.26, 0.02)) * (1 - leave)
          scene.soul.style.opacity = open.toFixed(3)
          scene.soul.style.transform = `translate3d(${((1 - open) * 36).toFixed(1)}px, 0, 0)`
          let flash = 0
          let best = -1
          let strongest = 0
          scene.slots.forEach((slot, j) => {
            const s = (t - INTRO - j * MOMENT) / MOMENT
            const final = j === scene.slots.length - 1
            const enter = j === 0 ? 1 : ramp(s, -0.22, 0.08)
            const exit = final ? 0 : ramp(s, 0.86, 1.06)
            const seen = enter * (1 - exit)
            slot.element.style.opacity = seen.toFixed(3)
            // `inherit`, not `visible`: a visible child would show through its hidden scene.
            slot.element.style.visibility = seen > 0.001 ? 'inherit' : 'hidden'
            // A dolly: in from a little closer, a slow push, then on through into the next.
            // The first moment also drifts closer while the trip's title holds.
            const settle = j === 0 ? 1 + 0.08 * (1 - ramp(t, 0, INTRO)) : 1
            const scale =
              settle * (1 + 0.2 * (1 - enter)) * (1 + 0.12 * ramp(s, 0, 1)) * (1 + 0.32 * exit)
            slot.camera.style.transform = `scale(${scale.toFixed(4)})`
            const goes = final ? 0 : ramp(s, 0.74, 0.88)
            slot.texts.forEach((text, k) => {
              const from = 0.08 + k * 0.08
              // The first moment's words arrive with the trip, the others with their moment.
              const came =
                j === 0
                  ? index === 0
                    ? ramp(t, 0.08 + k * 0.05, 0.2 + k * 0.05)
                    : ramp(t, -0.3 + k * 0.07, -0.1 + k * 0.07)
                  : ramp(s, from, from + 0.14)
              text.style.opacity = (came * (1 - goes)).toFixed(3)
              text.style.transform = `translate3d(0, ${((1 - came) * 18 - goes * 14).toFixed(1)}px, 0)`
            })
            if (j > 0) flash = Math.max(flash, bump(s, -0.02, 0.2))
            if (seen > strongest) {
              strongest = seen
              best = j
            }
          })
          scene.slots.forEach((slot, j) => {
            const on = j === best && open > 0.5
            slot.element.style.pointerEvents = on ? 'auto' : 'none'
            if (slot.element.inert === on) slot.element.inert = !on
          })
          if (scene.flash !== null) scene.flash.style.opacity = (flash * 0.85).toFixed(3)
        }
      })

      // The light and mist the camera passes through between two trips.
      let between = 0
      for (let index = 0; index < last; index += 1) {
        const plan = film[index]
        if (plan !== undefined)
          between = Math.max(between, bump(u, plan.start + plan.length - 0.1, 0.2))
      }
      if (mist !== null) {
        mist.style.opacity = (between * 0.85).toFixed(3)
        mist.style.transform = `translate3d(${((u % 1) * -18).toFixed(2)}%, 0, 0) scale(${(1.1 + between * 0.25).toFixed(3)})`
      }
      if (light !== null) {
        light.style.opacity = (between * 0.75 + 0.18 * bump(u, 0.3, 0.6)).toFixed(3)
        light.style.transform = `translate3d(${((u % 1) * 40 - 20).toFixed(2)}%, 0, 0)`
      }
      // The letterbox opens with the pull-back: the house lights come up on the collection.
      const open = ramp(u, end, end + TAIL)
      for (const bar of bars) {
        if (bar !== null) bar.style.transform = `scaleY(${(1 - open).toFixed(3)})`
      }
      for (const chrome of fades) {
        if (chrome !== null) chrome.style.opacity = (1 - open).toFixed(3)
      }
      if (fill !== null) fill.style.transform = `scaleY(${clamp01(u / end).toFixed(4)})`
      if (opening !== null) {
        const gone = ramp(u, 0.02, 0.12)
        opening.style.opacity = (1 - gone).toFixed(3)
        opening.style.transform = `translate3d(0, ${(-30 * gone).toFixed(1)}px, 0)`
      }

      let now = 0
      film.forEach((plan, index) => {
        if (u >= plan.start - 0.2) now = index
      })
      const into = film[now]
      // Inside the film's trips only: at the top or past its end there is nothing to keep.
      anchorRef.current =
        progress > 0 && u < end && into !== undefined ? { index: now, t: u - into.start } : null
      if (now !== shown || now > furthest) {
        shown = now
        furthest = Math.max(furthest, now)
        setPosition({ current: now, reach: furthest })
      }
    }
    const schedule = () => {
      if (frameId === 0) frameId = requestAnimationFrame(update)
    }
    schedule()
    scroller.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      scroller.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(frameId)
    }
    // `shape` names the trips and their cities: the timeline the elements were built for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, lite])

  /** Straight to the collection: the end of the film (the scroll plays it on the way). */
  function skip() {
    const root = rootRef.current
    const scroller = root?.closest<HTMLElement>('[role="region"]')
    if (!root || !scroller) return
    const top =
      scroller.scrollTop +
      root.getBoundingClientRect().bottom -
      scroller.getBoundingClientRect().top
    scroller.scrollTo({ top, behavior: 'smooth' })
  }

  return (
    <section
      ref={rootRef}
      aria-label="Your journeys, scene by scene"
      data-film-end={(total + TAIL).toFixed(3)}
      className={`mt-film ${lite ? 'mt-film-lite' : ''}`}
      style={{ height: `${((total + TAIL) * length + 100).toFixed(0)}svh` }}
    >
      <div className="mt-film-stage">
        {plans.map((plan, index) => {
          const { trip } = plan
          const status = tripStatus(trip)
          const days = tripDays(trip)
          const near = Math.abs(index - current) <= 1
          const active = index <= reach + 1
          const places = placeLine(trip)
          const cities = trip.destinations.length
          return (
            <article
              key={trip.id}
              data-film-scene=""
              data-film-start={plan.start.toFixed(3)}
              data-film-length={plan.length.toFixed(3)}
              aria-label={trip.name}
              inert={index !== current}
              className={`mt-film-scene ${plan.moments > 0 ? 'mt-film-has-soul' : ''}`}
              style={{ zIndex: count - index, visibility: index === 0 ? 'visible' : 'hidden' }}
            >
              <div className={index === 0 ? 'mt-film-first absolute inset-0' : 'absolute inset-0'}>
                <div
                  data-film-camera=""
                  className="mt-film-camera"
                  style={{ transformOrigin: FOCUS[index % FOCUS.length] }}
                >
                  {near ? (
                    <TripPhoto trip={trip} large className="absolute inset-0" />
                  ) : (
                    <div aria-hidden="true" className="mt-nophoto absolute inset-0" />
                  )}
                  {plan.cities.slice(1).map(({ city }) => (
                    <div
                      key={city.id}
                      data-film-backdrop=""
                      className="absolute inset-0"
                      style={{ opacity: 0 }}
                    >
                      {near && <CityBackdrop city={city} />}
                    </div>
                  ))}
                </div>
              </div>
              <div aria-hidden="true" className="mt-film-shade" />
              <div aria-hidden="true" data-film-dim="" className="mt-film-dim" />

              <div className="mt-film-words">
                <p
                  data-film-text=""
                  className="flex items-center gap-3 text-[0.7rem] font-extrabold tracking-[0.32em] text-[#FFB27A] uppercase"
                >
                  <span aria-hidden="true" className="h-px w-8 bg-[#FFB27A]/80" />
                  {pad(index + 1)} · {STATUS_LABEL[status]} · {trip.name}
                </p>
                <div data-film-text="" className="mt-film-titles">
                  {plan.cities.length === 0 ? (
                    <p className="mt-display mt-film-title">{trip.name}</p>
                  ) : (
                    plan.cities.map(({ city, first, count: moments }, k) => (
                      <p
                        key={city.id}
                        data-film-city=""
                        data-film-first={first}
                        data-film-moments={moments}
                        className="mt-display mt-film-title"
                        style={k === 0 ? undefined : { opacity: 0 }}
                      >
                        {city.name}
                      </p>
                    ))
                  )}
                </div>
                <p
                  data-film-text=""
                  className="mt-display text-[1.2rem] text-white/90 sm:text-[1.5rem]"
                >
                  {places !== '' && <span className="mt-italic text-[#FFD2AD]">{places}</span>}
                  {places !== '' && <span className="px-3 text-white/40">—</span>}
                  {formatTripDates(trip)}
                </p>
                <div data-film-text="" className="flex flex-wrap items-center gap-2 pt-2">
                  <span className="mt-chip inline-flex h-8 items-center rounded-full px-3 text-xs font-bold text-white">
                    {days} {days === 1 ? 'day' : 'days'}
                  </span>
                  <span className="mt-chip inline-flex h-8 items-center rounded-full px-3 text-xs font-bold text-white">
                    {cities} {cities === 1 ? 'city' : 'cities'}
                  </span>
                  <span className="mt-chip inline-flex h-8 items-center rounded-full px-3 text-xs font-bold text-white">
                    {tripCountdown(trip)}
                  </span>
                  <button
                    type="button"
                    onClick={(event) =>
                      onOpen(
                        trip,
                        event.currentTarget
                          .closest('[data-film-scene]')
                          ?.querySelector<HTMLElement>('[data-trip-cover]') ?? null,
                      )
                    }
                    className={`${mjGlassButton} ml-1 h-10 px-4 text-sm`}
                  >
                    {status === 'completed' ? 'Relive it' : 'Open journey'}
                    <ArrowRightIcon className="size-4" strokeWidth="2.6" />
                  </button>
                </div>
              </div>

              {plan.moments > 0 && (
                <div
                  data-film-soul=""
                  aria-label={
                    plan.cities.length === 0
                      ? `${trip.name}: no city yet`
                      : `The soul of ${plan.cities.map(({ city }) => city.name).join(', ')}`
                  }
                  role="group"
                  className="mt-soul"
                  style={{ opacity: 0 }}
                >
                  {plan.cities.length === 0 && (
                    <MomentSlot
                      moment={noCityMoment(trip)}
                      action={
                        canEditTrip(trip)
                          ? {
                              label: 'Add a city',
                              onClick: () => planner.openPlanner({ kind: 'view', tripId: trip.id }),
                            }
                          : undefined
                      }
                    />
                  )}
                  {plan.cities.map((city) => (
                    <CityMoments
                      key={city.city.id}
                      plan={city}
                      active={active}
                      onFound={(moments) =>
                        setFound((known) => {
                          const key = cityKey(trip, city.city)
                          return known[key] === moments ? known : { ...known, [key]: moments }
                        })
                      }
                    />
                  ))}
                  <div aria-hidden="true" data-film-flash="" className="mt-soul-flash" />
                </div>
              )}

              {near && (
                <div data-film-credit="">
                  <TripPhotoCredit
                    trip={trip}
                    large
                    className="mt-film-credit pointer-events-none absolute right-0 px-4 text-right text-[0.7rem]"
                  />
                </div>
              )}
            </article>
          )
        })}

        <div aria-hidden="true" data-film="mist" className="mt-film-mist" />
        <div aria-hidden="true" data-film="light" className="mt-film-light" />
        <div aria-hidden="true" className="mt-film-grain" />
        <div aria-hidden="true" data-film="bar-top" className="mt-film-bar mt-film-bar-top" />
        <div aria-hidden="true" data-film="bar-bottom" className="mt-film-bar mt-film-bar-bottom" />

        {/* The opening title: gone with the first bit of scroll. */}
        <div data-film="opening" className="mt-film-opening">
          <p className="text-[0.7rem] font-extrabold tracking-[0.34em] text-[#FFB27A] uppercase">
            Your journeys · {count} {count === 1 ? 'trip' : 'trips'}
          </p>
          <p className="mt-display text-[clamp(2.6rem,6vw,5rem)] leading-none font-medium text-white">
            Step <span className="mt-italic text-[#FFB27A]">inside</span>
          </p>
          <p className="mt-film-hint flex flex-col items-center gap-3 pt-4 text-xs font-bold tracking-[0.24em] text-white/70 uppercase">
            Scroll to travel
            <span aria-hidden="true" className="mt-film-hint-line" />
          </p>
        </div>

        <div aria-hidden="true" data-film="reel" className="mt-film-reel">
          <span className="mt-display text-lg text-white tabular-nums">{pad(current + 1)}</span>
          <span className="mt-film-rail">
            <span data-film="fill" className="mt-film-fill" />
          </span>
          <span className="text-xs font-bold text-white/50 tabular-nums">{pad(count)}</span>
        </div>

        <button
          type="button"
          data-film="skip"
          onClick={skip}
          className={`${mjSmallGlassButton} mt-film-skip absolute right-4 z-[60] sm:right-8`}
        >
          Skip to collection
          <ArrowRightIcon className="size-4 rotate-90" strokeWidth="2.6" />
        </button>
      </div>
    </section>
  )
}

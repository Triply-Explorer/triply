import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { flushSync } from 'react-dom'

/**
 * Small motion helpers for the trip details page (no animation library is installed, so the
 * page uses CSS keyframes from midnight.css plus these hooks). All of them respect
 * prefers-reduced-motion.
 */

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'

function subscribeQuery(query: string) {
  return (onChange: () => void) => {
    const list = window.matchMedia(query)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }
}

const subscribeReduced = subscribeQuery(REDUCED_QUERY)

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => true,
  )
}

/** Whether a media query matches, kept in step with the window. */
export function useMediaQuery(query: string): boolean {
  const [subscribe] = useState(() => subscribeQuery(query))
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** True once the element has scrolled into view (and stays true). */
export function useInView<T extends Element>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (element === null) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { rootMargin: '0px 0px -6% 0px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, inView]
}

/** How much of an element must show before its entrance starts. */
const ENTRANCE_RATIO = 0.16

/**
 * A scroll-driven entrance that replays: true while the element is on screen inside the
 * page's scroller (.mj-scroll), false again once it has left it completely, so scrolling it
 * back in plays the entrance again (up or down). No visited set: the state lives in the
 * observer alone. Nothing is observed until `ready` (My Trips' opening video has finished).
 * With reduced motion, or without IntersectionObserver, it is always true.
 */
export function useScrollEntrance<T extends Element>(
  ready: boolean,
): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const reduced = useReducedMotion()
  const supported = typeof IntersectionObserver !== 'undefined'
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (element === null || reduced || !ready || !supported) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          // Two thresholds give a little hysteresis: in at 16 %, out only when fully gone.
          if (!entry.isIntersecting) setInView(false)
          else if (entry.intersectionRatio >= ENTRANCE_RATIO) setInView(true)
        }
      },
      { root: element.closest('.mj-scroll'), threshold: [0, ENTRANCE_RATIO] },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      setInView(false)
    }
  }, [reduced, ready, supported])
  return [ref, reduced || !supported || (ready && inView)]
}

/** Counts from 0 (or the last shown value) up to `target` once `active`, easing out. */
export function useCountUp(target: number, active: boolean, duration = 1400): number {
  const reduced = useReducedMotion()
  const [value, setValue] = useState(0)
  const shownRef = useRef(0)
  useEffect(() => {
    if (reduced || !active) return
    const from = shownRef.current
    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / duration)
      const next = from + (target - from) * (1 - Math.pow(1 - t, 4))
      shownRef.current = next
      setValue(next)
      if (t < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, active, duration, reduced])
  return reduced ? target : value
}

/** Inline style setting the delay of an mj- animation or transition. */
export function delay(ms: number, extra?: CSSProperties): CSSProperties {
  return { ['--mj-delay' as string]: `${ms}ms`, ...extra }
}

/**
 * Runs a navigation inside a View Transition, so elements sharing a view-transition-name
 * (a trip card's photo and the trip's hero) morph into each other. Without support, or with
 * reduced motion, the update just happens.
 */
export function withViewTransition(update: () => void) {
  if (
    typeof document.startViewTransition !== 'function' ||
    window.matchMedia(REDUCED_QUERY).matches
  ) {
    update()
    return
  }
  document.startViewTransition(() => {
    flushSync(update)
  })
}

/** The view-transition-name shared by a trip's card photo and its hero. */
export function tripCoverTransition(tripId: string): CSSProperties {
  return { viewTransitionName: `trip-${tripId}` }
}

/**
 * The opening of a page (My World's Descent to Earth, My Trips' Enter the Journey). It belongs
 * to one entry of the page: decided when the page mounts, so it plays on every real visit
 * (each one mounts the page again, see DashboardView) and never again while the page stays,
 * whatever rerenders, data updates, panels or dialogs follow.
 *
 * - waiting: the page is entered but its data is not in yet (`ready` false): the scene holds
 *   its quiet first state (a loading screen of its own); after 20 s without data it gives up
 *   and the page just shows.
 * - playing: `ready`, the timeline runs, then ends by itself after `ms`.
 * - skip(): ends it at once (Skip intro, Escape).
 *
 * No opening with prefers-reduced-motion, or when `off` (signed out, an error). `lite` asks for
 * the lighter version: a phone, or a device with few cores or little memory.
 */
export function usePageIntro(ready: boolean, ms: { full: number; lite: number }, off = false) {
  const [start] = useState(() => {
    const nav = navigator as Navigator & { deviceMemory?: number }
    return {
      intro: !window.matchMedia(REDUCED_QUERY).matches,
      lite:
        window.matchMedia('(max-width: 40rem)').matches ||
        (nav.hardwareConcurrency ?? 8) <= 4 ||
        (nav.deviceMemory ?? 8) <= 4,
    }
  })
  const [done, setDone] = useState(false)
  const length = start.lite ? ms.lite : ms.full
  const active = start.intro && !done && !off
  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => setDone(true), ready ? length : 20_000)
    return () => window.clearTimeout(timer)
  }, [active, ready, length])
  return {
    /** Whether this entry opened with the scene (fixed for the life of the page). */
    intro: start.intro,
    lite: start.lite,
    active,
    playing: active && ready,
    skip: () => setDone(true),
  }
}

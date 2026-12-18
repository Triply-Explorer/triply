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

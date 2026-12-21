import { useEffect, useState } from 'react'

/**
 * The four TRIPLY screens share one page and one 3D Earth. Which one is shown is kept in
 * the address (?view=explore, ?view=destination&city=budapest, …) so that the browser's
 * back button, reloads and shared links work, without reloading the page or the Earth.
 */
export type ExperienceMode = 'home' | 'explore' | 'dashboard' | 'destination'
/** `games`: the Pit Stop page (the Road Trip game); it keeps no server data and needs no account. */
export type DashboardSection = 'trips' | 'saved' | 'world' | 'games'

export interface ExperienceState {
  mode: ExperienceMode
  /** The destination's slug in destination mode, otherwise null. */
  city: string | null
  /** Which navigation item opened the dashboard. */
  section: DashboardSection
  /** My trips: the trip whose details page is open (its id), otherwise null. */
  trip: string | null
  /**
   * ?view=invite: the invitation screen (a dashboard page). Its token is never in the
   * address: see features/trips/sharing/inviteLink.ts.
   */
  invite?: boolean
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/
/** Trip ids are UUIDs. */
const TRIP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseExperience(search: string): ExperienceState {
  const params = new URLSearchParams(search)
  const view = params.get('view')
  const city = params.get('city')
  const sectionParam = params.get('section')
  const section: DashboardSection =
    sectionParam === 'saved' || sectionParam === 'world' || sectionParam === 'games'
      ? sectionParam
      : 'trips'
  if (view === 'destination' && city !== null && SLUG_PATTERN.test(city)) {
    return { mode: 'destination', city, section, trip: null }
  }
  if (view === 'explore') return { mode: 'explore', city: null, section, trip: null }
  if (view === 'invite')
    return { mode: 'dashboard', city: null, section: 'trips', trip: null, invite: true }
  if (view === 'dashboard') {
    const trip = params.get('trip')
    const tripId = section === 'trips' && trip !== null && TRIP_ID_PATTERN.test(trip) ? trip : null
    return { mode: 'dashboard', city: null, section, trip: tripId }
  }
  return { mode: 'home', city: null, section, trip: null }
}

export function experienceSearch(state: ExperienceState): string {
  if (state.mode === 'dashboard' && state.invite === true) return '?view=invite'
  const params = new URLSearchParams()
  if (state.mode !== 'home') params.set('view', state.mode)
  if (state.mode === 'destination' && state.city !== null) params.set('city', state.city)
  if (state.mode === 'dashboard' && state.section !== 'trips') params.set('section', state.section)
  if (state.mode === 'dashboard' && state.section === 'trips' && state.trip !== null)
    params.set('trip', state.trip)
  const text = params.toString()
  return text === '' ? window.location.pathname : `?${text}`
}

function sameState(a: ExperienceState, b: ExperienceState): boolean {
  return (
    a.mode === b.mode &&
    a.city === b.city &&
    a.section === b.section &&
    a.trip === b.trip &&
    (a.invite === true) === (b.invite === true)
  )
}

/**
 * The current screen plus a `go` function. Every change is made by the user (a click, a
 * key, the back button): nothing switches screens on a timer.
 */
export function useExperience() {
  const [state, setState] = useState<ExperienceState>(() => parseExperience(window.location.search))

  useEffect(() => {
    const onPopState = () => setState(parseExperience(window.location.search))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function go(next: ExperienceState, options: { replace?: boolean } = {}) {
    if (sameState(next, state)) return
    const url = experienceSearch(next)
    if (options.replace === true) window.history.replaceState(null, '', url)
    else window.history.pushState(null, '', url)
    setState(next)
  }

  return { state, go }
}

/**
 * Opens another destination from deep inside a screen (e.g. a city link in the country
 * guide) without passing `go` down: it adds a history entry and lets useExperience pick it up
 * exactly as it does for the back button.
 */
export function openDestination(slug: string): void {
  if (!SLUG_PATTERN.test(slug)) return
  window.history.pushState(
    null,
    '',
    experienceSearch({ mode: 'destination', city: slug, section: 'trips', trip: null }),
  )
  window.dispatchEvent(new PopStateEvent('popstate'))
}

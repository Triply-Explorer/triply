import { useEffect, useState } from 'react'

/**
 * The four TRIPLY screens share one page and one 3D Earth. Which one is shown is kept in
 * the address (?view=explore, ?view=destination&city=budapest, …) so that the browser's
 * back button, reloads and shared links work, without reloading the page or the Earth.
 */
export type ExperienceMode = 'home' | 'explore' | 'dashboard' | 'destination'
export type DashboardSection = 'trips' | 'saved'

export interface ExperienceState {
  mode: ExperienceMode
  /** The destination's slug in destination mode, otherwise null. */
  city: string | null
  /** Which navigation item opened the dashboard. */
  section: DashboardSection
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/

export function parseExperience(search: string): ExperienceState {
  const params = new URLSearchParams(search)
  const view = params.get('view')
  const city = params.get('city')
  const section: DashboardSection = params.get('section') === 'saved' ? 'saved' : 'trips'
  if (view === 'destination' && city !== null && SLUG_PATTERN.test(city)) {
    return { mode: 'destination', city, section }
  }
  if (view === 'explore') return { mode: 'explore', city: null, section }
  if (view === 'dashboard') return { mode: 'dashboard', city: null, section }
  return { mode: 'home', city: null, section }
}

export function experienceSearch(state: ExperienceState): string {
  const params = new URLSearchParams()
  if (state.mode !== 'home') params.set('view', state.mode)
  if (state.mode === 'destination' && state.city !== null) params.set('city', state.city)
  if (state.mode === 'dashboard' && state.section === 'saved') params.set('section', 'saved')
  const text = params.toString()
  return text === '' ? window.location.pathname : `?${text}`
}

function sameState(a: ExperienceState, b: ExperienceState): boolean {
  return a.mode === b.mode && a.city === b.city && a.section === b.section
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

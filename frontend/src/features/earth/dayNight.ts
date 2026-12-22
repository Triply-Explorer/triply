/**
 * "Day & night" on the Explore globe: the sun lights the Earth where it really stands now,
 * the night side darkens and its city lights come on. The only thing remembered is that the
 * user switched it off; it is on by default.
 */
const STORAGE_KEY = 'triply.earth.dayNight'
const OFF = 'off'

export function isDayNightOn(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== OFF
  } catch {
    return true // storage blocked (private mode, policy): the default
  }
}

export function rememberDayNight(on: boolean): void {
  try {
    if (on) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, OFF)
  } catch {
    // Not remembered across visits, but the choice still applies to this visit.
  }
}

/** The sun's position for the label of the toggle: "Day & night (live, 10:42 UTC)". */
export function utcClock(date = new Date()): string {
  return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')} UTC`
}

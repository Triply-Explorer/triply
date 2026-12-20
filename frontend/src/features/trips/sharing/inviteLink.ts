/**
 * Invitation links: `https://<app>/?view=invite#invite=<token>`.
 *
 * The token sits in the fragment (after #), which browsers never send to a server, so it does
 * not reach access logs, proxies or Referer headers. On arrival it is moved into this tab's
 * sessionStorage (it survives the sign-in step and a reload) and removed from the address bar
 * and history at once. It is never put in a query parameter and never logged.
 */

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const FRAGMENT_PATTERN = /^#invite=([A-Za-z0-9_-]{43})$/
const STORAGE_KEY = 'triply.invite'
/** Longest the token waits in this tab (sign-in included). */
const MAX_AGE_MS = 60 * 60 * 1000
/** Used only when sessionStorage is unavailable. */
let memoryToken: string | null = null

export const isInviteToken = (value: string) => TOKEN_PATTERN.test(value)

/** The link the owner shares. */
export function inviteLink(token: string): string {
  const url = new URL(window.location.pathname, window.location.origin)
  url.search = '?view=invite'
  url.hash = `invite=${token}`
  return url.toString()
}

/**
 * Takes a token from the address bar's fragment, stores it for this tab and clears the
 * fragment (replaceState: no history entry keeps it). Returns true when one was found.
 */
export function captureInviteToken(): boolean {
  const match = FRAGMENT_PATTERN.exec(window.location.hash)
  if (window.location.hash.startsWith('#invite=')) {
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`,
    )
  }
  if (match === null) return false
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), token: match[1] }))
  } catch {
    // No storage (private mode): the link still works until the page is reloaded.
    memoryToken = match[1] ?? null
  }
  return true
}

/** The invitation token of this tab, or null. */
export function readInviteToken(): string | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw === null) return memoryToken
    const parsed = JSON.parse(raw) as { at?: unknown; token?: unknown }
    if (
      typeof parsed.at === 'number' &&
      Date.now() - parsed.at <= MAX_AGE_MS &&
      typeof parsed.token === 'string' &&
      isInviteToken(parsed.token)
    ) {
      return parsed.token
    }
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    return memoryToken
  }
  return null
}

/** Forgets the token (accepted, or no longer usable). */
export function clearInviteToken(): void {
  memoryToken = null
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing stored.
  }
}

/**
 * Runs before the app (its own module in index.html, with no heavy imports): an invitation
 * link's token (#invite=…) moves into this tab's sessionStorage and leaves the address bar
 * and history at once, before React, the Earth or any other script has loaded.
 * A link pasted into an open tab arrives as a hash change.
 */
import { captureInviteToken } from './inviteLink.ts'

captureInviteToken()
window.addEventListener('hashchange', () => {
  if (captureInviteToken()) {
    window.history.replaceState(window.history.state, '', '?view=invite')
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.dispatchEvent(new Event('triply:invite'))
  }
})

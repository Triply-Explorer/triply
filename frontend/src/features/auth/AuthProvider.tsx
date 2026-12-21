import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { ApiError } from '../../lib/api/client.ts'
import {
  type AuthSession,
  type ProfileChanges,
  login,
  logout,
  refreshSession,
  register as registerAccount,
  type UserProfile,
  changePassword as changePasswordRequest,
  deleteAccount as deleteAccountRequest,
  logoutEverywhere,
  updateProfile as updateProfileRequest,
} from './api.ts'
import { AuthContext, type AuthDialogMode, type AuthStatus } from './authContext.ts'
import AuthDialog from './AuthDialog.tsx'

/**
 * Remembers only *that* this browser had a session (never a token), so anonymous visitors
 * do not send a refresh request that would just answer 401.
 */
const SESSION_FLAG = 'triply.session'
/** Refresh the access token this long before it expires. */
const REFRESH_MARGIN_SECONDS = 60

function hadSession(): boolean {
  try {
    return window.localStorage.getItem(SESSION_FLAG) === '1'
  } catch {
    return false
  }
}

function rememberSession(active: boolean): void {
  try {
    if (active) window.localStorage.setItem(SESSION_FLAG, '1')
    else window.localStorage.removeItem(SESSION_FLAG)
  } catch {
    // Storage blocked (private mode): the session simply is not restored after a reload.
  }
}

/**
 * The refresh token rotates on every use, so two parallel refreshes would invalidate each
 * other: every caller (including React StrictMode's second effect run) shares one request.
 */
let refreshInFlight: Promise<AuthSession> | null = null
function sharedRefresh(): Promise<AuthSession> {
  refreshInFlight ??= refreshSession().finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

/**
 * Signed-in state for the whole app. The access token lives only in memory; the refresh
 * token is an httpOnly cookie set by the backend that scripts cannot read.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => (hadSession() ? 'checking' : 'signed-out'))
  const [user, setUser] = useState<UserProfile | null>(null)
  const [dialog, setDialog] = useState<{ mode: AuthDialogMode; reason?: string } | null>(null)
  const tokenRef = useRef<string | null>(null)
  const timerRef = useRef<number | undefined>(undefined)

  function applySession(session: AuthSession) {
    tokenRef.current = session.accessToken
    setUser(session.user)
    setStatus('signed-in')
    rememberSession(true)
    window.clearTimeout(timerRef.current)
    const delay = Math.max(session.expiresIn - REFRESH_MARGIN_SECONDS, 30) * 1000
    timerRef.current = window.setTimeout(() => void refreshNow(), delay)
  }

  function clearSession() {
    tokenRef.current = null
    window.clearTimeout(timerRef.current)
    setUser(null)
    setStatus('signed-out')
    rememberSession(false)
  }

  async function refreshNow(): Promise<string | null> {
    try {
      const session = await sharedRefresh()
      applySession(session)
      return session.accessToken
    } catch (error) {
      // Only a definite "no session" signs the user out; a network hiccup keeps the state.
      if (isUnauthorized(error) || (error instanceof ApiError && error.status === 403)) {
        clearSession()
      } else if (tokenRef.current === null) {
        setStatus('signed-out')
      }
      return null
    }
  }

  const restore = useEffectEvent(() => {
    void refreshNow()
  })

  useEffect(() => {
    if (hadSession()) restore()
    return () => window.clearTimeout(timerRef.current)
  }, [])

  async function withToken<T>(request: (token: string) => Promise<T>): Promise<T> {
    const token = tokenRef.current
    if (token === null) {
      throw new ApiError('http', 'Not signed in', 401, 'UNAUTHENTICATED')
    }
    try {
      return await request(token)
    } catch (error) {
      if (!isUnauthorized(error)) throw error
      const fresh = await refreshNow()
      if (fresh === null) throw error
      return request(fresh)
    }
  }

  const value = {
    status,
    user,
    signIn: async (email: string, password: string) => {
      applySession(await login(email, password))
    },
    register: async (email: string, password: string, displayName: string) => {
      applySession(await registerAccount(email, password, displayName))
    },
    signOut: async () => {
      try {
        await logout()
      } finally {
        clearSession()
      }
    },
    updateProfile: async (changes: ProfileChanges) => {
      const profile = await withToken((token) => updateProfileRequest(token, changes))
      setUser((current) => (current?.id === profile.id ? profile : current))
    },
    changePassword: async (currentPassword: string, newPassword: string) => {
      await withToken((token) => changePasswordRequest(token, currentPassword, newPassword))
      clearSession()
    },
    signOutEverywhere: async () => {
      await withToken((token) => logoutEverywhere(token))
      clearSession()
    },
    deleteAccount: async (password: string) => {
      await withToken((token) => deleteAccountRequest(token, password))
      clearSession()
    },
    withToken,
    openDialog: (mode: AuthDialogMode, reason?: string) => setDialog({ mode, reason }),
  }

  return (
    <AuthContext value={value}>
      {children}
      {dialog !== null && (
        <AuthDialog
          initialMode={dialog.mode}
          reason={dialog.reason}
          onClose={() => setDialog(null)}
        />
      )}
    </AuthContext>
  )
}

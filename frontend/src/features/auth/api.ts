import { ApiError, apiSend } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'

/** The signed-in user (GET /users/me, api-contract §7.2). */
export interface UserProfile {
  id: string
  email: string
  displayName: string
  avatarUrl: string | null
  bio: string | null
  /** ISO 3166-1 alpha-2, e.g. "TR". */
  homeCountryCode: string | null
  /** ISO 4217, e.g. "EUR": the currency prices are compared with. */
  preferredCurrency: string | null
}

/** POST /auth/login, /auth/register and /auth/refresh. */
export interface AuthSession {
  accessToken: string
  /** Seconds until the access token expires. */
  expiresIn: number
  user: UserProfile
}

function toUser(value: unknown): UserProfile | null {
  if (!isRecord(value)) return null
  const { id, email, displayName, avatarUrl, bio, homeCountryCode, preferredCurrency } = value
  if (typeof id !== 'string' || typeof email !== 'string' || typeof displayName !== 'string') {
    return null
  }
  const text = (field: unknown) => (typeof field === 'string' ? field : null)
  return {
    id,
    email,
    displayName,
    avatarUrl: text(avatarUrl),
    bio: text(bio),
    homeCountryCode: text(homeCountryCode),
    preferredCurrency: text(preferredCurrency),
  }
}

function toSession(value: unknown): AuthSession {
  const user = isRecord(value) ? toUser(value.user) : null
  if (
    !isRecord(value) ||
    typeof value.accessToken !== 'string' ||
    typeof value.expiresIn !== 'number' ||
    user === null
  ) {
    throw new ApiError('invalid-response', 'The server sent an unexpected sign-in response')
  }
  return { accessToken: value.accessToken, expiresIn: value.expiresIn, user }
}

export async function login(email: string, password: string): Promise<AuthSession> {
  const { data } = await apiSend('POST', '/auth/login', { body: { email, password } })
  return toSession(data)
}

export async function register(
  email: string,
  password: string,
  displayName: string,
): Promise<AuthSession> {
  const { data } = await apiSend('POST', '/auth/register', {
    body: { email, password, displayName },
  })
  return toSession(data)
}

/** A new access token from the httpOnly refresh cookie (401 = not signed in). */
export async function refreshSession(): Promise<AuthSession> {
  const { data } = await apiSend('POST', '/auth/refresh')
  return toSession(data)
}

export async function logout(): Promise<void> {
  await apiSend('POST', '/auth/logout')
}

/** A message for the sign-in form; technical details are never shown. */
export function describeAuthError(error: unknown, mode: 'sign-in' | 'register'): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  if (error.kind === 'network') {
    return 'We could not reach TRIPLY. Check your connection and try again.'
  }
  if (error.code === 'INVALID_CREDENTIALS' || (mode === 'sign-in' && error.status === 401)) {
    return 'The email or password is not correct.'
  }
  if (error.code === 'EMAIL_ALREADY_REGISTERED' || error.status === 409) {
    return 'An account with this email already exists. Sign in instead.'
  }
  if (error.status === 429) return 'Too many attempts. Please wait a few minutes and try again.'
  if (error.status === 400) {
    return mode === 'register'
      ? 'Please check your details: a valid email, a name of up to 50 characters and a password of 8–128 characters.'
      : 'Please enter a valid email and password.'
  }
  if (error.status === 403) return 'This request was blocked. Reload the page and try again.'
  return 'The service is not available right now. Please try again in a moment.'
}

/** DELETE /users/me: deletes the account; the current password confirms it. */
export async function deleteAccount(token: string, password: string): Promise<void> {
  await apiSend('DELETE', '/users/me', { token, body: { password } })
}

export interface ProfileChanges {
  displayName?: string
  bio?: string | null
  homeCountryCode?: string | null
  preferredCurrency?: string | null
}

/** PATCH /users/me: changes the fields sent and returns the whole profile. */
export async function updateProfile(token: string, changes: ProfileChanges): Promise<UserProfile> {
  const { data } = await apiSend('PATCH', '/users/me', { token, body: changes })
  const user = toUser(data)
  if (user === null) throw new ApiError('invalid-response', 'The server sent an unexpected profile')
  return user
}

/** PATCH /users/me/password: every session ends, so the user signs in again afterwards. */
export async function changePassword(
  token: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await apiSend('PATCH', '/users/me/password', { token, body: { currentPassword, newPassword } })
}

/** POST /auth/logout-all: signs out on every device, this one included. */
export async function logoutEverywhere(token: string): Promise<void> {
  await apiSend('POST', '/auth/logout-all', { token })
}

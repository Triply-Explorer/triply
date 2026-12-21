import { createContext, useContext } from 'react'
import type { ProfileChanges, UserProfile } from './api.ts'

export type AuthStatus = 'checking' | 'signed-out' | 'signed-in'
export type AuthDialogMode = 'sign-in' | 'register'

export interface AuthContextValue {
  status: AuthStatus
  user: UserProfile | null
  signIn: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, displayName: string) => Promise<void>
  signOut: () => Promise<void>
  /** Saves profile changes; the user on screen updates at once. */
  updateProfile: (changes: ProfileChanges) => Promise<void>
  /** Changes the password; every session ends, so the user is signed out afterwards. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>
  /** Ends every session on every device, this one included. */
  signOutEverywhere: () => Promise<void>
  /** Deletes the account (password check on the server) and signs out. */
  deleteAccount: (password: string) => Promise<void>
  /**
   * Runs a request with the current access token. A 401 answer refreshes the session once
   * and repeats the request; if that fails too, the user is signed out.
   */
  withToken: <T>(request: (token: string) => Promise<T>) => Promise<T>
  /** Opens the sign-in / create-account dialog; `reason` explains why it is needed. */
  openDialog: (mode: AuthDialogMode, reason?: string) => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (value === null) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}

/** Initials for the avatar: "Ayşe Kaya" → "AK", "traveller" → "TR". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return (words[0] ?? '').slice(0, 2).toLocaleUpperCase()
  return `${words[0]?.[0] ?? ''}${words[words.length - 1]?.[0] ?? ''}`.toLocaleUpperCase()
}

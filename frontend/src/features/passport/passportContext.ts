import { createContext, useContext } from 'react'
import type { ApiError } from '../../lib/api/client.ts'
import type { Passport } from './types.ts'

export interface PassportContextValue {
  /** null: not loaded (signed out, or still loading). */
  passport: Passport | null
  isLoading: boolean
  error: ApiError | null
  retry: () => void
  isStamped: (countryCode: string) => boolean
  /** Stamps a country (with an optional date). Signed out: opens the sign-in dialog. */
  stamp: (countryCode: string, countryName: string, firstVisitedOn?: string | null) => Promise<void>
  remove: (countryCode: string) => Promise<void>
  /** Country codes with a request in flight. */
  pending: ReadonlySet<string>
}

export const PassportContext = createContext<PassportContextValue | null>(null)

export function usePassport(): PassportContextValue {
  const value = useContext(PassportContext)
  if (value === null) throw new Error('usePassport must be used inside <PassportProvider>')
  return value
}

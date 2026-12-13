import { createContext, useContext } from 'react'
import type { ApiError } from '../../lib/api/client.ts'
import type { Destination } from '../destinations/types.ts'

export interface FavoritesContextValue {
  /** null: not loaded (signed out, or still loading). */
  items: Destination[] | null
  isLoading: boolean
  error: ApiError | null
  retry: () => void
  isSaved: (id: string) => boolean
  /** Saves or removes a destination. Signed out: opens the sign-in dialog instead. */
  toggle: (destination: Destination) => Promise<void>
  /** Destination ids with a save/remove request in flight. */
  pending: ReadonlySet<string>
}

export const FavoritesContext = createContext<FavoritesContextValue | null>(null)

export function useFavorites(): FavoritesContextValue {
  const value = useContext(FavoritesContext)
  if (value === null) throw new Error('useFavorites must be used inside <FavoritesProvider>')
  return value
}

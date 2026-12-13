import { type ReactNode, useEffect, useEffectEvent, useState } from 'react'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import type { Destination } from '../destinations/types.ts'
import { addFavorite, fetchFavorites, removeFavorite } from './api.ts'
import { FavoritesContext } from './favoritesContext.ts'

/**
 * The signed-in user's saved destinations, shared by the dashboard, the dashboard globe's
 * pins and the heart button of the destination panel. Saving is optimistic: the heart fills
 * at once and is put back if the request fails.
 */
export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { status, user, withToken, openDialog } = useAuth()
  // The list is stored with the user it belongs to: after signing out and in as someone
  // else, the previous user's list is never shown.
  const [data, setData] = useState<{ owner: string; list: Destination[] } | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const userId = status === 'signed-in' ? (user?.id ?? null) : null
  const items = userId !== null && data?.owner === userId ? data.list : null
  const setItems = (update: (current: Destination[] | null) => Destination[] | null) => {
    if (userId === null) return
    setData((current) => {
      const list = update(current?.owner === userId ? current.list : null)
      return list === null ? null : { owner: userId, list }
    })
  }
  const requestKey = userId === null ? null : `${userId}#${attempt}`

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchFavorites(token, signal)),
  )
  const store = useEffectEvent((list: Destination[]) => setItems(() => list))

  useEffect(() => {
    if (requestKey === null) return
    const controller = new AbortController()
    load(controller.signal).then(
      (list) => {
        store(list)
        setError(null)
        setLoadedFor(requestKey)
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return
        setError(toApiError(caught))
        setLoadedFor(requestKey)
      },
    )
    return () => controller.abort()
  }, [requestKey])

  const visibleItems = items
  const isLoading = requestKey !== null && loadedFor !== requestKey

  async function toggle(destination: Destination) {
    if (userId === null) {
      openDialog(
        'sign-in',
        `Sign in to save ${destination.name} and find it again on your dashboard.`,
      )
      return
    }
    if (pending.has(destination.id)) return
    const saved = (items ?? []).some((item) => item.id === destination.id)
    const previous = items ?? []
    setPending((current) => new Set(current).add(destination.id))
    setItems((current) =>
      saved
        ? (current ?? []).filter((item) => item.id !== destination.id)
        : [destination, ...(current ?? [])],
    )
    try {
      await withToken((token) =>
        saved ? removeFavorite(token, destination.id) : addFavorite(token, destination.id),
      )
    } catch (caught) {
      setItems(() => previous)
      throw toApiError(caught)
    } finally {
      setPending((current) => {
        const next = new Set(current)
        next.delete(destination.id)
        return next
      })
    }
  }

  return (
    <FavoritesContext
      value={{
        items: visibleItems,
        isLoading,
        error: userId === null ? null : error,
        retry: () => setAttempt((count) => count + 1),
        isSaved: (id) => (visibleItems ?? []).some((item) => item.id === id),
        toggle,
        pending,
      }}
    >
      {children}
    </FavoritesContext>
  )
}

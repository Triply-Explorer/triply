import { type ReactNode, useEffect, useEffectEvent, useState } from 'react'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { fetchPassport, removeStamp, stampCountry } from './api.ts'
import { PassportContext } from './passportContext.ts'
import type { Passport } from './types.ts'

/**
 * The signed-in user's digital passport: stamps on the dashboard, the "been there" button of
 * the destination panel and the scratch map (visited countries painted on the globe).
 */
export function PassportProvider({ children }: { children: ReactNode }) {
  const { status, user, withToken, openDialog } = useAuth()
  const [data, setData] = useState<{ owner: string; passport: Passport } | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const userId = status === 'signed-in' ? (user?.id ?? null) : null
  const passport = userId !== null && data?.owner === userId ? data.passport : null
  const requestKey = userId === null ? null : `${userId}#${attempt}`

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchPassport(token, signal)),
  )
  const store = useEffectEvent((next: Passport) => {
    if (userId !== null) setData({ owner: userId, passport: next })
  })

  useEffect(() => {
    if (requestKey === null) return
    const controller = new AbortController()
    load(controller.signal).then(
      (next) => {
        store(next)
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

  async function track(code: string, request: () => Promise<void>) {
    setPending((current) => new Set(current).add(code))
    try {
      await request()
    } catch (caught) {
      throw toApiError(caught)
    } finally {
      setPending((current) => {
        const next = new Set(current)
        next.delete(code)
        return next
      })
    }
  }

  async function stamp(code: string, countryName: string, firstVisitedOn?: string | null) {
    if (userId === null) {
      openDialog('sign-in', `Sign in to stamp ${countryName} in your passport.`)
      return
    }
    await track(code, async () => {
      const next = await withToken((token) => stampCountry(token, code, firstVisitedOn))
      setData({ owner: userId, passport: next })
    })
  }

  async function remove(code: string) {
    if (userId === null || passport === null) return
    await track(code, async () => {
      await withToken((token) => removeStamp(token, code))
      // The statistics are computed by the server: reload them.
      setAttempt((count) => count + 1)
    })
  }

  return (
    <PassportContext
      value={{
        passport,
        isLoading: requestKey !== null && loadedFor !== requestKey,
        error: userId === null ? null : error,
        retry: () => setAttempt((count) => count + 1),
        isStamped: (code) => (passport?.stamps ?? []).some((item) => item.countryCode === code),
        stamp,
        remove,
        pending,
      }}
    >
      {children}
    </PassportContext>
  )
}

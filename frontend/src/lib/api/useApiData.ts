import { useEffect, useEffectEvent, useState } from 'react'
import { type ApiError, toApiError } from './client.ts'

interface StoredResult<T> {
  /** The request this result belongs to. */
  key: string
  data: T | null
  error: ApiError | null
}

export interface ApiData<T> {
  /** Data of the current request, or null while it is loading or after it failed. */
  data: T | null
  /** The most recent data received, possibly from an earlier request (kept on screen while loading). */
  lastData: T | null
  isLoading: boolean
  error: ApiError | null
  /** Repeats the current request (manual "Try again" button). */
  retry: () => void
}

/**
 * Loads data for `requestKey` (null = load nothing) and reloads whenever the key changes.
 *
 * - The previous request is cancelled with AbortController when the key changes or the
 *   component unmounts, so an old, slow response can never replace newer data.
 * - Loading is derived (stored key ≠ current key) instead of stored, so no state is set
 *   synchronously inside the effect.
 */
export function useApiData<T>(
  requestKey: string | null,
  load: (signal: AbortSignal) => Promise<T>,
): ApiData<T> {
  const [result, setResult] = useState<StoredResult<T> | null>(null)
  const [attempt, setAttempt] = useState(0)
  const currentKey = requestKey === null ? null : `${requestKey}#${attempt}`

  // useEffectEvent: the effect always calls the latest `load` without restarting when the
  // function itself changes; only a new key starts a new request.
  const runLoad = useEffectEvent((signal: AbortSignal) => load(signal))

  useEffect(() => {
    if (currentKey === null) return

    const controller = new AbortController()
    runLoad(controller.signal).then(
      (data) => setResult({ key: currentKey, data, error: null }),
      (error: unknown) => {
        if (controller.signal.aborted) return // cancelled on purpose: nothing to report
        setResult((previous) => ({
          key: currentKey,
          data: previous?.data ?? null,
          error: toApiError(error),
        }))
      },
    )

    return () => controller.abort()
  }, [currentKey])

  const isCurrent = currentKey !== null && result?.key === currentKey

  return {
    data: isCurrent && result.error === null ? result.data : null,
    lastData: result?.data ?? null,
    isLoading: currentKey !== null && !isCurrent,
    error: isCurrent ? result.error : null,
    retry: () => setAttempt((count) => count + 1),
  }
}

import { useEffect, useState } from 'react'

/**
 * Returns `value` once it has stopped changing for `delayMs` milliseconds.
 * Used for search: one request after the user pauses typing, not one per key press.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedValue(value), delayMs)
    // Typing again within the delay cancels the pending update.
    return () => clearTimeout(timer)
  }, [value, delayMs])

  return debouncedValue
}

import type { PageMeta } from './types.ts'

// Runtime checks for JSON from the network. TypeScript types disappear when the code runs,
// so data from outside the app is checked before the UI trusts it.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

export function isPageMeta(value: unknown): value is PageMeta {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.page) &&
    isNonNegativeInteger(value.limit) &&
    isNonNegativeInteger(value.total) &&
    isNonNegativeInteger(value.totalPages)
  )
}

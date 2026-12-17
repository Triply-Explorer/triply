import type { ApiError } from '../../lib/api/client.ts'

/** A short, plain message for a failed change; `conflict` explains a 409 for that action. */
export function describePlanError(
  error: ApiError,
  conflict = 'That change is not possible right now.',
): string {
  if (error.kind === 'network') return 'Connection problem: check your internet and try again.'
  switch (error.status) {
    case 400:
      return 'Please check what you entered and try again.'
    case 403:
      return 'You can view this trip, but only its owner and editors can change it.'
    case 404:
      return 'This item no longer exists. The plan has been refreshed.'
    case 409:
      return conflict
    case 413:
      return 'That photo is too large (3 MB at most).'
    case 415:
      return 'Only JPEG, PNG or WebP photos can be added.'
    default:
      return 'Something went wrong. Please try again in a moment.'
  }
}

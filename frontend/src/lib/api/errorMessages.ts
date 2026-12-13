import type { ApiError } from './client.ts'

export interface ErrorMessage {
  title: string
  description: string
}

/**
 * Plain-language messages for the UI. Technical details (status codes, URLs, backend
 * messages) are never shown to users.
 */
export function describeApiError(error: ApiError): ErrorMessage {
  if (error.kind === 'network') {
    return {
      title: 'Connection problem',
      description:
        'We could not reach the TRIPLY service. Check your internet connection and try again.',
    }
  }
  if (error.status !== null && error.status >= 500) {
    return {
      title: 'Service temporarily unavailable',
      description:
        'The destination service is not responding right now. Please try again in a moment.',
    }
  }
  return {
    title: 'Something went wrong',
    description: 'The destinations could not be loaded. Please try again.',
  }
}

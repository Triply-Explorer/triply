import type { ApiError } from '../../../lib/api/client.ts'
import { describeApiError } from '../../../lib/api/errorMessages.ts'

interface DestinationErrorStateProps {
  error: ApiError
  onRetry: () => void
}

/** Shown when the destinations could not be loaded, even after the automatic retry. */
function DestinationErrorState({ error, onRetry }: DestinationErrorStateProps) {
  const { title, description } = describeApiError(error)

  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-6 text-center"
    >
      <h3 className="text-base font-semibold text-rose-950">{title}</h3>
      <p className="max-w-sm text-sm text-rose-900">{description}</p>
      <button
        type="button"
        onClick={onRetry}
        className="h-10 rounded-full bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-strong"
      >
        Try again
      </button>
    </div>
  )
}

export default DestinationErrorState

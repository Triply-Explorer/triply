import { useAuth } from '../auth/authContext.ts'
import DestinationListSkeleton from '../destinations/components/DestinationListSkeleton.tsx'
import DestinationResultsList from '../destinations/components/DestinationResultsList.tsx'
import type { Destination } from '../destinations/types.ts'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { useFavorites } from './favoritesContext.ts'
import { filterSaved } from './savedFilter.ts'

/**
 * Explore's "Saved places" filter: the user's saved destinations (GET /favorites) in the
 * same list as the search results, so opening one flies the globe there. The full saved
 * collection (with notes and photos) stays one click away.
 */
export function SavedPlacesResults({
  query,
  countryCode,
  selectedId,
  onSelect,
  onOpenCollection,
}: {
  query: string
  countryCode: string
  selectedId: string | null
  onSelect: (destination: Destination) => void
  onOpenCollection: () => void
}) {
  const { status, openDialog } = useAuth()
  const favorites = useFavorites()
  const items = favorites.items

  if (status === 'signed-out') {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-sky-deep px-4 py-6 text-center">
        <h3 className="text-base font-semibold text-ink">Your saved places live here</h3>
        <p className="max-w-sm text-sm text-ink-muted">
          Sign in, then press the heart on any destination to keep it for later.
        </p>
        <button
          type="button"
          onClick={() => openDialog('sign-in', 'Sign in to see your saved places.')}
          className="h-10 rounded-full bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-strong"
        >
          Sign in
        </button>
      </div>
    )
  }
  if (favorites.error !== null && items === null) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-2xl bg-rose-50 px-4 py-6 text-center"
      >
        <p className="text-sm text-rose-900">{describeApiError(favorites.error).description}</p>
        <button
          type="button"
          onClick={favorites.retry}
          className="h-10 rounded-full bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    )
  }
  if (items === null) return <DestinationListSkeleton />

  const shown = filterSaved(items, query, countryCode)
  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-sky-deep px-4 py-6 text-center">
          <h3 className="text-base font-semibold text-ink">No saved places yet</h3>
          <p className="max-w-sm text-sm text-ink-muted">
            Press the heart on a destination and it will wait for you here.
          </p>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-sky-deep px-4 py-6 text-center text-sm text-ink-muted">
          None of your saved places match this search.
        </p>
      ) : (
        <DestinationResultsList
          destinations={shown}
          selectedDestinationId={selectedId}
          onSelectDestination={onSelect}
        />
      )}
      {items.length > 0 && (
        <button
          type="button"
          onClick={onOpenCollection}
          className="self-center rounded-full px-4 py-2 text-sm font-semibold text-brand-text underline-offset-2 hover:underline"
        >
          Open your saved collection
        </button>
      )}
    </div>
  )
}

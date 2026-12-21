import { useState } from 'react'
import { ArrowRightIcon, RouteIcon } from '../../components/icons.tsx'
import { toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import {
  type RouteSuggestion as Suggestion,
  type TripPlanCity,
  fetchRouteSuggestion,
} from './planApi.ts'
import { describePlanError } from './planErrors.ts'

const KM = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/**
 * "Suggest a shorter route" (GET /trips/:tripId/route-suggestion): the first city stays the
 * start, the server looks for a shorter order for the rest. Editors can apply
 * it with one click (the normal reorder); viewers only see it.
 */
export function RouteSuggestion({
  tripId,
  cities,
  canEdit,
  busy,
  onApply,
}: {
  tripId: string
  cities: TripPlanCity[]
  canEdit: boolean
  busy: boolean
  onApply: (order: string[]) => Promise<boolean>
}) {
  const { withToken } = useAuth()
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (cities.length < 3) return null
  const nameOf = (id: string) => cities.find((city) => city.id === id)?.name ?? '?'
  const stale =
    suggestion !== null && suggestion.current.order.join() !== cities.map((city) => city.id).join()

  async function ask() {
    setLoading(true)
    setError(null)
    try {
      setSuggestion(await withToken((token) => fetchRouteSuggestion(token, tripId)))
    } catch (caught) {
      setError(describePlanError(toApiError(caught)))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      {(suggestion === null || stale) && (
        <button
          type="button"
          disabled={loading || busy}
          onClick={() => void ask()}
          className="tp-btn-outline flex h-9 items-center gap-2 self-start rounded-full px-3.5 text-sm font-bold disabled:opacity-50"
        >
          <RouteIcon className="size-4" />
          {loading ? 'Checking the route…' : 'Check for a shorter route'}
        </button>
      )}
      {error !== null && (
        <p role="alert" className="tp-error text-sm">
          {error}
        </p>
      )}
      {suggestion !== null && !stale && (
        <div role="status" className="tp-callout flex flex-col gap-2 rounded-2xl p-3 text-sm">
          {suggestion.alreadyBest ? (
            <p className="tp-strong font-semibold">
              No shorter route found. Current distance: {KM.format(suggestion.current.distanceKm)}{' '}
              km in a straight line.
            </p>
          ) : (
            <>
              <p className="tp-strong font-semibold">
                A shorter order saves about {KM.format(suggestion.savingKm)} km (
                {KM.format(suggestion.current.distanceKm)} →{' '}
                {KM.format(suggestion.suggested.distanceKm)} km).
              </p>
              <ol className="flex flex-wrap items-center gap-1.5">
                {suggestion.suggested.order.map((id, index) => (
                  <li key={id} className="flex items-center gap-1.5">
                    {index > 0 && <ArrowRightIcon className="tp-arrow size-3.5" />}
                    <span className="tp-chip rounded-full px-2.5 py-0.5 font-bold">
                      {nameOf(id)}
                    </span>
                  </li>
                ))}
              </ol>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void onApply(suggestion.suggested.order).then((ok) => {
                      if (ok) setSuggestion(null)
                    })
                  }}
                  className="tp-btn-gold h-9 self-start rounded-full px-4 text-sm font-bold disabled:opacity-50"
                >
                  Use this order
                </button>
              )}
            </>
          )}
          <p className="tp-muted text-xs">
            The first city stays the start. Distances are straight lines, not roads.
          </p>
        </div>
      )}
    </div>
  )
}

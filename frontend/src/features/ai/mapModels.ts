import type { TripPlan } from '../trips/planApi.ts'
import type { EditProposal, ItineraryPreview } from './aiApi.ts'
import type { MapDay, MapStop } from './ItineraryMap.tsx'

/** What the itinerary map draws: days for the picker, stops, and where to look without stops. */
export interface MapModel {
  days: MapDay[]
  stops: MapStop[]
  fallback: { latitude: number; longitude: number }[]
}

const clip = (text: string | null | undefined, length = 220): string | null => {
  if (text === null || text === undefined) return null
  const trimmed = text.trim()
  if (trimmed === '') return null
  return trimmed.length > length ? `${trimmed.slice(0, length - 1)}…` : trimmed
}

/** The saved trip as it is in the database. */
export function planModel(plan: TripPlan): MapModel {
  return {
    days: plan.days.map((day) => ({ dayNumber: day.dayNumber, label: `Day ${day.dayNumber}` })),
    stops: plan.days.flatMap((day) =>
      day.stops.map((stop, index) => ({
        key: stop.id,
        name: stop.name,
        dayNumber: day.dayNumber,
        order: index + 1,
        latitude: stop.latitude,
        longitude: stop.longitude,
        startTime: stop.startTime,
        address: stop.address,
        detail: clip(stop.note),
        state: 'saved' as const,
      })),
    ),
    fallback: plan.destinations,
  }
}

/** A generated draft (not saved); stops the user left out are not drawn. */
export function draftModel(preview: ItineraryPreview, omitted: ReadonlySet<string>): MapModel {
  return {
    days: preview.draft.days.map((day) => ({
      dayNumber: day.dayNumber,
      label: `Day ${day.dayNumber}`,
    })),
    stops: preview.draft.days.flatMap((day) =>
      day.stops
        .filter((stop) => !omitted.has(stop.ref))
        .map((stop, index) => ({
          key: `${day.dayNumber}-${stop.ref}`,
          name: stop.name,
          dayNumber: day.dayNumber,
          order: index + 1,
          latitude: stop.latitude,
          longitude: stop.longitude,
          startTime: stop.startTime,
          address: stop.address,
          detail: clip(stop.description ?? stop.aiNote),
          state: 'saved' as const,
        })),
    ),
    fallback: preview.draft.cities,
  }
}

/**
 * A chat proposal over the saved trip: the itinerary as it would be after Apply, with new and
 * moved stops marked, plus the stops it would remove (drawn crossed out at their old place).
 */
export function proposalModel(plan: TripPlan, proposal: EditProposal): MapModel {
  const saved = new Map(plan.days.flatMap((day) => day.stops).map((stop) => [stop.id, stop]))
  const stops: MapStop[] = proposal.days.flatMap((day) =>
    day.stops.map((stop, index) => {
      const existing = stop.id === null ? undefined : saved.get(stop.id)
      return {
        key: stop.id ?? `new-${day.dayNumber}-${index}`,
        name: stop.name,
        dayNumber: day.dayNumber,
        order: index + 1,
        latitude: stop.latitude,
        longitude: stop.longitude,
        startTime: stop.startTime,
        address: existing?.address ?? null,
        detail: clip(existing?.note),
        state: stop.isNew ? ('new' as const) : stop.moved ? ('moved' as const) : ('saved' as const),
      }
    }),
  )
  for (const removal of proposal.removals) {
    const existing = saved.get(removal.id)
    if (existing === undefined) continue
    stops.push({
      key: `removed-${removal.id}`,
      name: existing.name,
      dayNumber: removal.dayNumber,
      order: existing.position + 1,
      latitude: existing.latitude,
      longitude: existing.longitude,
      startTime: existing.startTime,
      address: existing.address,
      detail: clip(existing.note),
      state: 'removed',
    })
  }
  return {
    days: proposal.days.map((day) => ({
      dayNumber: day.dayNumber,
      label: `Day ${day.dayNumber}`,
      changed: day.changed,
    })),
    stops,
    fallback: plan.destinations,
  }
}

import { PinSolidIcon } from '../../../components/icons.tsx'
import type { Destination } from '../types.ts'

interface DestinationResultsListProps {
  destinations: Destination[]
  selectedDestinationId: string | null
  onSelectDestination: (destination: Destination) => void
}

/** Compact result rows for the floating search panel; each row flies to the city. */
function DestinationResultsList({
  destinations,
  selectedDestinationId,
  onSelectDestination,
}: DestinationResultsListProps) {
  return (
    <ul className="flex flex-col gap-1">
      {destinations.map((destination) => {
        const isSelected = destination.id === selectedDestinationId
        return (
          <li key={destination.id}>
            <button
              type="button"
              id={`destination-${destination.id}-button`}
              data-result=""
              aria-current={isSelected ? 'true' : undefined}
              onClick={() => onSelectDestination(destination)}
              className={`flex h-14 w-full items-center gap-3 rounded-xl px-2.5 text-left transition-colors hover:bg-sky-light ${
                isSelected ? 'bg-brand-soft ring-1 ring-brand/50' : ''
              }`}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky-light text-brand">
                <PinSolidIcon className="size-[1.1rem]" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-navy">{destination.name}</span>
                <span className="truncate text-xs text-ink-muted">
                  {destination.country} · {destination.continent}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export default DestinationResultsList

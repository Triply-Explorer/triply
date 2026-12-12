import { useEffect, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import type { Destination } from '../types.ts'

interface DestinationDetailsProps {
  destination: Destination
  onClose: () => void
}

function formatCoordinates(latitude: number, longitude: number): string {
  const lat = `${Math.abs(latitude).toFixed(2)}° ${latitude >= 0 ? 'N' : 'S'}`
  const lng = `${Math.abs(longitude).toFixed(2)}° ${longitude >= 0 ? 'E' : 'W'}`
  return `${lat}, ${lng}`
}

function DestinationDetails({ destination, onClose }: DestinationDetailsProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  // Move focus to the panel whenever a destination is opened, so keyboard and
  // screen reader users land on the new content (and it scrolls into view on mobile).
  useEffect(() => {
    headingRef.current?.focus()
  }, [destination.id])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      onClose()
    }
  }

  return (
    <aside
      aria-labelledby="destination-details-heading"
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-6 rounded-2xl border border-stone-200 bg-stone-50 p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-teal-800">Destination details</p>
          <h2
            id="destination-details-heading"
            ref={headingRef}
            tabIndex={-1}
            className="mt-2 text-2xl font-semibold text-stone-900"
          >
            {destination.name}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-10 shrink-0 rounded-xl border border-stone-300 px-4 text-sm font-medium text-stone-900 hover:bg-stone-100"
        >
          Close<span className="sr-only"> details</span>
        </button>
      </div>

      <p className="leading-7 text-stone-700">{destination.description}</p>

      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-stone-200 pt-6 text-sm">
        <dt className="text-stone-600">Country</dt>
        <dd className="font-medium text-stone-900">
          {destination.country} ({destination.countryCode})
        </dd>
        <dt className="text-stone-600">Continent</dt>
        <dd className="font-medium text-stone-900">{destination.continent}</dd>
        <dt className="text-stone-600">Coordinates</dt>
        <dd className="font-medium text-stone-900">
          {formatCoordinates(destination.latitude, destination.longitude)}
        </dd>
      </dl>
    </aside>
  )
}

export default DestinationDetails

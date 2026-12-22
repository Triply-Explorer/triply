import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import type { ApiError } from '../../../lib/api/client.ts'
import { describeApiError } from '../../../lib/api/errorMessages.ts'
import GoogleMapsLinks from '../../streetmap/components/GoogleMapsLinks.tsx'
import type { Destination, DestinationDetail } from '../types.ts'

interface DestinationDetailsProps {
  destinationId: string
  /** The card data already on screen, so the name appears before the details arrive. */
  summary: Destination | null
  /** Details of `destinationId` from the API; null while loading or after an error. */
  detail: DestinationDetail | null
  error: ApiError | null
  onRetry: () => void
  onClose: () => void
  /** Opens the detailed street map of this destination. */
  onOpenStreetMap: () => void
}

const populationFormat = new Intl.NumberFormat('en-US')

function formatCoordinates(latitude: number, longitude: number): string {
  const lat = `${Math.abs(latitude).toFixed(2)}° ${latitude >= 0 ? 'N' : 'S'}`
  const lng = `${Math.abs(longitude).toFixed(2)}° ${longitude >= 0 ? 'E' : 'W'}`
  return `${lat}, ${lng}`
}

/** One label/value row; rows without a value are left out instead of showing "unknown". */
function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink">{children}</dd>
    </>
  )
}

function DetailFacts({ detail }: { detail: DestinationDetail }) {
  return (
    <>
      <p className="leading-7 text-ink-muted">{detail.description}</p>

      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-ink/10 pt-4 text-sm">
        {detail.localName !== null && detail.localName !== detail.name && (
          <DetailRow label="Local name">{detail.localName}</DetailRow>
        )}
        <DetailRow label="Country">
          {detail.country} ({detail.countryCode})
        </DetailRow>
        {detail.adminRegion !== null && <DetailRow label="Region">{detail.adminRegion}</DetailRow>}
        <DetailRow label="Continent">{detail.continent}</DetailRow>
        {detail.isCapital !== null && (
          <DetailRow label="Capital city">
            {detail.isCapital ? 'Yes, national capital' : 'No'}
          </DetailRow>
        )}
        {detail.population !== null && (
          <DetailRow label="Population">{populationFormat.format(detail.population)}</DetailRow>
        )}
        {detail.timezone !== null && <DetailRow label="Time zone">{detail.timezone}</DetailRow>}
        <DetailRow label="Coordinates">
          {formatCoordinates(detail.latitude, detail.longitude)}
        </DetailRow>
      </dl>
    </>
  )
}

function DestinationDetails({
  destinationId,
  summary,
  detail,
  error,
  onRetry,
  onClose,
  onOpenStreetMap,
}: DestinationDetailsProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const title = detail?.name ?? summary?.name ?? 'Destination'
  const place = detail ?? summary

  // Move focus to the panel whenever a destination is opened, so keyboard and
  // screen reader users land on the new content (and it scrolls into view on mobile).
  useEffect(() => {
    headingRef.current?.focus()
  }, [destinationId])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      onClose()
    }
  }

  let content: ReactNode
  if (error !== null) {
    const notFound = error.code === 'DESTINATION_NOT_FOUND'
    const message = describeApiError(error)
    content = (
      <div role="alert" className="flex flex-col items-start gap-3 text-ink-muted">
        <p>{notFound ? 'This destination could not be found.' : message.description}</p>
        {!notFound && (
          <button
            type="button"
            onClick={onRetry}
            className="h-10 rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-strong"
          >
            Try again
          </button>
        )}
      </div>
    )
  } else if (detail === null) {
    content = (
      <div className="flex flex-col gap-3">
        <p role="status" className="text-sm text-ink-muted">
          Loading details…
        </p>
        <div aria-hidden="true" className="flex flex-col gap-2 motion-safe:animate-pulse">
          <div className="h-3 rounded bg-ink/20" />
          <div className="h-3 rounded bg-ink/20" />
          <div className="h-3 w-3/4 rounded bg-ink/15" />
        </div>
      </div>
    )
  } else {
    content = <DetailFacts detail={detail} />
  }

  return (
    <aside
      aria-labelledby="destination-details-heading"
      aria-busy={detail === null && error === null}
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-4 rounded-2xl border border-ink/10 bg-surface/95 p-5 text-ink shadow-[0_8px_30px_rgb(19_35_58/0.16)] backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-brand-text">Destination details</p>
          <h2
            id="destination-details-heading"
            ref={headingRef}
            tabIndex={-1}
            className="mt-1 text-2xl font-semibold text-ink"
          >
            {title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-10 shrink-0 rounded-xl border border-ink/20 px-4 text-sm font-medium text-ink hover:bg-ink/5"
        >
          Close<span className="sr-only"> details</span>
        </button>
      </div>

      {content}

      {place !== null && (
        <div className="flex flex-col gap-2 border-t border-ink/10 pt-4">
          <button
            type="button"
            id="street-map-button"
            onClick={onOpenStreetMap}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-strong"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" />
            </svg>
            Street map<span className="sr-only"> of {title}</span>
          </button>
          <GoogleMapsLinks place={place} name={title} />
        </div>
      )}
    </aside>
  )
}

export default DestinationDetails

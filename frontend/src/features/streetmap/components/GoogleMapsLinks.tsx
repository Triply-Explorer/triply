import { googleMapsDirectionsUrl, type MapPoint } from '../googleMapsUrls.ts'

interface GoogleMapsLinksProps {
  place: MapPoint
  /** The target's name, for the screen reader link text. */
  name: string
}

const linkClass =
  'flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-ink/15 bg-surface px-3 text-sm font-semibold whitespace-nowrap text-navy hover:border-accent hover:text-brand-text'

function ExternalIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  )
}

/**
 * "Directions" in Google Maps (official Maps URL, new tab) to the selected place, or to the
 * destination itself when no place is selected.
 */
function GoogleMapsLinks({ place, name }: GoogleMapsLinksProps) {
  const directionsUrl = googleMapsDirectionsUrl(place)
  if (directionsUrl === null) return null

  return (
    <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
      Directions
      <span className="sr-only"> to {name} in Google Maps (opens in a new tab)</span>
      <ExternalIcon />
    </a>
  )
}

export default GoogleMapsLinks

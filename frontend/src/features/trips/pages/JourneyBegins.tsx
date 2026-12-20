import { LogoEarth } from '../../../components/brand/Logo.tsx'
import { SkipIntro } from './SkipIntro.tsx'

/**
 * "Enter the Journey", the opening of My Trips (every entry of the page, see usePageIntro):
 * layered mist on a dark screen, the Travel Circle's Triply earth lights amber, its orbits
 * speed up and close, the clouds part to both sides and the page is there (MyTripsPage then
 * brings in the featured photo, Next departure and the cards: .mt-entering in myTrips.css).
 *
 * Until the trips are in (`go` false) the mist only breathes. Decorative: the scene takes no
 * click (pointer-events: none), only Skip intro does. Never shown with prefers-reduced-motion.
 */
export function JourneyBegins({
  go,
  lite,
  onSkip,
}: {
  go: boolean
  lite: boolean
  onSkip: () => void
}) {
  return (
    <div
      className={`mt-begin-layer pointer-events-none absolute inset-x-0 top-0 z-20 h-[100svh] overflow-hidden ${
        go ? 'mt-go' : ''
      } ${lite ? 'mt-lite' : ''}`}
    >
      <div aria-hidden="true" className="mt-scene absolute inset-0">
        <div className="mt-mist-veil absolute inset-0" />
        <div className="mt-mist mt-mist-a absolute" />
        <div className="mt-mist mt-mist-b absolute" />
        <div className="mt-curtain mt-curtain-l absolute" />
        <div className="mt-curtain mt-curtain-r absolute" />
        <div className="mt-emblem absolute top-[46%] left-1/2 size-52 sm:size-64">
          <svg viewBox="0 0 200 200" className="absolute inset-0 size-full overflow-visible">
            <defs>
              <linearGradient id="mt-emblem-line" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FFD2AD" />
                <stop offset="100%" stopColor="#F47721" stopOpacity="0.4" />
              </linearGradient>
            </defs>
            <g className="mt-emblem-orbits">
              <circle
                cx="100"
                cy="100"
                r="70"
                pathLength={1}
                className="mt-emblem-ring mt-emblem-ring-a"
              />
              <circle
                cx="100"
                cy="100"
                r="94"
                pathLength={1}
                className="mt-emblem-ring mt-emblem-ring-b"
              />
            </g>
            <g className="mt-emblem-sparks">
              <circle cx="170" cy="100" r="3.2" className="mt-emblem-spark" />
              <circle cx="6" cy="100" r="2.4" className="mt-emblem-spark" />
            </g>
          </svg>
          <span className="mt-emblem-earth absolute top-1/2 left-1/2">
            <LogoEarth className="size-20 sm:size-24" />
          </span>
        </div>
      </div>
      <SkipIntro onSkip={onSkip} />
    </div>
  )
}

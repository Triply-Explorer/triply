import { MidnightContainer, MidnightShell, MjEyebrow } from '../trips/pages/midnightUi.tsx'
import '../trips/pages/myTrips.css'
import { RoadTrip } from './RoadTrip.tsx'
import './games.css'

/**
 * Games: small TRIPLY games to play between trips. Nothing here reads or writes trips, saved
 * places or the passport; the only thing kept is the best score, in this browser.
 */
export function GamesPage() {
  return (
    <MidnightShell label="Games">
      <MidnightContainer className="pt-24 pb-16 sm:pt-28">
        <header className="mb-5 flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
          <div className="flex flex-col gap-2">
            <MjEyebrow>Triply Games</MjEyebrow>
            <h1
              id="dashboard-games-title"
              tabIndex={-1}
              className="text-[2rem] leading-[1.05] font-extrabold tracking-[-0.03em] text-[#F4F7FC] outline-none sm:text-[2.6rem]"
            >
              Road Trip
            </h1>
          </div>
          <p className="max-w-xl text-[0.95rem] leading-6 text-[#C9D3E3] lg:text-right">
            Sixty seconds on the open road, from dusk-lit domes to desert gold. Collect passport
            stamps, stars and travel points, and keep the car clear of what is on the road.
          </p>
        </header>
        <div className="mx-auto max-w-[60rem]">
          <RoadTrip />
        </div>
      </MidnightContainer>
    </MidnightShell>
  )
}

import { MidnightContainer, MidnightShell, MjEyebrow } from '../trips/pages/midnightUi.tsx'
import '../trips/pages/myTrips.css'
import { RoadTrip } from './RoadTrip.tsx'
import './games.css'

/**
 * Pit Stop: a break between trips, with a small TRIPLY game. Nothing here reads or writes
 * trips, saved places or the passport; the game's record (best score, rounds, countries
 * crossed) is kept in this browser and shown as badges in My World.
 */
export function GamesPage() {
  return (
    <MidnightShell label="Pit Stop" className="sky">
      <MidnightContainer className="pt-24 pb-16 sm:pt-28">
        <header className="mb-5 flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
          <div className="flex flex-col gap-2">
            <MjEyebrow>Pit Stop · Road Trip</MjEyebrow>
            <h1
              id="dashboard-games-title"
              tabIndex={-1}
              className="text-[2rem] leading-[1.05] font-extrabold tracking-[-0.03em] text-[#F4F7FC] outline-none sm:text-[2.6rem]"
            >
              Take a break on the <span className="text-[#FF9A52]">road</span>
            </h1>
          </div>
          <p className="max-w-xl text-[0.95rem] leading-6 text-[#C9D3E3] lg:text-right">
            Sixty seconds on the open road, from dusk-lit domes to desert gold. Collect passport
            stamps, stars and travel points, and keep the car clear of what is on the road. Your
            best rounds earn badges in My World.
          </p>
        </header>
        <div className="mx-auto max-w-[60rem]">
          <RoadTrip />
        </div>
      </MidnightContainer>
    </MidnightShell>
  )
}

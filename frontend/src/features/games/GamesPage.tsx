import { MidnightContainer, MidnightShell, MjEyebrow } from '../trips/pages/midnightUi.tsx'
import '../trips/pages/myTrips.css'
import { WhereAmI } from './WhereAmI.tsx'
import './games.css'

/**
 * Pit Stop: a break between trips, with "Where am I?", a guessing game played on TRIPLY's
 * own destinations, dishes and photos. Nothing here reads or writes trips, saved places or
 * the passport; the game's record is kept in this browser and shown as badges in My World.
 */
export function GamesPage() {
  return (
    <MidnightShell label="Pit Stop">
      <MidnightContainer className="pt-24 pb-16 sm:pt-28">
        <header className="mb-5 flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
          <div className="flex flex-col gap-2">
            <MjEyebrow>Pit Stop · Where am I?</MjEyebrow>
            <h1
              id="dashboard-games-title"
              tabIndex={-1}
              className="text-[2rem] leading-[1.05] font-extrabold tracking-[-0.03em] text-[#F4F7FC] outline-none sm:text-[2.6rem]"
            >
              Guess where in the <span className="text-[#FF9A52]">world</span>
            </h1>
          </div>
          <p className="max-w-xl text-[0.95rem] leading-6 text-[#C9D3E3] lg:text-right">
            A dish, a photo, a continent: five clues about places you could travel to. Pin each one
            on the map; the closer you land, the more you score. Good games earn badges in My World.
          </p>
        </header>
        <div className="mx-auto max-w-[76rem]">
          <WhereAmI />
        </div>
      </MidnightContainer>
    </MidnightShell>
  )
}

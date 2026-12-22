import { MidnightContainer, MidnightShell } from '../trips/pages/midnightUi.tsx'
import '../trips/pages/myTrips.css'
import { WhereAmI } from './WhereAmI.tsx'
import './games.css'

/**
 * Guess World: a geography game played on TRIPLY's own destinations, dishes and photos. The
 * start screen sits on the page; the rounds open full screen. Nothing here reads or writes
 * trips, saved places or the passport; the game's record is kept in this browser and shown as
 * badges in My World.
 */
export function GamesPage() {
  return (
    <MidnightShell label="Guess World">
      <MidnightContainer className="pt-24 pb-16 sm:pt-28">
        <div className="mx-auto max-w-3xl">
          <WhereAmI />
        </div>
      </MidnightContainer>
    </MidnightShell>
  )
}

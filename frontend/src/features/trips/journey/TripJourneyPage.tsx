import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowLeftIcon } from '../../../components/icons.tsx'
import { toApiError } from '../../../lib/api/client.ts'
import { useAuth } from '../../auth/authContext.ts'
import { describeTripError } from '../api.ts'
import { TripPlanner } from '../TripPlanner.tsx'
import { TriplyAi } from '../../ai/LazyTriplyAi.tsx'
import { useTrips } from '../tripsContext.ts'
import {
  MidnightContainer,
  MidnightShell,
  MjNotice,
  mjGlassButton,
  mjPrimary,
  mjSmallGlassButton,
} from '../pages/midnightUi.tsx'
import { FlightsChapter } from './FlightsChapter.tsx'
import { GuideChapter } from './GuideChapter.tsx'
import { ItineraryChapter } from './ItineraryChapter.tsx'
import { JourneyChapter } from './JourneyChapter.tsx'
import { JourneyWorld } from './JourneyWorld.tsx'
import { CHAPTERS, type ChapterId, chapterDomId, useActiveChapter } from './journey.ts'

/**
 * The chapter rail: one dot per chapter on the right edge (desktop), a slim bar at the bottom
 * (mobile). It follows the scroll and jumps to a chapter; it is navigation, not tabs.
 */
function StoryNav({ active, onJump }: { active: ChapterId; onJump: (id: ChapterId) => void }) {
  return (
    <nav
      aria-label="Chapters"
      className="mj-glass-strong fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 rounded-full px-2 py-1.5 lg:inset-x-auto lg:top-1/2 lg:right-5 lg:bottom-auto lg:-translate-y-1/2 lg:rounded-[1.75rem] lg:px-2 lg:py-3"
    >
      <ol className="flex justify-between gap-1 lg:flex-col lg:gap-1.5">
        {CHAPTERS.map((chapter) => {
          const current = chapter.id === active
          return (
            <li key={chapter.id}>
              <button
                type="button"
                aria-current={current ? 'step' : undefined}
                onClick={() => onJump(chapter.id)}
                className={`group flex h-9 items-center gap-2 rounded-full px-2.5 text-xs font-bold transition-colors lg:h-8 lg:w-full ${
                  current ? 'text-[#F4F7FC]' : 'text-[#9AAAC0] hover:text-[#F4F7FC]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`jr-rail-dot hidden h-1.5 rounded-full lg:block ${
                    current ? 'w-5 bg-[#F47721]' : 'w-1.5 bg-white/30 group-hover:bg-white/60'
                  }`}
                />
                <span className={`jr-display text-[0.95rem] ${current ? 'text-[#FF9A52]' : ''}`}>
                  {chapter.numeral}
                </span>
                <span
                  className={
                    current ? 'inline' : 'hidden sm:inline lg:hidden lg:group-hover:inline'
                  }
                >
                  {chapter.label}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/**
 * A trip as a world, read from top to bottom: the opening through the clouds onto the
 * city, the city's five doors (places and food to discover), then the journey city by
 * city, the calendar, flight searches and the personal guide. Every figure comes from the
 * Trip API and TRIPLY's destination data; what the service cannot do yet is said plainly,
 * never simulated.
 */
export function TripJourneyPage({ tripId, onBack }: { tripId: string; onBack: () => void }) {
  const { status, openDialog } = useAuth()
  const trips = useTrips()
  const trip = trips.items?.find((item) => item.id === tripId) ?? null
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState<{ attempt: number; message: string } | null>(null)
  const loadError = failure?.attempt === attempt ? failure.message : null
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const active = useActiveChapter(scroller)
  // The day-by-day planner (dialog); closing it re-reads the stops shown in Chapter III.
  const [planOpen, setPlanOpen] = useState(false)
  const [planVersion, setPlanVersion] = useState(0)
  const [aiOpen, setAiOpen] = useState(false)

  // Read the trip from the server: it checks the trip still exists and belongs to the user.
  const refresh = useEffectEvent((signal: AbortSignal) => trips.refresh(tripId, signal))
  useEffect(() => {
    if (status !== 'signed-in') return
    const controller = new AbortController()
    refresh(controller.signal).catch((caught: unknown) => {
      if (!controller.signal.aborted)
        setFailure({ attempt, message: describeTripError(toApiError(caught)) })
    })
    return () => controller.abort()
  }, [tripId, attempt, status])

  // Deleted from the edit dialog: the trip leaves the list, so go back to all trips.
  const seenRef = useRef(false)
  const leave = useEffectEvent(onBack)
  useEffect(() => {
    if (trip !== null) seenRef.current = true
    else if (seenRef.current) leave()
  }, [trip])

  function jump(id: ChapterId) {
    document
      .getElementById(chapterDomId(id))
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (trip === null) {
    return (
      <MidnightShell label="Trip">
        <MidnightContainer className="pt-28 pb-24">
          <button type="button" onClick={onBack} className={`${mjSmallGlassButton} mb-8`}>
            <ArrowLeftIcon className="size-4" strokeWidth="2.4" />
            All trips
          </button>
          {status === 'signed-out' ? (
            <MjNotice
              title="Sign in to open this trip"
              action={
                <button
                  type="button"
                  onClick={() => openDialog('sign-in', 'Sign in to open this trip.')}
                  className={mjPrimary}
                >
                  Sign in
                </button>
              }
            >
              Trips are private: only their owner and the travellers they share it with can open
              them.
            </MjNotice>
          ) : loadError !== null ? (
            <MjNotice
              tone="error"
              title="This trip could not be opened"
              action={
                <>
                  <button
                    type="button"
                    onClick={() => setAttempt((n) => n + 1)}
                    className={mjGlassButton}
                  >
                    Try again
                  </button>
                  <button type="button" onClick={onBack} className={mjPrimary}>
                    Back to My Trips
                  </button>
                </>
              }
            >
              {loadError}
            </MjNotice>
          ) : (
            <div aria-hidden="true" className="flex flex-col gap-6">
              <div className="aspect-[4/5] rounded-[1.75rem] bg-white/5 motion-safe:animate-pulse sm:aspect-[21/9]" />
              <div className="h-10 w-1/2 rounded-full bg-white/5" />
              <div className="h-4 w-1/3 rounded-full bg-white/5" />
            </div>
          )}
        </MidnightContainer>
      </MidnightShell>
    )
  }

  return (
    <JourneyWorld trip={trip} onBack={onBack} nav={<StoryNav active={active} onJump={jump} />}>
      <div
        ref={(element) => setScroller(element?.closest<HTMLElement>('[role="region"]') ?? null)}
      />
      <div className="mx-auto flex w-full max-w-[80rem] flex-col gap-32 px-5 pt-20 pb-40 sm:gap-44 sm:px-10 sm:pt-28 lg:px-14 lg:pr-28">
        <JourneyChapter trip={trip} />
        <ItineraryChapter
          trip={trip}
          onOpenPlan={() => setPlanOpen(true)}
          planVersion={planVersion}
        />
        <FlightsChapter trip={trip} />
        <GuideChapter trip={trip} />
      </div>
      {planOpen && (
        <TripPlanner
          tripId={trip.id}
          onClose={() => {
            setPlanOpen(false)
            setPlanVersion((n) => n + 1)
          }}
          onOpenAi={() => {
            setPlanOpen(false)
            setAiOpen(true)
          }}
        />
      )}
      {aiOpen && (
        <TriplyAi
          start={{ kind: 'trip', tripId: trip.id }}
          onClose={() => {
            setAiOpen(false)
            setPlanVersion((n) => n + 1)
          }}
        />
      )}
    </JourneyWorld>
  )
}

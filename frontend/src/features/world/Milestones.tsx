import type { ComponentType, SVGProps } from 'react'
import {
  CheckIcon,
  GlobeIcon,
  MapIcon,
  PinIcon,
  RouteIcon,
  SparklesIcon,
  StampIcon,
  StarIcon,
} from '../../components/icons.tsx'
import { Reveal } from '../trips/pages/midnightUi.tsx'

/** The counts a milestone can be measured on: stamps of the passport, completed trips. */
export interface AtlasCounts {
  countries: number
  cities: number
  continents: number
  journeys: number
}

/** The Road Trip record of this browser (features/games/roadTripRecord.ts). */
export interface GameCounts {
  rounds: number
  best: number
  mostCountries: number
}

type Counts = AtlasCounts & GameCounts

interface Milestone {
  id: string
  title: string
  measure: keyof Counts
  goal: number
  /** Earned in Pit Stop (the game), not by travelling. */
  game?: true
  unit: [string, string]
  Icon: ComponentType<SVGProps<SVGSVGElement>>
}

const MILESTONES: Milestone[] = [
  {
    id: 'first-country',
    title: 'First country',
    measure: 'countries',
    goal: 1,
    unit: ['country', 'countries'],
    Icon: StampIcon,
  },
  {
    id: 'first-journey',
    title: 'First journey completed',
    measure: 'journeys',
    goal: 1,
    unit: ['journey', 'journeys'],
    Icon: RouteIcon,
  },
  {
    id: 'five-countries',
    title: '5 countries explored',
    measure: 'countries',
    goal: 5,
    unit: ['country', 'countries'],
    Icon: PinIcon,
  },
  {
    id: 'three-continents',
    title: '3 continents',
    measure: 'continents',
    goal: 3,
    unit: ['continent', 'continents'],
    Icon: GlobeIcon,
  },
  {
    id: 'ten-cities',
    title: '10 cities discovered',
    measure: 'cities',
    goal: 10,
    unit: ['city', 'cities'],
    Icon: MapIcon,
  },
  {
    id: 'ten-countries',
    title: '10 countries explored',
    measure: 'countries',
    goal: 10,
    unit: ['country', 'countries'],
    Icon: PinIcon,
  },
  {
    id: 'first-road-trip',
    title: 'First Pit Stop drive',
    measure: 'rounds',
    goal: 1,
    unit: ['round', 'rounds'],
    Icon: SparklesIcon,
    game: true,
  },
  {
    id: 'four-countries-drive',
    title: 'Four countries in one drive',
    measure: 'mostCountries',
    goal: 4,
    unit: ['country', 'countries'],
    Icon: RouteIcon,
    game: true,
  },
  {
    id: 'road-trip-1000',
    title: '1,000 points on the road',
    measure: 'best',
    goal: 1000,
    unit: ['point', 'points'],
    Icon: StarIcon,
    game: true,
  },
  {
    id: 'road-trip-2500',
    title: 'Road Trip legend: 2,500 points',
    measure: 'best',
    goal: 2500,
    unit: ['point', 'points'],
    Icon: StarIcon,
    game: true,
  },
]

/**
 * Badges: reached ones carry an amber seal, the others show how far along they are ("2 of 5
 * countries") and never look reached. Travel badges are counted from the passport's stamps
 * and the completed trips; Pit Stop badges from the game's record in this browser.
 */
export function PassportMilestones({ counts, game }: { counts: AtlasCounts; game: GameCounts }) {
  const all: Counts = { ...counts, ...game }
  const reached = MILESTONES.filter((item) => all[item.measure] >= item.goal).length
  return (
    <section aria-labelledby="world-milestones-title" className="flex flex-col gap-6">
      <Reveal className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
            Badges · travel and Pit Stop
          </p>
          <h2
            id="world-milestones-title"
            className="mt-display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-none font-medium text-[#F4F7FC]"
          >
            Marks along <span className="mt-italic text-[#FFB27A]">the way</span>
          </h2>
        </div>
        <p className="text-sm font-semibold text-[#9AAAC0]">
          <span className="text-[#FFD2AD] tabular-nums">{reached}</span> of {MILESTONES.length}{' '}
          reached
        </p>
      </Reveal>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {MILESTONES.map((item, index) => {
          const value = all[item.measure]
          const done = value >= item.goal
          const progress = Math.min(1, value / item.goal)
          return (
            <Reveal
              as="li"
              key={item.id}
              index={index}
              className={`mw-milestone flex flex-col gap-3 rounded-[1.4rem] p-4 ${done ? 'mw-milestone-done' : ''}`}
            >
              <span
                aria-hidden="true"
                className="mw-seal relative flex size-11 items-center justify-center rounded-full"
              >
                {done ? (
                  <CheckIcon className="size-5" strokeWidth="2.6" />
                ) : (
                  <item.Icon className="size-[1.15rem]" strokeWidth="2" />
                )}
              </span>
              <span className="mt-display text-[1.08rem] leading-snug text-[#F4F7FC]">
                {item.title}
              </span>
              {item.game === true && (
                <span className="-mt-1.5 text-[0.62rem] font-extrabold tracking-[0.18em] text-[#9AAAC0] uppercase">
                  Pit Stop
                </span>
              )}
              {done ? (
                <span className="mt-auto text-[0.66rem] font-extrabold tracking-[0.2em] text-[#FFB27A] uppercase">
                  Reached
                </span>
              ) : (
                <span className="mt-auto flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#9AAAC0] tabular-nums">
                    {value.toLocaleString('en-US')} of {item.goal.toLocaleString('en-US')}{' '}
                    {item.goal === 1 ? item.unit[0] : item.unit[1]}
                    <span className="sr-only"> · not reached yet</span>
                  </span>
                  <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-white/8">
                    <span
                      className="mw-milestone-fill block h-full origin-left rounded-full"
                      style={{ transform: `scaleX(${progress})` }}
                    />
                  </span>
                </span>
              )}
            </Reveal>
          )
        })}
      </ol>
    </section>
  )
}

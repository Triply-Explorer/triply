import type { ComponentType, SVGProps } from 'react'
import {
  CheckIcon,
  GlobeIcon,
  MapIcon,
  PinIcon,
  RouteIcon,
  StampIcon,
} from '../../components/icons.tsx'
import { Reveal } from '../trips/pages/midnightUi.tsx'

/** The counts a milestone can be measured on: stamps of the passport, completed trips. */
export interface AtlasCounts {
  countries: number
  cities: number
  continents: number
  journeys: number
}

interface Milestone {
  id: string
  title: string
  measure: keyof AtlasCounts
  goal: number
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
]

/**
 * Passport milestones: reached ones carry an amber seal, the others show how far along they
 * are ("2 of 5 countries") and never look reached. Counted only from the passport's stamps
 * and the completed trips: there is nothing stored for them.
 */
export function PassportMilestones({ counts }: { counts: AtlasCounts }) {
  const reached = MILESTONES.filter((item) => counts[item.measure] >= item.goal).length
  return (
    <section aria-labelledby="world-milestones-title" className="flex flex-col gap-6">
      <Reveal className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
            Passport milestones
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
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {MILESTONES.map((item, index) => {
          const value = counts[item.measure]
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
              {done ? (
                <span className="mt-auto text-[0.66rem] font-extrabold tracking-[0.2em] text-[#FFB27A] uppercase">
                  Reached
                </span>
              ) : (
                <span className="mt-auto flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#9AAAC0] tabular-nums">
                    {value} of {item.goal} {item.goal === 1 ? item.unit[0] : item.unit[1]}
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

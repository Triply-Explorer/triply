import { useState } from 'react'
import { ArrowRightIcon, DiceIcon, SearchIcon } from '../../components/icons.tsx'

interface HomeHeroProps {
  /** Starts Explore with this search (empty = browse the featured destinations). */
  onSearch: (query: string) => void
  /** "Plan a trip": opens Explore with the search ready, the first step of planning. */
  onPlanTrip: () => void
  /** "Spin the globe": the Earth spins and lands on a random destination. */
  onSpin: () => void
  spinning: boolean
}

const MAX_QUERY_LENGTH = 100

/** HOME: the "Where to next?" hero next to the Earth (reference 1). */
export function HomeHero({ onSearch, onPlanTrip, onSpin, spinning }: HomeHeroProps) {
  const [text, setText] = useState('')

  return (
    <section
      aria-labelledby="home-title"
      className="pointer-events-none absolute inset-x-0 top-[5.5rem] z-20 flex flex-col items-center px-5 text-center md:inset-y-0 md:top-0 md:left-[4.4vw] md:w-[48vw] md:items-start md:justify-center md:px-0 md:pb-[6vh] md:text-left"
    >
      <h1
        id="home-title"
        className="enter-fade-up text-[clamp(2.9rem,12.5vw,4.6rem)] leading-[0.98] font-extrabold tracking-[-0.035em] text-navy md:text-[clamp(3.4rem,min(9.4vw,16.5vh),10rem)]"
      >
        Where to
        <br />
        next<span className="text-brand">?</span>
      </h1>

      <form
        role="search"
        aria-label="Search destinations"
        data-earth-obstacle=""
        onSubmit={(event) => {
          event.preventDefault()
          onSearch(text.trim().replace(/\s+/g, ' '))
        }}
        className="enter-fade-up pointer-events-auto mt-6 flex h-14 w-full max-w-[26rem] items-center gap-3 rounded-2xl bg-surface pr-2 pl-5 shadow-pill [animation-delay:80ms] md:mt-[6.2vh] md:h-[clamp(3.25rem,9.2vh,4.6rem)] md:w-[min(37vw,38rem)] md:max-w-none md:rounded-[1.1rem]"
      >
        <SearchIcon className="size-5 shrink-0 text-slate md:size-6" />
        <label htmlFor="home-search" className="sr-only">
          Search destinations
        </label>
        <input
          id="home-search"
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_QUERY_LENGTH}
          autoComplete="off"
          placeholder="Search destinations"
          className="h-full min-w-0 flex-1 bg-transparent text-base font-medium text-navy placeholder:text-slate focus:outline-none md:text-[clamp(1rem,2.3vh,1.3rem)] [&::-webkit-search-cancel-button]:appearance-none"
        />
        <button
          type="submit"
          className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-[0_6px_14px_-4px_rgb(244_97_0/0.6)] transition-colors hover:bg-brand-hover md:size-[clamp(2.75rem,7.4vh,3.6rem)]"
        >
          <SearchIcon className="size-5 md:size-6" strokeWidth="2.6" />
          <span className="sr-only">Search</span>
        </button>
      </form>

      <button
        type="button"
        onClick={onPlanTrip}
        className="enter-fade-up group pointer-events-auto mt-4 flex h-13 items-center gap-3 rounded-full bg-brand-hover px-7 text-xl font-bold text-white shadow-cta transition-[background-color,transform] [animation-delay:160ms] hover:-translate-y-0.5 hover:bg-brand-strong md:mt-[4.6vh] md:h-[clamp(3.1rem,8.5vh,4.4rem)] md:px-[clamp(1.6rem,2.8vw,2.6rem)] md:text-[clamp(1.1rem,3.3vh,1.7rem)]"
      >
        Plan a trip
        <ArrowRightIcon
          className="size-6 transition-transform group-hover:translate-x-1"
          strokeWidth="2.6"
        />
      </button>

      <button
        type="button"
        onClick={onSpin}
        disabled={spinning}
        aria-busy={spinning}
        className="enter-fade-up group pointer-events-auto mt-3 flex h-11 items-center gap-2.5 rounded-full bg-white/90 px-5 text-base font-bold text-navy shadow-pill ring-1 ring-white transition-[background-color,transform] [animation-delay:240ms] hover:-translate-y-0.5 hover:bg-surface disabled:cursor-wait disabled:opacity-80 md:mt-[2.2vh] md:h-[clamp(2.75rem,6.2vh,3.4rem)] md:text-[clamp(0.95rem,2.2vh,1.15rem)]"
      >
        <DiceIcon
          className={`size-5 text-brand ${spinning ? 'motion-safe:animate-spin' : 'transition-transform group-hover:rotate-12'}`}
          strokeWidth="2.2"
        />
        {spinning ? 'Spinning…' : 'Spin the globe'}
      </button>
    </section>
  )
}

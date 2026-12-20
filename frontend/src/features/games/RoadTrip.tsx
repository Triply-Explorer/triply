import { useEffect, useRef, useState } from 'react'
import { mjGlassButton, mjPrimary } from '../trips/pages/midnightUi.tsx'
import { useReducedMotion } from '../trips/pages/midnightMotion.ts'
import {
  COMBO_STEP,
  ENVIRONMENTS,
  FUEL_SECONDS,
  type Hud,
  MAX_MULTIPLIER,
  MAX_TIME,
  NEAR_MISS_POINTS,
  ROUND_SECONDS,
  type RoadTripGame,
  type RoundResult,
  createRoadTrip,
} from './roadTripEngine.ts'

const BEST_KEY = 'triply.roadTrip.best'

function readBest(): number {
  try {
    const value = Number(window.localStorage.getItem(BEST_KEY))
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  } catch {
    return 0
  }
}

function saveBest(score: number) {
  try {
    window.localStorage.setItem(BEST_KEY, String(score))
  } catch {
    // Private mode or storage full: the best score lasts for this visit only.
  }
}

type Phase = 'ready' | 'playing' | 'paused' | 'over'

const LEFT_KEYS = new Set(['ArrowLeft', 'a', 'A'])
const RIGHT_KEYS = new Set(['ArrowRight', 'd', 'D'])

const FIRST_HUD: Hud = {
  score: 0,
  time: ROUND_SECONDS,
  lives: 3,
  country: ENVIRONMENTS[0].country,
  place: ENVIRONMENTS[0].place,
  shield: false,
  multiplier: 1,
  combo: 0,
  countdown: 0,
}

/**
 * TRIPLY Road Trip: drive through four countries, collect passport stamps, stars and travel
 * points, pick up fuel and shields, dodge what is on the road. Keyboard (← → or A D, Space to
 * start, P or Esc to pause) and touch (hold either half of the road, or the two buttons). The
 * best score stays in this browser only; nothing here touches the real passport.
 */
export function RoadTrip() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<RoadTripGame | null>(null)
  const held = useRef({ left: false, right: false })
  const calm = useReducedMotion()
  const [phase, setPhase] = useState<Phase>('ready')
  const [hud, setHud] = useState<Hud>(FIRST_HUD)
  const [best, setBest] = useState(readBest)
  const [result, setResult] = useState<(RoundResult & { record: boolean }) | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    let game: RoadTripGame
    try {
      game = createRoadTrip(
        canvas,
        {
          onHud: setHud,
          onOver: (round) => {
            const previous = readBest()
            const record = round.score > previous
            if (record) saveBest(round.score)
            setBest(Math.max(previous, round.score))
            setResult({ ...round, record })
            setPhase('over')
          },
        },
        { calm },
      )
    } catch {
      queueMicrotask(() => setFailed(true))
      return
    }
    gameRef.current = game
    // The development build lets the end-to-end tests drive the round.
    const debugWindow = window as Window & { __roadTrip?: RoadTripGame }
    if (import.meta.env.DEV) debugWindow.__roadTrip = game
    // Leaving the tab pauses the round.
    const onHidden = () => {
      if (document.hidden) {
        game.pause()
        setPhase((now) => (now === 'playing' ? 'paused' : now))
      }
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      game.destroy()
      gameRef.current = null
      if (import.meta.env.DEV && debugWindow.__roadTrip === game) delete debugWindow.__roadTrip
    }
  }, [calm])

  function steer() {
    const { left, right } = held.current
    gameRef.current?.steer(left === right ? 0 : left ? -1 : 1)
  }

  function start() {
    held.current = { left: false, right: false }
    steer()
    setResult(null)
    gameRef.current?.start()
    setPhase('playing')
    canvasRef.current?.focus({ preventScroll: true })
  }

  function togglePause() {
    const game = gameRef.current
    if (game === null) return
    if (phase === 'playing') {
      game.pause()
      setPhase('paused')
    } else if (phase === 'paused') {
      game.resume()
      setPhase('playing')
    }
  }

  // Keys work while the page is open (and not while typing anywhere).
  useEffect(() => {
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    const down = (event: KeyboardEvent) => {
      if (typing(event.target)) return
      if (LEFT_KEYS.has(event.key) || RIGHT_KEYS.has(event.key)) {
        if (phase !== 'playing') return
        event.preventDefault()
        if (LEFT_KEYS.has(event.key)) held.current.left = true
        else held.current.right = true
        steer()
      } else if (event.key === ' ' || event.key === 'Enter') {
        if (phase === 'playing') {
          event.preventDefault()
          return
        }
        if (event.target instanceof HTMLButtonElement) return
        event.preventDefault()
        if (phase === 'paused') togglePause()
        else start()
      } else if (event.key === 'p' || event.key === 'P' || event.key === 'Escape') {
        if (phase === 'playing' || phase === 'paused') {
          event.preventDefault()
          togglePause()
        }
      }
    }
    const up = (event: KeyboardEvent) => {
      if (LEFT_KEYS.has(event.key)) held.current.left = false
      else if (RIGHT_KEYS.has(event.key)) held.current.right = false
      else return
      steer()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  })

  /** Touch or mouse on the road: the half it is on steers that way. */
  function pointer(event: React.PointerEvent<HTMLElement>, pressed: boolean) {
    if (phase !== 'playing') return
    const box = event.currentTarget.getBoundingClientRect()
    const left = event.clientX < box.left + box.width / 2
    held.current = { left: pressed && left, right: pressed && !left }
    steer()
  }

  function hold(side: 'left' | 'right', pressed: boolean) {
    held.current[side] = pressed
    steer()
  }

  if (failed) {
    return (
      <p className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-[#C9D3E3]">
        This browser cannot draw the game (no canvas support).
      </p>
    )
  }

  const hearts = Array.from({ length: 3 }, (_, index) => index < hud.lives)
  const fuel = Math.min(1, hud.time / MAX_TIME)
  const low = hud.time <= 10
  const pips = hud.multiplier >= MAX_MULTIPLIER ? COMBO_STEP : hud.combo % COMBO_STEP

  return (
    <div className={`rt-game flex flex-col gap-4 ${calm ? 'rt-calm' : ''}`}>
      <div
        className="relative overflow-hidden rounded-[1.75rem] border border-white/10 bg-[#070b16] shadow-[0_30px_80px_-30px_rgb(0_0_0/0.9),inset_0_1px_0_rgb(255_255_255/0.06)]"
        onPointerDown={(event) => pointer(event, true)}
        onPointerMove={(event) => {
          if (event.buttons !== 0 || event.pointerType === 'touch') pointer(event, true)
        }}
        onPointerUp={(event) => pointer(event, false)}
        onPointerCancel={(event) => pointer(event, false)}
        onPointerLeave={(event) => pointer(event, false)}
        style={{ touchAction: 'none' }}
      >
        <canvas
          ref={canvasRef}
          tabIndex={-1}
          aria-label="Road Trip: the road ahead, your car and what is on the road"
          className="block aspect-[4/5] w-full outline-none sm:aspect-[16/10]"
        />

        {/* The dashboard: score and combo, the country, lives, shield and fuel. */}
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5 transition-opacity duration-300 sm:gap-3 sm:p-4 ${phase === 'ready' ? 'opacity-0' : 'opacity-100'}`}
          aria-hidden={phase === 'ready'}
        >
          <div className="flex flex-col items-start gap-1.5">
            <div className="rt-glass flex items-center gap-3 rounded-2xl px-3 py-2 sm:px-3.5">
              <div>
                <p className="text-[0.6rem] font-extrabold tracking-[0.22em] text-[#FFB27A] uppercase">
                  Score
                </p>
                <p
                  data-rt="score"
                  className="text-xl leading-none font-extrabold text-white tabular-nums"
                >
                  <span key={hud.score} className={hud.score > 0 ? 'rt-pop inline-block' : ''}>
                    {hud.score}
                  </span>
                </p>
              </div>
              <div className="h-8 w-px bg-white/10" />
              <div>
                <p className="text-[0.6rem] font-extrabold tracking-[0.22em] text-[#9AAAC0] uppercase">
                  Best
                </p>
                <p className="text-xl leading-none font-extrabold text-white/80 tabular-nums">
                  {best}
                </p>
              </div>
            </div>
            <div
              data-rt="combo"
              aria-label={`Score multiplier ×${hud.multiplier}`}
              className={`rt-glass flex items-center gap-2 rounded-full px-3 py-1.5 transition-opacity duration-200 ${hud.combo > 0 || hud.multiplier > 1 ? 'opacity-100' : 'opacity-0'}`}
            >
              <span
                key={hud.multiplier}
                className={`text-sm leading-none font-extrabold tabular-nums ${hud.multiplier > 1 ? 'rt-pop inline-block text-[#FFD27A]' : 'text-white/70'}`}
              >
                ×{hud.multiplier}
              </span>
              <span className="flex gap-1" aria-hidden="true">
                {Array.from({ length: COMBO_STEP }, (_, index) => (
                  <span
                    key={index}
                    className={`size-1.5 rounded-full ${index < pips ? 'bg-[#FFB27A]' : 'bg-white/20'}`}
                  />
                ))}
              </span>
            </div>
          </div>

          <p
            key={hud.country}
            data-rt="country"
            className="rt-glass rt-rise hidden rounded-full px-3.5 py-2 text-center text-[0.7rem] font-bold tracking-[0.16em] text-white/85 uppercase md:block"
          >
            {hud.country}
            <span className="ml-2 font-medium tracking-[0.08em] text-white/55 normal-case">
              {hud.place}
            </span>
          </p>

          <div className="rt-glass flex flex-col gap-1.5 rounded-2xl px-3 py-2 sm:px-3.5">
            <div className="flex items-center justify-end gap-2.5">
              <span
                data-rt="shield"
                aria-label={hud.shield ? 'Shield on' : 'No shield'}
                className={`grid size-5 place-items-center rounded-full transition-colors ${hud.shield ? 'rt-glow bg-[#3d8fd6] text-white' : 'bg-white/[0.06] text-white/25'}`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-3.5"
                  fill="currentColor"
                >
                  <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3z" />
                </svg>
              </span>
              <p aria-label={`${hud.lives} of 3 lives`} className="flex gap-1">
                {hearts.map((full, index) => (
                  <svg
                    key={index}
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className={`size-4 ${full ? 'text-[#ff6b6b]' : 'text-white/20'}`}
                    fill="currentColor"
                  >
                    <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3.2 4.5 7 4.5c2.1 0 3.7 1.2 5 3 1.3-1.8 2.9-3 5-3 3.8 0 6.1 3.9 4.6 7.3C19.5 16.4 12 21 12 21z" />
                  </svg>
                ))}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={`size-3.5 shrink-0 ${low ? 'text-[#ff8a7a]' : 'text-[#7fe0a8]'}`}
                fill="currentColor"
              >
                <path d="M5 3h8a1 1 0 0 1 1 1v7h1a2 2 0 0 1 2 2v4a1 1 0 0 0 2 0V9l-2-2 1.4-1.4L21 8.2V17a3 3 0 0 1-6 0v-4h-1v8H4V4a1 1 0 0 1 1-1zm1 2v5h6V5H6z" />
              </svg>
              <span
                role="meter"
                aria-label="Fuel"
                aria-valuemin={0}
                aria-valuemax={MAX_TIME}
                aria-valuenow={hud.time}
                className="relative h-1.5 w-14 overflow-hidden rounded-full bg-white/10 sm:w-20"
              >
                <span
                  className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 ${low ? 'rt-blink bg-[#ff8a7a]' : 'bg-gradient-to-r from-[#f47721] to-[#7fe0a8]'}`}
                  style={{ width: `${fuel * 100}%` }}
                />
              </span>
              <p
                data-rt="time"
                className={`text-lg leading-none font-extrabold tabular-nums ${low ? 'text-[#ff8a7a]' : 'text-white'}`}
              >
                {hud.time}
                <span className="ml-0.5 text-xs text-white/60">s</span>
              </p>
            </div>
          </div>
        </div>

        <p className="sr-only" aria-live="assertive">
          {phase === 'playing' && hud.countdown > 0 ? `Starting in ${hud.countdown}` : ''}
        </p>
        <p className="sr-only" aria-live="polite">
          {phase === 'playing' ? `Now driving in ${hud.country}` : ''}
        </p>

        {phase === 'playing' && (
          <button
            type="button"
            onClick={togglePause}
            onPointerDown={(event) => event.stopPropagation()}
            aria-label="Pause (P)"
            className="rt-glass absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-white sm:top-4 sm:bottom-auto sm:left-1/2 sm:-translate-x-1/2 md:top-[4.4rem]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="currentColor">
              <path d="M7 4h3v16H7zM14 4h3v16h-3z" />
            </svg>
            Pause
          </button>
        )}

        {phase === 'ready' && (
          <div
            className="absolute inset-x-0 top-0 flex justify-center bg-gradient-to-b from-[rgb(6_10_20/0.6)] via-[rgb(6_10_20/0.3)] to-transparent p-3 pb-10 sm:p-5 sm:pb-16"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div
              role="dialog"
              aria-modal="false"
              aria-labelledby="rt-panel-title"
              className="rt-glass rt-rise flex w-full max-w-md flex-col items-center gap-3 rounded-[1.5rem] px-4 py-4 text-center sm:gap-3.5 sm:px-6 sm:py-5"
            >
              <p className="text-[0.62rem] font-extrabold tracking-[0.28em] text-[#FFB27A] uppercase">
                {ROUND_SECONDS} seconds · 4 countries
              </p>
              <h2
                id="rt-panel-title"
                className="mt-display text-[1.8rem] leading-none font-medium text-white sm:text-[2.2rem]"
              >
                Triply Road Trip
              </h2>
              <ul className="grid w-full grid-cols-3 gap-1.5 text-[0.68rem] text-[#C9D3E3] sm:gap-2">
                <li className="rounded-xl bg-white/[0.06] px-1.5 py-2">
                  <span className="block text-sm font-extrabold text-[#FFD27A]">+100</span>
                  Passport stamp
                </li>
                <li className="rounded-xl bg-white/[0.06] px-1.5 py-2">
                  <span className="block text-sm font-extrabold text-[#FFF1A6]">+25</span>
                  Star
                </li>
                <li className="rounded-xl bg-white/[0.06] px-1.5 py-2">
                  <span className="block text-sm font-extrabold text-[#FFB27A]">+10</span>
                  Travel point
                </li>
              </ul>
              <ul className="flex flex-wrap justify-center gap-1.5 text-[0.66rem] font-bold text-white/80">
                <li className="rounded-full bg-[#2fa86a]/25 px-2.5 py-1">Fuel +{FUEL_SECONDS}s</li>
                <li className="rounded-full bg-[#3d8fd6]/30 px-2.5 py-1">Shield blocks a bump</li>
                <li className="rounded-full bg-[#f47721]/25 px-2.5 py-1">
                  Combo up to ×{MAX_MULTIPLIER}
                </li>
                <li className="rounded-full bg-white/10 px-2.5 py-1">
                  Near miss +{NEAR_MISS_POINTS}
                </li>
              </ul>
              <p className="text-[0.8rem] leading-5 text-[#C9D3E3]">
                Steer with <Kbd>←</Kbd> <Kbd>→</Kbd> or hold a side of the road. Three bumps end the
                trip.
              </p>
              <button type="button" onClick={start} className={`${mjPrimary} rt-cta w-full`}>
                Start the engine
              </button>
            </div>
          </div>
        )}

        {phase === 'paused' && (
          <div
            className="absolute inset-0 grid place-items-center bg-[rgb(6_10_20/0.6)] p-5"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div
              role="dialog"
              aria-modal="false"
              aria-labelledby="rt-panel-title"
              className="rt-glass rt-rise flex w-full max-w-sm flex-col items-center gap-4 rounded-[1.5rem] px-6 py-6 text-center"
            >
              <span className="grid size-12 place-items-center rounded-full bg-white/[0.08] text-white">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor">
                  <path d="M7 4h3v16H7zM14 4h3v16h-3z" />
                </svg>
              </span>
              <h2
                id="rt-panel-title"
                className="mt-display text-[2rem] leading-none font-medium text-white"
              >
                Paused
              </h2>
              <p className="text-sm text-[#C9D3E3]">
                {hud.score} points · {hud.time}s of fuel · {hud.country}
              </p>
              <div className="flex w-full flex-col gap-2 sm:flex-row">
                <button type="button" onClick={togglePause} className={`${mjPrimary} flex-1`}>
                  Resume
                </button>
                <button type="button" onClick={start} className={`${mjGlassButton} flex-1`}>
                  Restart
                </button>
              </div>
              <p className="text-xs text-white/50">
                <Kbd>P</Kbd> or <Kbd>Esc</Kbd> to resume
              </p>
            </div>
          </div>
        )}

        {phase === 'over' && result !== null && (
          <div
            className="rt-fade absolute inset-0 overflow-y-auto bg-[rgb(6_10_20/0.72)]"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="flex min-h-full items-center justify-center p-3 sm:p-5">
              <Passport result={result} best={best} onAgain={start} />
            </div>
          </div>
        )}
      </div>

      {/* Touch buttons: large, under the road, on small screens. */}
      <div className="grid grid-cols-2 gap-3 sm:hidden">
        {(['left', 'right'] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-label={side === 'left' ? 'Steer left' : 'Steer right'}
            disabled={phase !== 'playing'}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              hold(side, true)
            }}
            onPointerUp={() => hold(side, false)}
            onPointerCancel={() => hold(side, false)}
            onContextMenu={(event) => event.preventDefault()}
            style={{ touchAction: 'none' }}
            className={`${mjGlassButton} h-16 text-2xl select-none`}
          >
            {side === 'left' ? '←' : '→'}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The round's travel passport: a game-only summary, never the user's real passport. */
function Passport({
  result,
  best,
  onAgain,
}: {
  result: RoundResult & { record: boolean }
  best: number
  onAgain: () => void
}) {
  const stats: [string, string | number][] = [
    ['Stamps', result.stamps],
    ['Stars', result.stars],
    ['Travel points', result.points],
    ['Near misses', result.nearMisses],
    ['Best combo', `×${result.bestMultiplier}`],
    ['Fuel cans', result.fuel],
  ]
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="rt-panel-title"
      className="rt-glass rt-rise flex w-full max-w-lg flex-col items-center gap-3 rounded-[1.5rem] px-4 py-4 text-center sm:gap-4 sm:px-6 sm:py-6"
    >
      <p className="text-[0.62rem] font-extrabold tracking-[0.28em] text-[#FFB27A] uppercase">
        {result.crashes >= 3 ? 'Trip over: three bumps' : 'Out of fuel: trip complete'}
      </p>
      <div className="flex items-end gap-3">
        <h2
          id="rt-panel-title"
          className="mt-display text-[2.4rem] leading-none font-medium text-white tabular-nums sm:text-[2.8rem]"
        >
          {result.score}
        </h2>
        <p
          role="status"
          className={`pb-1 text-sm font-bold ${result.record ? 'rt-pop text-[#FFD27A]' : 'text-white/60'}`}
        >
          {result.record ? 'New best score!' : `Best: ${best}`}
        </p>
      </div>

      <section
        aria-label="Travel passport"
        className="w-full rounded-2xl border border-[#FFB27A]/20 bg-[linear-gradient(160deg,rgb(20_33_61/0.9),rgb(12_20_38/0.9))] px-3 py-3 sm:px-4"
      >
        <p className="mb-2.5 text-left text-[0.6rem] font-extrabold tracking-[0.26em] text-[#FFB27A]/80 uppercase">
          Travel passport · {result.countries.length} of {ENVIRONMENTS.length} countries
        </p>
        <ul className="grid grid-cols-4 gap-1.5 sm:gap-2">
          {ENVIRONMENTS.map((place, index) => {
            const visited = result.countries.includes(place.country)
            return (
              <li
                key={place.id}
                data-rt-stamp={visited ? 'visited' : 'missed'}
                className="flex flex-col items-center gap-1"
              >
                <span
                  className={`rt-stamp grid aspect-square w-full max-w-[4.2rem] place-items-center rounded-full border-2 border-dashed px-1 leading-tight font-extrabold tracking-[0.06em] uppercase ${place.country.length > 8 ? 'text-[0.45rem]' : 'text-[0.55rem]'} ${visited ? '' : 'border-white/15 text-white/25'}`}
                  style={
                    visited
                      ? {
                          borderColor: place.stamp,
                          color: place.stamp,
                          background: `${place.stamp}1f`,
                          animationDelay: `${0.25 + index * 0.15}s`,
                          rotate: `${(index % 2 ? 1 : -1) * (6 + index * 2)}deg`,
                        }
                      : undefined
                  }
                >
                  {visited ? place.country : '?'}
                </span>
                <span className="text-[0.6rem] text-white/55">
                  {visited ? place.place : 'Not reached'}
                </span>
              </li>
            )
          })}
        </ul>
      </section>

      <ul className="grid w-full grid-cols-3 gap-1.5 text-[0.68rem] text-[#C9D3E3] sm:gap-2">
        {stats.map(([label, value]) => (
          <li key={label} className="rounded-xl bg-white/[0.05] px-2 py-2">
            <span className="block text-base font-extrabold text-white tabular-nums">{value}</span>
            {label}
          </li>
        ))}
      </ul>
      <button type="button" onClick={onAgain} className={`${mjPrimary} w-full`}>
        Drive again
      </button>
    </div>
  )
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded-md border border-white/15 bg-white/[0.07] px-1.5 py-0.5 font-sans text-xs font-bold text-white">
      {children}
    </kbd>
  )
}

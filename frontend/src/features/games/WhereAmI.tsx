import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { openDestination } from '../../app/experience.ts'
import { apiGet } from '../../lib/api/client.ts'
import { fetchRandomDestination } from '../destinations/api.ts'
import {
  type DestinationPhoto,
  type LocalFood,
  fetchDestinationPhotos,
  fetchFoods,
} from '../destinations/media.ts'
import type { Destination } from '../destinations/types.ts'
import { isDestination } from '../destinations/validation.ts'
import { GuessMap, type LonLat } from './GuessMap.tsx'
import { type GuessRecord, readGuessRecord, saveGuessGame } from './guessRecord.ts'
import {
  HINT_COSTS,
  ROUNDS,
  ROUND_MAX,
  distanceKm,
  formatKm,
  hideNames,
  pickRandom,
  roundPoints,
} from './whereAmI.ts'

/** What a round shows: the city to find and the clues about it, loaded when it begins. */
interface Round {
  city: Destination
  dish: LocalFood | null
  photo: DestinationPhoto | null
}

interface Result {
  km: number
  points: number
  hints: number
}

type Phase = 'intro' | 'loading' | 'playing' | 'revealed' | 'finished' | 'error'

/** The destinations to play with: the featured ones, topped up with random large cities. */
async function loadCities(signal: AbortSignal): Promise<Destination[]> {
  const { data } = await apiGet('/destinations', {
    signal,
    params: { featured: 'true', limit: 100 },
  })
  const featured = Array.isArray(data) ? data.filter(isDestination) : []
  const picked = pickRandom(featured, ROUNDS)
  for (let tries = 0; picked.length < ROUNDS && tries < ROUNDS * 3; tries += 1) {
    const city = await fetchRandomDestination(signal)
    if (!picked.some((known) => known.id === city.id)) picked.push(city)
  }
  return picked
}

/** The best dish for a clue: the city's own speciality first, then its region's, its country's. */
function pickDish(foods: LocalFood[]): LocalFood | null {
  for (const scope of ['city', 'region', 'country'] as const) {
    const found = foods.find((food) => food.scope === scope)
    if (found !== undefined) return found
  }
  return null
}

/** The clues of a round (each may be missing; the game falls back to the description). */
async function loadRound(city: Destination, signal: AbortSignal): Promise<Round> {
  const [foods, photos] = await Promise.all([
    fetchFoods(city.id, signal).catch(() => [] as LocalFood[]),
    fetchDestinationPhotos(city.id, city.name).catch(() => [] as DestinationPhoto[]),
  ])
  return { city, dish: pickDish(foods), photo: photos[0] ?? null }
}

/**
 * Guess World: five rounds; each shows a clue about a TRIPLY destination, the player drops a
 * pin on the world map, and the distance to the real city decides the points. The rounds are
 * played full screen, over the page and the navigation bar.
 */
export function WhereAmI() {
  const [phase, setPhase] = useState<Phase>('intro')
  const [cities, setCities] = useState<Destination[]>([])
  const [rounds, setRounds] = useState<(Round | null)[]>([])
  const [index, setIndex] = useState(0)
  const [hints, setHints] = useState(0)
  const [guess, setGuess] = useState<LonLat | null>(null)
  const [results, setResults] = useState<Result[]>([])
  const [record, setRecord] = useState<GuessRecord>(readGuessRecord)
  const [newBest, setNewBest] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => () => abort.current?.abort(), [])

  const start = useCallback(async () => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setPhase('loading')
    setResults([])
    setIndex(0)
    setHints(0)
    setGuess(null)
    setNewBest(false)
    try {
      const picked = await loadCities(controller.signal)
      if (picked.length === 0) throw new Error('No destinations')
      setCities(picked)
      setRounds(picked.map(() => null))
      const first = await loadRound(picked[0], controller.signal)
      setRounds((current) => current.map((round, i) => (i === 0 ? first : round)))
      setPhase('playing')
      // The other rounds load in the background, so "Next round" never waits.
      picked.slice(1).forEach((city, offset) => {
        void loadRound(city, controller.signal).then(
          (round) => setRounds((current) => current.map((r, i) => (i === offset + 1 ? round : r))),
          () =>
            setRounds((current) =>
              current.map((r, i) => (i === offset + 1 ? { city, dish: null, photo: null } : r)),
            ),
        )
      })
    } catch {
      if (!controller.signal.aborted) setPhase('error')
    }
  }, [])

  const round = rounds[index] ?? null
  const city = round?.city ?? cities[index] ?? null
  const result = results[index] ?? null
  const total = results.reduce((sum, item) => sum + item.points, 0)

  const placeGuess = useCallback(
    (point: LonLat) => {
      if (phase === 'playing') setGuess(point)
    },
    [phase],
  )

  function submitGuess() {
    if (phase !== 'playing' || guess === null || city === null) return
    const km = distanceKm(guess[1], guess[0], city.latitude, city.longitude)
    const points = roundPoints(km, ROUND_MAX - (HINT_COSTS[hints] ?? 0))
    setResults((current) => [...current, { km, points, hints }])
    setPhase('revealed')
  }

  function nextRound() {
    if (index + 1 >= cities.length) {
      const before = saveGuessGame(total, Math.min(...results.map((item) => item.km)))
      setNewBest(total > before.best)
      setRecord(readGuessRecord())
      setPhase('finished')
      return
    }
    setIndex(index + 1)
    setHints(0)
    setPhotoOpen(false)
    setGuess(null)
    setPhase('playing')
  }

  const clue = useMemo(() => {
    if (city === null) return null
    const hide = (text: string) => hideNames(text, city.name, city.country, city.countryCode)
    const dish = round?.dish ?? null
    const description = city.description.trim() === '' ? null : hide(city.description)
    return {
      main:
        dish !== null
          ? { label: 'A local dish', title: hide(dish.name), text: hide(dish.description) }
          : { label: 'How we describe it', title: null, text: description ?? 'A large city.' },
      // The second hint: a photo, or the description when the first clue was a dish.
      photo: round?.photo ?? null,
      second: dish !== null ? description : null,
      continent: city.continent,
    }
  }, [city, round])

  /** Leaves the game (the rounds are not saved) and returns to the start screen. */
  const quit = useCallback(() => {
    abort.current?.abort()
    setPhase('intro')
    setGuess(null)
    setPhotoOpen(false)
  }, [])

  const playing = phase !== 'intro' && phase !== 'error'

  // While the game is full screen: Escape closes an enlarged photo, else leaves the game.
  useEffect(() => {
    if (!playing) return
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (photoOpen) setPhotoOpen(false)
      else quit()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing, photoOpen, quit])

  if (!playing) {
    return (
      <section className="mj-glass flex flex-col items-center gap-6 rounded-[1.75rem] px-6 py-14 text-center">
        <h1
          id="dashboard-games-title"
          tabIndex={-1}
          className="text-[clamp(2.4rem,5vw,3.6rem)] leading-none font-extrabold tracking-[-0.03em] text-[#F4F7FC] outline-none"
        >
          Guess <span className="text-[#FF9A52]">World</span>
        </h1>
        <p className="max-w-lg text-[1rem] leading-7 text-[#C9D3E3]">
          Five hidden cities. Look at the clue, pin the place on the map, and score more the closer
          you land.
        </p>
        {record.games > 0 && (
          <p className="text-sm text-[#9AAAC0]">
            Your best game: {record.best.toLocaleString('en-US')} points
            {record.closestKm !== null && <> · closest guess {formatKm(record.closestKm)}</>}
          </p>
        )}
        {phase === 'error' && (
          <p role="alert" className="text-sm text-[#FFB4A8]">
            The destinations could not be loaded. Check the connection and try again.
          </p>
        )}
        <button
          type="button"
          onClick={() => void start()}
          className="mj-btn-primary h-13 px-9 text-lg"
        >
          {phase === 'error' ? 'Try again' : 'Play'}
        </button>
      </section>
    )
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guess World"
      className="mj-root fixed inset-0 z-[100] flex flex-col bg-[#070d1a] text-[#F4F7FC]"
    >
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/10 px-4 sm:px-6">
        <p className="text-lg font-extrabold tracking-[-0.02em]">
          Guess <span className="text-[#FF9A52]">World</span>
        </p>
        {phase !== 'finished' && cities.length > 0 && (
          <p id="where-round" className="text-sm font-bold text-[#C9D3E3] tabular-nums">
            Round {index + 1} / {cities.length}
            <span className="mx-3 text-white/25">|</span>
            <span className="text-[#F4F7FC]">{total.toLocaleString('en-US')} pts</span>
          </p>
        )}
        <button
          type="button"
          onClick={quit}
          className="mj-btn-glass h-9 rounded-full px-4 text-sm font-bold"
          aria-label="Leave the game"
        >
          Exit
        </button>
      </header>
      <div className="min-h-0 flex-1">{renderBody()}</div>
    </div>,
    document.body,
  )

  function renderBody() {
    if (phase === 'loading' || city === null || clue === null) {
      return (
        <div
          aria-busy="true"
          className="flex h-full items-center justify-center text-lg text-[#C9D3E3]"
        >
          Packing five destinations…
        </div>
      )
    }

    if (phase === 'finished') {
      return (
        <div className="thin-scrollbar h-full overflow-y-auto">
          <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-10">
            <div className="flex flex-col gap-2 text-center">
              <h2 className="text-[clamp(2.4rem,5vw,3.6rem)] font-extrabold tabular-nums">
                {total.toLocaleString('en-US')}
                <span className="text-xl text-[#9AAAC0]">
                  {' '}
                  / {(ROUNDS * ROUND_MAX).toLocaleString('en-US')}
                </span>
              </h2>
              {newBest && <p className="font-bold text-[#FF9A52]">A new best score!</p>}
            </div>
            <ol className="flex flex-col gap-2">
              {cities.map((item, i) => {
                const row = results[i]
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        quit()
                        openDestination(item.id)
                      }}
                      className="text-left font-bold underline-offset-4 hover:underline"
                    >
                      {item.name}, {item.country}
                    </button>
                    <span className="text-sm text-[#C9D3E3] tabular-nums">
                      {row === undefined
                        ? '—'
                        : `${formatKm(row.km)} · ${row.points.toLocaleString('en-US')} pts`}
                    </span>
                  </li>
                )
              })}
            </ol>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => void start()}
                className="mj-btn-primary h-12 px-7"
              >
                Play again
              </button>
              <button
                type="button"
                onClick={quit}
                className="mj-btn-glass h-12 rounded-full px-7 font-bold"
              >
                Done
              </button>
            </div>
            <p className="text-center text-xs text-[#9AAAC0]">
              Your games earn badges in My World. They are kept in this browser only.
            </p>
          </section>
        </div>
      )
    }

    const revealed = phase === 'revealed'
    const roundMax = ROUND_MAX - (HINT_COSTS[hints] ?? 0)
    const photo = clue.photo

    return (
      <section
        aria-labelledby="where-round"
        className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3 sm:p-4 lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)] lg:grid-rows-1"
      >
        <div className="thin-scrollbar flex max-h-[42vh] flex-col gap-4 overflow-y-auto rounded-[1.25rem] border border-white/10 bg-white/[0.04] p-5 lg:max-h-none">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-extrabold tracking-[0.18em] text-[#FF9A52] uppercase">
              {clue.main.label}
            </p>
            {clue.main.title !== null && (
              <p className="text-2xl font-extrabold">{clue.main.title}</p>
            )}
            <p className="text-[1.05rem] leading-7 text-[#D7DFEC]">{clue.main.text}</p>
          </div>

          {hints >= 1 &&
            (photo !== null ? (
              <button
                type="button"
                onClick={() => setPhotoOpen(true)}
                className="group relative overflow-hidden rounded-2xl"
                aria-label="Enlarge the photo"
              >
                <img
                  src={photo.url}
                  alt="A photo from the city (its name is hidden)"
                  className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  style={{ backgroundColor: photo.color ?? '#1a2236' }}
                />
                <span className="absolute right-2 bottom-2 rounded-full bg-black/60 px-3 py-1 text-xs font-bold">
                  Click to enlarge
                </span>
              </button>
            ) : (
              <p className="text-[1.05rem] leading-7 text-[#D7DFEC]">
                {clue.second ?? 'No photo for this one.'}
              </p>
            ))}
          {hints >= 2 && (
            <p className="rounded-xl border border-white/10 px-3 py-2 text-base">
              Continent: <strong>{clue.continent}</strong>
            </p>
          )}

          {!revealed && hints < 2 && (
            <button
              type="button"
              onClick={() => setHints(hints + 1)}
              className="mj-btn-glass h-11 rounded-full px-4 text-sm font-bold"
            >
              {hints === 0
                ? `Show ${clue.photo !== null ? 'a photo' : 'another clue'} (−1,000)`
                : 'Show the continent (−1,000)'}
            </button>
          )}

          <div className="mt-auto">
            {revealed && result !== null ? (
              <div
                aria-live="polite"
                className="flex flex-col gap-2 rounded-2xl bg-white/[0.07] p-4"
              >
                <p className="text-xl font-extrabold">
                  {city.name}, {city.country}
                </p>
                <p className="text-[#C9D3E3] tabular-nums">
                  {formatKm(result.km)} away ·{' '}
                  <strong className="text-[#FF9A52]">
                    +{result.points.toLocaleString('en-US')}
                  </strong>
                </p>
                <button type="button" onClick={nextRound} className="mj-btn-primary mt-1 h-12 px-5">
                  {index + 1 >= cities.length ? 'See the results' : 'Next round'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={submitGuess}
                disabled={guess === null}
                className="mj-btn-primary h-12 w-full px-5 disabled:opacity-50"
              >
                {guess === null
                  ? 'Drop a pin on the map'
                  : `Guess (up to ${roundMax.toLocaleString('en-US')})`}
              </button>
            )}
          </div>
        </div>

        <div className="relative min-h-0">
          <GuessMap
            key={index}
            guess={guess}
            answer={
              revealed
                ? {
                    lon: city.longitude,
                    lat: city.latitude,
                    countryCode: city.countryCode,
                    label: city.name,
                  }
                : null
            }
            canPlace={phase === 'playing'}
            onPlace={placeGuess}
            onSubmit={submitGuess}
          />
          {photoOpen && photo !== null && (
            <button
              type="button"
              onClick={() => setPhotoOpen(false)}
              aria-label="Close the photo"
              className="absolute inset-0 z-10 flex items-center justify-center rounded-[1.25rem] bg-black/85 p-4"
            >
              <img
                src={photo.url}
                alt="A photo from the city (its name is hidden)"
                className="max-h-full max-w-full rounded-xl object-contain"
              />
            </button>
          )}
        </div>
      </section>
    )
  }
}

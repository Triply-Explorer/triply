import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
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
import {
  MAP_VIEWBOX,
  graticulePath,
  outlinePath,
  project,
  unproject,
  useMapCountries,
} from '../world/mapGeometry.ts'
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

/** [longitude, latitude] */
type LonLat = [number, number]

const ORANGE = '#FF9A52'
const MINT = '#6EE7B7'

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
 * "Where am I?": five rounds; each shows a clue about a TRIPLY destination, the player drops
 * a pin on the world map, and the distance to the real city decides the points.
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
  const abort = useRef<AbortController | null>(null)
  const mapRef = useRef<SVGSVGElement>(null)
  const map = useMapCountries()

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

  function handleMapClick(event: MouseEvent<SVGSVGElement>) {
    const svg = mapRef.current
    const matrix = svg?.getScreenCTM()
    if (svg === null || svg === undefined || matrix === null || matrix === undefined) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const lonLat = unproject(point.x, point.y)
    if (lonLat !== null) placeGuess(lonLat)
  }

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
    setGuess(null)
    setPhase('playing')
  }

  /** Arrow keys move the pin (Shift: further), Enter guesses: the map works without a mouse. */
  function handleMapKey(event: KeyboardEvent<SVGSVGElement>) {
    if (phase !== 'playing') return
    const step = event.shiftKey ? 10 : 2
    const moves: Record<string, LonLat> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    const move = moves[event.key]
    if (move !== undefined) {
      event.preventDefault()
      const [lon, lat] = guess ?? [15, 40]
      placeGuess([
        Math.max(-180, Math.min(180, lon + move[0])),
        Math.max(-56, Math.min(83, lat + move[1])),
      ])
    } else if (event.key === 'Enter' && guess !== null) {
      event.preventDefault()
      submitGuess()
    }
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

  const guessXY = guess === null ? null : project(guess[0], guess[1])
  const answerXY = city === null ? null : project(city.longitude, city.latitude)
  const graticule = useMemo(() => graticulePath(), [])
  const outline = useMemo(() => outlinePath(), [])

  if (phase === 'intro' || phase === 'error') {
    return (
      <section className="mj-glass flex flex-col items-center gap-5 rounded-[1.75rem] px-6 py-12 text-center">
        <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
          {ROUNDS} rounds · up to {(ROUNDS * ROUND_MAX).toLocaleString('en-US')} points
        </p>
        <h2 className="text-[clamp(1.8rem,3.4vw,2.6rem)] leading-tight font-extrabold text-[#F4F7FC]">
          Where am <span className="text-[#FF9A52]">I</span>?
        </h2>
        <p className="max-w-xl text-[0.95rem] leading-7 text-[#C9D3E3]">
          Every round hides one of TRIPLY’s destinations behind a clue: a local dish, a photo, the
          continent. Drop a pin on the map where you think it is. The closer you land, the more
          points you get; each extra hint you open costs a little.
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
        <button type="button" onClick={() => void start()} className="mj-btn-primary h-12 px-7">
          {phase === 'error' ? 'Try again' : 'Start the game'}
        </button>
      </section>
    )
  }

  if (phase === 'loading' || city === null || clue === null) {
    return (
      <section
        aria-busy="true"
        className="mj-glass flex min-h-80 items-center justify-center rounded-[1.75rem] text-[#C9D3E3]"
      >
        Packing five destinations…
      </section>
    )
  }

  if (phase === 'finished') {
    return (
      <section className="mj-glass flex flex-col gap-6 rounded-[1.75rem] p-6 sm:p-8">
        <div className="flex flex-col gap-2 text-center">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
            Game over
          </p>
          <h2 className="text-[clamp(2rem,4vw,3rem)] font-extrabold text-[#F4F7FC] tabular-nums">
            {total.toLocaleString('en-US')}
            <span className="text-lg text-[#9AAAC0]">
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
                  onClick={() => openDestination(item.id)}
                  className="text-left font-bold text-[#F4F7FC] underline-offset-4 hover:underline"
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
          <button type="button" onClick={() => void start()} className="mj-btn-primary h-12 px-7">
            Play again
          </button>
        </div>
        <p className="text-center text-xs text-[#9AAAC0]">
          Your games earn badges in My World. They are kept in this browser only.
        </p>
      </section>
    )
  }

  const revealed = phase === 'revealed'
  const roundMax = ROUND_MAX - (HINT_COSTS[hints] ?? 0)

  return (
    <section
      aria-labelledby="where-round"
      className="grid gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]"
    >
      <div className="mj-glass flex flex-col gap-4 rounded-[1.5rem] p-5">
        <div className="flex items-center justify-between gap-3">
          <p
            id="where-round"
            className="text-[0.7rem] font-extrabold tracking-[0.28em] text-[#9AAAC0] uppercase"
          >
            Round {index + 1} of {cities.length}
          </p>
          <p className="text-sm font-bold text-[#F4F7FC] tabular-nums">
            {total.toLocaleString('en-US')} pts
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-extrabold tracking-[0.18em] text-[#FF9A52] uppercase">
            {clue.main.label}
          </p>
          {clue.main.title !== null && (
            <p className="text-xl font-extrabold text-[#F4F7FC]">{clue.main.title}</p>
          )}
          <p className="text-[0.95rem] leading-6 text-[#C9D3E3]">{clue.main.text}</p>
        </div>

        {hints >= 1 && (
          <div className="flex flex-col gap-2">
            {clue.photo !== null ? (
              <img
                src={clue.photo.thumbnailUrl}
                alt="A photo from the city (its name is hidden)"
                className="aspect-[4/3] w-full rounded-xl object-cover"
                style={{ backgroundColor: clue.photo.color ?? '#1a2236' }}
              />
            ) : (
              <p className="text-[0.95rem] leading-6 text-[#C9D3E3]">
                {clue.second ?? 'No photo for this one.'}
              </p>
            )}
          </div>
        )}
        {hints >= 2 && (
          <p className="rounded-xl border border-white/10 px-3 py-2 text-sm text-[#F4F7FC]">
            Continent: <strong>{clue.continent}</strong>
          </p>
        )}

        {!revealed && hints < 2 && (
          <button
            type="button"
            onClick={() => setHints(hints + 1)}
            className="mj-btn-glass h-10 px-4 text-sm"
          >
            {hints === 0
              ? `Show ${clue.photo !== null ? 'a photo' : 'another clue'} (−1,000)`
              : 'Show the continent (−1,000)'}
          </button>
        )}

        {revealed && result !== null ? (
          <div aria-live="polite" className="flex flex-col gap-2 rounded-2xl bg-white/[0.06] p-4">
            <p className="text-lg font-extrabold text-[#F4F7FC]">
              {city.name}, {city.country}
            </p>
            <p className="text-sm text-[#C9D3E3] tabular-nums">
              {formatKm(result.km)} away ·{' '}
              <strong className="text-[#FF9A52]">+{result.points.toLocaleString('en-US')}</strong>
            </p>
            <button type="button" onClick={nextRound} className="mj-btn-primary mt-1 h-11 px-5">
              {index + 1 >= cities.length ? 'See the results' : 'Next round'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={submitGuess}
            disabled={guess === null}
            className="mj-btn-primary h-11 px-5 disabled:opacity-50"
          >
            {guess === null
              ? 'Drop a pin on the map'
              : `Guess (up to ${roundMax.toLocaleString('en-US')})`}
          </button>
        )}
      </div>

      <div className="mj-glass relative self-start overflow-hidden rounded-[1.5rem] p-2 sm:p-3">
        <svg
          ref={mapRef}
          viewBox={`${MAP_VIEWBOX.x} ${MAP_VIEWBOX.y} ${MAP_VIEWBOX.width} ${MAP_VIEWBOX.height}`}
          role="application"
          aria-label="World map. Click, or use the arrow keys, to place your pin; Enter guesses."
          tabIndex={0}
          onClick={handleMapClick}
          onKeyDown={handleMapKey}
          className={`block h-auto w-full rounded-[1.1rem] outline-none focus-visible:ring-2 focus-visible:ring-[#FF9A52] ${revealed ? '' : 'cursor-crosshair'}`}
        >
          <path d={outline} fill="#0d1a30" />
          <path d={graticule} fill="none" stroke="rgb(255 255 255 / 0.06)" strokeWidth={0.6} />
          {map.countries?.map((country, i) => (
            <path
              key={`${country.code ?? 'x'}-${i}`}
              d={country.d}
              fillRule="evenodd"
              fill="#24344f"
              stroke="rgb(255 255 255 / 0.16)"
              strokeWidth={0.4}
            />
          ))}
          {revealed && guessXY !== null && answerXY !== null && (
            <line
              x1={guessXY[0]}
              y1={guessXY[1]}
              x2={answerXY[0]}
              y2={answerXY[1]}
              stroke="#F4F7FC"
              strokeWidth={2.2}
              strokeDasharray="7 6"
              className="where-line"
            />
          )}
          {guessXY !== null && (
            <g transform={`translate(${guessXY[0]} ${guessXY[1]})`}>
              <circle r={16} fill={ORANGE} opacity={0.25} />
              <circle r={7} fill={ORANGE} stroke="#0d1a30" strokeWidth={2} />
            </g>
          )}
          {revealed && answerXY !== null && (
            <g transform={`translate(${answerXY[0]} ${answerXY[1]})`} className="where-answer">
              <circle r={20} fill={MINT} opacity={0.22} />
              <circle r={8} fill={MINT} stroke="#0d1a30" strokeWidth={2} />
            </g>
          )}
        </svg>
        {map.failed && (
          <p role="alert" className="p-3 text-sm text-[#FFB4A8]">
            The map could not be loaded.{' '}
            <button type="button" onClick={map.retry} className="underline">
              Try again
            </button>
          </p>
        )}
        <p className="flex flex-wrap gap-4 px-2 pt-2 text-xs text-[#9AAAC0]">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ background: ORANGE }}
            />
            Your pin
          </span>
          {revealed && (
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full"
                style={{ background: MINT }}
              />
              {city.name}
            </span>
          )}
        </p>
      </div>
    </section>
  )
}

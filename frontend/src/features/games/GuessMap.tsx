import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  MAP_VIEWBOX,
  graticulePath,
  outlinePath,
  project,
  unproject,
  useMapCountries,
} from '../world/mapGeometry.ts'
import { colourCountries, countryName } from './guessMapStyle.ts'

/** [longitude, latitude] */
export type LonLat = [number, number]

const ORANGE = '#FF9A52'
const MINT = '#6EE7B7'

const MAX_ZOOM = 8
/** A press that moves more than this many pixels pans the map instead of placing the pin. */
const DRAG_PX = 5

interface View {
  x: number
  y: number
  w: number
  h: number
}

const FULL: View = {
  x: MAP_VIEWBOX.x,
  y: MAP_VIEWBOX.y,
  w: MAP_VIEWBOX.width,
  h: MAP_VIEWBOX.height,
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/**
 * The view as shown: as wide as `view` (within the zoom limits), as tall as the box's shape
 * asks, kept on the map. While it is taller than the map, the map stays centred vertically.
 */
function fitView(view: View, aspect: number): View {
  const w = clamp(view.w, FULL.w / MAX_ZOOM, FULL.w)
  const h = w * aspect
  const cx = view.x + view.w / 2
  const cy = view.y + view.h / 2
  const x = clamp(cx - w / 2, FULL.x, FULL.x + FULL.w - w)
  const y = h >= FULL.h ? FULL.y + (FULL.h - h) / 2 : clamp(cy - h / 2, FULL.y, FULL.y + FULL.h - h)
  return { x, y, w, h }
}

/** The view zoomed by `factor` (<1 zooms in) around the map point (px, py). */
function zoomAround(view: View, factor: number, px: number, py: number, aspect: number): View {
  return fitView(
    {
      x: px - (px - view.x) * factor,
      y: py - (py - view.y) * factor,
      w: view.w * factor,
      h: view.h * factor,
    },
    aspect,
  )
}

interface GuessMapProps {
  guess: LonLat | null
  /** The city, shown once the round is revealed. */
  answer: { lon: number; lat: number; countryCode: string; label: string } | null
  /** False once the guess is made: the pin no longer moves. */
  canPlace: boolean
  onPlace: (point: LonLat) => void
  onSubmit: () => void
}

/**
 * The game's world map: coloured countries with their names (more names appear as you zoom),
 * the name of the country under the pointer, wheel or button zoom, drag to pan, click to pin.
 * Give it a new key each round: it then opens on the whole world again.
 */
export function GuessMap({ guess, answer, canPlace, onPlace, onSubmit }: GuessMapProps) {
  const map = useMapCountries()
  const svgRef = useRef<SVGSVGElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [raw, setRaw] = useState<View>(FULL)
  const [aspect, setAspect] = useState(FULL.h / FULL.w)
  const aspectRef = useRef(aspect)
  const view = fitView(raw, aspect)
  const [hovered, setHovered] = useState<number | null>(null)
  const press = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null)

  const countries = useMemo(() => map.countries ?? [], [map.countries])
  const colours = useMemo(() => colourCountries(countries), [countries])
  const names = useMemo(() => countries.map(countryName), [countries])
  const graticule = useMemo(() => graticulePath(), [])
  const outline = useMemo(() => outlinePath(), [])
  const zoom = FULL.w / view.w

  /** The map point under a screen point. */
  const toMap = useCallback((clientX: number, clientY: number): [number, number] | null => {
    const matrix = svgRef.current?.getScreenCTM()
    if (matrix === null || matrix === undefined) return null
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
    return [point.x, point.y]
  }, [])

  // The wheel zooms around the pointer; React's wheel listener is passive, so it is added here.
  useEffect(() => {
    const svg = svgRef.current
    if (svg === null) return
    function onWheel(event: WheelEvent) {
      event.preventDefault()
      const at = toMap(event.clientX, event.clientY)
      if (at === null) return
      const factor = event.deltaY > 0 ? 1.25 : 0.8
      setRaw((current) => {
        const shown = fitView(current, aspectRef.current)
        return zoomAround(shown, factor, at[0], at[1], aspectRef.current)
      })
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [toMap])

  // The view follows the shape of its box, so a zoomed map fills it edge to edge.
  useEffect(() => {
    const box = boxRef.current
    if (box === null) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width <= 0 || height <= 0) return
      aspectRef.current = height / width
      setAspect(height / width)
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  function zoomButton(factor: number) {
    setRaw(zoomAround(view, factor, view.x + view.w / 2, view.y + view.h / 2, aspect))
  }

  function handlePointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return
    press.current = { x: event.clientX, y: event.clientY, view, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    const start = press.current
    if (start === null) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.moved && Math.hypot(dx, dy) < DRAG_PX) return
    start.moved = true
    const scale = svgRef.current?.getScreenCTM()?.a ?? 1
    setRaw(
      fitView(
        { ...start.view, x: start.view.x - dx / scale, y: start.view.y - dy / scale },
        aspect,
      ),
    )
  }

  function handlePointerUp(event: PointerEvent<SVGSVGElement>) {
    const start = press.current
    press.current = null
    if (start === null || start.moved || !canPlace) return
    const at = toMap(event.clientX, event.clientY)
    const lonLat = at === null ? null : unproject(at[0], at[1])
    if (lonLat !== null) onPlace(lonLat)
  }

  /** Arrow keys move the pin (Shift: further), Enter guesses, + and − zoom. */
  function handleKey(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      zoomButton(0.8)
      return
    }
    if (event.key === '-') {
      event.preventDefault()
      zoomButton(1.25)
      return
    }
    if (!canPlace) return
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
      onPlace([
        Math.max(-180, Math.min(180, lon + move[0])),
        Math.max(-56, Math.min(83, lat + move[1])),
      ])
    } else if (event.key === 'Enter' && guess !== null) {
      event.preventDefault()
      onSubmit()
    }
  }

  const guessXY = guess === null ? null : project(guess[0], guess[1])
  const answerXY = answer === null ? null : project(answer.lon, answer.lat)
  const unit = 1 / zoom
  const hoveredName = hovered === null ? null : (names[hovered] ?? null)

  return (
    <div
      ref={boxRef}
      className="relative h-full min-h-0 w-full overflow-hidden rounded-[1.25rem] bg-[#0a1c38]"
    >
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        role="application"
        aria-label="World map. Click, or use the arrow keys, to place your pin; Enter guesses; plus and minus zoom; drag to move the map."
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => (press.current = null)}
        onPointerLeave={() => setHovered(null)}
        onKeyDown={handleKey}
        className={`block h-full w-full touch-none outline-none select-none focus-visible:ring-2 focus-visible:ring-[#FF9A52] focus-visible:ring-inset ${canPlace ? 'cursor-crosshair' : 'cursor-grab'}`}
      >
        <defs>
          <radialGradient id="guess-ocean" cx="50%" cy="45%" r="70%">
            <stop offset="0%" stopColor="#14365f" />
            <stop offset="100%" stopColor="#0a1c38" />
          </radialGradient>
        </defs>
        <path d={outline} fill="url(#guess-ocean)" />
        <path
          d={graticule}
          fill="none"
          stroke="rgb(255 255 255 / 0.07)"
          strokeWidth={0.6}
          vectorEffect="non-scaling-stroke"
        />
        {countries.map((country, i) => {
          const isHovered = hovered === i
          const isAnswer = answer !== null && country.code === answer.countryCode
          return (
            <path
              key={`${country.code ?? 'x'}-${i}`}
              d={country.d}
              fillRule="evenodd"
              fill={colours[i]}
              fillOpacity={isHovered ? 1 : 0.78}
              stroke={isAnswer ? MINT : isHovered ? '#FFFFFF' : 'rgb(8 20 40 / 0.85)'}
              strokeWidth={isAnswer ? 2.2 : isHovered ? 1.6 : 0.6}
              vectorEffect="non-scaling-stroke"
              onPointerEnter={() => setHovered(i)}
            />
          )
        })}
        {/* Names: the larger countries at first, more as the map zooms in. */}
        <g pointerEvents="none" aria-hidden="true">
          {countries.map((country, i) => {
            const screenSize = country.size * zoom * zoom
            if (screenSize < 22 && hovered !== i) return null
            const font = Math.min(13, Math.max(7.5, 6.2 + Math.sqrt(screenSize) * 0.22)) * unit
            return (
              <text
                key={`label-${country.code ?? 'x'}-${i}`}
                x={country.label[0]}
                y={country.label[1]}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={hovered === i ? font * 1.25 : font}
                fontWeight={800}
                fill="#FFFFFF"
                stroke="rgb(6 14 30 / 0.85)"
                strokeWidth={2.6 * unit}
                paintOrder="stroke"
                letterSpacing={0.2 * unit}
              >
                {names[i]}
              </text>
            )
          })}
        </g>
        {answer !== null && guessXY !== null && answerXY !== null && (
          <line
            x1={guessXY[0]}
            y1={guessXY[1]}
            x2={answerXY[0]}
            y2={answerXY[1]}
            stroke="#F4F7FC"
            strokeWidth={2.4}
            strokeDasharray="8 6"
            vectorEffect="non-scaling-stroke"
            className="where-line"
            pointerEvents="none"
          />
        )}
        {guessXY !== null && (
          <g
            transform={`translate(${guessXY[0]} ${guessXY[1]}) scale(${unit})`}
            pointerEvents="none"
          >
            <circle r={18} fill={ORANGE} opacity={0.28} />
            <circle r={8} fill={ORANGE} stroke="#0d1a30" strokeWidth={2.5} />
          </g>
        )}
        {answer !== null && answerXY !== null && (
          <g
            transform={`translate(${answerXY[0]} ${answerXY[1]}) scale(${unit})`}
            pointerEvents="none"
          >
            <g className="where-answer">
              <circle r={22} fill={MINT} opacity={0.25} />
              <circle r={9} fill={MINT} stroke="#0d1a30" strokeWidth={2.5} />
            </g>
          </g>
        )}
      </svg>

      {/* The country under the pointer, always readable. */}
      <p
        aria-live="off"
        className={`pointer-events-none absolute top-3 left-3 rounded-full bg-[#060e1e]/85 px-4 py-2 text-base font-extrabold text-[#F4F7FC] shadow-lg transition-opacity ${hoveredName === null ? 'opacity-0' : 'opacity-100'}`}
      >
        {hoveredName ?? ' '}
      </p>

      <div className="absolute top-3 right-3 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => zoomButton(0.7)}
          disabled={zoom >= MAX_ZOOM - 0.01}
          aria-label="Zoom in"
          className="flex size-10 items-center justify-center rounded-full bg-[#060e1e]/85 text-xl font-bold text-[#F4F7FC] hover:bg-[#13213b] disabled:opacity-40"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => zoomButton(1 / 0.7)}
          disabled={zoom <= 1.01}
          aria-label="Zoom out"
          className="flex size-10 items-center justify-center rounded-full bg-[#060e1e]/85 text-xl font-bold text-[#F4F7FC] hover:bg-[#13213b] disabled:opacity-40"
        >
          −
        </button>
        {zoom > 1.01 && (
          <button
            type="button"
            onClick={() => setRaw(FULL)}
            aria-label="Show the whole world"
            className="flex size-10 items-center justify-center rounded-full bg-[#060e1e]/85 text-xs font-bold text-[#F4F7FC] hover:bg-[#13213b]"
          >
            1×
          </button>
        )}
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-3 rounded-full bg-[#060e1e]/80 px-4 py-2 text-xs font-semibold text-[#C9D3E3]">
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-full"
            style={{ background: ORANGE }}
          />
          Your pin
        </span>
        {answer !== null ? (
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ background: MINT }}
            />
            {answer.label}
          </span>
        ) : (
          <span>Scroll or + to zoom · drag to move</span>
        )}
      </div>

      {map.failed && (
        <p role="alert" className="absolute inset-x-0 top-14 text-center text-sm text-[#FFB4A8]">
          The map could not be loaded.{' '}
          <button type="button" onClick={map.retry} className="underline">
            Try again
          </button>
        </p>
      )}
    </div>
  )
}

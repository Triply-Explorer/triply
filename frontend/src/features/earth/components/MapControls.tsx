import type { ReactNode } from 'react'
import {
  CompassIcon,
  DiceIcon,
  GlobeIcon,
  MinusIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SunIcon,
} from '../../../components/icons.tsx'
import { utcClock } from '../dayNight.ts'
import type { RotationState } from '../autoRotation.ts'
import { type ExplorationLevel, LEVELS } from '../lod.ts'

interface MapControlsProps {
  level: ExplorationLevel
  tilesLoading: boolean
  rotation: RotationState
  /** The idle rotation only exists in Explore's overview. */
  showRotation: boolean
  onZoomIn: () => void
  onZoomOut: () => void
  onResetNorth: () => void
  onResetView: () => void
  onToggleRotation: () => void
  /** Day & night: the real sun and the night side (Explore only). */
  dayNight?: boolean
  onToggleDayNight?: () => void
  /** "Spin the globe" (Explore only). */
  onSpin?: () => void
  spinning?: boolean
}

const ROTATION_HINTS: Record<RotationState, string> = {
  rotating: 'on, turning',
  waiting: 'on, waits while you explore',
  paused: 'paused',
  'reduced-motion': 'off because reduced motion is preferred',
}

const roundButton =
  'explore-glass-control flex size-12 items-center justify-center rounded-full text-navy transition-colors'

function PillButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="explore-glass-control flex h-12 w-12 items-center justify-center text-navy transition-colors"
    >
      {children}
    </button>
  )
}

/** Globe controls at the bottom right (reference 4): zoom, north, rotation, back to the globe. */
function MapControls({
  level,
  tilesLoading,
  rotation,
  showRotation,
  onZoomIn,
  onZoomOut,
  onResetNorth,
  onResetView,
  onToggleRotation,
  onSpin,
  spinning = false,
  dayNight = false,
  onToggleDayNight,
}: MapControlsProps) {
  const levelName = LEVELS[level - 1]?.name ?? ''
  const rotationOn = rotation === 'rotating' || rotation === 'waiting'
  const rotationLabel = `Automatic rotation: ${ROTATION_HINTS[rotation]}`

  return (
    <div
      data-map-controls=""
      className="ui-dark pointer-events-none absolute right-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-3 sm:right-5 sm:bottom-[calc(2.75rem+env(safe-area-inset-bottom))]"
    >
      <div role="group" aria-label="Globe controls" className="contents">
        {onSpin !== undefined && (
          <button
            type="button"
            data-earth-obstacle=""
            onClick={onSpin}
            disabled={spinning}
            aria-busy={spinning}
            aria-label="Spin the globe: go to a random destination"
            title="Spin the globe"
            className={`pointer-events-auto ${roundButton} size-12 text-brand disabled:cursor-wait`}
          >
            <DiceIcon
              className={`size-6 ${spinning ? 'motion-safe:animate-spin' : ''}`}
              strokeWidth="2.1"
            />
          </button>
        )}
        <div
          data-earth-obstacle=""
          className="explore-glass-control-group pointer-events-auto flex flex-col overflow-hidden rounded-full"
        >
          <PillButton label="Zoom in" onClick={onZoomIn}>
            <PlusIcon className="size-[1.35rem]" strokeWidth="2.2" />
          </PillButton>
          <span aria-hidden="true" className="explore-glass-divider mx-3 h-px" />
          <PillButton label="Zoom out" onClick={onZoomOut}>
            <MinusIcon className="size-[1.35rem]" strokeWidth="2.2" />
          </PillButton>
        </div>

        <button
          type="button"
          data-earth-obstacle=""
          onClick={onResetNorth}
          aria-label="Reset north"
          title="Reset north"
          className={`pointer-events-auto ${roundButton} size-11`}
        >
          <CompassIcon className="size-5" />
        </button>

        {showRotation && (
          <button
            type="button"
            data-earth-obstacle=""
            onClick={onToggleRotation}
            aria-label={rotationLabel}
            aria-pressed={rotationOn}
            title={rotationLabel}
            data-rotation-toggle=""
            data-rotation={rotation}
            className={`pointer-events-auto ${roundButton} size-11`}
          >
            {rotationOn ? <PauseIcon className="size-5" /> : <PlayIcon className="size-5" />}
          </button>
        )}

        {onToggleDayNight !== undefined && (
          <button
            type="button"
            data-earth-obstacle=""
            data-day-night-toggle=""
            onClick={onToggleDayNight}
            aria-pressed={dayNight}
            aria-label={
              dayNight
                ? `Day and night: on, the sun as it stands now (${utcClock()})`
                : 'Day and night: off'
            }
            title={dayNight ? `Day and night: live, ${utcClock()}` : 'Show day and night'}
            className={`pointer-events-auto ${roundButton} size-11`}
          >
            {dayNight ? <MoonIcon className="size-5" /> : <SunIcon className="size-5" />}
          </button>
        )}

        <button
          type="button"
          data-earth-obstacle=""
          onClick={onResetView}
          aria-label="Back to the globe"
          title="Back to the globe"
          className={`pointer-events-auto ${roundButton} size-14`}
        >
          <GlobeIcon className="size-7" strokeWidth="1.8" />
        </button>
      </div>

      {/* The level and loading state, for screen readers (visually the map speaks for itself). */}
      <p className="sr-only">
        Map detail: {levelName}
        {tilesLoading ? ', loading imagery' : ''}
      </p>
    </div>
  )
}

export default MapControls

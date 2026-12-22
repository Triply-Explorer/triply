// cesiumBase must be evaluated before the cesium module (it sets CESIUM_BASE_URL).
import '../cesiumBase.ts'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import '../earth.css'
import {
  type KeyboardEvent,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import type { Place } from '../../destinations/media.ts'
import type { CountryOption, Destination } from '../../destinations/types.ts'
import {
  type ClusterMenuState,
  EarthController,
  type EarthInfo,
  type EarthStatus,
} from '../EarthController.ts'
import type { RotationState } from '../autoRotation.ts'
import type { EarthMode } from '../composition.ts'
import type { ExplorationLevel } from '../lod.ts'
import type { EarthPin } from '../pinOverlay.ts'
import type { TripRoute } from '../tripRouteLayer.ts'
import { isRotationPausedByUser, rememberRotationPaused } from '../rotationPreference.ts'
import type { EarthHandle } from '../types.ts'
import ClusterMenu from './ClusterMenu.tsx'

export interface EarthViewerProps {
  ref?: Ref<EarthHandle>
  /** Which screen the Earth belongs to (framing, labels, interaction). */
  mode: EarthMode
  /** Explore lit by the real sun, with the night side and its city lights (dayNight.ts). */
  dayNight?: boolean
  /** Saved destinations, pinned on the dashboard globe. */
  pins: EarthPin[]
  /** Scratch map: country codes of the user's passport, painted gold. */
  visitedCountries: string[]
  /** The user's trips as glowing arcs on the dashboard globe, and the highlighted one. */
  tripRoutes: TripRoute[]
  selectedTripId: string | null
  onPinPick: (pin: EarthPin) => void
  /** Place markers of the destination view (Places tab) and the selected one. */
  places: Place[]
  selectedPlaceId: string | null
  onPlacePick: (id: string) => void
  /** HOME: a click or tap on the globe opens Explore. */
  onActivate: () => void
  countries: CountryOption[]
  selectedCountryCode: string | null
  selectedDestination: Destination | null
  onCountryPick: (code: string | null, name: string) => void
  onCityPick: (destination: Destination) => void
  onLevelChange: (level: ExplorationLevel) => void
  onTilesLoadingChange: (loading: boolean) => void
  onRotationChange: (state: RotationState) => void
  /** Search, results or details are open: the idle rotation holds still. */
  rotationBlocked: boolean
  /** The street map covers the Earth: the Earth stops rendering until it closes. */
  suspended: boolean
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/**
 * The full-screen CesiumJS Earth. Loaded lazily (CesiumJS is large); creates exactly one
 * EarthController per mount and destroys it on unmount, which also keeps React StrictMode's
 * mount → unmount → mount check from leaving a second viewer behind.
 */
/** A small, non-blocking status line while the first imagery arrives. */
export function EarthLoadingStatus() {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] flex justify-center">
      <p
        role="status"
        className="ui-dark rounded-full bg-surface/80 px-4 py-1.5 text-sm font-medium text-ink shadow-sm backdrop-blur-sm"
      >
        Loading the Earth…
      </p>
    </div>
  )
}

function EarthViewer({
  ref,
  mode,
  dayNight = true,
  pins,
  visitedCountries,
  tripRoutes,
  selectedTripId,
  onPinPick,
  places,
  selectedPlaceId,
  onPlacePick,
  onActivate,
  countries,
  selectedCountryCode,
  selectedDestination,
  onCountryPick,
  onCityPick,
  onLevelChange,
  onTilesLoadingChange,
  onRotationChange,
  rotationBlocked,
  suspended,
}: EarthViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const controllerRef = useRef<EarthController | null>(null)
  // The last city flight of the destination view, replayed by a recreated controller (the
  // controller is rebuilt in development by StrictMode, possibly after the page asked).
  const cityFlightRef = useRef<((controller: EarthController) => void) | null>(null)
  const [status, setStatus] = useState<EarthStatus>('loading')
  const [cluster, setCluster] = useState<ClusterMenuState | null>(null)
  // Which imagery/terrain is in use, exposed as data attributes (handy for testing).
  const [info, setInfo] = useState<EarthInfo | null>(null)

  // Callbacks from Cesium events always see the latest props without recreating the globe.
  const handleCountryPick = useEffectEvent((code: string | null, name: string) => {
    setCluster(null)
    onCountryPick(code, name)
  })
  const handleCityPick = useEffectEvent((destination: Destination) => {
    setCluster(null)
    onCityPick(destination)
  })
  const handleLevel = useEffectEvent((level: ExplorationLevel) => onLevelChange(level))
  const handleTiles = useEffectEvent((loading: boolean) => onTilesLoadingChange(loading))
  const handleRotation = useEffectEvent((state: RotationState) => onRotationChange(state))
  const handlePinPick = useEffectEvent((pin: EarthPin) => onPinPick(pin))
  const handlePlacePick = useEffectEvent((id: string) => onPlacePick(id))
  // The screen the Earth is created for (later changes go through setMode below).
  const initialMode = useEffectEvent(() => mode)

  useEffect(() => {
    const container = containerRef.current
    const host = hostRef.current
    const layer = layerRef.current
    const tooltip = tooltipRef.current
    if (container === null || host === null || layer === null || tooltip === null) return

    let controller: EarthController | null = null
    try {
      controller = new EarthController(
        container,
        host,
        layer,
        tooltip,
        {
          onStatus: setStatus,
          onInfo: setInfo,
          onLevel: handleLevel,
          onTilesLoading: handleTiles,
          onCountryPick: handleCountryPick,
          onCityPick: handleCityPick,
          onRotation: handleRotation,
          onPinPick: handlePinPick,
          onPlacePick: handlePlacePick,
        },
        () => window.matchMedia(REDUCED_MOTION).matches,
        isRotationPausedByUser(),
        initialMode(),
      )
    } catch (error) {
      // No WebGL (old device, disabled GPU, blocked by policy): show the text fallback.
      console.warn('The 3D Earth could not start.', error)
      queueMicrotask(() => setStatus('unsupported'))
      return
    }
    controllerRef.current = controller
    if (initialMode() === 'destination' && cityFlightRef.current !== null) {
      cityFlightRef.current(controller)
    }

    const openCluster = (event: Event) => {
      if (event instanceof CustomEvent) setCluster(event.detail as ClusterMenuState)
    }
    const closeCluster = () => setCluster(null)
    container.addEventListener('earth-cluster', openCluster)
    container.addEventListener('earth-move-start', closeCluster)

    return () => {
      container.removeEventListener('earth-cluster', openCluster)
      container.removeEventListener('earth-move-start', closeCluster)
      controllerRef.current = null
      controller.destroy()
    }
  }, [])

  // Props → globe. Each runs after the controller exists (effects run in order).
  useEffect(() => {
    if (mode !== 'destination') cityFlightRef.current = null
    controllerRef.current?.setMode(mode)
  }, [mode])

  useEffect(() => {
    controllerRef.current?.setDayNight(dayNight)
  }, [dayNight])

  useEffect(() => {
    controllerRef.current?.setPins(pins)
  }, [pins])

  useEffect(() => {
    controllerRef.current?.setVisitedCountries(visitedCountries)
  }, [visitedCountries])

  useEffect(() => {
    controllerRef.current?.setTripRoutes(tripRoutes, selectedTripId)
  }, [tripRoutes, selectedTripId])

  useEffect(() => {
    controllerRef.current?.setPlaces(places, selectedPlaceId)
  }, [places, selectedPlaceId])

  useEffect(() => {
    controllerRef.current?.setCountryOptions(countries)
  }, [countries])

  useEffect(() => {
    controllerRef.current?.setSelectedCountry(selectedCountryCode)
  }, [selectedCountryCode])

  useEffect(() => {
    controllerRef.current?.setSelectedCity(selectedDestination)
  }, [selectedDestination])

  // An open cluster menu also holds the globe still.
  const holdStill = rotationBlocked || cluster !== null
  useEffect(() => {
    controllerRef.current?.setRotationBlocked(holdStill)
  }, [holdStill])

  useEffect(() => {
    controllerRef.current?.setRenderingSuspended(suspended)
  }, [suspended])

  useImperativeHandle(
    ref,
    () => ({
      flyToCountry: (code) => controllerRef.current?.flyToCountry(code),
      flyToCity: (destination, cover) => {
        cityFlightRef.current = (controller) => controller.flyToCity(destination, cover)
        controllerRef.current?.flyToCity(destination, cover)
      },
      flyToPlace: (place, cover) => {
        cityFlightRef.current = (controller) => controller.flyToPlace(place, cover)
        controllerRef.current?.flyToPlace(place, cover)
      },
      flyHome: () => controllerRef.current?.flyHome(),
      zoomIn: () => controllerRef.current?.zoomBy(0.5),
      zoomOut: () => controllerRef.current?.zoomBy(2),
      resetNorth: () => controllerRef.current?.resetNorth(),
      toggleRotation: () => {
        const controller = controllerRef.current
        if (controller === null) return
        controller.toggleRotation()
        rememberRotationPaused(controller.rotationPaused)
      },
      focus: () => hostRef.current?.focus(),
      spin: () => controllerRef.current?.spin() ?? Promise.resolve(),
      spinToCountry: (code) => controllerRef.current?.spinToCountry(code) ?? Promise.resolve(),
    }),
    [],
  )

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const controller = controllerRef.current
    if (controller === null || event.target !== event.currentTarget || !interactive) return
    const directions: Record<string, 'left' | 'right' | 'up' | 'down'> = {
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
    }
    const direction = directions[event.key]
    if (direction !== undefined) controller.nudge(direction)
    else if (event.key === '+' || event.key === '=') controller.zoomBy(0.5)
    else if (event.key === '-' || event.key === '_') controller.zoomBy(2)
    else return
    event.preventDefault()
  }

  function closeCluster() {
    setCluster(null)
    hostRef.current?.focus()
  }

  const interactive = mode === 'explore' || mode === 'destination'

  return (
    <div
      ref={containerRef}
      className="earth-stage absolute inset-0 z-10"
      hidden={suspended}
      onClick={mode === 'home' ? onActivate : undefined}
    >
      <div
        ref={hostRef}
        id="earth"
        tabIndex={interactive ? 0 : -1}
        role="group"
        aria-roledescription="3D Earth"
        aria-label={
          interactive
            ? 'Interactive 3D Earth. Arrow keys turn the globe, plus and minus zoom. Use the search to find destinations.'
            : 'The 3D Earth'
        }
        onKeyDown={handleKeyDown}
        data-imagery={info?.imagery}
        data-terrain={info === null ? undefined : String(info.terrain)}
        className="earth-host absolute inset-0"
      />
      <div ref={layerRef} className="earth-labels" aria-hidden="true" />
      <div ref={tooltipRef} className="earth-tooltip" aria-hidden="true" hidden />

      {cluster !== null && (
        <ClusterMenu
          cluster={cluster}
          onSelect={(city) => {
            setCluster(null)
            onCityPick(city)
          }}
          onClose={closeCluster}
        />
      )}

      {/* No dark veil: the brand background stays visible and the Earth appears progressively. */}
      {status === 'loading' && <EarthLoadingStatus />}

      {(status === 'unsupported' || status === 'error') && (
        <div
          data-earth-unavailable=""
          className="absolute inset-0 flex items-center justify-center p-6"
        >
          <div
            role="alert"
            className="ui-dark max-w-md rounded-2xl bg-surface/85 p-6 text-center text-ink-muted shadow-lg backdrop-blur-sm"
          >
            <p className="text-lg font-semibold text-ink">The 3D Earth is not available</p>
            <p className="mt-2 text-sm leading-6">
              {status === 'unsupported'
                ? 'Your browser or device could not start WebGL, which the 3D Earth needs.'
                : 'The 3D Earth stopped because of a graphics error.'}{' '}
              You can still search and browse every destination with the search panel.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

export default EarthViewer

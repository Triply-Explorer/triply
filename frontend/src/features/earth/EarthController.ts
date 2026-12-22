import {
  BoundingSphere,
  Cartesian2,
  Cartesian3,
  Cartographic,
  CesiumWidget,
  Color,
  ColorGeometryInstanceAttribute,
  DirectionalLight,
  EllipsoidTerrainProvider,
  GeometryInstance,
  GroundPrimitive,
  HeadingPitchRange,
  JulianDate,
  type ImageryLayer,
  Material,
  Math as CesiumMath,
  PerInstanceColorAppearance,
  PerspectiveFrustum,
  PolygonGeometry,
  PolygonHierarchy,
  PolylineCollection,
  Rectangle,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  type Scene,
  SunLight,
} from 'cesium'
import type { Place } from '../destinations/media.ts'
import type { CountryOption, Destination } from '../destinations/types.ts'
import {
  AutoRotation,
  FIRST_START_DELAY_MS,
  IDLE_RESUME_MS,
  type RotationState,
} from './autoRotation.ts'
import {
  enforceComposition,
  NO_BASE_TILT,
  type TiltPolicy,
  tiltInputEnabled,
} from './cameraGuard.ts'
import { CityCatalog, type CountryRequest, type MapCity } from './cityCatalog.ts'
import {
  type CountryIndex,
  type CountryShape,
  densify,
  type FlatRing,
  parseBorderLines,
  parseCountryShapes,
} from './countryGeometry.ts'
import {
  composeEarth,
  type Composition,
  DASHBOARD_CENTER,
  EARTH_RADIUS,
  EXPLORE_BASE_TILT,
  EXPLORE_VIEW,
  type EarthMode,
  heightForDiameter,
  HOME_CENTER,
} from './composition.ts'
import {
  createCloudLayer,
  createDayLayer,
  createLightsLayer,
  createSentinelLayer,
  disableIon,
} from './imagery.ts'
import {
  ALL_CITIES_MIN_ZOOM,
  CITY_DATA_MIN_ZOOM,
  COUNTRY_PICK_MAX_ZOOM,
  type ExplorationLevel,
  levelForZoom,
  zoomFromHeight,
} from './lod.ts'
import { MarkerOverlay } from './markerOverlay.ts'
import { easeOutCubic, rectangleCenterLongitude, spinDegreesTo } from './spinTarget.ts'
import { type EarthPin, PinOverlay } from './pinOverlay.ts'
import { PlaceOverlay } from './placeOverlay.ts'
import { HomeRoute } from './routeLayer.ts'
import { type TripRoute, TripRouteLayer } from './tripRouteLayer.ts'
import { createOpenTerrain, type TerrainHandle, terrainSourceCredits } from './terrain.ts'
import countriesUrl from './data/countries-50m.json?url'
import bordersUrl from './data/borders-50m.json?url'

export type EarthStatus = 'loading' | 'ready' | 'unsupported' | 'error'

export interface EarthInfo {
  imagery: 'eox-sentinel-2'
  terrain: boolean
}

export interface EarthCallbacks {
  onStatus: (status: EarthStatus) => void
  onInfo: (info: EarthInfo) => void
  onLevel: (level: ExplorationLevel) => void
  onTilesLoading: (loading: boolean) => void
  onCountryPick: (code: string | null, name: string) => void
  onCityPick: (city: Destination) => void
  onRotation: (state: RotationState) => void
  /** A saved-destination pin on the dashboard globe was clicked. */
  onPinPick: (pin: EarthPin) => void
  /** A place marker of the destination view was clicked. */
  onPlacePick: (id: string) => void
}

export interface ClusterMenuState {
  cities: MapCity[]
  anchor: MapCity
  x: number
  y: number
}

/** A destination is seen at an angle from above, like a low aerial photo (reference 4). */
const CITY_VIEW_RANGE = 16_000
const CITY_VIEW_PITCH = CesiumMath.toRadians(-40)
/** A single place (café, museum…): its district; closer, the free satellite imagery blurs. */
const PLACE_VIEW_RANGE = 6_000
/** Explore keeps its view across the horizon while zoomed out to about its own distance. */
const EXPLORE_TILT: TiltPolicy = {
  baseTilt: EXPLORE_BASE_TILT,
  fadeFromZoom: 1.2,
  fullFromZoom: 2,
  fullUntilZoom: 3.2,
  fadeUntilZoom: 4.6,
}
/** How strongly each screen shows the cloud layer in its global view. */
const CLOUD_ALPHA: Record<EarthMode, number> = {
  home: 0.92,
  dashboard: 0.85,
  explore: 0.88,
  destination: 0.8,
}
const MIN_ZOOM_DISTANCE = 120
/** Zooming out stops a little beyond the home view: the globe never becomes a small dot. */
const MAX_ZOOM_OUT_FACTOR = 1.3
/** Rendering resolution cap (device pixels per CSS pixel): sharp on high-DPI screens, but
 * not the full 3× of some phones, which would cost a lot of GPU time for little gain. */
const MAX_PIXEL_RATIO_DESKTOP = 2
const MAX_PIXEL_RATIO_TOUCH = 1.5
/** Tile detail (screen-space error, in pixels; lower = sharper) when the view is still, and
 * while the user is dragging or zooming (fewer tile requests, then refined on release). */
const SETTLED_SCREEN_SPACE_ERROR = 1.5
const MOVING_SCREEN_SPACE_ERROR = 2.5
const DATA_LOAD_DELAY_MS = 300
const CLICK_DELAY_MS = 260

const BORDER_COLORS: Record<ExplorationLevel, Color> = {
  1: Color.WHITE.withAlpha(0.3),
  2: Color.WHITE.withAlpha(0.45),
  3: Color.WHITE.withAlpha(0.55),
  4: Color.WHITE.withAlpha(0.5),
  5: Color.WHITE.withAlpha(0.35),
  6: Color.WHITE.withAlpha(0.25),
}
const HOVER_COLOR = Color.WHITE.withAlpha(0.95)
const SELECTED_COLOR = Color.fromCssColorString('#ff8a33')
const SELECTED_FILL = Color.fromCssColorString('#ff740f').withAlpha(0.14)
/** Scratch map: the countries of the user's passport, painted gold (see setVisitedCountries). */
const VISITED_FILL = Color.fromCssColorString('#ffc53d').withAlpha(0.42)
const VISITED_LINE = Color.fromCssColorString('#ffb703')
/** Spin the globe: one and a quarter turns, slowing down to a stop. */
const SPIN_TURNS = 1.25
/** Spin the World: at least two full turns, slowing down over a few seconds onto the country. */
const SPIN_WORLD_TURNS = 2
const SPIN_WORLD_SECONDS = 3.4

function smoothstep(from: number, to: number, value: number): number {
  const t = CesiumMath.clamp((value - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Owns one CesiumWidget and everything drawn on it. React creates it once (in an effect)
 * and destroys it on unmount; React renders never rebuild the globe. All camera, picking
 * and label work happens here, outside React state, so moving the camera never causes a
 * React re-render.
 */
export class EarthController {
  private readonly widget: CesiumWidget
  private readonly scene: Scene
  private readonly callbacks: EarthCallbacks
  private readonly reducedMotion: () => boolean
  private readonly overlay: MarkerOverlay
  private readonly catalog: CityCatalog
  private readonly handler: ScreenSpaceEventHandler
  private readonly hoverLines = new PolylineCollection()
  private readonly selectedLines = new PolylineCollection()
  private readonly borderLines = new PolylineCollection()
  private readonly tooltip: HTMLDivElement
  private readonly container: HTMLElement
  private readonly abort = new AbortController()
  private readonly cleanups: (() => void)[] = []

  private countries: CountryIndex | null = null
  private countryOptions: CountryOption[] = []
  private selectedFill: GroundPrimitive | null = null
  private visitedFill: GroundPrimitive | null = null
  private readonly visitedLines = new PolylineCollection()
  private visitedCodes: string[] = []
  private spinFrame = 0
  /** Ends a running Spin the World early (another screen opened): stops it and resolves it. */
  private stopWorldSpin: (() => void) | null = null
  private hoveredShape: CountryShape | null = null
  private selectedCountry: string | null = null
  private selectedCity: Destination | null = null
  private pendingCountryFlight: string | null = null
  level: ExplorationLevel = 1
  private info: EarthInfo = { imagery: 'eox-sentinel-2', terrain: false }
  private dataTimer: number | undefined
  private clickTimer: number | undefined
  private hoverFrame = 0
  private hoverPosition: Cartesian2 | null = null
  private tilesLoading = false
  private ready = false
  private destroyed = false
  private readonly rotation: AutoRotation
  private readonly terrain: TerrainHandle
  private readonly terrainCredits = terrainSourceCredits()
  private rotationState: RotationState = 'waiting'
  private rotationPausedByUser: boolean
  /** Reduced motion is on, but the user pressed play anyway (this visit only). */
  private rotationAllowedDespiteReducedMotion = false
  private rotationBlocked = false
  private lastInteraction = Number.NEGATIVE_INFINITY
  /** How long to wait after `lastInteraction` before turning again. */
  private resumeDelay = IDLE_RESUME_MS
  private flightToken = 0
  private flying = false
  private pointerPressed = false
  private canvasSize = ''
  private homeArrived = false
  private renderingSuspended = false
  private mode: EarthMode
  private composition: Composition = { diameter: 0, offsetX: 0, offsetY: 0 }
  private readonly layers: {
    day: ImageryLayer
    sentinel: ImageryLayer
    lights: ImageryLayer
    clouds: ImageryLayer
  }
  private readonly route: HomeRoute
  private readonly tripRoutes: TripRouteLayer
  private readonly pins: PinOverlay
  private readonly places: PlaceOverlay
  private limbKey = ''
  /** Day & night (dayNight.ts): the real sun lights Explore's globe. */
  private dayNight = true
  private readonly viewerLight = new DirectionalLight({ direction: new Cartesian3(1, 0, 0) })
  private readonly sunLight = new SunLight()
  private sunTimer = 0

  constructor(
    container: HTMLElement,
    cesiumHost: HTMLElement,
    labelLayer: HTMLDivElement,
    tooltip: HTMLDivElement,
    callbacks: EarthCallbacks,
    reducedMotion: () => boolean,
    rotationPausedByUser: boolean,
    initialMode: EarthMode,
  ) {
    this.container = container
    this.mode = initialMode
    this.callbacks = callbacks
    this.reducedMotion = reducedMotion
    this.tooltip = tooltip
    this.rotationPausedByUser = rotationPausedByUser

    disableIon()
    // Real elevation from the open AWS Terrain Tiles; flat WGS84 ellipsoid if it fails.
    this.terrain = createOpenTerrain(() => this.disableTerrain())
    const isTouch = window.matchMedia('(max-width: 640px), (pointer: coarse)').matches
    // Throws when WebGL is not available: the React component shows a fallback then.
    this.widget = new CesiumWidget(cesiumHost, {
      baseLayer: false,
      terrainProvider: this.terrain.provider,
      scene3DOnly: true,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      showRenderLoopErrors: false,
      // No stars, sun or moon: the page's own fixed CSS background shows through instead.
      skyBox: false,
      // A transparent drawing surface (alpha channel), so no black rectangle around the Earth.
      contextOptions: { webgl: { alpha: true, premultipliedAlpha: true } },
      // Order-independent translucency does not support a transparent background.
      orderIndependentTranslucency: false,
      // Render at the screen's real pixel density (sharp on high-DPI laptops and phones),
      // capped below so that 3× phone screens do not pay for invisible detail.
      useBrowserRecommendedResolution: false,
      // No MSAA: on a transparent canvas, multisampling at the Earth's edge combined with the
      // ground atmosphere leaves dark dots along the horizon (tested). Rendering at the full
      // pixel density keeps the edge smooth without it, and costs less GPU memory and time.
      msaaSamples: 1,
    })
    const maxPixelRatio = isTouch ? MAX_PIXEL_RATIO_TOUCH : MAX_PIXEL_RATIO_DESKTOP
    this.widget.resolutionScale = Math.min(1, maxPixelRatio / (window.devicePixelRatio || 1))
    this.scene = this.widget.scene
    this.rotation = new AutoRotation(this.widget.camera)
    for (const credit of this.terrainCredits) this.widget.creditDisplay.addStaticCredit(credit)
    this.configureScene()
    this.layers = this.configureImagery()
    this.configureCamera()

    this.scene.primitives.add(this.borderLines)
    this.scene.primitives.add(this.selectedLines)
    this.scene.primitives.add(this.hoverLines)
    this.scene.primitives.add(this.visitedLines)

    this.catalog = new CityCatalog(() => this.onCatalogChange())
    this.overlay = new MarkerOverlay(labelLayer, this.scene, {
      onCityClick: (city) => this.callbacks.onCityPick(city),
      onCountryClick: (shape) => this.pickCountry(shape),
      onClusterClick: (anchor, cities, x, y) => this.openCluster(anchor, cities, x, y),
    })

    this.route = new HomeRoute(this.scene, labelLayer.parentElement ?? labelLayer, reducedMotion)
    this.tripRoutes = new TripRouteLayer(this.scene)
    this.pins = new PinOverlay(this.scene, labelLayer.parentElement ?? labelLayer, (pin) =>
      this.callbacks.onPinPick(pin),
    )
    this.places = new PlaceOverlay(this.scene, labelLayer.parentElement ?? labelLayer, (id) =>
      this.callbacks.onPlacePick(id),
    )

    this.handler = new ScreenSpaceEventHandler(this.scene.canvas)
    this.registerInput()
    // A city opened by a link loads many detailed tiles: the Earth counts as ready anyway
    // after a while, so the loading line does not stay on a usable view.
    const readyFallback = window.setTimeout(() => this.markReady(), 6000)
    this.cleanups.push(() => window.clearTimeout(readyFallback))
    this.registerSceneEvents()

    this.catalog.loadFeatured()
    this.applyMode(initialMode, false)
    // Development only: the dynamic import sits in a branch Vite removes from production builds.
    if (import.meta.env.DEV) {
      void import('./devDebug.ts').then(({ exposeDebugInfo }) => {
        if (!this.destroyed) this.cleanups.push(exposeDebugInfo(this.widget, this))
      })
    }
  }

  // ---- Public API (called by the React component) --------------------------------------

  setCountryOptions(options: CountryOption[]): void {
    this.countryOptions = options
    this.catalog.setCountries(options)
    this.overlay.setCountryNames(new Map(options.map((option) => [option.code, option.name])))
    this.scene.requestRender()
  }

  setSelectedCountry(code: string | null): void {
    if (code === this.selectedCountry) return
    this.selectedCountry = code
    this.drawSelectedCountry()
    this.overlay.setSelection(this.selectedCity?.id ?? null, code)
    this.scheduleDataLoad()
    this.scene.requestRender()
  }

  setSelectedCity(city: Destination | null): void {
    this.selectedCity = city
    // A city chosen in the search list may belong to a country the map has not loaded yet.
    if (city !== null && this.catalog.get(city.id) === null) {
      this.overlay.syncCities([this.asMapCity(city)])
    }
    this.overlay.setSelection(city?.id ?? null, this.selectedCountry)
    this.scene.requestRender()
  }

  /** `onSettled` runs once the flight has ended (arrived or interrupted), or at once without one. */
  flyToCountry(code: string, onSettled?: () => void): void {
    const shape = this.countries?.get(code) ?? null
    if (shape === null) {
      if (this.countries === null) {
        // Boundaries still loading: fly as soon as they arrive.
        this.pendingCountryFlight = code
      } else {
        this.flyToLoadedCities(code)
      }
      onSettled?.()
      return
    }
    const rectangle = this.countries?.focusRectangle(shape)
    if (rectangle === undefined) {
      onSettled?.()
      return
    }
    const flight = this.trackFlight(
      {
        destination: Rectangle.fromDegrees(
          rectangle.west,
          rectangle.south,
          rectangle.east,
          rectangle.north,
        ),
        duration: this.duration(2.2),
      },
      onSettled,
    )
    this.widget.camera.flyTo({
      ...flight,
      cancel: () => {
        flight.cancel()
        onSettled?.()
      },
    })
  }

  /**
   * Flies to a city, seen at an angle from above. `cover` says which share of the screen is
   * hidden by a panel: the bottom sheet on phones, the details card on the left on larger
   * screens. The camera then aims beside the city, so the city appears in the visible part.
   */
  flyToCity(city: Destination, cover: { bottom?: number; left?: number } = {}): void {
    this.flyToPoint(city.longitude, city.latitude, CITY_VIEW_RANGE, cover, 2.8)
  }

  /** Flies close to one place of the destination (Places tab), beside the panel like a city. */
  flyToPlace(place: Place, cover: { bottom?: number; left?: number } = {}): void {
    this.flyToPoint(place.longitude, place.latitude, PLACE_VIEW_RANGE, cover, 1.8)
  }

  /** The place markers of the destination view (empty: none). */
  setPlaces(places: Place[], selectedId: string | null): void {
    this.places.setPlaces(places, selectedId)
  }

  private flyToPoint(
    lon: number,
    lat: number,
    range: number,
    cover: { bottom?: number; left?: number },
    seconds: number,
  ): void {
    this.terrain.prefetch(lon, lat)
    const frustum = this.widget.camera.frustum
    const canvas = this.scene.canvas
    const fov = frustum instanceof PerspectiveFrustum ? (frustum.fov ?? Math.PI / 3) : Math.PI / 3
    const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1)
    const fovY = aspect >= 1 ? 2 * Math.atan(Math.tan(fov / 2) / aspect) : fov
    const fovX = aspect >= 1 ? fov : 2 * Math.atan(Math.tan(fov / 2) * aspect)
    // Ground distances covered by the screen around the target (pitched view).
    const groundHeight = (2 * range * Math.tan(fovY / 2)) / Math.sin(-CITY_VIEW_PITCH)
    const groundWidth = 2 * range * Math.tan(fovX / 2)
    const southMeters = (groundHeight * (cover.bottom ?? 0)) / 2
    const westMeters = (groundWidth * (cover.left ?? 0)) / 2
    const latitude = Math.max(-89, lat - southMeters / 111_320)
    const metersPerDegree = 111_320 * Math.max(Math.cos(CesiumMath.toRadians(lat)), 0.05)
    const longitude = lon - westMeters / metersPerDegree
    const target = Cartesian3.fromDegrees(longitude, latitude)
    this.widget.camera.flyToBoundingSphere(
      new BoundingSphere(target, 0),
      this.trackFlight({
        offset: new HeadingPitchRange(0, CITY_VIEW_PITCH, range),
        duration: this.duration(seconds),
      }),
    )
  }

  /**
   * Back to the screen's own overview: the cinematic Explore view, or the whole globe on
   * HOME and the dashboard.
   */
  flyHome(duration = 2.2): void {
    this.flyToModeView(duration)
  }

  /** Switches the Earth to another screen: framing, layers, labels and interaction. */
  setMode(mode: EarthMode): void {
    if (mode === this.mode) return
    this.stopWorldSpin?.()
    this.applyMode(mode, true)
  }

  /** The user's saved destinations, shown as pins on the dashboard globe. */
  setPins(pins: EarthPin[]): void {
    this.pins.setPins(pins)
  }

  /** Scratch map: paints these countries (ISO alpha-2) gold on the dashboard and Explore globes. */
  setVisitedCountries(codes: string[]): void {
    this.visitedCodes = codes
    this.drawVisitedCountries()
  }

  /** The user's trips as glowing arcs on the dashboard globe; `selectedId` glows brightest. */
  setTripRoutes(routes: TripRoute[], selectedId: string | null): void {
    this.tripRoutes.setRoutes(routes, selectedId)
  }

  /**
   * "Spin the globe": turns the Earth one and a quarter times around its axis, slowing down
   * to a stop. Resolves when it stands still (at once with reduced motion), so the page can
   * then fly to the destination it picked.
   */
  spin(seconds = 1.8): Promise<void> {
    cancelAnimationFrame(this.spinFrame)
    if (this.reducedMotion() || this.destroyed) return Promise.resolve()
    this.rotation.stop()
    const camera = this.widget.camera
    const total = SPIN_TURNS * 2 * Math.PI
    const start = performance.now()
    let turned = 0
    return new Promise((resolve) => {
      const step = (now: number) => {
        if (this.destroyed) {
          resolve()
          return
        }
        const t = Math.min(1, (now - start) / (seconds * 1000))
        // Ease-out (cubic): fast at first, then slowing down like a globe on a stand.
        const target = total * (1 - Math.pow(1 - t, 3))
        camera.rotate(Cartesian3.UNIT_Z, -(target - turned))
        turned = target
        this.scene.requestRender()
        if (t < 1) this.spinFrame = requestAnimationFrame(step)
        else {
          this.updateRotationState()
          resolve()
        }
      }
      this.spinFrame = requestAnimationFrame(step)
    })
  }

  /**
   * Spin the World: the Earth turns (at least SPIN_WORLD_TURNS times), slows down and stops
   * with the country `code` facing the viewer, then the camera settles on the country.
   * Resolves once everything stands still. With reduced motion, or before the country
   * boundaries have loaded, it skips the spin and only shows the country.
   */
  spinToCountry(code: string, seconds = SPIN_WORLD_SECONDS): Promise<void> {
    cancelAnimationFrame(this.spinFrame)
    if (this.destroyed) return Promise.resolve()
    const shape = this.countries?.get(code) ?? null
    const rectangle = shape === null ? null : (this.countries?.focusRectangle(shape) ?? null)
    if (this.reducedMotion() || rectangle === null) {
      return new Promise((resolve) => this.flyToCountry(code, resolve))
    }
    this.rotation.stop()
    const camera = this.widget.camera
    const from = CesiumMath.toDegrees(camera.positionCartographic.longitude)
    const total = CesiumMath.toRadians(
      spinDegreesTo(from, rectangleCenterLongitude(rectangle), SPIN_WORLD_TURNS),
    )
    const start = performance.now()
    let turned = 0
    return new Promise((resolve) => {
      const finish = () => {
        this.stopWorldSpin = null
        resolve()
      }
      this.stopWorldSpin = () => {
        cancelAnimationFrame(this.spinFrame)
        finish()
      }
      const step = (now: number) => {
        if (this.destroyed) {
          finish()
          return
        }
        const t = Math.min(1, (now - start) / (seconds * 1000))
        const target = total * easeOutCubic(t)
        // Same direction as "Spin the globe": the camera travels east around the axis.
        camera.rotate(Cartesian3.UNIT_Z, -(target - turned))
        turned = target
        this.scene.requestRender()
        if (t < 1) {
          this.spinFrame = requestAnimationFrame(step)
          return
        }
        this.stopWorldSpin = null
        this.flyToCountry(code, () => {
          this.updateRotationState()
          resolve()
        })
      }
      this.spinFrame = requestAnimationFrame(step)
    })
  }

  /** factor < 1 zooms in, > 1 zooms out, toward/away from the point in the middle of the view. */
  zoomBy(factor: number): void {
    this.noteInteraction()
    const camera = this.widget.camera
    const center = this.viewCenter()
    if (center === null) {
      const height = camera.positionCartographic.height
      camera.zoomIn(height * (1 - factor))
      return
    }
    const range = Cartesian3.distance(camera.positionWC, center)
    const maximum = this.scene.screenSpaceCameraController.maximumZoomDistance
    const next = Math.min(Math.max(range * factor, MIN_ZOOM_DISTANCE), maximum)
    camera.flyToBoundingSphere(
      new BoundingSphere(center, 0),
      this.trackFlight({
        offset: new HeadingPitchRange(camera.heading, camera.pitch, next),
        duration: this.duration(0.6),
      }),
    )
  }

  /** Turns the view so north is up again, around the point in the middle of the view. */
  resetNorth(): void {
    this.noteInteraction()
    const camera = this.widget.camera
    const center = this.viewCenter()
    if (center === null) {
      camera.setView({ orientation: { heading: 0, pitch: camera.pitch, roll: 0 } })
      return
    }
    camera.flyToBoundingSphere(
      new BoundingSphere(center, 0),
      this.trackFlight({
        offset: new HeadingPitchRange(
          0,
          camera.pitch,
          Cartesian3.distance(camera.positionWC, center),
        ),
        duration: this.duration(0.6),
      }),
    )
  }

  /** Keyboard navigation: arrow keys turn the globe by an amount that suits the height. */
  nudge(direction: 'left' | 'right' | 'up' | 'down'): void {
    this.noteInteraction()
    const camera = this.widget.camera
    camera.cancelFlight()
    const height = camera.positionCartographic.height
    const angle = Math.min((height / EARTH_RADIUS) * 0.12, 0.12)
    if (direction === 'left') camera.rotateRight(angle)
    if (direction === 'right') camera.rotateLeft(angle)
    if (direction === 'up') camera.rotateDown(angle)
    if (direction === 'down') camera.rotateUp(angle)
  }

  /** Search open, details open, a menu open…: the globe holds still for the user. */
  setRotationBlocked(blocked: boolean): void {
    if (blocked === this.rotationBlocked) return
    this.rotationBlocked = blocked
    if (blocked) this.rotation.stop()
    // When the blocking UI closes, the normal idle wait applies before turning again.
    if (!blocked) this.lastInteraction = Math.max(this.lastInteraction, performance.now() - 2000)
  }

  /** The play/pause button. Returns nothing: the new state arrives through onRotation. */
  toggleRotation(): void {
    const on = this.rotationState === 'rotating' || this.rotationState === 'waiting'
    if (on) {
      this.rotationPausedByUser = true
      this.rotation.stop()
    } else {
      this.rotationPausedByUser = false
      if (this.reducedMotion()) this.rotationAllowedDespiteReducedMotion = true
      // Pressing play is an explicit request: start soon instead of after the idle wait.
      this.lastInteraction = performance.now()
      this.resumeDelay = 400
    }
    this.updateRotationState()
  }

  get rotationPaused(): boolean {
    return this.rotationPausedByUser
  }

  /**
   * The street map is open on top: the Earth stops rendering completely (no second WebGL
   * engine drawing in the background) and continues exactly where it was afterwards.
   */
  setRenderingSuspended(suspended: boolean): void {
    if (suspended === this.renderingSuspended) return
    this.renderingSuspended = suspended
    this.rotation.stop()
    this.widget.useDefaultRenderLoop = !suspended
    if (!suspended) this.scene.requestRender()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.stopWorldSpin?.()
    window.clearTimeout(this.dataTimer)
    window.clearTimeout(this.clickTimer)
    window.clearInterval(this.sunTimer)
    cancelAnimationFrame(this.hoverFrame)
    this.abort.abort()
    this.terrain.destroy()
    for (const cleanup of this.cleanups) cleanup()
    this.handler.destroy()
    this.catalog.destroy()
    this.overlay.destroy()
    cancelAnimationFrame(this.spinFrame)
    this.route.destroy()
    this.tripRoutes.destroy()
    this.pins.destroy()
    this.places.destroy()
    this.widget.destroy()
  }

  // ---- Setup ----------------------------------------------------------------------------

  private configureScene(): void {
    const scene = this.scene
    const globe = scene.globe
    // Fully transparent around the Earth: the fixed TRIPLY gradient (plain CSS behind the
    // canvas) is the background. It never moves, zooms or turns with the camera.
    scene.backgroundColor = Color.TRANSPARENT
    // A thin, natural atmosphere at the Earth's edge (Cesium's physically based sky
    // atmosphere), slightly toned down so it reads as a soft rim and not as a blue glow.
    if (scene.skyAtmosphere !== undefined) {
      scene.skyAtmosphere.brightnessShift = -0.1
      scene.skyAtmosphere.saturationShift = -0.15
    }

    // Light comes from just behind the viewer (updated every frame below): the half of the
    // Earth being explored is never in night-time darkness, yet the globe keeps soft shading.
    // Cesium fades lighting out entirely below ≈10 000 km, so close views are never dimmed.
    scene.light = this.viewerLight
    globe.enableLighting = true
    // Day & night: the city lights show from a whole-Earth view (≈ 22 000 km) and fade as
    // the camera comes closer, together with the night shading itself.
    globe.nightFadeInDistance = 2.2e7
    globe.nightFadeOutDistance = 1.2e7
    globe.dynamicAtmosphereLighting = true
    globe.dynamicAtmosphereLightingFromSun = false
    globe.showGroundAtmosphere = true
    // Ocean blue under the imagery for the first moments (never a dark or black ball).
    globe.baseColor = Color.fromCssColorString('#1f4e79')
    globe.maximumScreenSpaceError = SETTLED_SCREEN_SPACE_ERROR
    // Borders and labels are drawn on top of mountains instead of disappearing behind them;
    // things on the far side of the Earth stay hidden.
    globe.depthTestAgainstTerrain = false
    globe.tileCacheSize = 250
  }

  private configureImagery(): EarthController['layers'] {
    const collection = this.scene.imageryLayers
    // Bottom to top: day map, satellite detail, city lights, clouds.
    const layers = {
      day: createDayLayer(),
      sentinel: createSentinelLayer(),
      lights: createLightsLayer(),
      clouds: createCloudLayer(),
    }
    collection.add(layers.day)
    collection.add(layers.sentinel)
    collection.add(layers.lights)
    collection.add(layers.clouds)
    this.setInfo({ imagery: 'eox-sentinel-2', terrain: true })
    return layers
  }

  // ---- Screens (modes) ------------------------------------------------------------------

  private get interactive(): boolean {
    return this.mode === 'explore' || this.mode === 'destination'
  }

  private applyMode(mode: EarthMode, animate: boolean): void {
    this.mode = mode
    this.container.dataset.earthMode = mode
    const interactive = this.interactive
    // HOME and the dashboard show the Earth as a picture: a click there is handled by the
    // page (HOME opens Explore), and the camera cannot be moved by accident.
    this.scene.screenSpaceCameraController.enableInputs = interactive
    if (!interactive) {
      this.setHovered(null)
      this.rotation.stop()
    }
    this.overlay.setEnabled(interactive)
    // Explore shows the featured destinations as glowing markers already from afar.
    this.overlay.setFeaturedBoost(mode === 'explore' ? 1.3 : 0)
    this.route.setVisible(mode === 'home')
    this.tripRoutes.setVisible(mode === 'dashboard')
    this.pins.setEnabled(mode === 'dashboard')
    this.places.setEnabled(mode === 'destination')
    this.updateBorderStyle()
    const sky = this.scene.skyAtmosphere
    if (sky !== undefined) {
      // A brighter blue rim against space in Explore, a light halo on the daytime sky.
      sky.brightnessShift = mode === 'explore' ? 0.08 : 0.2
      sky.saturationShift = mode === 'explore' ? 0.12 : 0
    }
    // The hazy ground atmosphere suits the views across the horizon; the globe on the light
    // sky keeps its deep, saturated ocean blue without it (reference 1).
    this.scene.globe.showGroundAtmosphere = interactive
    // Explore is a darker, night-touched scene in which the city lights glow (reference 2).
    const day = this.layers.day
    day.brightness = mode === 'explore' ? 0.9 : 1.14
    day.contrast = mode === 'explore' ? 1.14 : 1.06
    if (!interactive || mode === 'destination') this.setLimb(null)
    this.applyLighting()
    this.applyComposition(animate)
    // A destination flies to its city itself (flyToCity), right after this.
    if (mode !== 'destination') this.flyToModeView(animate ? 2.2 : 0)
    this.updateLayerAlphas(this.currentZoom())
    this.updateRotationState()
    this.scene.requestRender()
  }

  /** Day & night on or off (Explore only; the other screens keep their soft studio light). */
  setDayNight(on: boolean): void {
    if (this.destroyed || this.dayNight === on) return
    this.dayNight = on
    this.applyLighting()
    this.scene.requestRender()
  }

  /**
   * Explore with Day & night: Cesium's sun at the real current time; the day maps dim on the
   * night side, where the city lights come on. Elsewhere: the light from behind the viewer
   * (see registerSceneEvents), so no part of the globe is ever in night-time darkness.
   */
  private applyLighting(): void {
    const realSun = this.dayNight && this.mode === 'explore'
    const { day, sentinel, lights, clouds } = this.layers
    const globe = this.scene.globe
    window.clearInterval(this.sunTimer)
    if (realSun) {
      this.widget.clock.shouldAnimate = false
      this.widget.clock.currentTime = JulianDate.now()
      // The sun moves 0.25° a minute: one update a minute keeps the terminator true.
      this.sunTimer = window.setInterval(() => {
        this.widget.clock.currentTime = JulianDate.now()
        this.scene.requestRender()
      }, 60_000)
    }
    this.scene.light = realSun ? this.sunLight : this.viewerLight
    globe.dynamicAtmosphereLightingFromSun = realSun
    day.nightAlpha = realSun ? 0.22 : 1
    sentinel.nightAlpha = realSun ? 0.3 : 1
    clouds.nightAlpha = realSun ? 0.15 : 1
    lights.dayAlpha = realSun ? 0 : 1
    lights.nightAlpha = 1
  }

  /** Moves the Earth layer where the screen wants the globe (CSS transform, see composition.ts). */
  private applyComposition(animate: boolean): void {
    const canvas = this.scene.canvas
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    this.composition = composeEarth(this.mode, width, height)
    const { offsetX, offsetY, diameter } = this.composition
    const style = this.container.style
    style.transition =
      animate && !this.reducedMotion() ? 'transform 1.1s cubic-bezier(0.22, 1, 0.36, 1)' : 'none'
    style.transform =
      offsetX === 0 && offsetY === 0
        ? ''
        : `translate3d(${offsetX.toFixed(1)}px, ${offsetY.toFixed(1)}px, 0)`
    const root = document.documentElement.style
    root.setProperty('--globe-x', `${(width / 2 + offsetX).toFixed(1)}px`)
    root.setProperty('--globe-y', `${(height / 2 + offsetY).toFixed(1)}px`)
    root.setProperty('--globe-r', `${(diameter / 2).toFixed(1)}px`)
    // The attribution stays inside the screen even when the Earth layer is moved.
    root.setProperty('--earth-offset-x', `${offsetX.toFixed(1)}px`)
    root.setProperty('--earth-offset-y', `${offsetY.toFixed(1)}px`)
  }

  /** The camera of the current screen's overview. */
  private flyToModeView(duration: number): void {
    const camera = this.widget.camera
    const arrive = () => {
      this.homeArrived = true
      // Back at the overview: the idle rotation starts again shortly.
      this.lastInteraction = performance.now()
      this.resumeDelay = FIRST_START_DELAY_MS
    }
    if (this.mode === 'explore' || this.mode === 'destination') {
      const canvas = this.scene.canvas
      const portrait = canvas.clientWidth < canvas.clientHeight
      camera.flyToBoundingSphere(
        new BoundingSphere(
          Cartesian3.fromDegrees(EXPLORE_VIEW.longitude, EXPLORE_VIEW.latitude),
          0,
        ),
        this.trackFlight(
          {
            offset: new HeadingPitchRange(
              0,
              EXPLORE_VIEW.pitch,
              portrait ? EXPLORE_VIEW.portraitRange : EXPLORE_VIEW.range,
            ),
            duration: this.duration(duration),
          },
          arrive,
        ),
      )
      return
    }
    const center = this.mode === 'home' ? HOME_CENTER : DASHBOARD_CENTER
    camera.flyTo(
      this.trackFlight(
        {
          destination: Cartesian3.fromDegrees(
            center.longitude,
            center.latitude,
            this.compositionHeight(),
          ),
          orientation: { heading: 0, pitch: -CesiumMath.PI_OVER_TWO, roll: 0 },
          duration: this.duration(duration),
        },
        arrive,
      ),
    )
  }

  private compositionHeight(): number {
    const canvas = this.scene.canvas
    const frustum = this.widget.camera.frustum
    const fov = frustum instanceof PerspectiveFrustum ? (frustum.fov ?? Math.PI / 3) : Math.PI / 3
    const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1)
    const fovY = aspect >= 1 ? 2 * Math.atan(Math.tan(fov / 2) / aspect) : fov
    if (this.composition.diameter === 0) return this.homeHeight()
    return heightForDiameter(this.composition.diameter, canvas.clientHeight, fovY)
  }

  /** Layer strengths for the zoom: textures far out, satellite detail closer in. */
  private updateLayerAlphas(zoom: number): void {
    const { sentinel, lights, clouds } = this.layers
    const set = (layer: ImageryLayer, alpha: number) => {
      const value = Math.round(alpha * 100) / 100
      if (layer.alpha !== value) layer.alpha = value
      const show = value > 0.01
      if (layer.show !== show) layer.show = show
    }
    set(sentinel, smoothstep(2.7, 3.7, zoom))
    set(clouds, CLOUD_ALPHA[this.mode] * (1 - smoothstep(2.9, 3.9, zoom)))
    set(lights, this.mode === 'explore' ? 1 - smoothstep(3, 4.3, zoom) : 0)
  }

  /**
   * Where the horizon crosses a vertical line at 74 % of the width (Explore): the CSS sun
   * sits there. Found by bisection with ray–ellipsoid tests (cheap, no rendering).
   */
  private updateLimb(): void {
    if (this.mode !== 'explore') return
    const canvas = this.scene.canvas
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const x = width * (width < height ? 0.72 : 0.745)
    const camera = this.widget.camera
    const point = new Cartesian2(x, 0)
    const hits = (y: number) => {
      point.y = y
      return camera.pickEllipsoid(point) !== undefined
    }
    if (hits(0) || !hits(height)) {
      this.setLimb(null)
      return
    }
    let above = 0
    let below = height
    for (let i = 0; i < 16; i++) {
      const middle = (above + below) / 2
      if (hits(middle)) below = middle
      else above = middle
    }
    this.setLimb({ x, y: below })
  }

  private setLimb(limb: { x: number; y: number } | null): void {
    const key = limb === null ? 'none' : `${Math.round(limb.x)},${Math.round(limb.y)}`
    if (key === this.limbKey) return
    this.limbKey = key
    const root = document.documentElement.style
    if (limb === null) {
      root.setProperty('--limb-on', '0')
      return
    }
    root.setProperty('--limb-x', `${limb.x.toFixed(0)}px`)
    root.setProperty('--limb-y', `${limb.y.toFixed(0)}px`)
    root.setProperty('--limb-on', '1')
  }

  /** The elevation service keeps failing: back to the smooth ellipsoid (everything else works). */
  private disableTerrain(): void {
    if (this.destroyed) return
    this.scene.terrainProvider = new EllipsoidTerrainProvider()
    for (const credit of this.terrainCredits) this.widget.creditDisplay.removeStaticCredit(credit)
    this.setInfo({ terrain: false })
  }

  private setInfo(change: Partial<EarthInfo>): void {
    this.info = { ...this.info, ...change }
    this.callbacks.onInfo(this.info)
  }

  private configureCamera(): void {
    const controller = this.scene.screenSpaceCameraController
    controller.minimumZoomDistance = MIN_ZOOM_DISTANCE
    controller.enableCollisionDetection = true // never underground
    controller.zoomFactor = 3.5 // a little gentler than Cesium's default (5): approved, unchanged
    // No free "look around" (Shift + drag): it would swing the Earth out of the view.
    controller.enableLook = false
    // Tilting is switched on only when zoomed in (see cameraGuard.ts).
    controller.enableTilt = false
    this.checkCanvasSize()
    // The globe's own double-click/keyboard handling is replaced by ours below.
    this.widget.screenSpaceEventHandler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK)
  }

  private registerSceneEvents(): void {
    const scene = this.scene
    const camera = this.widget.camera

    this.cleanups.push(
      // Runs once per animation frame inside Cesium's own render loop (no second loop):
      // idle rotation and the composition guard. When nothing changes, nothing is rendered.
      scene.preUpdate.addEventListener(() => this.beforeFrame()),
      scene.preRender.addEventListener(() => {
        // Light from slightly above-left of the viewer; in Explore from the upper right,
        // where the sun rises over the horizon.
        const light = scene.light
        if (light instanceof DirectionalLight) {
          const explore = this.mode === 'explore'
          const direction = Cartesian3.clone(camera.directionWC, light.direction)
          Cartesian3.add(
            direction,
            Cartesian3.multiplyByScalar(camera.rightWC, explore ? -0.35 : 0.3, new Cartesian3()),
            direction,
          )
          Cartesian3.add(
            direction,
            Cartesian3.multiplyByScalar(camera.upWC, explore ? -0.2 : -0.25, new Cartesian3()),
            direction,
          )
          Cartesian3.normalize(direction, direction)
        }
      }),
      scene.postRender.addEventListener(() => this.afterRender()),
      camera.moveStart.addEventListener(() => {
        this.closeTooltip()
        this.container.dispatchEvent(new CustomEvent('earth-move-start'))
      }),
      camera.moveEnd.addEventListener(() => {
        // Motion has settled: full tile detail again.
        if (!this.pointerPressed) scene.globe.maximumScreenSpaceError = SETTLED_SCREEN_SPACE_ERROR
        this.scheduleDataLoad()
      }),
      scene.renderError.addEventListener(() => this.callbacks.onStatus('error')),
      scene.globe.tileLoadProgressEvent.addEventListener((queued: number) => {
        const loading = queued > 0
        if (loading !== this.tilesLoading) {
          this.tilesLoading = loading
          this.callbacks.onTilesLoading(loading)
        }
      }),
    )

    // Show the Earth even if some tiles are slow or blocked (never stay on a loading screen).
    const timer = window.setTimeout(() => this.markReady(), 12_000)
    this.cleanups.push(() => window.clearTimeout(timer))
  }

  private registerInput(): void {
    const camera = this.widget.camera
    const canvas = this.scene.canvas

    // Any user input stops an automatic flight and the idle rotation (the user is in charge),
    // and lowers tile detail a little while moving, for a responsive camera.
    const userInput = () => {
      camera.cancelFlight()
      this.noteInteraction()
      this.scene.globe.maximumScreenSpaceError = MOVING_SCREEN_SPACE_ERROR
    }
    const press = () => {
      this.pointerPressed = true
      userInput()
    }
    const release = () => {
      if (!this.pointerPressed) return
      this.pointerPressed = false
      this.noteInteraction()
      this.scene.requestRender()
    }
    canvas.addEventListener('pointerdown', press, { passive: true })
    canvas.addEventListener('touchstart', press, { passive: true })
    canvas.addEventListener('wheel', userInput, { passive: true })
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    window.addEventListener('touchend', release)
    const leave = () => this.setHovered(null)
    canvas.addEventListener('pointerleave', leave)
    this.cleanups.push(() => {
      canvas.removeEventListener('pointerdown', press)
      canvas.removeEventListener('touchstart', press)
      canvas.removeEventListener('wheel', userInput)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('touchend', release)
      canvas.removeEventListener('pointerleave', leave)
    })

    this.handler.setInputAction((event: ScreenSpaceEventHandler.MotionEvent) => {
      this.hoverPosition = Cartesian2.clone(event.endPosition, this.hoverPosition ?? undefined)
      if (this.hoverFrame === 0) {
        this.hoverFrame = requestAnimationFrame(() => {
          this.hoverFrame = 0
          this.updateHover()
        })
      }
    }, ScreenSpaceEventType.MOUSE_MOVE)

    // A click selects a country (up to the country level). It waits briefly so that a
    // double-click (zoom in) does not also select. Cesium ignores clicks after a drag.
    this.handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent) => {
      const position = Cartesian2.clone(event.position)
      window.clearTimeout(this.clickTimer)
      this.clickTimer = window.setTimeout(() => {
        if (!this.interactive || this.currentZoom() >= COUNTRY_PICK_MAX_ZOOM) return
        const shape = this.shapeAt(position)
        if (shape !== null) this.pickCountry(shape)
      }, CLICK_DELAY_MS)
    }, ScreenSpaceEventType.LEFT_CLICK)

    // Double-click: zoom in towards the point (approved behaviour, unchanged).
    this.handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent) => {
      window.clearTimeout(this.clickTimer)
      if (!this.interactive) return
      const point = camera.pickEllipsoid(event.position)
      if (point === undefined) return
      const range = Cartesian3.distance(camera.positionWC, point)
      camera.flyToBoundingSphere(
        new BoundingSphere(point, 0),
        this.trackFlight({
          offset: new HeadingPitchRange(
            camera.heading,
            camera.pitch,
            Math.max(range * 0.4, MIN_ZOOM_DISTANCE),
          ),
          duration: this.duration(0.8),
        }),
      )
    }, ScreenSpaceEventType.LEFT_DOUBLE_CLICK)
  }

  private async loadGeography(): Promise<void> {
    try {
      const [countriesJson, bordersJson] = await Promise.all(
        [countriesUrl, bordersUrl].map(async (url) => {
          const response = await fetch(url, { signal: this.abort.signal })
          if (!response.ok) throw new Error(`Map data request failed (${response.status})`)
          return (await response.json()) as unknown
        }),
      )
      if (this.destroyed) return
      this.countries = parseCountryShapes(countriesJson)
      this.drawBorders(parseBorderLines(bordersJson))
      this.overlay.setCountryShapes(this.countries.shapes)
      this.overlay.setCountryNames(
        new Map(this.countryOptions.map((option) => [option.code, option.name])),
      )
      this.drawSelectedCountry()
      this.drawVisitedCountries()
      if (this.pendingCountryFlight !== null) {
        const code = this.pendingCountryFlight
        this.pendingCountryFlight = null
        this.flyToCountry(code)
      }
      this.scheduleDataLoad()
      this.scene.requestRender()
    } catch {
      // Without boundaries the Earth, search and cities still work; only country picking is missing.
    }
  }

  // ---- Rendering helpers ----------------------------------------------------------------

  private afterRender(): void {
    const zoom = this.currentZoom()
    const level = levelForZoom(zoom, this.level)
    if (level !== this.level) {
      this.level = level
      this.callbacks.onLevel(level)
      this.updateBorderStyle()
    }
    this.overlay.update(zoom)
    this.route.update()
    this.pins.update()
    this.places.update()
    this.updateLimb()
    if (!this.ready && this.scene.globe.tilesLoaded) this.markReady()
  }

  private markReady(): void {
    if (this.ready || this.destroyed) return
    this.ready = true
    this.callbacks.onStatus('ready')
    // The idle rotation begins shortly after the first usable view.
    this.lastInteraction = performance.now()
    this.resumeDelay = FIRST_START_DELAY_MS
    // Country outlines and names (≈0.5 MB compressed) load after the first imagery, so they
    // never compete with it for bandwidth on the first visit.
    void this.loadGeography()
  }

  // ---- Per-frame work: idle rotation and camera composition ------------------------------

  private readonly lastCameraPosition = new Cartesian3()
  private readonly lastCameraDirection = new Cartesian3()

  private beforeFrame(): void {
    if (this.destroyed || this.renderingSuspended) return
    const now = performance.now()
    this.checkCanvasSize()
    this.rotation.tick(now, this.updateRotationState(now))

    // Only when the camera actually moved (user, flight end, rotation): check the framing.
    const camera = this.widget.camera
    if (
      Cartesian3.equalsEpsilon(camera.positionWC, this.lastCameraPosition, 0, 0.5) &&
      Cartesian3.equalsEpsilon(camera.directionWC, this.lastCameraDirection, 1e-9)
    ) {
      return
    }
    const zoom = this.currentZoom()
    const policy = this.mode === 'explore' ? EXPLORE_TILT : NO_BASE_TILT
    this.scene.screenSpaceCameraController.enableTilt = tiltInputEnabled(zoom, policy)
    this.updateLayerAlphas(zoom)
    // A flight has its own smooth path from start to end; the end views are always allowed.
    if (!this.flying && this.interactive)
      enforceComposition(camera, this.scene.canvas, zoom, policy)
    Cartesian3.clone(camera.positionWC, this.lastCameraPosition)
    Cartesian3.clone(camera.directionWC, this.lastCameraDirection)
  }

  /** Something the user did: the rotation stops at once and waits for the next idle period. */
  private noteInteraction(): void {
    this.lastInteraction = performance.now()
    this.resumeDelay = IDLE_RESUME_MS
    this.rotation.stop()
  }

  /** Decides whether the globe may turn now, and reports state changes to React. */
  private updateRotationState(now = performance.now()): boolean {
    let state: RotationState
    let wanted = false
    if (this.rotationPausedByUser) {
      state = 'paused'
    } else if (this.reducedMotion() && !this.rotationAllowedDespiteReducedMotion) {
      state = 'reduced-motion'
    } else {
      wanted =
        this.ready &&
        this.homeArrived &&
        !this.rotationBlocked &&
        !this.flying &&
        !this.pointerPressed &&
        this.mode === 'explore' &&
        this.level <= 2 &&
        document.visibilityState === 'visible' &&
        now - this.lastInteraction >= this.resumeDelay
      state = wanted || this.rotation.moving ? 'rotating' : 'waiting'
    }
    if (state !== this.rotationState) {
      this.rotationState = state
      if (state === 'rotating') this.setHovered(null)
      this.callbacks.onRotation(state)
    }
    return wanted
  }

  /** Marks a camera flight as running until it completes or is cancelled. */
  private trackFlight<T extends object>(
    options: T,
    onComplete?: () => void,
  ): T & { complete: () => void; cancel: () => void } {
    const token = ++this.flightToken
    this.flying = true
    this.rotation.stop()
    const end = () => {
      if (token === this.flightToken) this.flying = false
    }
    return {
      ...options,
      complete: () => {
        end()
        onComplete?.()
      },
      cancel: end,
    }
  }

  /**
   * The window was resized (or a phone rotated): the zoom-out limit follows the new home
   * distance, and in the global view the globe keeps the same share of the screen.
   */
  private checkCanvasSize(): void {
    const canvas = this.scene.canvas
    const size = `${canvas.clientWidth}x${canvas.clientHeight}`
    if (size === this.canvasSize || canvas.clientWidth === 0) return
    const firstTime = this.canvasSize === ''
    const controller = this.scene.screenSpaceCameraController
    const previousHome = controller.maximumZoomDistance / MAX_ZOOM_OUT_FACTOR
    this.canvasSize = size
    const home = this.homeHeight()
    controller.maximumZoomDistance = home * MAX_ZOOM_OUT_FACTOR
    if (firstTime) return
    if (this.mode === 'home' || this.mode === 'dashboard') {
      // The globe keeps its place and share of the screen.
      this.applyComposition(false)
      if (!this.flying) this.flyToModeView(0)
      return
    }
    if (this.level !== 1 || this.flying) return
    const camera = this.widget.camera
    const height = camera.positionCartographic.height
    camera.moveBackward(height * (home / previousHome) - height)
  }

  private onCatalogChange(): void {
    if (this.destroyed) return
    this.overlay.syncCities(this.catalog.all())
    this.scene.requestRender()
  }

  private drawBorders(lines: FlatRing[]): void {
    for (const line of lines) {
      this.borderLines.add({
        positions: Cartesian3.fromDegreesArray(densify(line)),
        width: 1.2,
        // Cesium destroys a polyline's material with the polyline: never share one.
        material: Material.fromType('Color', { color: BORDER_COLORS[this.level] }),
      })
    }
  }

  private updateBorderStyle(): void {
    // The 1:50m outlines are accurate to ≈1–2 km: fine for countries, misleading inside a
    // city (a coastline could cut through a district). They give way to the imagery there.
    const showOutlines = this.level < 5 && this.interactive
    this.borderLines.show = showOutlines
    this.selectedLines.show = showOutlines
    if (this.selectedFill !== null) this.selectedFill.show = showOutlines
    this.updateVisitedVisibility()
    const color = BORDER_COLORS[this.level]
    for (let i = 0; i < this.borderLines.length; i++) {
      const uniforms = this.borderLines.get(i).material.uniforms as { color: Color }
      uniforms.color = color
    }
    this.scene.requestRender()
  }

  private outline(
    collection: PolylineCollection,
    shape: CountryShape,
    color: Color,
    width: number,
  ): void {
    collection.removeAll()
    for (const polygon of shape.polygons) {
      const outline = polygon[0]
      if (outline === undefined) continue
      const ring = [...outline, outline[0] ?? 0, outline[1] ?? 0]
      collection.add({
        positions: Cartesian3.fromDegreesArray(densify(ring)),
        width,
        material: Material.fromType('Color', { color }),
      })
    }
  }

  private drawSelectedCountry(): void {
    this.selectedLines.removeAll()
    if (this.selectedFill !== null) {
      this.scene.groundPrimitives.remove(this.selectedFill)
      this.selectedFill = null
    }
    const shape =
      this.selectedCountry === null ? null : (this.countries?.get(this.selectedCountry) ?? null)
    if (shape === null) return

    this.outline(this.selectedLines, shape, SELECTED_COLOR, 2.5)
    // A light translucent tint: the satellite imagery stays visible underneath.
    const instances = shape.polygons.map((rings) => {
      const [outline = [], ...holes] = rings
      return new GeometryInstance({
        geometry: new PolygonGeometry({
          polygonHierarchy: new PolygonHierarchy(
            Cartesian3.fromDegreesArray(outline),
            holes.map((hole) => new PolygonHierarchy(Cartesian3.fromDegreesArray(hole))),
          ),
        }),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(SELECTED_FILL) },
      })
    })
    this.selectedFill = this.scene.groundPrimitives.add(
      new GroundPrimitive({
        geometryInstances: instances,
        appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }),
      }),
    )
    this.selectedFill.show = this.level < 5 && this.interactive
  }

  private drawVisitedCountries(): void {
    this.visitedLines.removeAll()
    if (this.visitedFill !== null) {
      this.scene.groundPrimitives.remove(this.visitedFill)
      this.visitedFill = null
    }
    const shapes = this.visitedCodes.flatMap((code) => {
      const shape = this.countries?.get(code) ?? null
      return shape === null ? [] : [shape]
    })
    if (shapes.length === 0) {
      this.scene.requestRender()
      return
    }
    for (const shape of shapes) {
      for (const polygon of shape.polygons) {
        const outline = polygon[0]
        if (outline === undefined) continue
        const ring = [...outline, outline[0] ?? 0, outline[1] ?? 0]
        this.visitedLines.add({
          positions: Cartesian3.fromDegreesArray(densify(ring)),
          width: 1.6,
          material: Material.fromType('Color', { color: VISITED_LINE }),
        })
      }
    }
    const instances = shapes.flatMap((shape) =>
      shape.polygons.map((rings) => {
        const [outline = [], ...holes] = rings
        return new GeometryInstance({
          geometry: new PolygonGeometry({
            polygonHierarchy: new PolygonHierarchy(
              Cartesian3.fromDegreesArray(outline),
              holes.map((hole) => new PolygonHierarchy(Cartesian3.fromDegreesArray(hole))),
            ),
          }),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(VISITED_FILL) },
        })
      }),
    )
    this.visitedFill = this.scene.groundPrimitives.add(
      new GroundPrimitive({
        geometryInstances: instances,
        appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }),
      }),
    )
    this.updateVisitedVisibility()
  }

  /** The scratch map shows on the dashboard globe, and in Explore until the city level. */
  private updateVisitedVisibility(): void {
    const show = this.mode === 'dashboard' || (this.mode === 'explore' && this.level < 5)
    this.visitedLines.show = show
    if (this.visitedFill !== null) this.visitedFill.show = show
    this.scene.requestRender()
  }

  // ---- Picking --------------------------------------------------------------------------

  /** The country under a screen position. pickEllipsoid only hits the near side of the Earth. */
  private shapeAt(position: Cartesian2): CountryShape | null {
    if (this.countries === null) return null
    const point = this.widget.camera.pickEllipsoid(position)
    if (point === undefined) return null
    const cartographic = Cartographic.fromCartesian(point)
    return this.countries.find(
      CesiumMath.toDegrees(cartographic.longitude),
      CesiumMath.toDegrees(cartographic.latitude),
    )
  }

  private updateHover(): void {
    if (
      !this.interactive ||
      this.hoverPosition === null ||
      this.currentZoom() >= COUNTRY_PICK_MAX_ZOOM
    ) {
      this.setHovered(null)
      return
    }
    this.setHovered(this.shapeAt(this.hoverPosition), this.hoverPosition)
  }

  private setHovered(shape: CountryShape | null, position?: Cartesian2): void {
    const canvas = this.scene.canvas
    if (shape === null) {
      this.closeTooltip()
      canvas.style.cursor = ''
    } else if (position !== undefined) {
      this.tooltip.textContent = this.countryName(shape)
      this.tooltip.style.transform = `translate3d(${position.x + 14}px, ${position.y + 16}px, 0)`
      this.tooltip.hidden = false
      canvas.style.cursor = 'pointer'
    }
    if (shape === this.hoveredShape) return
    this.hoveredShape = shape
    this.hoverLines.removeAll()
    if (shape !== null && shape.code !== this.selectedCountry) {
      this.outline(this.hoverLines, shape, HOVER_COLOR, 2)
    }
    this.scene.requestRender()
  }

  private closeTooltip(): void {
    this.tooltip.hidden = true
  }

  private pickCountry(shape: CountryShape): void {
    this.callbacks.onCountryPick(shape.code, this.countryName(shape))
  }

  private countryName(shape: CountryShape): string {
    return this.countryOptions.find((option) => option.code === shape.code)?.name ?? shape.name
  }

  private openCluster(anchor: MapCity, cities: MapCity[], x: number, y: number): void {
    this.container.dispatchEvent(
      new CustomEvent<ClusterMenuState>('earth-cluster', { detail: { anchor, cities, x, y } }),
    )
  }

  // ---- Data loading -------------------------------------------------------------------

  /** Called when the camera stops: works out which countries are in view and loads their cities. */
  private scheduleDataLoad(): void {
    window.clearTimeout(this.dataTimer)
    this.dataTimer = window.setTimeout(() => this.loadVisibleCities(), DATA_LOAD_DELAY_MS)
  }

  private loadVisibleCities(): void {
    if (this.destroyed) return
    const zoom = this.currentZoom()
    const requests: CountryRequest[] = []
    if (this.selectedCountry !== null) {
      requests.push({ code: this.selectedCountry, allPages: zoom >= ALL_CITIES_MIN_ZOOM - 0.5 })
    }
    if (zoom >= CITY_DATA_MIN_ZOOM) {
      const visible = this.visibleCountries()
      visible.slice(0, 6).forEach(({ code }, index) => {
        if (code === this.selectedCountry) return
        requests.push({ code, allPages: zoom >= ALL_CITIES_MIN_ZOOM && index < 3 })
      })
    }
    this.catalog.want(requests)
  }

  /** Samples a grid of screen points; returns country codes ordered by how much of the view they fill. */
  private visibleCountries(): { code: string; hits: number }[] {
    if (this.countries === null) return []
    const canvas = this.scene.canvas
    const hits = new Map<string, number>()
    const columns = 9
    const rows = 7
    const point = new Cartesian2()
    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < rows; row++) {
        point.x = ((column + 0.5) / columns) * canvas.clientWidth
        point.y = ((row + 0.5) / rows) * canvas.clientHeight
        const code = this.shapeAt(point)?.code
        if (code === null || code === undefined) continue
        // The middle of the screen counts more: that is where the user is looking.
        const weight = column === 4 && row === 3 ? 4 : 1
        hits.set(code, (hits.get(code) ?? 0) + weight)
      }
    }
    return [...hits].map(([code, count]) => ({ code, hits: count })).sort((a, b) => b.hits - a.hits)
  }

  /** Countries without a Natural Earth outline (tiny territories): frame their known cities. */
  private flyToLoadedCities(code: string): void {
    const cities = this.catalog.citiesOf(code)
    if (cities.length === 0) {
      this.catalog.want([{ code, allPages: false }])
      window.setTimeout(() => {
        if (!this.destroyed && this.catalog.citiesOf(code).length > 0) this.flyToLoadedCities(code)
      }, 1500)
      return
    }
    const positions = cities.map((city) => Cartesian3.fromDegrees(city.longitude, city.latitude))
    const sphere = BoundingSphere.fromPoints(positions)
    this.widget.camera.flyToBoundingSphere(
      sphere,
      this.trackFlight({
        offset: new HeadingPitchRange(
          0,
          -CesiumMath.PI_OVER_TWO,
          Math.max(sphere.radius * 4, 60_000),
        ),
        duration: this.duration(2.2),
      }),
    )
  }

  // ---- Camera helpers -------------------------------------------------------------------

  currentZoom(): number {
    const canvas = this.scene.canvas
    const viewport = Math.min(canvas.clientHeight, canvas.clientWidth * 1.2)
    return zoomFromHeight(this.widget.camera.positionCartographic.height, viewport)
  }

  /** The point of the Earth in the middle of the screen, or null when looking past it. */
  private viewCenter(): Cartesian3 | null {
    const canvas = this.scene.canvas
    return (
      this.widget.camera.pickEllipsoid(
        new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2),
      ) ?? null
    )
  }

  /**
   * Camera height that shows the whole globe filling about 85 % of the viewport height on
   * desktop (or ≈92 % of the width on narrow portrait screens), with space around it.
   */
  private homeHeight(): number {
    const canvas = this.scene.canvas
    const frustum = this.widget.camera.frustum
    const fov = frustum instanceof PerspectiveFrustum ? (frustum.fov ?? Math.PI / 3) : Math.PI / 3
    const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1)
    const fovX = aspect >= 1 ? fov : 2 * Math.atan(Math.tan(fov / 2) * aspect)
    const fovY = aspect >= 1 ? 2 * Math.atan(Math.tan(fov / 2) / aspect) : fov
    const angularDiameter = Math.min(0.85 * fovY, 0.92 * fovX)
    return EARTH_RADIUS / Math.sin(angularDiameter / 2) - EARTH_RADIUS
  }

  private duration(seconds: number): number {
    return this.reducedMotion() ? 0 : seconds
  }

  private asMapCity(city: Destination): MapCity {
    return { ...city, rank: null, isCapital: false, isFeatured: false }
  }
}

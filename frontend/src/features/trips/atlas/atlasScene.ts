import '../../earth/cesiumBase.ts'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import {
  BoundingSphere,
  Cartesian3,
  Cartographic,
  CesiumWidget,
  Color,
  EllipsoidGeodesic,
  EllipsoidTerrainProvider,
  EllipsoidalOccluder,
  Ellipsoid,
  HeadingPitchRange,
  Material,
  Matrix4,
  PolylineCollection,
  SceneTransforms,
  Cartesian2,
  Math as CesiumMath,
} from 'cesium'
import {
  type CountryIndex,
  type FlatRing,
  densify,
  parseBorderLines,
  parseCountryShapes,
} from '../../earth/countryGeometry.ts'
import { createDayLayer, createSentinelLayer, disableIon } from '../../earth/imagery.ts'
import { createOpenTerrain, type TerrainHandle, terrainSourceCredits } from '../../earth/terrain.ts'
import countriesUrl from '../../earth/data/countries-50m.json?url'
import bordersUrl from '../../earth/data/borders-50m.json?url'

/**
 * The Travel Journal Atlas: a second, light CesiumWidget (the same engine as the Earth, no
 * other map library) showing real elevation (open AWS Terrain Tiles), Sentinel‑2 imagery
 * toned towards paper, Natural Earth borders, the countries the user has trips in, their
 * cities (HTML markers placed on the terrain) and each trip's route between its cities in
 * the trip's order. Renders only on change (requestRenderMode) and is destroyed on unmount.
 */

export interface AtlasStop {
  latitude: number
  longitude: number
}

export interface AtlasRoute {
  id: string
  /** Visited: a completed or ongoing trip; otherwise planned. */
  visited: boolean
  stops: AtlasStop[]
}

export interface AtlasCountry {
  code: string
  visited: boolean
}

export interface AtlasCallbacks {
  /** The elevation service failed: the atlas continues on the smooth ellipsoid. */
  onTerrainLost: () => void
  /** Country outlines are loaded (country flights are exact from now on). */
  onGeography: () => void
  /** The view changed: heading in degrees and the map centre (for the compass and coordinates). */
  onView: (view: AtlasView) => void
}

export interface AtlasView {
  heading: number
  latitude: number | null
  longitude: number | null
}

/** Real elevation, gently exaggerated so the relief reads at country scale. */
const VERTICAL_EXAGGERATION = 1.6
const PITCH = CesiumMath.toRadians(-52)
const BORDER = Color.fromCssColorString('#5b5440').withAlpha(0.45)
const VISITED_LINE = Color.fromCssColorString('#55683a')
const PLANNED_LINE = Color.fromCssColorString('#b07a2a')
/** Routes in a deep red-brown ink, so they stand apart from the olive and amber outlines. */
const ROUTE_VISITED = Color.fromCssColorString('#8c3b1f')
const ROUTE_PLANNED = Color.fromCssColorString('#8c3b1f').withAlpha(0.85)
const MIN_RANGE = 2_500
const MAX_RANGE = 9_000_000

interface MarkerItem {
  element: HTMLElement
  cartographic: Cartographic
  position: Cartesian3
  visible: boolean
}

export class AtlasScene {
  private readonly widget: CesiumWidget
  private readonly terrain: TerrainHandle
  private readonly layer: HTMLElement
  private readonly reducedMotion: () => boolean
  private readonly callbacks: AtlasCallbacks
  private readonly abort = new AbortController()
  private readonly borders = new PolylineCollection()
  private readonly outlines = new PolylineCollection()
  private readonly routes = new PolylineCollection()
  private readonly occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, Cartesian3.ZERO)
  private readonly scratch = new Cartesian2()
  private readonly cleanups: (() => void)[] = []
  private countries: CountryIndex | null = null
  private visited: AtlasCountry[] = []
  private markers: MarkerItem[] = []
  private pendingFocus: { code: string; points: AtlasStop[] } | null = null
  private destroyed = false
  private synced = false
  private viewKey = ''

  constructor(
    host: HTMLElement,
    markerLayer: HTMLElement,
    callbacks: AtlasCallbacks,
    reducedMotion: () => boolean,
  ) {
    this.layer = markerLayer
    this.callbacks = callbacks
    this.reducedMotion = reducedMotion
    disableIon()
    this.terrain = createOpenTerrain(() => this.dropTerrain())
    const touch = window.matchMedia('(pointer: coarse)').matches
    // Throws without WebGL: the React side shows the journal without the map then.
    this.widget = new CesiumWidget(host, {
      baseLayer: false,
      terrainProvider: this.terrain.provider,
      scene3DOnly: true,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      showRenderLoopErrors: false,
      skyBox: false,
      skyAtmosphere: false,
      contextOptions: { webgl: { alpha: true, premultipliedAlpha: true } },
      orderIndependentTranslucency: false,
      useBrowserRecommendedResolution: false,
      msaaSamples: 1,
    })
    this.widget.resolutionScale = Math.min(1, (touch ? 1.5 : 2) / (window.devicePixelRatio || 1))
    for (const credit of terrainSourceCredits()) this.widget.creditDisplay.addStaticCredit(credit)

    const scene = this.widget.scene
    scene.backgroundColor = Color.TRANSPARENT
    scene.verticalExaggeration = VERTICAL_EXAGGERATION
    if (scene.sun) scene.sun.show = false
    if (scene.moon) scene.moon.show = false
    scene.fog.enabled = true
    scene.fog.density = 0.00012
    const globe = scene.globe
    globe.baseColor = Color.fromCssColorString('#e6dcc4')
    globe.showGroundAtmosphere = false
    globe.enableLighting = false
    globe.depthTestAgainstTerrain = false
    globe.maximumScreenSpaceError = touch ? 2.4 : 1.8
    globe.tileCacheSize = 120

    // Paper tones: the satellite mosaic, desaturated and lifted, over the bundled day map.
    const day = createDayLayer()
    const sentinel = createSentinelLayer()
    for (const layer of [day, sentinel]) {
      layer.saturation = 0.42
      layer.brightness = 1.16
      layer.contrast = 0.92
      layer.gamma = 1.18
      layer.hue = 0.03
      scene.imageryLayers.add(layer)
    }

    const controller = scene.screenSpaceCameraController
    controller.minimumZoomDistance = MIN_RANGE
    controller.maximumZoomDistance = MAX_RANGE
    controller.inertiaSpin = 0.7
    controller.inertiaZoom = 0.6

    scene.primitives.add(this.borders)
    scene.primitives.add(this.outlines)
    scene.primitives.add(this.routes)

    const remove = scene.postRender.addEventListener(() => {
      this.placeMarkers()
      this.reportView()
    })
    this.cleanups.push(remove)
    // Tiles arriving change the height under a marker: place them again.
    const tiles = globe.tileLoadProgressEvent.addEventListener(() => scene.requestRender())
    this.cleanups.push(tiles)

    this.widget.camera.setView({
      destination: Cartesian3.fromDegrees(20, 30, 12_000_000),
    })
    void this.loadGeography()
  }

  /** The countries with trips; outlines are drawn once the shapes are loaded. */
  setCountries(countries: AtlasCountry[]): void {
    this.visited = countries
    this.drawOutlines()
  }

  setRoutes(routes: AtlasRoute[]): void {
    this.routes.removeAll()
    for (const route of routes) {
      for (let i = 1; i < route.stops.length; i++) {
        const from = route.stops[i - 1]
        const to = route.stops[i]
        if (from === undefined || to === undefined) continue
        const positions = legPositions(from, to)
        if (positions.length < 2) continue
        this.routes.add({
          positions,
          width: 3.2,
          material: route.visited
            ? Material.fromType('Color', { color: ROUTE_VISITED })
            : Material.fromType('PolylineDash', {
                color: ROUTE_PLANNED,
                gapColor: Color.TRANSPARENT,
                dashLength: 16,
              }),
        })
      }
    }
    this.widget.scene.requestRender()
  }

  /** Picks up the marker elements React rendered into the marker layer. */
  syncMarkers(): void {
    for (const item of this.markers) item.element.style.display = ''
    const elements = [...this.layer.querySelectorAll<HTMLElement>('[data-atlas-lon]')]
    const known = new Set(this.markers.map((item) => item.element))
    // A city added while the atlas is open lands with a small animation (not the first ones).
    if (this.synced) {
      for (const element of elements) {
        if (known.has(element)) continue
        element.classList.add('ja-marker-new')
        window.setTimeout(() => element.classList.remove('ja-marker-new'), 2400)
      }
    }
    this.synced = true
    this.markers = elements.map((element) => {
      const lon = Number(element.dataset.atlasLon)
      const lat = Number(element.dataset.atlasLat)
      element.style.display = 'none'
      return {
        element,
        cartographic: Cartographic.fromDegrees(lon, lat),
        position: Cartesian3.fromDegrees(lon, lat),
        visible: false,
      }
    })
    this.widget.scene.requestRender()
  }

  /** Flies to a country (its main landmass and the cities the user has there). */
  focusCountry(code: string, points: AtlasStop[], animate = true): void {
    if (this.destroyed) return
    const corners: Cartesian3[] = points.map((point) =>
      Cartesian3.fromDegrees(point.longitude, point.latitude),
    )
    const shape = this.countries?.get(code) ?? null
    if (shape !== null && this.countries !== null) {
      const box = this.countries.focusRectangle(shape)
      const east = box.east < box.west ? box.east + 360 : box.east
      corners.push(
        Cartesian3.fromDegrees(box.west, box.south),
        Cartesian3.fromDegrees(east, box.north),
        Cartesian3.fromDegrees(box.west, box.north),
        Cartesian3.fromDegrees(east, box.south),
      )
    } else if (this.countries === null) {
      // Outlines still loading: fly to the cities now, refine once the country is known.
      this.pendingFocus = { code, points }
    }
    if (corners.length === 0) return
    const sphere = BoundingSphere.fromPoints(corners)
    const range = Math.min(MAX_RANGE, Math.max(sphere.radius * 1.75, 90_000))
    this.terrain.prefetch(...centre(points))
    this.widget.camera.flyToBoundingSphere(sphere, {
      offset: new HeadingPitchRange(0, PITCH, range),
      duration: animate && !this.reducedMotion() ? 2.2 : 0,
    })
  }

  /** Brings a city closer (a click on its marker), keeping the tilted view. */
  focusCity(stop: AtlasStop): void {
    if (this.destroyed) return
    this.terrain.prefetch(stop.longitude, stop.latitude)
    const range = Math.min(this.cameraRange(), 160_000)
    this.widget.camera.flyToBoundingSphere(
      new BoundingSphere(Cartesian3.fromDegrees(stop.longitude, stop.latitude), 1),
      {
        offset: new HeadingPitchRange(this.widget.camera.heading, PITCH, range),
        duration: this.reducedMotion() ? 0 : 1.4,
      },
    )
  }

  zoom(factor: number): void {
    const camera = this.widget.camera
    const range = this.cameraRange()
    const amount = range * (1 - factor)
    camera.moveForward(Math.max(-MAX_RANGE, Math.min(amount, range - MIN_RANGE)))
    this.widget.scene.requestRender()
  }

  /** Turns the view by `degrees` around the point at the centre of the map. */
  rotate(degrees: number): void {
    const camera = this.widget.camera
    const target = this.centrePoint()
    if (target === undefined) return
    const range = Cartesian3.distance(camera.positionWC, target)
    camera.lookAt(
      target,
      new HeadingPitchRange(camera.heading + CesiumMath.toRadians(degrees), camera.pitch, range),
    )
    camera.lookAtTransform(Matrix4.IDENTITY)
    this.widget.scene.requestRender()
  }

  /** Turns the map back to north up. */
  resetNorth(): void {
    this.rotate(-CesiumMath.toDegrees(this.widget.camera.heading))
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.abort.abort()
    for (const cleanup of this.cleanups) cleanup()
    for (const item of this.markers) item.element.style.display = 'none'
    this.markers = []
    this.terrain.destroy()
    this.widget.destroy()
  }

  private cameraRange(): number {
    const target = this.centrePoint()
    const camera = this.widget.camera
    return target === undefined
      ? camera.positionCartographic.height
      : Cartesian3.distance(camera.positionWC, target)
  }

  private centrePoint(): Cartesian3 | undefined {
    const canvas = this.widget.scene.canvas
    const centreOfView = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2)
    const ray = this.widget.camera.getPickRay(centreOfView)
    if (ray === undefined) return undefined
    return (
      this.widget.scene.globe.pick(ray, this.widget.scene) ??
      this.widget.camera.pickEllipsoid(centreOfView)
    )
  }

  private reportView(): void {
    const camera = this.widget.camera
    const centre = this.centrePoint()
    const carto = centre === undefined ? undefined : Cartographic.fromCartesian(centre)
    const view: AtlasView = {
      heading: CesiumMath.toDegrees(camera.heading),
      latitude: carto === undefined ? null : CesiumMath.toDegrees(carto.latitude),
      longitude: carto === undefined ? null : CesiumMath.toDegrees(carto.longitude),
    }
    const key = `${view.heading.toFixed(0)}|${view.latitude?.toFixed(2)}|${view.longitude?.toFixed(2)}`
    if (key === this.viewKey) return
    this.viewKey = key
    this.callbacks.onView(view)
  }

  private placeMarkers(): void {
    if (this.destroyed) return
    const scene = this.widget.scene
    this.occluder.cameraPosition = scene.camera.positionWC
    for (const item of this.markers) {
      const height = scene.globe.getHeight(item.cartographic) ?? 0
      Cartesian3.fromRadians(
        item.cartographic.longitude,
        item.cartographic.latitude,
        height,
        Ellipsoid.WGS84,
        item.position,
      )
      const screen = this.occluder.isPointVisible(item.position)
        ? SceneTransforms.worldToWindowCoordinates(scene, item.position, this.scratch)
        : undefined
      const outside =
        screen === undefined ||
        screen.x < -40 ||
        screen.y < -20 ||
        screen.x > scene.canvas.clientWidth + 40 ||
        screen.y > scene.canvas.clientHeight + 20
      if (screen === undefined || outside) {
        if (item.visible) {
          item.element.style.display = 'none'
          item.visible = false
        }
        continue
      }
      item.element.style.transform = `translate3d(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px, 0)`
      if (!item.visible) {
        item.element.style.display = ''
        item.visible = true
      }
    }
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
      for (const line of parseBorderLines(bordersJson)) {
        this.borders.add({
          positions: Cartesian3.fromDegreesArray(densify(line)),
          width: 0.8,
          material: Material.fromType('Color', { color: BORDER }),
        })
      }
      this.drawOutlines()
      this.callbacks.onGeography()
      if (this.pendingFocus !== null) {
        const { code, points } = this.pendingFocus
        this.pendingFocus = null
        this.focusCountry(code, points)
      }
    } catch {
      // Without outlines the terrain, cities and routes still work.
    }
  }

  private drawOutlines(): void {
    if (this.destroyed) return
    this.outlines.removeAll()
    if (this.countries !== null) {
      for (const country of this.visited) {
        const shape = this.countries.get(country.code)
        if (shape === null) continue
        for (const polygon of shape.polygons) {
          const outline = polygon[0]
          if (outline === undefined) continue
          const ring: FlatRing = [...outline, outline[0] ?? 0, outline[1] ?? 0]
          this.outlines.add({
            positions: Cartesian3.fromDegreesArray(densify(ring)),
            width: country.visited ? 1.8 : 1.3,
            // Cesium destroys a polyline's material with it: one material per line.
            material: country.visited
              ? Material.fromType('Color', { color: VISITED_LINE })
              : Material.fromType('PolylineDash', {
                  color: PLANNED_LINE,
                  gapColor: Color.TRANSPARENT,
                  dashLength: 10,
                }),
          })
        }
      }
    }
    this.widget.scene.requestRender()
  }

  private dropTerrain(): void {
    if (this.destroyed) return
    this.widget.scene.terrainProvider = new EllipsoidTerrainProvider()
    this.callbacks.onTerrainLost()
  }
}

function centre(points: AtlasStop[]): [number, number] {
  if (points.length === 0) return [0, 0]
  const lon = points.reduce((sum, point) => sum + point.longitude, 0) / points.length
  const lat = points.reduce((sum, point) => sum + point.latitude, 0) / points.length
  return [lon, lat]
}

/** A leg between two cities: the geodesic, lifted a little in the middle so it reads as a route. */
function legPositions(from: AtlasStop, to: AtlasStop): Cartesian3[] {
  const geodesic = new EllipsoidGeodesic(
    Cartographic.fromDegrees(from.longitude, from.latitude),
    Cartographic.fromDegrees(to.longitude, to.latitude),
  )
  const distance = geodesic.surfaceDistance
  if (!(distance > 1)) return []
  const peak = Math.min(120_000, Math.max(3_000, distance * 0.06))
  const samples = 48
  const positions: Cartesian3[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const point = geodesic.interpolateUsingFraction(t)
    positions.push(
      Cartesian3.fromRadians(point.longitude, point.latitude, Math.sin(Math.PI * t) * peak),
    )
  }
  return positions
}

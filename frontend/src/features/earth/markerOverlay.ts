import {
  Cartesian2,
  Cartesian3,
  EllipsoidalOccluder,
  Ellipsoid,
  SceneTransforms,
  type Scene,
} from 'cesium'
import type { MapCity } from './cityCatalog.ts'
import type { CountryShape } from './countryGeometry.ts'
import {
  cityMinZoom,
  cityPriority,
  COUNTRY_LABEL_MAX_ZOOM,
  countryLabelMinZoom,
  countryLabelPriority,
  isWithinZoom,
  SELECTED_COUNTRY_BOOST,
  VISIBLE_BONUS,
} from './lod.ts'

/**
 * City and country labels drawn as HTML on top of the WebGL canvas (crisp text, CSS
 * styling, real buttons for clicks). Every rendered frame:
 *
 * 1. Level of detail: only cities and country names allowed at the current zoom are
 *    candidates (see lod.ts).
 * 2. Horizon culling: anything behind the Earth is hidden. Hidden markers get
 *    `display: none`, so they can never be clicked.
 * 3. Screen-space decluttering: candidates are placed in priority order (capital,
 *    featured, population rank); one that would overlap an already placed label is hidden.
 *    A city hidden by another city is remembered in that city's cluster ("+3"), which
 *    opens a menu listing them, so every destination stays reachable.
 *
 * The layer is aria-hidden and its buttons are not in the tab order: keyboard and screen
 * reader users reach the same cities through the search/results panel.
 */

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

interface CityMarker {
  city: MapCity
  position: Cartesian3
  root: HTMLDivElement
  label: HTMLButtonElement
  count: HTMLButtonElement
  width: number
  visible: boolean
  /** Cities hidden behind this one in the current frame. */
  cluster: MapCity[]
}

interface CountryLabel {
  shape: CountryShape
  code: string | null
  position: Cartesian3
  element: HTMLButtonElement
  width: number
  visible: boolean
}

interface Candidate {
  priority: number
  marker: CityMarker | null
  country: CountryLabel | null
}

export interface OverlayCallbacks {
  onCityClick: (city: MapCity) => void
  onCountryClick: (shape: CountryShape) => void
  onClusterClick: (anchor: MapCity, cities: MapCity[], x: number, y: number) => void
}

const CITY_DOT_RADIUS = 7
const CITY_LABEL_HEIGHT = 20
const CITY_PADDING = 3
const EDGE_MARGIN = 4

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export class MarkerOverlay {
  private readonly layer: HTMLDivElement
  private readonly scene: Scene
  private readonly callbacks: OverlayCallbacks
  private readonly cityMarkers = new Map<string, CityMarker>()
  private countryLabels: CountryLabel[] = []
  private readonly occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, Cartesian3.ZERO)
  private readonly scratch = new Cartesian2()
  private countryNames = new Map<string, string>()
  private selectedCityId: string | null = null
  private selectedCountry: string | null = null
  private enabled = true
  private featuredBoost = 0

  constructor(layer: HTMLDivElement, scene: Scene, callbacks: OverlayCallbacks) {
    this.layer = layer
    this.scene = scene
    this.callbacks = callbacks
    // Labels are clickable, but the mouse wheel over a label must still zoom the Earth:
    // the wheel event is handed on to the globe's canvas (Cesium listens there).
    layer.addEventListener('wheel', this.forwardWheel, { passive: false })
  }

  private readonly forwardWheel = (event: WheelEvent) => {
    if (event.target === this.layer) return
    event.preventDefault()
    this.scene.canvas.dispatchEvent(new WheelEvent('wheel', event))
  }

  setCountryShapes(shapes: CountryShape[]): void {
    for (const label of this.countryLabels) label.element.remove()
    this.countryLabels = shapes.map((shape) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.tabIndex = -1
      element.className = 'earth-country-label'
      element.style.display = 'none'
      element.textContent = this.displayName(shape)
      element.addEventListener('click', () => this.callbacks.onCountryClick(shape))
      this.layer.append(element)
      return {
        shape,
        code: shape.code,
        position: Cartesian3.fromDegrees(shape.labelLon, shape.labelLat),
        element,
        width: 0,
        visible: false,
      }
    })
  }

  /** Backend names ("Türkiye") are preferred over Natural Earth's ("Turkey"). */
  setCountryNames(names: Map<string, string>): void {
    this.countryNames = names
    for (const label of this.countryLabels) {
      const text = this.displayName(label.shape)
      if (label.element.textContent !== text) {
        label.element.textContent = text
        label.width = 0
      }
    }
  }

  setSelection(cityId: string | null, countryCode: string | null): void {
    this.selectedCityId = cityId
    this.selectedCountry = countryCode
    for (const marker of this.cityMarkers.values()) {
      marker.root.classList.toggle('is-selected', marker.city.id === cityId)
    }
  }

  /** Adds markers for cities not seen before (DOM elements are created lazily, once). */
  syncCities(cities: Iterable<MapCity>): void {
    for (const city of cities) {
      const marker = this.cityMarkers.get(city.id)
      if (marker === undefined) {
        this.cityMarkers.set(city.id, this.createCityMarker(city))
      } else {
        marker.city = city
        this.applyKind(marker)
      }
    }
  }

  /** Off on HOME and the dashboard: the globe is shown there without labels. */
  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return
    this.enabled = enabled
    if (enabled) return
    for (const marker of this.cityMarkers.values()) this.hideCity(marker)
    for (const label of this.countryLabels) this.hideCountry(label)
  }

  /** Featured destinations appear this much earlier (Explore's glowing markers). */
  setFeaturedBoost(boost: number): void {
    this.featuredBoost = boost
  }

  /** Lays out every label for the current camera; called after each rendered frame. */
  update(zoom: number): void {
    if (!this.enabled) return
    const canvas = this.scene.canvas
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    this.occluder.cameraPosition = this.scene.camera.positionWC
    const canvasBox = canvas.getBoundingClientRect()

    const candidates: Candidate[] = []
    for (const marker of this.cityMarkers.values()) {
      const isSelected = marker.city.id === this.selectedCityId
      let threshold = cityMinZoom(marker.city)
      if (marker.city.countryCode === this.selectedCountry) threshold -= SELECTED_COUNTRY_BOOST
      if (marker.city.isFeatured) threshold -= this.featuredBoost
      if (isSelected || isWithinZoom(zoom, threshold, marker.visible)) {
        const priority = isSelected ? -100 : cityPriority(marker.city)
        candidates.push({
          priority: priority - (marker.visible ? VISIBLE_BONUS : 0),
          marker,
          country: null,
        })
      } else if (marker.visible) {
        this.hideCity(marker)
      }
    }
    for (const label of this.countryLabels) {
      const isSelected = label.code !== null && label.code === this.selectedCountry
      const inRange =
        zoom < COUNTRY_LABEL_MAX_ZOOM &&
        (isSelected || isWithinZoom(zoom, countryLabelMinZoom(label.shape.minLabel), label.visible))
      if (inRange) {
        const priority = isSelected ? 0 : countryLabelPriority(label.shape.minLabel)
        candidates.push({
          priority: priority - (label.visible ? VISIBLE_BONUS : 0),
          marker: null,
          country: label,
        })
      } else if (label.visible) {
        this.hideCountry(label)
      }
    }
    candidates.sort((a, b) => a.priority - b.priority)

    // Floating panels, controls and the attribution count as already placed: labels never
    // hide underneath them (the selected city is exempt so it is always visible).
    const obstacles: Box[] = [
      ...document.querySelectorAll('[data-earth-obstacle], .cesium-widget-credits'),
    ]
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => ({
        left: rect.left - canvasBox.left,
        right: rect.right - canvasBox.left,
        top: rect.top - canvasBox.top,
        bottom: rect.bottom - canvasBox.top,
      }))
    const placed: { box: Box; marker: CityMarker | null }[] = []
    const isCovered = (box: Box) => obstacles.some((obstacle) => overlaps(obstacle, box))
    for (const candidate of candidates) {
      const position = candidate.marker?.position ?? candidate.country?.position
      if (position === undefined) continue
      const screen = this.occluder.isPointVisible(position)
        ? SceneTransforms.worldToWindowCoordinates(this.scene, position, this.scratch)
        : undefined
      const onScreen =
        screen !== undefined &&
        screen.x > -EDGE_MARGIN &&
        screen.y > -EDGE_MARGIN &&
        screen.x < width + EDGE_MARGIN &&
        screen.y < height + EDGE_MARGIN

      if (candidate.marker !== null) {
        const marker = candidate.marker
        marker.cluster = []
        if (!onScreen || screen === undefined) {
          this.hideCity(marker)
          continue
        }
        if (marker.width === 0) this.measureCity(marker)
        const box: Box = {
          left: screen.x - CITY_DOT_RADIUS - CITY_PADDING,
          right: screen.x + marker.width + CITY_PADDING,
          top: screen.y - CITY_LABEL_HEIGHT / 2 - CITY_PADDING,
          bottom: screen.y + CITY_LABEL_HEIGHT / 2 + CITY_PADDING,
        }
        if (marker.city.id !== this.selectedCityId && isCovered(box)) {
          this.hideCity(marker)
          continue
        }
        const blocker = placed.find((item) => overlaps(item.box, box))
        if (blocker !== undefined) {
          blocker.marker?.cluster.push(marker.city)
          this.hideCity(marker)
          continue
        }
        placed.push({ box, marker })
        this.showCity(marker, screen.x, screen.y)
      } else if (candidate.country !== null) {
        const label = candidate.country
        if (!onScreen || screen === undefined) {
          this.hideCountry(label)
          continue
        }
        if (label.width === 0) this.measureCountry(label)
        const box: Box = {
          left: screen.x - label.width / 2 - 4,
          right: screen.x + label.width / 2 + 4,
          top: screen.y - 10,
          bottom: screen.y + 10,
        }
        if (isCovered(box) || placed.some((item) => overlaps(item.box, box))) {
          this.hideCountry(label)
          continue
        }
        placed.push({ box, marker: null })
        this.showCountry(label, screen.x, screen.y)
      }
    }

    for (const item of placed) {
      const marker = item.marker
      if (marker === null) continue
      const count = marker.cluster.length
      marker.count.hidden = count === 0
      if (count > 0) marker.count.textContent = `+${count}`
    }
  }

  destroy(): void {
    this.layer.removeEventListener('wheel', this.forwardWheel)
    this.layer.replaceChildren()
    this.cityMarkers.clear()
    this.countryLabels = []
  }

  private displayName(shape: CountryShape): string {
    return (shape.code !== null ? this.countryNames.get(shape.code) : undefined) ?? shape.name
  }

  private createCityMarker(city: MapCity): CityMarker {
    const root = document.createElement('div')
    root.className = 'earth-city'
    root.style.display = 'none'

    const label = document.createElement('button')
    label.type = 'button'
    label.tabIndex = -1
    label.className = 'earth-city-button'
    const dot = document.createElement('span')
    dot.className = 'earth-city-dot'
    const text = document.createElement('span')
    text.className = 'earth-city-name'
    text.textContent = city.name
    label.append(dot, text)

    const count = document.createElement('button')
    count.type = 'button'
    count.tabIndex = -1
    count.className = 'earth-city-count'
    count.hidden = true

    root.append(label, count)
    this.layer.append(root)

    const marker: CityMarker = {
      city,
      position: Cartesian3.fromDegrees(city.longitude, city.latitude),
      root,
      label,
      count,
      width: 0,
      visible: false,
      cluster: [],
    }
    label.addEventListener('click', () => this.callbacks.onCityClick(marker.city))
    count.addEventListener('click', () => {
      const rect = count.getBoundingClientRect()
      this.callbacks.onClusterClick(marker.city, [...marker.cluster], rect.left, rect.bottom)
    })
    this.applyKind(marker)
    marker.root.classList.toggle('is-selected', city.id === this.selectedCityId)
    return marker
  }

  private applyKind(marker: CityMarker): void {
    const kind = marker.city.isCapital ? 'capital' : marker.city.isFeatured ? 'featured' : 'city'
    if (marker.root.dataset.kind !== kind) marker.root.dataset.kind = kind
  }

  private measureCity(marker: CityMarker): void {
    const wasHidden = marker.root.style.display === 'none'
    if (wasHidden) {
      marker.root.style.visibility = 'hidden'
      marker.root.style.display = ''
    }
    marker.width = marker.label.offsetWidth || marker.city.name.length * 7 + 20
    if (wasHidden) {
      marker.root.style.display = 'none'
      marker.root.style.visibility = ''
    }
  }

  private measureCountry(label: CountryLabel): void {
    const wasHidden = label.element.style.display === 'none'
    if (wasHidden) {
      label.element.style.visibility = 'hidden'
      label.element.style.display = ''
    }
    label.width = label.element.offsetWidth || (label.element.textContent?.length ?? 8) * 8
    if (wasHidden) {
      label.element.style.display = 'none'
      label.element.style.visibility = ''
    }
  }

  private showCity(marker: CityMarker, x: number, y: number): void {
    marker.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
    if (!marker.visible) {
      marker.root.style.display = ''
      marker.visible = true
    }
  }

  private hideCity(marker: CityMarker): void {
    if (!marker.visible) return
    marker.root.style.display = 'none'
    marker.visible = false
  }

  private showCountry(label: CountryLabel, x: number, y: number): void {
    label.element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`
    if (!label.visible) {
      label.element.style.display = ''
      label.visible = true
    }
  }

  private hideCountry(label: CountryLabel): void {
    if (!label.visible) return
    label.element.style.display = 'none'
    label.visible = false
  }
}

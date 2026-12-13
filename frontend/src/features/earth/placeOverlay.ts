import {
  Cartesian2,
  Cartesian3,
  EllipsoidalOccluder,
  Ellipsoid,
  SceneTransforms,
  type Scene,
} from 'cesium'
import type { Place } from '../destinations/media.ts'
import {
  createPlaceMarker,
  declutter,
  type ScreenMarker,
  setMarkerSelected,
} from '../destinations/placeMarkers.ts'

interface PlaceElement {
  place: Place
  position: Cartesian3
  element: HTMLButtonElement
  visible: boolean
}

/**
 * The places of the selected destination (Places tab) as orange markers on the 3D Earth.
 * HTML on top of the canvas like the dashboard pins, positioned after every rendered frame,
 * hidden behind the horizon and decluttered so markers never pile up.
 */
export class PlaceOverlay {
  private readonly scene: Scene
  private readonly layer: HTMLElement
  private readonly onPick: (id: string) => void
  private readonly occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, Cartesian3.ZERO)
  private readonly scratch = new Cartesian2()
  private items: PlaceElement[] = []
  private selectedId: string | null = null
  private enabled = false

  constructor(scene: Scene, layer: HTMLElement, onPick: (id: string) => void) {
    this.scene = scene
    this.layer = layer
    this.onPick = onPick
  }

  /** Replaces the markers (only places with real coordinates ever reach this). */
  setPlaces(places: Place[], selectedId: string | null): void {
    const same =
      places.length === this.items.length &&
      places.every((place, index) => this.items[index]?.place.id === place.id)
    if (!same) {
      for (const item of this.items) item.element.remove()
      this.items = places.map((place) => {
        const element = createPlaceMarker(place, this.onPick)
        element.style.display = 'none'
        this.layer.append(element)
        return {
          place,
          position: Cartesian3.fromDegrees(place.longitude, place.latitude),
          element,
          visible: false,
        }
      })
    }
    this.selectedId = selectedId
    for (const item of this.items) setMarkerSelected(item.element, item.place.id === selectedId)
    this.scene.requestRender()
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) for (const item of this.items) this.hide(item)
    this.scene.requestRender()
  }

  update(): void {
    if (!this.enabled || this.items.length === 0) return
    this.occluder.cameraPosition = this.scene.camera.positionWC
    const onScreen: ScreenMarker[] = []
    for (const item of this.items) {
      const screen = this.occluder.isPointVisible(item.position)
        ? SceneTransforms.worldToWindowCoordinates(this.scene, item.position, this.scratch)
        : undefined
      if (screen === undefined) {
        this.hide(item)
        continue
      }
      item.element.style.transform = `translate3d(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px, 0)`
      if (!item.visible) {
        item.element.style.display = ''
        item.visible = true
      }
      onScreen.push({
        element: item.element,
        x: screen.x,
        y: screen.y,
        selected: item.place.id === this.selectedId,
      })
    }
    declutter(onScreen)
  }

  destroy(): void {
    for (const item of this.items) item.element.remove()
    this.items = []
  }

  private hide(item: PlaceElement): void {
    if (!item.visible) return
    item.element.style.display = 'none'
    item.visible = false
  }
}

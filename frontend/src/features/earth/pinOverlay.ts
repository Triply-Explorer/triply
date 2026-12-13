import {
  Cartesian2,
  Cartesian3,
  EllipsoidalOccluder,
  Ellipsoid,
  SceneTransforms,
  type Scene,
} from 'cesium'

/**
 * Orange map pins on the dashboard globe (the user's saved destinations, reference 3).
 * HTML on top of the canvas, positioned after every rendered frame and hidden behind the
 * horizon. Pins are shortcuts for pointer users; the same places are buttons in the Saved
 * card, so the layer stays out of the tab order.
 */
export interface EarthPin {
  id: string
  name: string
  latitude: number
  longitude: number
}

interface PinElement {
  pin: EarthPin
  position: Cartesian3
  element: HTMLButtonElement
  visible: boolean
}

export class PinOverlay {
  private readonly scene: Scene
  private readonly layer: HTMLElement
  private readonly onClick: (pin: EarthPin) => void
  private readonly occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, Cartesian3.ZERO)
  private readonly scratch = new Cartesian2()
  private pins: PinElement[] = []
  private enabled = false

  constructor(scene: Scene, layer: HTMLElement, onClick: (pin: EarthPin) => void) {
    this.scene = scene
    this.layer = layer
    this.onClick = onClick
  }

  setPins(pins: EarthPin[]): void {
    for (const item of this.pins) item.element.remove()
    this.pins = pins.map((pin) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.tabIndex = -1
      element.className = 'earth-pin'
      element.title = pin.name
      element.style.display = 'none'
      element.addEventListener('click', () => this.onClick(pin))
      this.layer.append(element)
      return {
        pin,
        position: Cartesian3.fromDegrees(pin.longitude, pin.latitude),
        element,
        visible: false,
      }
    })
    this.scene.requestRender()
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) for (const item of this.pins) this.hide(item)
    this.scene.requestRender()
  }

  update(): void {
    if (!this.enabled) return
    this.occluder.cameraPosition = this.scene.camera.positionWC
    for (const item of this.pins) {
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
    }
  }

  destroy(): void {
    for (const item of this.pins) item.element.remove()
    this.pins = []
  }

  private hide(item: PinElement): void {
    if (!item.visible) return
    item.element.style.display = 'none'
    item.visible = false
  }
}

import {
  Cartesian2,
  Cartesian3,
  Color,
  Material,
  PolylineCollection,
  SceneTransforms,
  type Scene,
} from 'cesium'

/**
 * The HOME flight route (reference 1): a dashed orange arc that rises off the Earth on both
 * sides, with a small plane flying along it. The arc is a real 3D line, so the globe hides
 * what is behind it; the plane is an HTML element moved along the projected route, so it
 * costs no WebGL frames while the camera stands still.
 */

const ROUTE_COLOR = Color.fromCssColorString('#ff740f')
const SAMPLES = 120
/** Great-circle route from the Pacific, over the Caribbean, towards Europe. */
const FROM = { longitude: -128, latitude: 2 }
const TO = { longitude: -6, latitude: 47 }
const LOW_ALTITUDE = 260_000
const HIGH_ALTITUDE = 2_300_000
const FLIGHT_SECONDS = 16
/** The plane's position when motion is reduced (near the end, as in the reference). */
const STATIC_PROGRESS = 0.9
const SPHERE_RADIUS = 6_356_000

function toCartesian(longitude: number, latitude: number): Cartesian3 {
  return Cartesian3.fromDegrees(longitude, latitude, 0)
}

/** Points along the great circle, lifted high at both ends and low in the middle. */
function routePositions(): Cartesian3[] {
  const a = Cartesian3.normalize(toCartesian(FROM.longitude, FROM.latitude), new Cartesian3())
  const b = Cartesian3.normalize(toCartesian(TO.longitude, TO.latitude), new Cartesian3())
  const angle = Cartesian3.angleBetween(a, b)
  const positions: Cartesian3[] = []
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES
    // Spherical interpolation between the two directions.
    const wa = Math.sin((1 - t) * angle) / Math.sin(angle)
    const wb = Math.sin(t * angle) / Math.sin(angle)
    const direction = Cartesian3.add(
      Cartesian3.multiplyByScalar(a, wa, new Cartesian3()),
      Cartesian3.multiplyByScalar(b, wb, new Cartesian3()),
      new Cartesian3(),
    )
    Cartesian3.normalize(direction, direction)
    const lift = Math.pow(Math.abs(2 * t - 1), 2.2)
    const altitude = LOW_ALTITUDE + (HIGH_ALTITUDE - LOW_ALTITUDE) * lift
    positions.push(Cartesian3.multiplyByScalar(direction, 6_371_000 + altitude, direction))
  }
  return positions
}

/** True when the line from the camera to `point` passes through the Earth. */
function hiddenByEarth(camera: Cartesian3, point: Cartesian3): boolean {
  const toPoint = Cartesian3.subtract(point, camera, new Cartesian3())
  const length = Cartesian3.magnitude(toPoint)
  Cartesian3.divideByScalar(toPoint, length, toPoint)
  const b = Cartesian3.dot(camera, toPoint)
  const c = Cartesian3.magnitudeSquared(camera) - SPHERE_RADIUS * SPHERE_RADIUS
  const discriminant = b * b - c
  if (discriminant <= 0) return false
  const near = -b - Math.sqrt(discriminant)
  return near > 0 && near < length
}

const PLANE_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(90 32 32)">
<path d="M32 4c2.6 0 4 2.4 4 5.6V24l22 12.6v5.2L36 35v12.4l7 5v4.2l-11-3.2-11 3.2v-4.2l7-5V35L6 41.8v-5.2L28 24V9.6C28 6.4 29.4 4 32 4z" fill="#fff"/>
<path d="M28 50.6 21 55.4v1.2l11-3.2 11 3.2v-1.2l-7-4.8z" fill="#ff740f"/>
<path d="M14 33.5l-3 1.7v4.4l3-1zM50 33.5l3 1.7v4.4l-3-1z" fill="#f46100"/>
<path d="M32 4c2.6 0 4 2.4 4 5.6V24l-4 1-4-1V9.6C28 6.4 29.4 4 32 4z" fill="#e8eef6"/>
</g></svg>`

export class HomeRoute {
  private readonly scene: Scene
  private readonly lines = new PolylineCollection()
  private readonly positions = routePositions()
  private readonly plane: HTMLDivElement
  private readonly reducedMotion: () => boolean
  private readonly scratch = new Cartesian2()
  private readonly scratchAhead = new Cartesian2()
  private visible = false
  private frame = 0
  private startTime = 0
  private lastStep = 0

  constructor(scene: Scene, layer: HTMLElement, reducedMotion: () => boolean) {
    this.scene = scene
    this.reducedMotion = reducedMotion
    this.lines.add({
      positions: this.positions,
      width: 3,
      material: Material.fromType('PolylineDash', {
        color: ROUTE_COLOR,
        gapColor: Color.TRANSPARENT,
        dashLength: 18,
      }),
    })
    this.lines.show = false
    scene.primitives.add(this.lines)

    this.plane = document.createElement('div')
    this.plane.className = 'earth-route-plane'
    this.plane.innerHTML = PLANE_SVG
    this.plane.style.display = 'none'
    layer.append(this.plane)
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return
    this.visible = visible
    this.lines.show = visible
    this.scene.requestRender()
    cancelAnimationFrame(this.frame)
    this.frame = 0
    if (!visible) {
      this.plane.style.display = 'none'
      return
    }
    this.startTime = performance.now()
    this.tick()
  }

  /** Places the plane again (the camera moved). */
  update(): void {
    if (this.visible && this.frame === 0) this.placePlane(this.progress(performance.now()))
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    this.plane.remove()
    if (!this.scene.isDestroyed()) this.scene.primitives.remove(this.lines)
  }

  private progress(now: number): number {
    if (this.reducedMotion()) return STATIC_PROGRESS
    return ((((now - this.startTime) / 1000 / FLIGHT_SECONDS) % 1) + 1) % 1
  }

  /** About 30 position updates per second: smooth for a small plane, light on the CPU. */
  private readonly tick = () => {
    this.frame = 0
    if (!this.visible) return
    const now = performance.now()
    if (now - this.lastStep >= 30) {
      this.lastStep = now
      this.placePlane(this.progress(now))
    }
    if (!this.reducedMotion()) this.frame = requestAnimationFrame(this.tick)
  }

  private placePlane(progress: number): void {
    const last = this.positions.length - 1
    const exact = progress * last
    const index = Math.min(Math.floor(exact), last - 1)
    const fraction = exact - index
    const a = this.positions[index]
    const b = this.positions[index + 1]
    if (a === undefined || b === undefined) return
    const point = Cartesian3.lerp(a, b, fraction, new Cartesian3())
    const ahead = this.positions[Math.min(index + 3, last)] ?? b
    const camera = this.scene.camera.positionWC
    const screen = SceneTransforms.worldToWindowCoordinates(this.scene, point, this.scratch)
    const screenAhead = SceneTransforms.worldToWindowCoordinates(
      this.scene,
      ahead,
      this.scratchAhead,
    )
    if (screen === undefined || screenAhead === undefined || hiddenByEarth(camera, point)) {
      this.plane.style.display = 'none'
      return
    }
    const angle = Math.atan2(screenAhead.y - screen.y, screenAhead.x - screen.x)
    // Fade in after take-off and out before the end of the loop.
    const fade = Math.min(1, progress / 0.06, (1 - progress) / 0.06)
    this.plane.style.display = ''
    this.plane.style.opacity = this.reducedMotion() ? '1' : fade.toFixed(2)
    this.plane.style.transform = `translate3d(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px, 0) rotate(${angle.toFixed(3)}rad)`
  }
}

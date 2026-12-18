import {
  Cartesian3,
  Color,
  Ellipsoid,
  Material,
  NearFarScalar,
  PointPrimitiveCollection,
  PolylineCollection,
  type Scene,
} from 'cesium'

/**
 * The user's trips as glowing arcs on the dashboard globe: one arc per leg between two
 * consecutive cities, lifted off the surface in proportion to its length, with a dot on every
 * stop. The selected trip glows orange and wide, the others thin and blue.
 */

export interface TripRouteStop {
  name: string
  latitude: number
  longitude: number
}

export interface TripRoute {
  id: string
  title: string
  stops: TripRouteStop[]
}

const SAMPLES = 64
const MIN_PEAK = 80_000
const MAX_PEAK = 1_600_000
const SELECTED = Color.fromCssColorString('#ff8a33')
const OTHER = Color.fromCssColorString('#7fd8ff')

/** Points of a great-circle arc from `from` to `to`, highest in the middle. */
export function arcPositions(
  from: TripRouteStop,
  to: TripRouteStop,
  samples = SAMPLES,
): Cartesian3[] {
  const ellipsoid = Ellipsoid.WGS84
  const a = Cartesian3.normalize(
    Cartesian3.fromDegrees(from.longitude, from.latitude),
    new Cartesian3(),
  )
  const b = Cartesian3.normalize(
    Cartesian3.fromDegrees(to.longitude, to.latitude),
    new Cartesian3(),
  )
  const angle = Cartesian3.angleBetween(a, b)
  if (angle < 1e-6) return []
  // A short hop stays low, a long-haul flight arcs high (≈ 18 % of the ground distance).
  const peak = Math.min(MAX_PEAK, Math.max(MIN_PEAK, angle * 6_371_000 * 0.18))
  const positions: Cartesian3[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const wa = Math.sin((1 - t) * angle) / Math.sin(angle)
    const wb = Math.sin(t * angle) / Math.sin(angle)
    const direction = Cartesian3.add(
      Cartesian3.multiplyByScalar(a, wa, new Cartesian3()),
      Cartesian3.multiplyByScalar(b, wb, new Cartesian3()),
      new Cartesian3(),
    )
    const surface = ellipsoid.scaleToGeodeticSurface(
      Cartesian3.multiplyByScalar(Cartesian3.normalize(direction, direction), 6_378_137, direction),
    )
    if (surface === undefined) continue
    const height = Math.sin(Math.PI * t) * peak
    const up = ellipsoid.geodeticSurfaceNormal(surface, new Cartesian3())
    positions.push(
      Cartesian3.add(surface, Cartesian3.multiplyByScalar(up, height, up), new Cartesian3()),
    )
  }
  return positions
}

export class TripRouteLayer {
  private readonly scene: Scene
  private readonly lines = new PolylineCollection()
  private readonly points = new PointPrimitiveCollection()
  private routes: TripRoute[] = []
  private selectedId: string | null = null

  constructor(scene: Scene) {
    this.scene = scene
    scene.primitives.add(this.lines)
    scene.primitives.add(this.points)
    this.setVisible(false)
  }

  setRoutes(routes: TripRoute[], selectedId: string | null): void {
    this.routes = routes
    this.selectedId = selectedId
    this.draw()
  }

  setVisible(visible: boolean): void {
    this.lines.show = visible
    this.points.show = visible
    this.scene.requestRender()
  }

  private draw(): void {
    this.lines.removeAll()
    this.points.removeAll()
    // The selected trip is drawn last, so it glows on top of the others.
    const ordered = [...this.routes].sort(
      (x, y) => Number(x.id === this.selectedId) - Number(y.id === this.selectedId),
    )
    for (const route of ordered) {
      const selected = route.id === this.selectedId || this.selectedId === null
      const color = selected ? SELECTED : OTHER.withAlpha(0.75)
      for (let i = 0; i + 1 < route.stops.length; i++) {
        const positions = arcPositions(route.stops[i], route.stops[i + 1])
        if (positions.length < 2) continue
        this.lines.add({
          positions,
          width: selected ? 12 : 7,
          // Cesium destroys a polyline's material with the polyline: never share one.
          material: Material.fromType('PolylineGlow', {
            color,
            glowPower: selected ? 0.22 : 0.16,
            taperPower: 1,
          }),
        })
      }
      for (const stop of route.stops) {
        this.points.add({
          position: Cartesian3.fromDegrees(stop.longitude, stop.latitude, 2_000),
          pixelSize: selected ? 9 : 6,
          color: Color.WHITE,
          outlineColor: color,
          outlineWidth: selected ? 3 : 2,
          // Depth-tested (hidden behind the Earth), slightly smaller when the globe is far away.
          disableDepthTestDistance: 0,
          scaleByDistance: new NearFarScalar(1e6, 1, 3e7, 0.7),
        })
      }
    }
    this.scene.requestRender()
  }

  destroy(): void {
    if (!this.lines.isDestroyed()) this.scene.primitives.remove(this.lines)
    if (!this.points.isDestroyed()) this.scene.primitives.remove(this.points)
  }
}

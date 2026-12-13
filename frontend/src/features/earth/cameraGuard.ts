import { Cartesian2, Cartesian3, type Camera, Ellipsoid, Math as CesiumMath, Matrix4 } from 'cesium'

/**
 * Keeps the Earth well composed without taking navigation away from the user.
 *
 * The camera is described relative to the point of the Earth in the middle of the screen:
 * its "tilt" (0 = looking straight down at that point) and its "heading" (0 = north up).
 * Looking straight down at any point means looking at the centre of the Earth, so in the
 * global view (tilt 0) the globe always stays in the middle of the screen, whatever the user
 * drags or zooms. Dragging still turns the globe in every direction; it just never slides away.
 *
 * Closer in, tilt and heading are allowed again, a little more at every zoom step, so the
 * strict global framing turns smoothly into free local map navigation (country, city,
 * streets). Zooming back out from a tilted city view straightens the camera gradually.
 *
 * Nothing is reset every frame: a correction is applied only when the camera is outside what
 * its current zoom allows, and then only by the amount it is outside.
 */

/** At or below this zoom: straight down, north up (the whole globe is in view). */
export const GLOBAL_LOCK_ZOOM = 2.2
/** At or above this zoom: full local navigation. */
export const LOCAL_FREE_ZOOM = 4.8
/** Even at street level the camera never tilts all the way to the horizon. */
const MAX_LOCAL_TILT = CesiumMath.toRadians(65)
/** The middle of the global view stays within ±70° latitude (the poles and Antarctica are
 * still fully visible, but the camera never sits on top of a pole, where "north up" has no
 * meaning and the view could flip). Closer in, every latitude can be explored. */
const MAX_GLOBAL_LATITUDE = CesiumMath.toRadians(70)
const MAX_LOCAL_LATITUDE = CesiumMath.toRadians(89)
/** Tilt input is switched on once at least this much tilt is allowed. */
const MIN_USEFUL_TILT = CesiumMath.toRadians(4)
const TOLERANCE = 1e-4

function smoothstep(from: number, to: number, value: number): number {
  const t = CesiumMath.clamp((value - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t) // no sudden change at either end
}

function freedom(zoom: number): number {
  return smoothstep(GLOBAL_LOCK_ZOOM, LOCAL_FREE_ZOOM, zoom)
}

/**
 * Extra tilt a screen allows even in its widest view: Explore looks across the Earth towards
 * the horizon (reference 2). The allowance fades out when zooming further out than that view,
 * so the whole globe always returns to the middle of the screen.
 */
export interface TiltPolicy {
  baseTilt: number
  /** Zoom at which the base tilt starts to apply, and from which it applies fully… */
  fadeFromZoom: number
  fullFromZoom: number
  /** …and the zooms between which it gives way to the normal local navigation again. */
  fullUntilZoom: number
  fadeUntilZoom: number
}

export const NO_BASE_TILT: TiltPolicy = {
  baseTilt: 0,
  fadeFromZoom: 0,
  fullFromZoom: 1,
  fullUntilZoom: 2,
  fadeUntilZoom: 3,
}

export function allowedTilt(zoom: number, policy: TiltPolicy = NO_BASE_TILT): number {
  const base =
    policy.baseTilt *
    smoothstep(policy.fadeFromZoom, policy.fullFromZoom, zoom) *
    (1 - smoothstep(policy.fullUntilZoom, policy.fadeUntilZoom, zoom))
  return Math.max(freedom(zoom) * MAX_LOCAL_TILT, base)
}

export function allowedHeading(zoom: number): number {
  return freedom(zoom) * Math.PI
}

export function allowedLatitude(zoom: number): number {
  return MAX_GLOBAL_LATITUDE + freedom(zoom) * (MAX_LOCAL_LATITUDE - MAX_GLOBAL_LATITUDE)
}

export function tiltInputEnabled(zoom: number, policy: TiltPolicy = NO_BASE_TILT): boolean {
  return allowedTilt(zoom, policy) >= MIN_USEFUL_TILT
}

const scratch = {
  center: new Cartesian2(),
  east: new Cartesian3(),
  north: new Cartesian3(),
  up: new Cartesian3(),
  toCamera: new Cartesian3(),
  flat: new Cartesian3(),
  forward: new Cartesian3(),
  position: new Cartesian3(),
  direction: new Cartesian3(),
  cameraUp: new Cartesian3(),
  a: new Cartesian3(),
  b: new Cartesian3(),
  target: new Cartesian3(),
}

/**
 * Brings the camera back within the tilt and heading its zoom allows, turning it around the
 * point in the middle of the screen (that point stays where it is). Returns true if the
 * camera was changed.
 */
export function enforceComposition(
  camera: Camera,
  canvas: HTMLCanvasElement,
  zoom: number,
  policy: TiltPolicy = NO_BASE_TILT,
): boolean {
  const s = scratch
  s.center.x = canvas.clientWidth / 2
  s.center.y = canvas.clientHeight / 2
  const picked =
    camera.pickEllipsoid(s.center, Ellipsoid.WGS84, s.target) ??
    Ellipsoid.WGS84.scaleToGeocentricSurface(camera.positionWC, s.target)
  if (picked === undefined) return false
  let target = picked

  // "Up" points away from the centre of the Earth (geocentric): looking straight down then
  // means looking exactly at the Earth's centre, so the globe sits exactly mid-screen.
  Cartesian3.normalize(target, s.up)
  const range = Cartesian3.distance(camera.positionWC, target)
  Cartesian3.normalize(Cartesian3.subtract(camera.positionWC, target, s.toCamera), s.toCamera)
  const tilt = Math.acos(CesiumMath.clamp(Cartesian3.dot(s.toCamera, s.up), -1, 1))

  const maxLatitude = allowedLatitude(zoom)
  const latitude = Math.asin(CesiumMath.clamp(s.up.z, -1, 1))
  const latitudeTooFar = Math.abs(latitude) > maxLatitude + TOLERANCE
  if (latitudeTooFar) {
    // Same longitude, latitude brought back to the limit.
    const horizontal = Math.hypot(s.up.x, s.up.y)
    const x = horizontal > 1e-9 ? s.up.x / horizontal : 1
    const y = horizontal > 1e-9 ? s.up.y / horizontal : 0
    const limit = Math.sign(latitude) * maxLatitude
    Cartesian3.fromElements(x * Math.cos(limit), y * Math.cos(limit), Math.sin(limit), s.up)
  }

  // The local east and north directions at the target.
  Cartesian3.cross(Cartesian3.UNIT_Z, s.up, s.east)
  if (Cartesian3.magnitudeSquared(s.east) < 1e-12) Cartesian3.clone(Cartesian3.UNIT_X, s.east)
  Cartesian3.normalize(s.east, s.east)
  Cartesian3.cross(s.up, s.east, s.north)

  // Heading: where the view points on the ground (or, looking straight down, where the top
  // of the screen points).
  const reference = tilt > 0.01 ? camera.directionWC : camera.upWC
  const along = Cartesian3.dot(reference, s.up)
  Cartesian3.subtract(reference, Cartesian3.multiplyByScalar(s.up, along, s.flat), s.flat)
  const heading = Math.atan2(Cartesian3.dot(s.flat, s.east), Cartesian3.dot(s.flat, s.north))

  const maxTilt = allowedTilt(zoom, policy)
  const maxHeading = allowedHeading(zoom)
  if (
    !latitudeTooFar &&
    tilt <= maxTilt + TOLERANCE &&
    Math.abs(heading) <= maxHeading + TOLERANCE
  ) {
    return false
  }
  if (latitudeTooFar) {
    const moved = Ellipsoid.WGS84.scaleToGeocentricSurface(s.up, s.target)
    if (moved === undefined) return false
    target = moved
  }

  const t = Math.min(tilt, maxTilt)
  const h = CesiumMath.clamp(heading, -maxHeading, maxHeading)
  // The ground direction the camera looks towards.
  Cartesian3.add(
    Cartesian3.multiplyByScalar(s.north, Math.cos(h), s.a),
    Cartesian3.multiplyByScalar(s.east, Math.sin(h), s.b),
    s.forward,
  )
  // Camera position: `range` away from the target, leaning back against the view direction.
  Cartesian3.add(
    Cartesian3.multiplyByScalar(s.up, Math.cos(t), s.a),
    Cartesian3.multiplyByScalar(s.forward, -Math.sin(t), s.b),
    s.position,
  )
  Cartesian3.negate(s.position, s.direction)
  Cartesian3.add(target, Cartesian3.multiplyByScalar(s.position, range, s.a), s.position)
  // Screen "up": perpendicular to the view, towards the far side of the view.
  Cartesian3.add(
    Cartesian3.multiplyByScalar(s.up, Math.sin(t), s.a),
    Cartesian3.multiplyByScalar(s.forward, Math.cos(t), s.b),
    s.cameraUp,
  )
  // Set the vectors directly. camera.setView({ orientation: { direction, up } }) converts to
  // heading/pitch/roll in the local geodetic frame and back, which is off by up to ≈0.4° in the
  // southern hemisphere (measured): the globe would then sit a few pixels off-centre.
  if (!Matrix4.equals(camera.transform, Matrix4.IDENTITY)) camera.lookAtTransform(Matrix4.IDENTITY)
  Cartesian3.clone(s.position, camera.position)
  Cartesian3.normalize(s.direction, camera.direction)
  Cartesian3.normalize(s.cameraUp, camera.up)
  Cartesian3.normalize(Cartesian3.cross(camera.direction, camera.up, s.a), camera.right)
  return true
}

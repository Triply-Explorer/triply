import { Cartesian3, type Camera, Math as CesiumMath } from 'cesium'

/**
 * Slow, natural turning of the Earth while nobody is using it.
 *
 * The real Earth turns from west to east (counterclockwise seen from above the North Pole),
 * so its surface moves eastward: on a north-up screen, places drift from left to right and
 * new land appears on the left. Cesium's coordinates are fixed to the Earth, so the effect is
 * made by moving the camera the other way, westward, around the polar (north–south) axis.
 * The background is plain CSS and does not move at all.
 *
 * Movement is time-based (degrees per second, not per frame), so it is the same at 30, 60 or
 * 144 frames per second. The speed eases in and out; a long gap between frames (a hidden
 * browser tab) is capped, so the globe never jumps when the tab comes back.
 */

export const ROTATION_DEGREES_PER_SECOND = 0.4
/** The user has been inactive this long: the rotation starts again. */
export const IDLE_RESUME_MS = 6000
/** After the first view is ready, rotation starts sooner than after an interaction. */
export const FIRST_START_DELAY_MS = 1500
/** How gently the speed builds up, and how quickly it fades (seconds for ≈63 % of the
 * change). Anything the user does stops the rotation at once instead (see stop()). */
const EASE_IN_SECONDS = 0.9
const EASE_OUT_SECONDS = 0.3
/** Longest frame gap that is turned into movement. */
const MAX_STEP_SECONDS = 0.1
/**
 * The camera is moved (and the globe redrawn) about 30 times per second, not at the full
 * display rate: at 0.4°/s the surface moves only a few pixels per second, so more frames add
 * nothing visible but cost CPU, GPU and battery (measured: ≈100 frames/s on a 144 Hz screen).
 */
const ROTATION_STEP_SECONDS = 1 / 30

export type RotationState = 'rotating' | 'waiting' | 'paused' | 'reduced-motion'

export class AutoRotation {
  private readonly camera: Camera
  private readonly radiansPerSecond: number
  private speed = 0 // current fraction of full speed, 0–1
  private lastTime: number | null = null
  private pendingAngle = 0
  private pendingSeconds = 0

  constructor(camera: Camera, degreesPerSecond = ROTATION_DEGREES_PER_SECOND) {
    this.camera = camera
    this.radiansPerSecond = CesiumMath.toRadians(degreesPerSecond)
  }

  /** Stops at once (the user took over): no easing, the user's own movement wins. */
  stop(): void {
    this.speed = 0
    this.lastTime = null
    this.pendingAngle = 0
    this.pendingSeconds = 0
  }

  get moving(): boolean {
    return this.speed > 0.001
  }

  /**
   * Called once per frame by Cesium's own render loop. `wanted` says whether rotation is
   * allowed right now; returns true when the camera moved.
   */
  tick(now: number, wanted: boolean): boolean {
    const last = this.lastTime
    this.lastTime = now
    if (last === null) return false
    const seconds = Math.min((now - last) / 1000, MAX_STEP_SECONDS)
    if (seconds <= 0) return false

    const target = wanted ? 1 : 0
    const ease = wanted ? EASE_IN_SECONDS : EASE_OUT_SECONDS
    this.speed += (target - this.speed) * (1 - Math.exp(-seconds / ease))
    if (!wanted && this.speed < 0.002) this.speed = 0
    if (this.speed === 0) {
      this.pendingAngle = 0
      this.pendingSeconds = 0
      return false
    }

    this.pendingAngle += this.radiansPerSecond * this.speed * seconds
    this.pendingSeconds += seconds
    if (this.pendingSeconds < ROTATION_STEP_SECONDS) return false
    // Positive angles in Camera.rotate move the camera clockwise seen from the north, i.e.
    // westward: the surface below then appears to move eastward, like the real Earth.
    this.camera.rotate(Cartesian3.UNIT_Z, this.pendingAngle)
    this.pendingAngle = 0
    this.pendingSeconds = 0
    return true
  }
}

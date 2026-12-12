import { latLngToVector3 } from './coordinates.ts'

/** Camera distances from the centre of the Earth (Earth radius = 1). */
export const MIN_DISTANCE = 1.35 // closest zoom: stays well outside the surface
export const MAX_DISTANCE = 4
export const DEFAULT_DISTANCE = 3
export const FOCUS_DISTANCE = 2.6 // distance used when flying to a selected city

/** The view the globe starts with and returns to on reset: Europe, Africa and the Middle East. */
export const DEFAULT_DIRECTION = latLngToVector3(30, 25)
export const DEFAULT_CAMERA_POSITION = DEFAULT_DIRECTION.clone().multiplyScalar(DEFAULT_DISTANCE)

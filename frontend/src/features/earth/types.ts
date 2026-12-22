import type { Place } from '../destinations/media.ts'
import type { Destination } from '../destinations/types.ts'

/** Camera commands the page sends to the Earth (via a React ref). */
export interface EarthHandle {
  flyToCountry: (code: string) => void
  /** cover: share of the screen hidden by a panel (bottom sheet on phones, card on the left). */
  flyToCity: (destination: Destination, cover?: { bottom?: number; left?: number }) => void
  /** Close-up of one place of the destination (Places tab). */
  flyToPlace: (place: Place, cover?: { bottom?: number; left?: number }) => void
  /** Back to the current screen's overview (the cinematic Explore view). */
  flyHome: () => void
  zoomIn: () => void
  zoomOut: () => void
  resetNorth: () => void
  /** The play/pause button of the idle rotation. */
  toggleRotation: () => void
  /** Moves keyboard focus to the Earth itself (e.g. after closing a panel opened from it). */
  focus: () => void
  /** "Spin the globe": spins the Earth; resolves when it has stopped. */
  spin: () => Promise<void>
  /**
   * "Spin the World": spins the Earth, slows down onto the country `code` and frames it.
   * Resolves when everything stands still (at once, framed, with reduced motion).
   */
  spinToCountry: (code: string) => Promise<void>
}

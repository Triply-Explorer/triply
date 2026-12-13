import { Math as CesiumMath } from 'cesium'

/**
 * Where the Earth sits on each screen and how big it is (references 1–4).
 *
 * Cesium's picking ignores off-centre projections, so the globe is never moved inside the
 * 3D view. HOME and the dashboard move the whole Earth layer with a CSS transform instead
 * (clicks stay exact, because Cesium measures positions against the canvas' on-screen box);
 * the camera keeps looking straight at the Earth's centre.
 */
export type EarthMode = 'home' | 'explore' | 'dashboard' | 'destination'

export const EARTH_RADIUS = 6_378_137

export interface Composition {
  /** Diameter of the globe on screen in CSS pixels (0: not a whole-globe view). */
  diameter: number
  /** Shift of the Earth layer from the centre of the screen, CSS pixels. */
  offsetX: number
  offsetY: number
}

/** Longitude/latitude in the middle of the globe on HOME (the Americas, as in reference 1)
 * and on the dashboard (Europe and Africa, reference 3). */
export const HOME_CENTER = { longitude: -68, latitude: 16 }
export const DASHBOARD_CENTER = { longitude: 14, latitude: 36 }

/**
 * Explore: a cinematic view across the North Atlantic, from North America to Europe, with
 * the curved horizon in the upper part of the screen (reference 2): the camera looks at a
 * point south of Greenland from 5 570 km away, 44° below the horizontal.
 */
export const EXPLORE_VIEW = {
  longitude: 32,
  latitude: 37.6,
  range: 4_700_000,
  /** Portrait screens: further away, so the arc of the horizon still fits the width. */
  portraitRange: 8_600_000,
  pitch: CesiumMath.toRadians(-44),
}

/** The tilt (away from straight down) that Explore keeps at its widest view: 46° + margin. */
export const EXPLORE_BASE_TILT = CesiumMath.toRadians(49)

export function isCompactScreen(width: number, height: number): boolean {
  return width < 768 || width / Math.max(height, 1) < 0.95
}

export function composeEarth(mode: EarthMode, width: number, height: number): Composition {
  if (width === 0 || height === 0) return { diameter: 0, offsetX: 0, offsetY: 0 }
  const compact = isCompactScreen(width, height)

  if (mode === 'home') {
    if (compact) {
      // Below the headline, search and button (≈ 400 px), as large as fits.
      const top = Math.min(height * 0.47, 420)
      const diameter = Math.max(Math.min(width * 0.94, height - top - height * 0.03), 180)
      return {
        diameter,
        offsetX: 0,
        offsetY: top + diameter / 2 - height / 2,
      }
    }
    // Right half: ≈ 80 % of the height (reference 1), never under the headline.
    const diameter = Math.min(height * 0.8, width * 0.47)
    const centerX = Math.min(width * 0.7, width - width * 0.065 - diameter / 2)
    return { diameter, offsetX: centerX - width / 2, offsetY: height * 0.02 }
  }

  if (mode === 'dashboard') {
    // Below 1024 px the cards are stacked under the globe instead of beside it.
    if (compact || width < 1024) {
      const diameter = Math.min(width * 0.78, height * 0.36)
      const top = 84
      return { diameter, offsetX: 0, offsetY: top + diameter / 2 - height / 2 }
    }
    // Centred between the cards, ≈ 72 % of the height (reference 3).
    const diameter = Math.min(height * 0.72, width * 0.43)
    return { diameter, offsetX: 0, offsetY: height * 0.035 }
  }

  return { diameter: 0, offsetX: 0, offsetY: 0 }
}

/**
 * Camera height above the surface at which a globe seen straight on appears `diameter`
 * pixels wide in a viewport `height` pixels tall (vertical field of view `fovY`).
 */
export function heightForDiameter(diameter: number, height: number, fovY: number): number {
  const share = Math.min(Math.max(diameter / Math.max(height, 1), 0.05), 1.6)
  const angularRadius = Math.atan(share * Math.tan(fovY / 2))
  return EARTH_RADIUS / Math.sin(angularRadius) - EARTH_RADIUS
}

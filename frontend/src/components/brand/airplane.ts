/**
 * The TRIPLY plane: a white airliner with orange tail and engines. One drawing for every
 * place the brand plane appears (logo, dialogs, HOME flight route, mouse cursor).
 *
 * Drawn in a 64 × 64 box with the nose pointing UP (towards y = 4). The nose is at (32, 4),
 * the tail at about (32, 56.6), the wings span x = 6 … 58.
 */
export const AIRPLANE_VIEWBOX = '0 0 64 64'

export const AIRPLANE_PATHS: readonly { d: string; fill: string }[] = [
  {
    d: 'M32 4c2.6 0 4 2.4 4 5.6V24l22 12.6v5.2L36 35v12.4l7 5v4.2l-11-3.2-11 3.2v-4.2l7-5V35L6 41.8v-5.2L28 24V9.6C28 6.4 29.4 4 32 4z',
    fill: '#fff',
  },
  { d: 'M28 50.6 21 55.4v1.2l11-3.2 11 3.2v-1.2l-7-4.8z', fill: '#ff740f' },
  { d: 'M14 33.5l-3 1.7v4.4l3-1zM50 33.5l3 1.7v4.4l-3-1z', fill: '#f46100' },
  { d: 'M32 4c2.6 0 4 2.4 4 5.6V24l-4 1-4-1V9.6C28 6.4 29.4 4 32 4z', fill: '#e8eef6' },
]

/** A thin navy outline under the white body, so the plane also reads on light backgrounds. */
export const AIRPLANE_OUTLINE = { stroke: '#0b2545', strokeOpacity: 0.35, strokeWidth: 2.2 }

/** The plane as SVG markup (for elements created outside React), nose rotated by `rotate`°. */
export function airplaneSvg(rotate = 0, outline = false): string {
  const body = AIRPLANE_PATHS[0]
  const under =
    outline && body !== undefined
      ? `<path d="${body.d}" fill="none" stroke="${AIRPLANE_OUTLINE.stroke}" stroke-opacity="${AIRPLANE_OUTLINE.strokeOpacity}" stroke-width="${AIRPLANE_OUTLINE.strokeWidth}" stroke-linejoin="round"/>`
      : ''
  const paths = AIRPLANE_PATHS.map((path) => `<path d="${path.d}" fill="${path.fill}"/>`).join('')
  return `<svg viewBox="${AIRPLANE_VIEWBOX}" aria-hidden="true"><g transform="rotate(${rotate} 32 32)">${under}${paths}</g></svg>`
}

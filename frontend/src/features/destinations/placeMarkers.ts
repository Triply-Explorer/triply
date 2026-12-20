import type { Place, PlaceCategory } from './media.ts'

/**
 * Orange place markers, shared by the 3D Earth (Cesium) and the street map (MapLibre) so
 * both look and behave the same: a round orange badge with the category icon, the name on
 * the selected one. Markers are shortcuts for pointer users; every place is also a button in
 * the Places list, so the markers stay out of the tab order.
 */

const ICON_PATHS: Record<PlaceCategory, string> = {
  attraction: 'M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18',
  museum: 'M4 20h16M6 17V10M10 17V10M14 17V10M18 17V10M3 8l9-5 9 5H3z',
  restaurant:
    'M7 3v8M4.5 3v5.5A2.5 2.5 0 0 0 7 11a2.5 2.5 0 0 0 2.5-2.5V3M7 11v10M17 21V3c-2.2 1.3-3.5 3.8-3.5 7v3H17',
  cafe: 'M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3',
  // A castle tower: battlements, walls and a gate.
  historic: 'M5 21V7h2.5V4.5h2V7h5V4.5h2V7H19v14M5 21h14M10 21v-4a2 2 0 0 1 4 0v4M5 11h14',
  // A mountain with a sun.
  nature: 'M3 20 9.5 9l4 6.5L16 12l5 8H3zM17 7.5a2 2 0 1 0 0-.01',
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function icon(category: PlaceCategory): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2.2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', ICON_PATHS[category])
  svg.append(path)
  return svg
}

/** A marker button: `.place-marker` (styles in styles/index.css). */
export function createPlaceMarker(place: Place, onPick: (id: string) => void): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.tabIndex = -1
  element.className = 'place-marker'
  element.title = place.name
  element.dataset.placeId = place.id
  const badge = document.createElement('span')
  badge.className = 'place-marker-badge'
  badge.append(icon(place.category))
  const label = document.createElement('span')
  label.className = 'place-marker-name'
  label.textContent = place.name
  element.append(badge, label)
  element.addEventListener('click', (event) => {
    event.stopPropagation()
    onPick(place.id)
  })
  return element
}

export function setMarkerSelected(element: HTMLElement, selected: boolean): void {
  element.classList.toggle('is-selected', selected)
}

export interface ScreenMarker {
  element: HTMLElement
  x: number
  y: number
  selected: boolean
}

/** Closer than this (px), a marker hides behind one already shown. */
const MIN_GAP = 30

/**
 * Hides markers that would overlap (zoom-dependent declutter): the selected marker always
 * shows, then the rest in list order (nearest the city centre first). Zooming in spreads the
 * markers apart, so more of them appear.
 */
export function declutter(markers: ScreenMarker[]): void {
  const shown: ScreenMarker[] = []
  const ordered = [...markers.filter((m) => m.selected), ...markers.filter((m) => !m.selected)]
  for (const marker of ordered) {
    const free = shown.every(
      (other) => Math.abs(other.x - marker.x) >= MIN_GAP || Math.abs(other.y - marker.y) >= MIN_GAP,
    )
    if (marker.selected || free) {
      shown.push(marker)
      marker.element.classList.remove('is-crowded')
    } else {
      marker.element.classList.add('is-crowded')
    }
  }
}

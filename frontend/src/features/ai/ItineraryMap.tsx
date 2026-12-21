import 'maplibre-gl/dist/maplibre-gl.css'
import './itineraryMap.css'
import {
  AttributionControl,
  GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { type CSSProperties, useEffect, useEffectEvent, useRef, useState } from 'react'
import { dayColor } from './dayColors.ts'

// MapLibre parses map tiles in a web worker; Vite bundles that worker as its own file.
setWorkerUrl(workerUrl)

/** The same free OpenStreetMap vector style as the street map (no key, no usage limits). */
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const SOURCE = 'itinerary-routes'
const FIT_PADDING = { top: 76, bottom: 92, left: 48, right: 64 }

/** How a stop relates to the saved trip: saved as is, or part of a proposal not applied yet. */
export type MapStopState = 'saved' | 'new' | 'moved' | 'removed'

export interface MapStop {
  key: string
  name: string
  dayNumber: number
  /** 1-based visit order within its day. */
  order: number
  latitude: number | null
  longitude: number | null
  startTime: string | null
  address?: string | null
  detail?: string | null
  state: MapStopState
}

export interface MapDay {
  dayNumber: number
  label: string
  /** The day differs from the saved plan (a proposal is shown): its line is dashed. */
  changed?: boolean
}

interface ItineraryMapProps {
  days: MapDay[]
  stops: MapStop[]
  selectedDay: number | null
  onSelectDay: (dayNumber: number | null) => void
  /** Where to look when no stop has coordinates yet (the trip's cities). */
  fallback: { latitude: number; longitude: number }[]
  /** Explains the markers: saved trip, a draft, or a proposal on top of the saved trip. */
  kind: 'saved' | 'draft' | 'proposal'
}

type MapStatus = 'loading' | 'ready' | 'error'
interface RouteFeature {
  type: 'Feature'
  properties: { day: number; color: string; dashed: boolean }
  geometry: { type: 'LineString'; coordinates: [number, number][] }
}
interface RouteData {
  type: 'FeatureCollection'
  features: RouteFeature[]
}

/** setPaintProperty with a computed property name or an expression built at runtime. */
function setPaint(map: MapLibreMap, layerId: string, property: string, value: unknown): void {
  try {
    map.setPaintProperty(layerId, property as never, value as never)
  } catch {
    // A property this layer does not support: leave it.
  }
}

const located = (stop: MapStop): stop is MapStop & { latitude: number; longitude: number } =>
  stop.latitude !== null && stop.longitude !== null

/**
 * Recolours OpenFreeMap's light "Liberty" style into the Triply midnight palette at runtime:
 * deep navy land, ink-blue water, faint roads and muted labels, points of interest hidden so
 * only the itinerary's own markers stand out. Unknown layers keep their colours.
 */
function applyMidnight(map: MapLibreMap): void {
  const layers = map.getStyle().layers
  const paint = (id: string, property: string, value: unknown) => setPaint(map, id, property, value)
  for (const layer of layers) {
    const id = layer.id.toLowerCase()
    switch (layer.type) {
      case 'background':
        paint(layer.id, 'background-color', '#081428')
        break
      case 'fill':
        paint(layer.id, 'fill-pattern', undefined)
        if (id.includes('water')) paint(layer.id, 'fill-color', '#0c2446')
        else if (id.includes('building')) {
          paint(layer.id, 'fill-color', '#12264a')
          paint(layer.id, 'fill-opacity', 0.55)
        } else if (/park|wood|grass|forest|landcover|green|wetland|scrub/.test(id)) {
          paint(layer.id, 'fill-color', '#0d2038')
          paint(layer.id, 'fill-opacity', 0.7)
        } else paint(layer.id, 'fill-color', '#0a182f')
        paint(layer.id, 'fill-outline-color', 'rgba(0,0,0,0)')
        break
      case 'fill-extrusion':
        paint(layer.id, 'fill-extrusion-color', '#14294e')
        paint(layer.id, 'fill-extrusion-opacity', 0.6)
        break
      case 'line':
        if (id.includes('water')) paint(layer.id, 'line-color', '#123463')
        else if (id.includes('boundary') || id.includes('admin'))
          paint(layer.id, 'line-color', '#3b5179')
        else if (/motorway|trunk|primary/.test(id)) paint(layer.id, 'line-color', '#2a3f66')
        else if (/rail|transit/.test(id)) paint(layer.id, 'line-color', '#1b2c4c')
        else paint(layer.id, 'line-color', '#1b2e52')
        break
      case 'symbol':
        if (/poi|aeroway|transit|airport|station/.test(id)) {
          try {
            map.setLayoutProperty(layer.id, 'visibility', 'none')
          } catch {
            // Keep it if it cannot be hidden.
          }
          break
        }
        paint(layer.id, 'text-color', id.includes('water') ? '#5f7ea8' : '#a3b3c9')
        paint(layer.id, 'text-halo-color', '#081428')
        paint(layer.id, 'text-halo-width', 1.2)
        paint(layer.id, 'icon-opacity', 0.55)
        break
      default:
        break
    }
  }
}

const STATE_NOTE: Record<MapStopState, string | null> = {
  saved: null,
  new: 'Proposed — not saved yet',
  moved: 'Moved in this proposal',
  removed: 'Will be removed if you apply',
}

/** The popup's content, built as DOM nodes (place names come from outside data). */
function popupContent(stop: MapStop, dayLabel: string): HTMLElement {
  const root = document.createElement('div')
  root.className = 'im-popup-body'
  const meta = document.createElement('p')
  meta.className = 'im-popup-meta'
  meta.textContent = [dayLabel, `Stop ${stop.order}`, stop.startTime].filter(Boolean).join(' · ')
  meta.style.setProperty('--im-day', dayColor(stop.dayNumber))
  const title = document.createElement('p')
  title.className = 'im-popup-title'
  title.textContent = stop.name
  root.append(meta, title)
  if (stop.address) {
    const address = document.createElement('p')
    address.className = 'im-popup-address'
    address.textContent = stop.address
    root.append(address)
  }
  if (stop.detail) {
    const detail = document.createElement('p')
    detail.className = 'im-popup-detail'
    detail.textContent = stop.detail
    root.append(detail)
  }
  const note = STATE_NOTE[stop.state]
  if (note !== null) {
    const badge = document.createElement('p')
    badge.className = 'im-popup-state'
    badge.dataset.state = stop.state
    badge.textContent = note
    root.append(badge)
  }
  return root
}

function routeData(days: MapDay[], stops: MapStop[]): RouteData {
  const features: RouteFeature[] = []
  for (const day of days) {
    const coordinates = stops
      .filter((stop) => stop.dayNumber === day.dayNumber && stop.state !== 'removed')
      .filter(located)
      .sort((a, b) => a.order - b.order)
      .map((stop): [number, number] => [stop.longitude, stop.latitude])
    if (coordinates.length < 2) continue
    features.push({
      type: 'Feature',
      properties: {
        day: day.dayNumber,
        color: dayColor(day.dayNumber),
        dashed: day.changed === true,
      },
      geometry: { type: 'LineString', coordinates },
    })
  }
  return { type: 'FeatureCollection', features }
}

/**
 * The itinerary on a midnight street map: every stop with coordinates at its real position,
 * numbered in visit order and coloured by day, joined by straight lines in that order (not
 * roads, and no distances or travel times). A day can be picked to highlight its route.
 * Proposed stops are hollow and dashed; stops a proposal would remove are crossed out.
 */
export function ItineraryMap({
  days,
  stops,
  selectedDay,
  onSelectDay,
  fallback,
  kind,
}: ItineraryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<Marker[]>([])
  const lastFitRef = useRef<string | null>(null)
  const [status, setStatus] = useState<MapStatus>('loading')
  const [styled, setStyled] = useState(false)
  // Bumped when the map becomes visible again (a hidden tab on phones), so it re-frames.
  const [shown, setShown] = useState(0)

  // One map for the component's lifetime.
  useEffect(() => {
    const container = containerRef.current
    if (container === null) return
    let map: MapLibreMap
    try {
      map = new MapLibreMap({
        container,
        style: STYLE_URL,
        center: [10, 30],
        zoom: 1.6,
        attributionControl: false,
        validateStyle: false,
        cooperativeGestures: false,
      })
    } catch (error) {
      console.warn('The itinerary map could not start.', error)
      queueMicrotask(() => setStatus('error'))
      return
    }
    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right')
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')

    let styleLoaded = false
    map.on('style.load', () => {
      styleLoaded = true
      applyMidnight(map)
      map.addSource(SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({
        id: 'itinerary-glow',
        type: 'line',
        source: SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 10,
          'line-blur': 6,
          'line-opacity': 0.22,
        },
      })
      map.addLayer({
        id: 'itinerary-solid',
        type: 'line',
        source: SOURCE,
        filter: ['==', ['get', 'dashed'], false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.9 },
      })
      map.addLayer({
        id: 'itinerary-dashed',
        type: 'line',
        source: SOURCE,
        filter: ['==', ['get', 'dashed'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 3,
          'line-opacity': 0.95,
          'line-dasharray': [1.6, 1.4],
        },
      })
      setStyled(true)
    })
    map.once('load', () => {
      setStatus('ready')
      // The compact attribution opens on load and would cover the legend; its (i) button
      // still shows it on demand.
      container
        .querySelector('.maplibregl-ctrl-attrib')
        ?.classList.remove('maplibregl-compact-show')
    })
    map.on('error', () => {
      if (!styleLoaded) setStatus('error')
    })

    // On phones the map sits in a tab that can be hidden (size 0): re-frame when it shows.
    let wasHidden = container.clientWidth === 0
    const observer = new ResizeObserver(() => {
      const hidden = container.clientWidth === 0
      if (!hidden) map.resize()
      if (wasHidden && !hidden) {
        lastFitRef.current = null
        setShown((value) => value + 1)
      }
      wasHidden = hidden
    })
    observer.observe(container)

    return () => {
      observer.disconnect()
      for (const marker of markersRef.current) marker.remove()
      markersRef.current = []
      mapRef.current = null
      map.remove()
    }
  }, [])

  const dayLabel = useEffectEvent(
    (dayNumber: number) =>
      days.find((day) => day.dayNumber === dayNumber)?.label ?? `Day ${dayNumber}`,
  )

  // Lines and markers follow the itinerary (saved, draft or proposal).
  useEffect(() => {
    const map = mapRef.current
    if (map === null || !styled) return
    const source = map.getSource(SOURCE)
    if (source instanceof GeoJSONSource) void source.setData(routeData(days, stops))

    for (const marker of markersRef.current) marker.remove()
    markersRef.current = stops.filter(located).map((stop) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'im-marker'
      element.dataset.state = stop.state
      element.style.setProperty('--im-day', dayColor(stop.dayNumber))
      element.textContent = stop.state === 'removed' ? '×' : String(stop.order)
      element.setAttribute(
        'aria-label',
        `${dayLabel(stop.dayNumber)}, stop ${stop.order}: ${stop.name}${
          STATE_NOTE[stop.state] === null ? '' : ` (${STATE_NOTE[stop.state]})`
        }`,
      )
      element.dataset.day = String(stop.dayNumber)
      const popup = new Popup({
        offset: 16,
        className: 'im-popup',
        maxWidth: '17rem',
      }).setDOMContent(popupContent(stop, dayLabel(stop.dayNumber)))
      return new Marker({ element })
        .setLngLat([stop.longitude, stop.latitude])
        .setPopup(popup)
        .addTo(map)
    })
  }, [days, stops, styled])

  // The selected day stands out; the others fade back.
  useEffect(() => {
    const map = mapRef.current
    if (map === null || !styled) return
    const isSelected = ['==', ['get', 'day'], selectedDay ?? -1]
    const opacity = selectedDay === null ? 0.9 : ['case', isSelected, 1, 0.16]
    const width = selectedDay === null ? 3 : ['case', isSelected, 4.5, 2]
    for (const id of ['itinerary-solid', 'itinerary-dashed']) {
      setPaint(map, id, 'line-opacity', opacity)
      setPaint(map, id, 'line-width', width)
    }
    setPaint(
      map,
      'itinerary-glow',
      'line-opacity',
      selectedDay === null ? 0.22 : ['case', isSelected, 0.4, 0],
    )
    for (const marker of markersRef.current) {
      const element = marker.getElement()
      element.dataset.dim = String(
        selectedDay !== null && element.dataset.day !== String(selectedDay),
      )
    }
  }, [selectedDay, styled, stops])

  // Frame the selected day, or the whole trip; only when that set of places changes.
  useEffect(() => {
    const map = mapRef.current
    if (map === null || !styled || containerRef.current?.clientWidth === 0) return
    const inView = stops
      .filter(located)
      .filter((stop) => selectedDay === null || stop.dayNumber === selectedDay)
    const points =
      inView.length > 0
        ? inView.map((stop) => [stop.longitude, stop.latitude] as [number, number])
        : fallback.map((city) => [city.longitude, city.latitude] as [number, number])
    const key = `${selectedDay ?? 'all'}|${points.map((point) => point.join(',')).join(';')}`
    if (points.length === 0 || key === lastFitRef.current) return
    lastFitRef.current = key
    const duration = window.matchMedia(REDUCED_MOTION).matches ? 0 : 1100
    const first = points[0]
    if (points.length === 1 && first !== undefined) {
      map.easeTo({ center: first, zoom: inView.length > 0 ? 14 : 10, duration })
      return
    }
    const bounds = points.reduce(
      (box, point) => box.extend(point),
      new LngLatBounds(points[0], points[0]),
    )
    // Room for the day picker above and the legend below, so no marker hides under them.
    map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: 15, duration })
  }, [stops, selectedDay, styled, fallback, shown])

  const unlocated = stops.filter((stop) => !located(stop) && stop.state !== 'removed').length

  return (
    <section className="im-root" aria-label="Itinerary map">
      <div
        ref={containerRef}
        className="im-canvas"
        role="region"
        aria-label="Map of the itinerary. Drag to move, scroll or pinch to zoom."
      />

      {days.length > 0 && (
        <div className="im-days" role="group" aria-label="Highlight a day on the map">
          <button
            type="button"
            className="im-day"
            aria-pressed={selectedDay === null}
            onClick={() => onSelectDay(null)}
          >
            All days
          </button>
          {days.map((day) => (
            <button
              key={day.dayNumber}
              type="button"
              className="im-day"
              aria-pressed={selectedDay === day.dayNumber}
              style={{ '--im-day': dayColor(day.dayNumber) } as CSSProperties}
              onClick={() => onSelectDay(selectedDay === day.dayNumber ? null : day.dayNumber)}
            >
              <span className="im-day-dot" aria-hidden="true" />
              {day.label}
            </button>
          ))}
        </div>
      )}

      <div className="im-legend">
        {kind === 'proposal' && (
          <p className="im-legend-keys">
            <span data-state="saved">Saved</span>
            <span data-state="new">Proposed</span>
            <span data-state="removed">Removed</span>
          </p>
        )}
        {kind === 'draft' && <p className="im-legend-keys">Draft — nothing is saved yet</p>}
        <p>
          Straight lines join the stops in visit order; they are not roads or travel times.
          {unlocated > 0 &&
            ` ${unlocated} ${unlocated === 1 ? 'stop has' : 'stops have'} no map location.`}
        </p>
      </div>

      {status === 'loading' && (
        <p role="status" className="im-status">
          Loading the map…
        </p>
      )}
      {status === 'error' && (
        <p role="alert" className="im-status im-status-error">
          The map could not be loaded. Check the connection; the itinerary still works.
        </p>
      )}
    </section>
  )
}

import 'maplibre-gl/dist/maplibre-gl.css'
import '../streetMap.css'
import {
  AttributionControl,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  type PaddingOptions,
  ScaleControl,
  setWorkerUrl,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Place } from '../../destinations/media.ts'
import {
  createPlaceMarker,
  declutter,
  type ScreenMarker,
  setMarkerSelected,
} from '../../destinations/placeMarkers.ts'
import type { Destination } from '../../destinations/types.ts'

// MapLibre parses map tiles in a web worker; Vite bundles that worker as its own file.
setWorkerUrl(workerUrl)

/**
 * OpenFreeMap's "Liberty" style: OpenStreetMap streets, road names, neighbourhoods and
 * buildings as vector tiles. Free, no API key, no registration and no usage limits
 * (openfreemap.org). MapLibre adds the required "OpenFreeMap © OpenMapTiles Data from
 * OpenStreetMap" attribution from the style automatically.
 */
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
/** A city-centre view: streets and their names are readable at once. */
const CITY_ZOOM = 14
/** One place: the surrounding streets are readable. */
const PLACE_ZOOM = 16.5
const MAX_PITCH = 60
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

type MapStatus = 'loading' | 'ready' | 'error'

export interface StreetMapProps {
  destination: Destination
  /** Place markers to show (Places tab) and the selected place. */
  places: Place[]
  selectedPlace: Place | null
  onPlacePick: (id: string) => void
  /** Screen area hidden by the navbar, the search bar and the details panel (px). */
  padding: () => PaddingOptions
}

/**
 * The street map of the selected destination: the same screen as the 3D Earth, only the
 * map underneath changes (the "Street map" / "Satellite view" button in the details panel).
 * The navbar, the search and the details panel stay where they are.
 */
function StreetMap({ destination, places, selectedPlace, onPlacePick, padding }: StreetMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<{ place: Place; marker: Marker }[]>([])
  const selectedIdRef = useRef<string | null>(null)
  const lastFlownRef = useRef<string | null>(null)
  const [status, setStatus] = useState<MapStatus>('loading')
  const { latitude, longitude, name } = destination
  const selectedId = selectedPlace?.id ?? null

  const pickPlace = useEffectEvent((id: string) => onPlacePick(id))
  // The map opens on the selected place (kept when switching from the satellite view).
  const startView = useEffectEvent(() => {
    lastFlownRef.current = selectedPlace?.id ?? null
    const center = selectedPlace ?? destination
    return {
      center: [center.longitude, center.latitude] as [number, number],
      zoom: selectedPlace === null ? CITY_ZOOM : PLACE_ZOOM,
      padding: padding(),
    }
  })

  // One map per destination.
  useEffect(() => {
    const container = containerRef.current
    if (container === null) return
    const view = startView()
    let map: MapLibreMap
    try {
      map = new MapLibreMap({
        container,
        style: STYLE_URL,
        center: view.center,
        zoom: view.zoom,
        maxPitch: MAX_PITCH,
        attributionControl: false,
        // The style is a well-tested public style: skipping MapLibre's validation saves time
        // and avoids console warnings about filters it does not use.
        validateStyle: false,
      })
    } catch (error) {
      console.warn('The street map could not start.', error)
      queueMicrotask(() => setStatus('error'))
      return
    }
    // Centre the target in the part of the screen the panels leave free.
    map.setPadding(view.padding)
    map.setCenter(view.center)
    mapRef.current = map

    let styleLoaded = false
    map.addControl(new NavigationControl({ visualizePitch: true }), 'bottom-right')
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right')

    // The destination itself: the orange TRIPLY pin.
    const pin = document.createElement('div')
    pin.className = 'street-city-pin'
    pin.setAttribute('role', 'img')
    pin.setAttribute('aria-label', `${name}, the destination`)
    new Marker({ element: pin, anchor: 'bottom' }).setLngLat([longitude, latitude]).addTo(map)

    // Markers closer than a badge hide behind each other (zoom in to see them all).
    const tidy = () => {
      const onScreen: ScreenMarker[] = markersRef.current.map(({ place, marker }) => {
        const point = map.project(marker.getLngLat())
        return {
          element: marker.getElement(),
          x: point.x,
          y: point.y,
          selected: place.id === selectedIdRef.current,
        }
      })
      declutter(onScreen)
    }
    map.on('move', tidy)
    map.on('style.load', () => {
      styleLoaded = true
    })
    map.once('load', () => {
      setStatus('ready')
      tidy()
    })
    // A missing tile only leaves a gap; a style that cannot load means no map at all.
    map.on('error', () => {
      if (!styleLoaded) setStatus('error')
    })

    return () => {
      markersRef.current = []
      mapRef.current = null
      map.remove()
    }
  }, [latitude, longitude, name])

  // Place markers follow the Places tab (category filter) and the selection.
  useEffect(() => {
    const map = mapRef.current
    if (map === null) return
    const current = markersRef.current
    const same =
      places.length === current.length &&
      places.every((place, index) => current[index]?.place.id === place.id)
    if (!same) {
      for (const { marker } of current) marker.remove()
      markersRef.current = places.map((place) => {
        const element = createPlaceMarker(place, (id) => pickPlace(id))
        const marker = new Marker({ element, anchor: 'left', offset: [-15, 0] })
          .setLngLat([place.longitude, place.latitude])
          .addTo(map)
        return { place, marker }
      })
    }
    selectedIdRef.current = selectedId
    for (const { place, marker } of markersRef.current) {
      setMarkerSelected(marker.getElement(), place.id === selectedId)
    }
    map.fire('move')
  }, [places, selectedId, latitude, longitude])

  // A newly selected place: glide to it, beside the panel.
  const flyToSelection = useEffectEvent(() => {
    const map = mapRef.current
    if (map === null || selectedPlace === null || lastFlownRef.current === selectedPlace.id) return
    lastFlownRef.current = selectedPlace.id
    const reduced = window.matchMedia(REDUCED_MOTION).matches
    map.flyTo({
      center: [selectedPlace.longitude, selectedPlace.latitude],
      zoom: Math.max(map.getZoom(), PLACE_ZOOM),
      padding: padding(),
      duration: reduced ? 0 : 1400,
    })
  })
  useEffect(() => {
    if (selectedId === null) lastFlownRef.current = null
    else flyToSelection()
  }, [selectedId])

  return (
    <section
      aria-label={`Street map of ${name}`}
      className="street-map absolute inset-0 z-[15] bg-sky-light"
    >
      <div
        ref={containerRef}
        // Explicit size: MapLibre's own CSS makes its container position: relative.
        className="h-full w-full"
        role="region"
        aria-label={`Street map of ${name}. Drag to move, scroll or pinch to zoom.`}
      />

      {status === 'loading' && (
        <p
          role="status"
          className="ui-dark absolute top-[40%] left-1/2 -translate-x-1/2 rounded-full bg-surface/90 px-4 py-1.5 text-sm font-medium text-navy shadow-sm sm:left-[62%]"
        >
          Loading the street map…
        </p>
      )}
      {status === 'error' && (
        <div className="absolute top-[35%] left-1/2 w-[min(22rem,calc(100%-2rem))] -translate-x-1/2 sm:left-[62%]">
          <div
            role="alert"
            className="ui-dark rounded-2xl bg-surface/95 p-5 text-center text-ink-muted shadow-lg"
          >
            <p className="text-base font-semibold text-navy">The street map could not be loaded</p>
            <p className="mt-1 text-sm leading-6">
              Check the internet connection, or switch back to the satellite view.
            </p>
          </div>
        </div>
      )}
    </section>
  )
}

export default StreetMap

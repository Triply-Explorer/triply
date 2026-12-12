import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { CanvasTexture, DirectionalLight } from 'three'
import type { Destination } from '../../destinations/types.ts'
import {
  DEFAULT_DIRECTION,
  DEFAULT_DISTANCE,
  FOCUS_DISTANCE,
  MAX_DISTANCE,
  MIN_DISTANCE,
} from '../utils/camera.ts'
import { latLngToVector3 } from '../utils/coordinates.ts'
import CityMarker from './CityMarker.tsx'
import Earth from './Earth.tsx'

const FLIGHT_DURATION_MS = 1200
const ZOOM_DURATION_MS = 350
const ZOOM_STEP = 0.8

/** Functions the HTML buttons outside the canvas can call. */
export interface GlobeCameraControls {
  zoomIn: () => void
  zoomOut: () => void
  resetView: () => void
}

/** A camera movement around the globe, advanced a little on every rendered frame. */
interface Flight {
  fromDirection: Vector3
  rotation: Quaternion
  fromDistance: number
  toDistance: number
  startedAt: number
  duration: number
}

function createFlight(
  cameraPosition: Vector3,
  toDirection: Vector3,
  toDistance: number,
  duration: number,
): Flight {
  const fromDirection = cameraPosition.clone().normalize()
  return {
    fromDirection,
    // The shortest rotation between the two directions: the camera follows a great circle
    // around the Earth and keeps its distance, so it never passes through the planet.
    rotation: new Quaternion().setFromUnitVectors(fromDirection, toDirection.clone().normalize()),
    fromDistance: cameraPosition.length(),
    toDistance: MathUtils.clamp(toDistance, MIN_DISTANCE, MAX_DISTANCE),
    startedAt: performance.now(),
    duration,
  }
}

// Reused every frame to avoid creating garbage.
const partialRotation = new Quaternion()
const nextPosition = new Vector3()
const LIGHT_OFFSET = new Vector3(-2, 2, 3)

interface GlobeSceneProps {
  ref: Ref<GlobeCameraControls>
  texture: CanvasTexture | null
  destinations: Destination[]
  selectedDestinationId: string | null
  onSelectDestination: (id: string) => void
  reducedMotion: boolean
}

function GlobeScene({
  ref,
  texture,
  destinations,
  selectedDestinationId,
  onSelectDestination,
  reducedMotion,
}: GlobeSceneProps) {
  const camera = useThree((state) => state.camera)
  const invalidate = useThree((state) => state.invalidate)
  const flightRef = useRef<Flight | null>(null)
  const lightRef = useRef<DirectionalLight>(null)

  const selected = destinations.find((destination) => destination.id === selectedDestinationId)
  const selectedLatitude = selected?.latitude
  const selectedLongitude = selected?.longitude

  // When a destination is selected (from the list or the globe), fly the camera to it.
  useEffect(() => {
    if (selectedLatitude === undefined || selectedLongitude === undefined) {
      return
    }
    flightRef.current = createFlight(
      camera.position,
      latLngToVector3(selectedLatitude, selectedLongitude),
      Math.min(camera.position.length(), FOCUS_DISTANCE),
      reducedMotion ? 0 : FLIGHT_DURATION_MS,
    )
    invalidate()
  }, [selectedLatitude, selectedLongitude, camera, invalidate, reducedMotion])

  // When the filters change and nothing is selected, turn the globe towards the remaining
  // cities (e.g. "japan" → Tokyo and Kyoto), so their markers are not left on the far side.
  const visibleKey = destinations.map((destination) => destination.id).join(',')
  const previousVisibleKeyRef = useRef(visibleKey)
  useEffect(() => {
    if (previousVisibleKeyRef.current === visibleKey) {
      return
    }
    previousVisibleKeyRef.current = visibleKey
    if (selectedDestinationId !== null || destinations.length === 0) {
      return
    }
    // Average of the cities' directions. A short average means they are spread around the
    // world (all 12 cities: ≈0.5), so there is no single good view: keep the current one.
    const center = new Vector3()
    for (const destination of destinations) {
      center.add(latLngToVector3(destination.latitude, destination.longitude))
    }
    center.divideScalar(destinations.length)
    if (center.length() < 0.6) {
      return
    }
    flightRef.current = createFlight(
      camera.position,
      center,
      camera.position.length(),
      reducedMotion ? 0 : FLIGHT_DURATION_MS,
    )
    invalidate()
  }, [visibleKey, destinations, selectedDestinationId, camera, invalidate, reducedMotion])

  useImperativeHandle(ref, () => {
    function zoomBy(factor: number) {
      const direction = camera.position.clone().normalize()
      const distance = camera.position.length() * factor
      flightRef.current = createFlight(
        camera.position,
        direction,
        distance,
        reducedMotion ? 0 : ZOOM_DURATION_MS,
      )
      invalidate()
    }
    return {
      zoomIn: () => zoomBy(ZOOM_STEP),
      zoomOut: () => zoomBy(1 / ZOOM_STEP),
      resetView: () => {
        flightRef.current = createFlight(
          camera.position,
          DEFAULT_DIRECTION,
          DEFAULT_DISTANCE,
          reducedMotion ? 0 : FLIGHT_DURATION_MS,
        )
        invalidate()
      },
    }
  }, [camera, invalidate, reducedMotion])

  // Runs only on frames that are actually rendered (frameloop="demand"), never in React state.
  useFrame((state) => {
    // The sun follows the camera, so the side you look at is always lit.
    lightRef.current?.position.copy(LIGHT_OFFSET).applyMatrix4(state.camera.matrixWorld)

    const flight = flightRef.current
    if (!flight) {
      return
    }
    const progress =
      flight.duration === 0
        ? 1
        : Math.min(1, (performance.now() - flight.startedAt) / flight.duration)
    const eased = 1 - (1 - progress) ** 3 // ease-out: fast start, gentle stop

    partialRotation.identity().slerp(flight.rotation, eased)
    nextPosition
      .copy(flight.fromDirection)
      .applyQuaternion(partialRotation)
      .multiplyScalar(MathUtils.lerp(flight.fromDistance, flight.toDistance, eased))
    state.camera.position.copy(nextPosition)
    state.camera.lookAt(0, 0, 0)

    if (progress < 1) {
      state.invalidate() // ask for the next frame
    } else {
      flightRef.current = null
    }
  })

  return (
    <>
      <ambientLight intensity={1.4} />
      <directionalLight ref={lightRef} intensity={1.6} />

      <Earth texture={texture} />

      {destinations.map((destination) => (
        <CityMarker
          key={destination.id}
          destination={destination}
          isSelected={destination.id === selectedDestinationId}
          onSelect={onSelectDestination}
        />
      ))}

      <OrbitControls
        enablePan={false}
        enableDamping={!reducedMotion}
        dampingFactor={0.08}
        rotateSpeed={0.5}
        zoomSpeed={0.6}
        minDistance={MIN_DISTANCE}
        maxDistance={MAX_DISTANCE}
        // Any manual drag or zoom interrupts an automatic camera flight.
        onStart={() => {
          flightRef.current = null
        }}
      />
    </>
  )
}

export default GlobeScene

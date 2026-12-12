import { Html, useCursor } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { useRef, useState } from 'react'
import {
  DoubleSide,
  MathUtils,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three'
import type { Group } from 'three'
import type { Destination } from '../../destinations/types.ts'
import { latLngToVector3 } from '../utils/coordinates.ts'

// Shared by all markers: created once instead of once per city.
const dotGeometry = new SphereGeometry(0.012, 16, 12)
// Invisible, larger hit area for easier clicking. Radius 0.022 keeps the closest pair of cities
// (Istanbul–İzmir, 0.051 apart) from overlapping.
const hitGeometry = new SphereGeometry(0.022, 12, 8)
const ringGeometry = new RingGeometry(0.02, 0.027, 48)
const dotMaterial = new MeshBasicMaterial({ color: '#f07a5a' })
const selectedDotMaterial = new MeshBasicMaterial({ color: '#fff8ef' })
const ringMaterial = new MeshBasicMaterial({ color: '#f07a5a', side: DoubleSide })
const hitMaterial = new MeshBasicMaterial({ colorWrite: false, depthWrite: false })

const Z_AXIS = new Vector3(0, 0, 1)
const cameraDirection = new Vector3()

/** Ignore clicks that were really drags (pointer moved more than this many pixels). */
const MAX_CLICK_MOVEMENT = 6

interface CityMarkerProps {
  destination: Destination
  isSelected: boolean
  onSelect: (id: string) => void
}

function CityMarker({ destination, isSelected, onSelect }: CityMarkerProps) {
  const groupRef = useRef<Group>(null)
  const labelRef = useRef<HTMLDivElement>(null)
  const [isHovered, setIsHovered] = useState(false)
  useCursor(isHovered)

  // Surface point and outward direction; the group is turned so its local Z axis points outward.
  const normal = latLngToVector3(destination.latitude, destination.longitude)
  const orientation = new Quaternion().setFromUnitVectors(Z_AXIS, normal)

  useFrame(({ camera }) => {
    // Keep markers a similar size on screen: smaller when the camera is close to the surface.
    const surfaceDistance = camera.position.length() - 1
    const scale =
      MathUtils.clamp(surfaceDistance / 2, 0.25, 1) * (isHovered || isSelected ? 1.3 : 1)
    groupRef.current?.scale.setScalar(scale)

    // Hide the label while the city is on the far side of the globe.
    if (labelRef.current) {
      cameraDirection.copy(camera.position).normalize()
      labelRef.current.style.opacity = normal.dot(cameraDirection) > 0.25 ? '1' : '0'
    }
  })

  function handleClick(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    if (event.delta <= MAX_CLICK_MOVEMENT) {
      onSelect(destination.id)
    }
  }

  return (
    // dispose={null}: the shared geometries/materials must survive when one marker is removed.
    <group ref={groupRef} position={normal} quaternion={orientation} dispose={null}>
      <mesh geometry={dotGeometry} material={isSelected ? selectedDotMaterial : dotMaterial} />
      {isSelected && (
        <mesh geometry={ringGeometry} material={ringMaterial} position={[0, 0, 0.002]} />
      )}
      <mesh
        geometry={hitGeometry}
        material={hitMaterial}
        onClick={handleClick}
        onPointerOver={(event) => {
          event.stopPropagation()
          setIsHovered(true)
        }}
        onPointerOut={() => setIsHovered(false)}
      />

      {(isHovered || isSelected) && (
        // style (not the pointerEvents prop) reaches the wrapper div drei places over the canvas:
        // without it, the label box sits on top of the marker and swallows the first click.
        <Html
          position={[0, 0, 0.03]}
          center
          zIndexRange={[20, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            ref={labelRef}
            aria-hidden="true"
            className="-translate-y-5 rounded-full bg-stone-900/85 px-2 py-1 text-xs font-medium whitespace-nowrap text-stone-50"
          >
            {destination.name}
          </div>
        </Html>
      )}
    </group>
  )
}

export default CityMarker

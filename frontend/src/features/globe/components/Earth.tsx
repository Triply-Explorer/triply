import type { ThreeEvent } from '@react-three/fiber'
import { BackSide } from 'three'
import type { CanvasTexture } from 'three'
import { EARTH_RADIUS } from '../utils/coordinates.ts'

interface EarthProps {
  texture: CanvasTexture | null
}

const ATMOSPHERE_LAYERS = [
  { scale: 1.015, opacity: 0.12 },
  { scale: 1.04, opacity: 0.05 },
]

// The Earth "catches" pointer events so markers on the far side cannot be hovered or clicked
// through the planet (React Three Fiber delivers events front to back).
function blockEventsBehind(event: ThreeEvent<PointerEvent | MouseEvent>) {
  event.stopPropagation()
}

function Earth({ texture }: EarthProps) {
  return (
    <group>
      <mesh
        onClick={blockEventsBehind}
        onPointerOver={blockEventsBehind}
        onPointerMove={blockEventsBehind}
      >
        <sphereGeometry args={[EARTH_RADIUS, 96, 64]} />
        {/* key: a new material is created once the map arrives, so the shader includes it. */}
        <meshStandardMaterial
          key={texture ? 'map' : 'plain'}
          map={texture}
          color={texture ? '#ffffff' : '#2d6274'}
          roughness={0.95}
          metalness={0}
        />
      </mesh>

      {/* Atmosphere: two slightly larger, see-through spheres drawn from the inside.
          The outer one is fainter, so the glow fades out softly. */}
      {ATMOSPHERE_LAYERS.map(({ scale, opacity }) => (
        <mesh key={scale} scale={scale}>
          <sphereGeometry args={[EARTH_RADIUS, 64, 32]} />
          <meshBasicMaterial
            color="#9fd0dc"
            transparent
            opacity={opacity}
            side={BackSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  )
}

export default Earth

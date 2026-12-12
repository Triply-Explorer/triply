import { Canvas } from '@react-three/fiber'
import { useRef } from 'react'
import type { Destination } from '../../destinations/types.ts'
import landUrl from '../assets/land-50m.geojson?url'
import { useEarthTexture } from '../hooks/useEarthTexture.ts'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.ts'
import { DEFAULT_CAMERA_POSITION } from '../utils/camera.ts'
import GlobeMessage from './GlobeMessage.tsx'
import GlobeScene from './GlobeScene.tsx'
import type { GlobeCameraControls } from './GlobeScene.tsx'

export interface DestinationGlobeProps {
  destinations: Destination[]
  selectedDestinationId: string | null
  onSelectDestination: (id: string) => void
}

const controlButtonClass =
  'flex h-10 min-w-10 items-center justify-center rounded-xl border border-white/15 bg-stone-900/70 px-2 text-sm font-medium text-stone-50 hover:bg-stone-900'

/** The 3D globe and its HTML controls. Loaded lazily, so Three.js is only downloaded when needed. */
function DestinationGlobe({
  destinations,
  selectedDestinationId,
  onSelectDestination,
}: DestinationGlobeProps) {
  const earth = useEarthTexture(landUrl)
  const reducedMotion = usePrefersReducedMotion()
  const cameraControlsRef = useRef<GlobeCameraControls>(null)

  if (earth.status === 'error') {
    return (
      <GlobeMessage title="The globe could not be loaded">
        The map data did not download. You can still search and choose destinations from the list.
      </GlobeMessage>
    )
  }

  return (
    <div className="relative h-full">
      <Canvas
        // OrbitControls sets an inline "touch-action: none" that blocks page scrolling on phones.
        // This !important class wins over it: vertical swipes scroll the page, while horizontal
        // drags still rotate the globe and two-finger pinches still zoom.
        className="touch-pan-y!"
        // Render only when something changes (drag, zoom, selection), not 60 times a second.
        frameloop="demand"
        // Cap the pixel ratio: sharp on HiDPI screens without rendering 9× the pixels on phones.
        dpr={[1, 1.75]}
        camera={{ position: DEFAULT_CAMERA_POSITION, fov: 45, near: 0.1, far: 20 }}
      >
        <GlobeScene
          ref={cameraControlsRef}
          texture={earth.texture}
          destinations={destinations}
          selectedDestinationId={selectedDestinationId}
          onSelectDestination={onSelectDestination}
          reducedMotion={reducedMotion}
        />
      </Canvas>

      <p className="pointer-events-none absolute bottom-4 left-4 text-xs text-stone-400">
        Map data: Natural Earth
      </p>

      {earth.status === 'loading' && (
        <p
          role="status"
          className="absolute top-4 left-4 rounded-full bg-stone-900/70 px-4 py-2 text-sm text-stone-50"
        >
          Loading map…
        </p>
      )}

      <div className="absolute right-4 bottom-4 flex flex-col items-end gap-2">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => cameraControlsRef.current?.zoomIn()}
          className={controlButtonClass}
        >
          <span aria-hidden="true" className="text-lg leading-none">
            +
          </span>
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => cameraControlsRef.current?.zoomOut()}
          className={controlButtonClass}
        >
          <span aria-hidden="true" className="text-lg leading-none">
            −
          </span>
        </button>
        <button
          type="button"
          onClick={() => cameraControlsRef.current?.resetView()}
          className={`${controlButtonClass} px-4`}
        >
          Reset view
        </button>
      </div>
    </div>
  )
}

export default DestinationGlobe

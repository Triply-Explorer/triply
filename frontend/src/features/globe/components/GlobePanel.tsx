import { lazy, Suspense, useState } from 'react'
import type { DestinationGlobeProps } from './DestinationGlobe.tsx'
import GlobeErrorBoundary from './GlobeErrorBoundary.tsx'
import GlobeMessage from './GlobeMessage.tsx'

// Code splitting: Three.js and the globe are downloaded in a separate file, after the page shows.
const DestinationGlobe = lazy(() => import('./DestinationGlobe.tsx'))

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    // Free the test context right away; the real globe creates its own.
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return context !== null
  } catch {
    return false
  }
}

interface GlobePanelProps extends DestinationGlobeProps {
  id: string
}

/** The globe area of the Explore page, with loading, unsupported and error states. */
function GlobePanel({ id, destinations, ...globeProps }: GlobePanelProps) {
  // Checked once: WebGL support does not change while the page is open.
  const [webGLAvailable] = useState(isWebGLAvailable)
  const cityNames = destinations.map((destination) => destination.name).join(', ')
  const unavailable = (
    <GlobeMessage title="The 3D globe is not available">
      Your browser or device does not support WebGL. Every destination is still available in the
      list.
    </GlobeMessage>
  )

  return (
    <figure
      id={id}
      // Focus target when details opened from the globe are closed.
      tabIndex={-1}
      className="relative h-full overflow-hidden rounded-3xl bg-[#0f1f29]"
    >
      <figcaption className="sr-only">
        {destinations.length > 0
          ? `Interactive 3D globe showing ${destinations.length} destinations: ${cityNames}.`
          : 'Interactive 3D globe. No destinations match the current filters.'}{' '}
        Drag to rotate and scroll or pinch to zoom. Use the destination list to choose a city with
        the keyboard.
      </figcaption>

      {webGLAvailable ? (
        <GlobeErrorBoundary fallback={unavailable}>
          <Suspense
            fallback={<GlobeMessage title="Loading globe…">Preparing the 3D view.</GlobeMessage>}
          >
            <DestinationGlobe destinations={destinations} {...globeProps} />
          </Suspense>
        </GlobeErrorBoundary>
      ) : (
        unavailable
      )}
    </figure>
  )
}

export default GlobePanel

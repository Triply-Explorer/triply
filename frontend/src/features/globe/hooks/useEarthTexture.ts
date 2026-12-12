import { useEffect, useState } from 'react'
import type { CanvasTexture } from 'three'
import { createEarthTexture } from '../utils/earthTexture.ts'
import type { LandGeoJson } from '../utils/earthTexture.ts'

type EarthTextureState =
  | { status: 'loading'; texture: null }
  | { status: 'ready'; texture: CanvasTexture }
  | { status: 'error'; texture: null }

/** Downloads the land GeoJSON with fetch and turns it into a globe texture. */
export function useEarthTexture(url: string): EarthTextureState {
  const [state, setState] = useState<EarthTextureState>({ status: 'loading', texture: null })

  useEffect(() => {
    const controller = new AbortController()
    let texture: CanvasTexture | null = null

    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) {
          throw new Error(`Map data request failed with status ${response.status}`)
        }
        const land = (await response.json()) as LandGeoJson
        texture = createEarthTexture(land)
        setState({ status: 'ready', texture })
      } catch (error) {
        // Aborting is expected when the component unmounts; anything else is a real error.
        if (!controller.signal.aborted) {
          console.warn('Globe map data could not be loaded.', error)
          setState({ status: 'error', texture: null })
        }
      }
    }

    void load()

    // Cleanup: cancel the request and free the GPU memory of the texture.
    return () => {
      controller.abort()
      texture?.dispose()
    }
  }, [url])

  return state
}

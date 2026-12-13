import { useEffect, useRef } from 'react'
import type { ExperienceMode } from '../../app/experience.ts'
import { drawHomeFrontClouds, drawHomeSky, drawStars } from './skyArt.ts'
import './background.css'

const COMPACT_QUERY = '(max-width: 767px)'

/** Redraws a canvas when its size changes (debounced, so resizing stays smooth). */
function useCanvasArt(draw: (canvas: HTMLCanvasElement, compact: boolean) => void) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (canvas === null) return
    let timer: number | undefined
    let lastSize = ''
    const redraw = () => {
      const size = `${canvas.clientWidth}x${canvas.clientHeight}`
      if (size === lastSize) return
      lastSize = size
      draw(canvas, window.matchMedia(COMPACT_QUERY).matches)
    }
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(redraw, lastSize === '' ? 0 : 180)
    })
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [draw])
  return ref
}

/**
 * Everything behind the Earth: the daytime TRIPLY sky (HOME and dashboard) and deep space
 * with stars and the sun (Explore). Both layers stay mounted and cross-fade, so switching
 * screens never flashes or redraws.
 */
export function BackgroundScene({ mode }: { mode: ExperienceMode }) {
  const cloudsRef = useCanvasArt(drawHomeSky)
  const starsRef = useCanvasArt(drawStars)
  const space = mode === 'explore' || mode === 'destination'

  return (
    <div aria-hidden="true" className="triply-backdrop" data-mode={mode}>
      <div className="triply-sky" data-visible={!space} />
      <canvas ref={cloudsRef} className="triply-sky-clouds" data-visible={mode === 'home'} />
      <div className="triply-globe-halo" data-visible={mode === 'dashboard'} />
      <div className="triply-space" data-visible={space}>
        <canvas ref={starsRef} className="triply-stars" />
        <div className="triply-sun" />
      </div>
    </div>
  )
}

/** In front of the Earth (never clickable): low clouds on HOME, the sun's glare in Explore. */
export function ForegroundScene({ mode }: { mode: ExperienceMode }) {
  const frontRef = useCanvasArt(drawHomeFrontClouds)
  return (
    <div aria-hidden="true" className="triply-foreground" data-mode={mode}>
      <canvas ref={frontRef} className="triply-front-clouds" data-visible={mode === 'home'} />
      <div className="triply-sun-glare" data-visible={mode === 'explore'} />
    </div>
  )
}

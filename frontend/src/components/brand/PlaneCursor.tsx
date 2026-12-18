import { useEffect, useRef } from 'react'
import { airplaneSvg } from './airplane.ts'

/**
 * The mouse cursor is the TRIPLY plane: its nose is the pointer's tip, it turns to the
 * direction the mouse moves, and it leaves a dashed orange trail that fades behind it.
 *
 * Only for a real mouse or trackpad (`pointer: fine`); touch screens keep their normal
 * behaviour. With reduced motion the plane stays, the trail is left out. The animation loop
 * runs only while something moves, so an idle cursor costs nothing.
 */

const PLANE_SIZE = 30 // px
/** The nose in the plane's 64 × 64 drawing is at (32, 4): that point is the hotspot. */
const NOSE_Y = (4 / 64) * PLANE_SIZE
/** The resting heading: up and to the left, like a normal arrow cursor (degrees, 0 = +x). */
const REST_HEADING = -135
const TRAIL_LIFETIME_MS = 650
const TRAIL_COLOR = '255 116 15' // #ff740f
const TRAIL_WIDTH = 2.2
const TRAIL_DASH = [6, 6]
/** The heading follows the movement only after this many pixels (no jitter at rest). */
const MIN_STEP = 2.5

interface TrailPoint {
  x: number
  y: number
  time: number
  /** Total distance travelled up to this point: keeps the dashes still on the screen. */
  distance: number
}

const finePointer = '(pointer: fine)'
const reducedMotion = '(prefers-reduced-motion: reduce)'

export function PlaneCursor() {
  const layerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const planeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const layer = layerRef.current
    const canvas = canvasRef.current
    const plane = planeRef.current
    const context = canvas?.getContext('2d')
    if (layer === null || canvas == null || plane === null || context == null) return
    if (!window.matchMedia(finePointer).matches) return

    const root = document.documentElement
    root.classList.add('plane-cursor')
    plane.innerHTML = airplaneSvg(0, true)

    // Modal dialogs (sign in, trips) open in the browser's top layer, above any z-index.
    // The cursor layer is a popover, so it is in the top layer too; each time a dialog opens
    // it is shown again, which puts it back on top of that dialog.
    const raise = () => {
      if (typeof layer.showPopover !== 'function') return
      try {
        if (layer.matches(':popover-open')) layer.hidePopover()
        layer.showPopover()
      } catch {
        // Not supported or not connected: the cursor then stays under open dialogs.
      }
    }
    raise()
    const dialogs = new MutationObserver((changes) => {
      if (changes.some((change) => change.target instanceof HTMLDialogElement)) raise()
    })
    dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })

    let ratio = 1
    const resize = () => {
      ratio = window.devicePixelRatio || 1
      canvas.width = Math.round(window.innerWidth * ratio)
      canvas.height = Math.round(window.innerHeight * ratio)
      canvas.style.width = `${window.innerWidth}px`
      canvas.style.height = `${window.innerHeight}px`
    }
    resize()

    const trail: TrailPoint[] = []
    let x = -100
    let y = -100
    let travelled = 0
    let heading = REST_HEADING
    let targetHeading = REST_HEADING
    let anchor: { x: number; y: number } | null = null
    let frame = 0

    const place = () => {
      plane.style.transform = `translate3d(${(x - PLANE_SIZE / 2).toFixed(1)}px, ${(y - NOSE_Y).toFixed(1)}px, 0) rotate(${(heading + 90).toFixed(1)}deg)`
    }

    const drawTrail = (now: number) => {
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, window.innerWidth, window.innerHeight)
      while (trail.length > 0 && now - (trail[0]?.time ?? now) > TRAIL_LIFETIME_MS) trail.shift()
      context.lineWidth = TRAIL_WIDTH
      context.lineCap = 'round'
      context.setLineDash(TRAIL_DASH)
      for (let index = 1; index < trail.length; index += 1) {
        const from = trail[index - 1]
        const to = trail[index]
        if (from === undefined || to === undefined) continue
        const age = (now - to.time) / TRAIL_LIFETIME_MS
        const alpha = Math.max(0, 1 - age) * 0.9
        if (alpha <= 0) continue
        context.strokeStyle = `rgb(${TRAIL_COLOR} / ${alpha.toFixed(3)})`
        context.lineDashOffset = -from.distance
        context.beginPath()
        context.moveTo(from.x, from.y)
        context.lineTo(to.x, to.y)
        context.stroke()
      }
    }

    const tick = (now: number) => {
      // Turn smoothly along the shortest way round.
      const delta = ((((targetHeading - heading) % 360) + 540) % 360) - 180
      heading = Math.abs(delta) < 0.3 ? targetHeading : heading + delta * 0.25
      place()
      drawTrail(now)
      frame = trail.length > 1 || heading !== targetHeading ? requestAnimationFrame(tick) : 0
    }
    const wake = () => {
      if (frame === 0) frame = requestAnimationFrame(tick)
    }

    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return
      const first = plane.style.opacity !== '1'
      plane.style.opacity = '1'
      const nextX = event.clientX
      const nextY = event.clientY
      if (first || anchor === null) {
        anchor = { x: nextX, y: nextY }
        x = nextX
        y = nextY
        place()
        return
      }
      const step = Math.hypot(nextX - x, nextY - y)
      x = nextX
      y = nextY
      if (Math.hypot(x - anchor.x, y - anchor.y) >= MIN_STEP) {
        targetHeading = (Math.atan2(y - anchor.y, x - anchor.x) * 180) / Math.PI
        anchor = { x, y }
      }
      if (!window.matchMedia(reducedMotion).matches && step > 0) {
        travelled += step
        trail.push({ x, y, time: performance.now(), distance: travelled })
      }
      place()
      wake()
    }
    const hide = () => {
      plane.style.opacity = '0'
      trail.length = 0
      anchor = null
      context.clearRect(0, 0, canvas.width, canvas.height)
    }
    const leave = (event: MouseEvent) => {
      if (event.relatedTarget === null) hide()
    }

    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerdown', move, { passive: true })
    document.addEventListener('mouseout', leave)
    window.addEventListener('blur', hide)
    window.addEventListener('resize', resize)
    return () => {
      cancelAnimationFrame(frame)
      dialogs.disconnect()
      if (layer.matches(':popover-open')) layer.hidePopover()
      root.classList.remove('plane-cursor')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerdown', move)
      document.removeEventListener('mouseout', leave)
      window.removeEventListener('blur', hide)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <div ref={layerRef} aria-hidden="true" popover="manual" className="plane-cursor-layer">
      <canvas ref={canvasRef} className="plane-cursor-trail" />
      <div ref={planeRef} className="plane-cursor-plane" style={{ opacity: 0 }} />
    </div>
  )
}

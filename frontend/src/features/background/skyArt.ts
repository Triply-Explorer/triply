/**
 * Procedural background art, drawn once per screen size on a 2D canvas: soft cumulus clouds
 * and cirrus wisps for the daytime sky, and a star field for space. No image files and no
 * third-party artwork; a fixed seed keeps the picture the same on every visit.
 */

type Random = () => number

/** Small, fast deterministic random numbers (mulberry32). */
function seeded(seed: number): Random {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function prepareCanvas(
  canvas: HTMLCanvasElement,
  maxPixelRatio = 1.5,
): CanvasRenderingContext2D | null {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (width === 0 || height === 0) return null
  const ratio = Math.min(window.devicePixelRatio || 1, maxPixelRatio)
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  const context = canvas.getContext('2d')
  if (context === null) return null
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  return context
}

interface CloudSpec {
  /** Centre x and the flat base line, as shares of the canvas size. */
  x: number
  y: number
  /** Width as a share of the canvas width, height relative to that width. */
  width: number
  height: number
  seed: number
  opacity?: number
}

/** A cumulus cloud: many overlapping puffs, lit from above, shaded and flattened below. */
function drawCumulus(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  spec: CloudSpec,
): void {
  const random = seeded(spec.seed)
  const cloudWidth = spec.width * width
  const cloudHeight = cloudWidth * spec.height
  const centerX = spec.x * width
  const baseY = spec.y * height
  const count = 16 + Math.floor(random() * 10)
  const puffs: { x: number; y: number; r: number }[] = []
  for (let i = 0; i < count; i++) {
    const along = random() * 2 - 1 // −1 … 1 across the cloud
    const centreWeight = 1 - Math.abs(along) * 0.55
    const r = cloudHeight * (0.22 + random() * 0.3) * centreWeight
    puffs.push({
      x: centerX + along * cloudWidth * 0.46,
      y: baseY - r * (0.55 + random() * 0.5) - cloudHeight * 0.28 * centreWeight * random(),
      r,
    })
  }
  puffs.sort((a, b) => a.y - b.y)

  context.save()
  context.globalAlpha = spec.opacity ?? 1
  // Everything below the base line fades out: cumulus clouds have flat bottoms.
  context.beginPath()
  context.rect(centerX - cloudWidth, baseY - cloudHeight * 2, cloudWidth * 2, cloudHeight * 2 + 6)
  context.clip()
  context.filter = 'blur(1.2px)'

  // Shade (blue-grey undersides), then light (white tops, slightly from the upper left).
  for (const puff of puffs) {
    const shade = context.createRadialGradient(
      puff.x,
      puff.y + puff.r * 0.35,
      puff.r * 0.1,
      puff.x,
      puff.y + puff.r * 0.2,
      puff.r * 1.05,
    )
    shade.addColorStop(0, 'rgba(186, 212, 234, 0.95)')
    shade.addColorStop(0.7, 'rgba(204, 225, 243, 0.7)')
    shade.addColorStop(1, 'rgba(214, 234, 250, 0)')
    context.fillStyle = shade
    context.beginPath()
    context.arc(puff.x, puff.y, puff.r * 1.05, 0, Math.PI * 2)
    context.fill()
  }
  for (const puff of puffs) {
    const light = context.createRadialGradient(
      puff.x - puff.r * 0.25,
      puff.y - puff.r * 0.35,
      puff.r * 0.05,
      puff.x,
      puff.y,
      puff.r,
    )
    light.addColorStop(0, 'rgba(255, 255, 255, 1)')
    light.addColorStop(0.55, 'rgba(255, 255, 255, 0.92)')
    light.addColorStop(0.85, 'rgba(246, 251, 255, 0.45)')
    light.addColorStop(1, 'rgba(240, 248, 255, 0)')
    context.fillStyle = light
    context.beginPath()
    context.arc(puff.x, puff.y - puff.r * 0.08, puff.r * 0.92, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}

interface WispSpec {
  x: number
  y: number
  length: number
  angle: number
  seed: number
  opacity?: number
}

/** A cirrus wisp: thin, blurred streaks along a gentle curve. */
function drawWisp(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  spec: WispSpec,
): void {
  const random = seeded(spec.seed)
  const length = spec.length * width
  context.save()
  context.translate(spec.x * width, spec.y * height)
  context.rotate(spec.angle)
  context.globalAlpha = spec.opacity ?? 0.55
  context.filter = 'blur(5px)'
  const strands = 22 + Math.floor(random() * 14)
  for (let i = 0; i < strands; i++) {
    const t = random()
    const x = (t - 0.5) * length
    const bend = Math.sin(t * Math.PI) * length * 0.05
    const y = (random() - 0.5) * length * 0.09 - bend
    const streak = length * (0.08 + random() * 0.18)
    const thickness = 1.5 + random() * 5
    const gradient = context.createLinearGradient(x - streak / 2, y, x + streak / 2, y)
    gradient.addColorStop(0, 'rgba(255,255,255,0)')
    gradient.addColorStop(0.5, `rgba(255,255,255,${0.35 + random() * 0.45})`)
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.beginPath()
    context.ellipse(x, y, streak / 2, thickness, -0.15 + random() * 0.3, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}

/** The HOME sky behind the Earth: wisps high up, cumulus banks low on both sides. */
export function drawHomeSky(canvas: HTMLCanvasElement, compact: boolean): void {
  const context = prepareCanvas(canvas)
  if (context === null) return
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const wisps: WispSpec[] = compact
    ? [
        { x: 0.3, y: 0.12, length: 0.9, angle: -0.35, seed: 11 },
        { x: 0.75, y: 0.4, length: 0.7, angle: -0.25, seed: 12, opacity: 0.4 },
      ]
    : [
        { x: 0.3, y: 0.1, length: 0.32, angle: -0.42, seed: 1 },
        { x: 0.46, y: 0.2, length: 0.26, angle: -0.5, seed: 2, opacity: 0.45 },
        { x: 0.2, y: 0.32, length: 0.22, angle: -0.3, seed: 3, opacity: 0.4 },
        { x: 0.78, y: 0.06, length: 0.2, angle: -0.2, seed: 4, opacity: 0.5 },
        { x: 0.95, y: 0.42, length: 0.18, angle: -0.35, seed: 5, opacity: 0.45 },
        { x: 0.12, y: 0.58, length: 0.2, angle: -0.15, seed: 6, opacity: 0.3 },
      ]
  for (const wisp of wisps) drawWisp(context, width, height, wisp)

  const clouds: CloudSpec[] = compact
    ? [
        { x: 0.1, y: 1.02, width: 0.7, height: 0.34, seed: 21 },
        { x: 0.95, y: 1.03, width: 0.6, height: 0.36, seed: 22 },
      ]
    : [
        { x: 0.1, y: 1.03, width: 0.36, height: 0.48, seed: 31 },
        { x: 0.34, y: 1.06, width: 0.26, height: 0.44, seed: 32 },
        { x: 0.47, y: 0.9, width: 0.12, height: 0.38, seed: 33, opacity: 0.9 },
        { x: 0.99, y: 0.74, width: 0.17, height: 0.46, seed: 34, opacity: 0.95 },
        { x: 0.92, y: 1.03, width: 0.32, height: 0.5, seed: 35 },
        { x: 0.64, y: 1.07, width: 0.22, height: 0.36, seed: 36 },
      ]
  for (const cloud of clouds) drawCumulus(context, width, height, cloud)
}

/** Clouds in front of the HOME Earth: a few low puffs that overlap the bottom of the globe. */
export function drawHomeFrontClouds(canvas: HTMLCanvasElement, compact: boolean): void {
  const context = prepareCanvas(canvas)
  if (context === null) return
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const clouds: CloudSpec[] = compact
    ? [{ x: 0.5, y: 1.06, width: 0.9, height: 0.22, seed: 41, opacity: 0.95 }]
    : [
        { x: 0.84, y: 1.06, width: 0.3, height: 0.34, seed: 51 },
        { x: 0.6, y: 1.08, width: 0.2, height: 0.3, seed: 52, opacity: 0.9 },
        { x: 0.16, y: 1.07, width: 0.3, height: 0.3, seed: 53, opacity: 0.95 },
      ]
  for (const cloud of clouds) drawCumulus(context, width, height, cloud)
}

/** Stars for the Explore space background: many faint points and a few bright ones. */
export function drawStars(canvas: HTMLCanvasElement): void {
  const context = prepareCanvas(canvas, 2)
  if (context === null) return
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const random = seeded(7)
  const count = Math.round((width * height) / 2600)
  for (let i = 0; i < count; i++) {
    const x = random() * width
    // Denser towards the top, where the sky is darkest.
    const y = Math.pow(random(), 1.35) * height
    const bright = random() < 0.06
    const size = bright ? 0.9 + random() * 0.9 : 0.35 + random() * 0.6
    const alpha = bright ? 0.75 + random() * 0.25 : 0.2 + random() * 0.5
    const tint = random()
    const color = tint < 0.15 ? '255, 226, 196' : tint < 0.3 ? '200, 222, 255' : '255, 255, 255'
    if (bright) {
      const glow = context.createRadialGradient(x, y, 0, x, y, size * 4)
      glow.addColorStop(0, `rgba(${color}, ${alpha * 0.6})`)
      glow.addColorStop(1, `rgba(${color}, 0)`)
      context.fillStyle = glow
      context.beginPath()
      context.arc(x, y, size * 4, 0, Math.PI * 2)
      context.fill()
    }
    context.fillStyle = `rgba(${color}, ${alpha})`
    context.beginPath()
    context.arc(x, y, size, 0, Math.PI * 2)
    context.fill()
  }
}

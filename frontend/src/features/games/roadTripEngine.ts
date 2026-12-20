/**
 * TRIPLY Road Trip: a small 2.5D driving game drawn on a canvas (no engine, no dependency).
 *
 * The road is a perspective strip: every object has a depth `z` (1 at the horizon, 0 at the
 * car) and a sideways position `x` (-1 … 1 across the road). Each frame moves the objects
 * toward the car; the car steers left and right. Passport stamps, stars and travel points are
 * collected (in a row they raise a multiplier), fuel adds a few seconds, a shield absorbs one
 * bump, and cones, rocks and barriers are dodged (narrowly: a near-miss bonus). A round starts
 * with a countdown and lasts until the fuel runs out or three bumps, through four countries,
 * each with its own scenery. Everything is game-only: nothing touches real travel data.
 */

export const ROUND_SECONDS = 60
/** Fuel never fills the tank beyond this many seconds… */
export const MAX_TIME = 60
/** …and adds at most this much to a round in all. */
export const FUEL_TOTAL_CAP = 20
export const FUEL_SECONDS = 4
export const COUNTDOWN_SECONDS = 3
const ENV_SECONDS = 15
const BLEND_SECONDS = 1.6
const LIVES = 3
const CAR_Z = 0.035
const HIT_DEPTH = 0.045
const HIT_WIDTH = 0.3
/** An obstacle passing closer than this (but not hitting) is a near miss. */
const NEAR_WIDTH = 0.62
export const NEAR_MISS_POINTS = 15
/** Every COMBO_STEP collections in a row raise the multiplier, up to MAX_MULTIPLIER. */
export const COMBO_STEP = 4
export const MAX_MULTIPLIER = 4
/** The combo ends after this long without collecting anything (or at a bump). */
const COMBO_WINDOW = 3.5
const LANES = [-0.62, 0, 0.62]

export type ItemKind = 'stamp' | 'star' | 'point' | 'fuel' | 'shield' | 'cone' | 'rock' | 'barrier'
const POINTS: Partial<Record<ItemKind, number>> = { stamp: 100, star: 25, point: 10 }
const OBSTACLES: ReadonlySet<ItemKind> = new Set(['cone', 'rock', 'barrier'])

interface Item {
  kind: ItemKind
  x: number
  z: number
  taken: boolean
  spin: number
  passed: boolean
}

type SceneryKind =
  | 'olive'
  | 'house'
  | 'boulder'
  | 'cypress'
  | 'farm'
  | 'vine'
  | 'sakura'
  | 'torii'
  | 'lantern'
  | 'pine'
  | 'chalet'
  | 'snowpine'

interface Scenery {
  kind: SceneryKind
  x: number
  z: number
  seed: number
}

interface Burst {
  x: number
  text: string
  color: string
  age: number
  big: boolean
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  color: string
  size: number
}

/** Country environments (styled scenery: nothing here claims to show a real place). */
export interface Environment {
  id: 'turkey' | 'italy' | 'japan' | 'switzerland'
  country: string
  place: string
  stamp: string
  sky: [string, string, string]
  sun: string
  ground: [string, string]
  road: [string, string]
  kerb: [string, string]
  line: string
  haze: string
  scenery: { left: SceneryKind[]; right: SceneryKind[] }
}

export const ENVIRONMENTS: Environment[] = [
  {
    id: 'turkey',
    country: 'Türkiye',
    place: 'Aegean coast road',
    stamp: '#2f7fc1',
    sky: ['#123a6b', '#3f8fcf', '#ffd9a8'],
    sun: '#fff2c4',
    ground: ['#8f8b4f', '#827e47'],
    road: ['#4a4e5c', '#3f4250'],
    kerb: ['#ffffff', '#2f7fc1'],
    line: '#ffffffd0',
    haze: '#ffe3bd',
    scenery: { left: ['boulder', 'olive'], right: ['olive', 'house', 'olive'] },
  },
  {
    id: 'italy',
    country: 'Italy',
    place: 'Tuscan countryside',
    stamp: '#b5562a',
    sky: ['#3a2a52', '#d2774a', '#ffd38a'],
    sun: '#ffe7a8',
    ground: ['#a9a24b', '#9a9340'],
    road: ['#5b4d44', '#4e423a'],
    kerb: ['#ffffff', '#c0392b'],
    line: '#fff4dcd0',
    haze: '#ffd9a0',
    scenery: { left: ['cypress', 'vine', 'cypress'], right: ['cypress', 'farm', 'vine'] },
  },
  {
    id: 'japan',
    country: 'Japan',
    place: 'Sakura road',
    stamp: '#d94f7a',
    sky: ['#2b2448', '#a86a9a', '#ffd0dc'],
    sun: '#fff0f4',
    ground: ['#6f8a5a', '#647e50'],
    road: ['#3b3c4a', '#33343f'],
    kerb: ['#ffffff', '#d94f7a'],
    line: '#ffffffd0',
    haze: '#ffdbe5',
    scenery: { left: ['sakura', 'lantern', 'sakura'], right: ['sakura', 'torii', 'sakura'] },
  },
  {
    id: 'switzerland',
    country: 'Switzerland',
    place: 'Alpine pass',
    stamp: '#d8343a',
    sky: ['#0f2f5c', '#4b8fd6', '#dbeeff'],
    sun: '#ffffff',
    ground: ['#5f8a4f', '#557d46'],
    road: ['#55585f', '#4a4d54'],
    kerb: ['#ffffff', '#d8343a'],
    line: '#ffd23a',
    haze: '#e8f4ff',
    scenery: { left: ['pine', 'snowpine', 'pine'], right: ['pine', 'chalet', 'snowpine'] },
  },
]

export interface Hud {
  score: number
  time: number
  lives: number
  country: string
  place: string
  shield: boolean
  multiplier: number
  combo: number
  /** Seconds left on the countdown (3, 2, 1), 0 while driving. */
  countdown: number
}

export interface RoundResult {
  score: number
  stamps: number
  stars: number
  points: number
  crashes: number
  fuel: number
  shields: number
  nearMisses: number
  bestMultiplier: number
  /** Countries driven through, in order (game-only). */
  countries: string[]
}

export interface RoadTripDebugState {
  timeLeft: number
  lives: number
  shield: boolean
  multiplier: number
  combo: number
  score: number
  nearMisses: number
  fuelAdded: number
  speed: number
  driven: number
  country: string
  counting: boolean
}

export interface RoadTripGame {
  start(): void
  pause(): void
  resume(): void
  /** -1 left, 0 straight, 1 right. */
  steer(direction: -1 | 0 | 1): void
  destroy(): void
  /** Test helpers (exposed by the development build only). */
  debug: {
    place(kind: ItemKind, x: number, z: number): void
    quiet(on: boolean): void
    skip(seconds: number): void
    state(): RoadTripDebugState
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
/** Depth → 1 at the car, 0 at the horizon (perspective). */
const scaleAt = (z: number) => (1 / (1 + 6 * z) - 1 / 7) / (1 - 1 / 7)
const hash = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1

export function createRoadTrip(
  canvas: HTMLCanvasElement,
  events: {
    onHud: (hud: Hud) => void
    onOver: (result: RoundResult) => void
  },
  options: { calm: boolean },
): RoadTripGame {
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('Canvas 2D is not available')
  const ctx = context
  const calm = options.calm

  let width = 0
  let height = 0
  let playing = false
  let paused = false
  let quiet = false
  let frame = 0
  let last = 0
  let clock = 0
  let driven = 0
  let timeLeft = ROUND_SECONDS
  let countdown = 0
  let ending = 0
  let travelled = 0
  let carX = 0
  let carTilt = 0
  let steering: -1 | 0 | 1 = 0
  let lives = LIVES
  let score = 0
  let shield = false
  let combo = 0
  let comboTimer = 0
  let multiplier = 1
  let fuelAdded = 0
  let invulnerable = 0
  let shake = 0
  let flash = 0
  let spawnIn = 0.6
  let sceneryIn = 0
  let envIndex = 0
  let envFrom = 0
  let blend = 1
  let items: Item[] = []
  let scenery: Scenery[] = []
  let bursts: Burst[] = []
  let particles: Particle[] = []
  let petals: Particle[] = []
  let stats: RoundResult = emptyStats()
  let lastHud = ''
  let pendingResult: RoundResult | null = null

  function emptyStats(): RoundResult {
    return {
      score: 0,
      stamps: 0,
      stars: 0,
      points: 0,
      crashes: 0,
      fuel: 0,
      shields: 0,
      nearMisses: 0,
      bestMultiplier: 1,
      countries: [ENVIRONMENTS[0].country],
    }
  }

  const resize = () => {
    // The layout size (a page transition's transform must not change the resolution).
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    const pixelWidth = Math.round(width * ratio)
    const pixelHeight = Math.round(height * ratio)
    // Setting the size clears the canvas: only when it really changed.
    if (canvas.width === pixelWidth && canvas.height === pixelHeight) return false
    canvas.width = pixelWidth
    canvas.height = pixelHeight
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    return true
  }
  // Redrawn straight away, so a resize while paused does not leave the road blank.
  const observer = new ResizeObserver(() => {
    if (resize()) draw()
  })
  observer.observe(canvas)
  resize()

  const env = () => ENVIRONMENTS[envIndex]
  /** Gets faster through the round: the difficulty curve. */
  const speed = () => {
    if (!playing) return ending > 0 ? 0.55 * ending : calm ? 0 : 0.32
    if (countdown > 0) return 0.32
    return 0.55 + Math.min(0.8, driven * 0.013)
  }

  function hud() {
    const next: Hud = {
      score,
      time: Math.max(0, Math.ceil(timeLeft)),
      lives,
      country: env().country,
      place: env().place,
      shield,
      multiplier,
      combo,
      countdown: countdown > 0 ? Math.ceil(countdown) : 0,
    }
    const text = JSON.stringify(next)
    if (text !== lastHud) {
      lastHud = text
      events.onHud(next)
    }
  }

  /* ------------------------------------------------------------- the round */

  /** A row of things at the horizon; obstacles always leave at least one lane free. */
  function spawn() {
    const roll = Math.random()
    const free = Math.floor(Math.random() * 3)
    const hard = Math.min(1, driven / 55)
    if (roll < 0.4 + hard * 0.12) {
      const blocked = LANES.map((_, lane) => lane).filter(
        (lane) => lane !== free && Math.random() < 0.3 + hard * 0.38,
      )
      if (blocked.length === 0) blocked.push((free + 1) % 3)
      for (const lane of blocked) {
        const kinds: ItemKind[] = ['cone', 'rock', 'barrier']
        place(kinds[Math.floor(Math.random() * kinds.length)], LANES[lane], 1)
      }
      // A reward in the free lane, for the brave.
      if (Math.random() < 0.55) place('star', LANES[free], 1.04)
    } else if (roll < 0.83) {
      // A short trail of travel points, maybe crossing lanes.
      const from = LANES[free]
      const to = LANES[clamp(free + (Math.random() < 0.5 ? -1 : 1), 0, 2)]
      for (let index = 0; index < 5; index++) {
        place('point', from + ((to - from) * index) / 4, 1 + index * 0.07)
      }
    } else if (roll < 0.9 && fuelAdded < FUEL_TOTAL_CAP && timeLeft < MAX_TIME - FUEL_SECONDS) {
      place('fuel', LANES[free], 1)
    } else if (roll < 0.95 && !shield && !items.some((item) => item.kind === 'shield')) {
      place('shield', LANES[free], 1)
    } else {
      place('stamp', LANES[free], 1)
    }
  }

  function place(kind: ItemKind, x: number, z: number) {
    items.push({ kind, x, z, taken: false, spin: Math.random() * 3, passed: false })
  }

  function crash(item: Item) {
    item.taken = true
    if (invulnerable > 0) return
    combo = 0
    comboTimer = 0
    multiplier = 1
    if (shield) {
      shield = false
      invulnerable = 1
      burst(item.x, 'Shield saved you!', '#8fd0f5', true)
      sparks(item, ['#8fd0f5', '#ffffff'], 14)
      return
    }
    lives -= 1
    stats.crashes += 1
    invulnerable = 1.8
    shake = calm ? 0 : 0.4
    flash = calm ? 0 : 0.25
    burst(item.x, 'Bump!', '#ff8a7a', true)
    sparks(item, ['#ff8a7a', '#ffd27a', '#ffffff'], 16)
    if (lives <= 0) finish()
  }

  function collect(item: Item) {
    item.taken = true
    if (item.kind === 'fuel') {
      const add = Math.max(
        0,
        Math.min(FUEL_SECONDS, MAX_TIME - timeLeft, FUEL_TOTAL_CAP - fuelAdded),
      )
      timeLeft += add
      fuelAdded += add
      stats.fuel += 1
      burst(item.x, add > 0 ? `Fuel +${Math.round(add)}s` : 'Tank full', '#7fe0a8', false)
      sparks(item, ['#7fe0a8', '#e9fff2'], 12)
      return
    }
    if (item.kind === 'shield') {
      shield = true
      stats.shields += 1
      burst(item.x, 'Shield on', '#8fd0f5', false)
      sparks(item, ['#8fd0f5', '#ffffff'], 12)
      return
    }
    combo += 1
    comboTimer = COMBO_WINDOW
    const nextMultiplier = Math.min(MAX_MULTIPLIER, 1 + Math.floor(combo / COMBO_STEP))
    const raised = nextMultiplier > multiplier
    multiplier = nextMultiplier
    stats.bestMultiplier = Math.max(stats.bestMultiplier, multiplier)
    const points = (POINTS[item.kind] ?? 0) * multiplier
    score += points
    if (item.kind === 'stamp') stats.stamps += 1
    if (item.kind === 'star') stats.stars += 1
    if (item.kind === 'point') stats.points += 1
    const color = item.kind === 'stamp' ? '#ffd27a' : item.kind === 'star' ? '#fff1a6' : '#ffb27a'
    burst(
      item.x,
      raised ? `Combo ×${multiplier}!` : item.kind === 'stamp' ? `Stamp! +${points}` : `+${points}`,
      raised ? '#ffffff' : color,
      raised || item.kind === 'stamp',
    )
    sparks(item, [color, '#f47721', '#fff4e6'], item.kind === 'point' ? 6 : 14)
  }

  function nearMiss(item: Item) {
    item.passed = true
    if (item.taken || invulnerable > 0) return
    const gap = Math.abs(item.x - carX)
    if (gap <= HIT_WIDTH || gap > NEAR_WIDTH) return
    const points = NEAR_MISS_POINTS * multiplier
    score += points
    stats.nearMisses += 1
    burst(item.x, `Near miss +${points}`, '#9fe3ff', false)
  }

  function burst(x: number, text: string, color: string, big: boolean) {
    bursts.push({ x, text, color, age: 0, big })
  }

  function sparks(item: Item, colors: string[], count: number) {
    if (calm) return
    const s = scaleAt(clamp(item.z, 0, 1))
    const x = cxAt(s) + item.x * roadHalf(s)
    const y = yAt(s) - roadHalf(s) * 0.22
    for (let index = 0; index < count; index++) {
      const angle = (index / count) * Math.PI * 2 + Math.random() * 0.5
      const force = height * (0.25 + Math.random() * 0.35)
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * force,
        vy: Math.sin(angle) * force - height * 0.2,
        life: 0,
        max: 0.5 + Math.random() * 0.35,
        color: colors[index % colors.length],
        size: Math.max(2, height * (0.006 + Math.random() * 0.006)),
      })
    }
  }

  function finish() {
    if (!playing) return
    playing = false
    stats = { ...stats, score }
    pendingResult = stats
    combo = 0
    // A short slowing-down before the results (straight away with reduced motion).
    ending = calm ? 0 : 1
    if (ending === 0) deliver()
    hud()
  }

  function deliver() {
    if (pendingResult === null) return
    const result = pendingResult
    pendingResult = null
    events.onOver(result)
  }

  function chooseEnvironment() {
    const next = Math.floor(driven / ENV_SECONDS) % ENVIRONMENTS.length
    if (next === envIndex) return
    envFrom = envIndex
    envIndex = next
    blend = calm ? 1 : 0
    const country = ENVIRONMENTS[next].country
    if (playing && !stats.countries.includes(country)) {
      stats.countries = [...stats.countries, country]
    }
    burst(0, `Welcome to ${country}`, '#ffffff', true)
  }

  function step(dt: number) {
    clock += dt
    const v = speed()
    travelled += v * dt
    blend = Math.min(1, blend + dt / BLEND_SECONDS)
    for (const item of bursts) item.age += dt
    bursts = bursts.filter((item) => item.age < 1.1)
    updateParticles(dt)
    moveScenery(v, dt)
    shake = Math.max(0, shake - dt)
    flash = Math.max(0, flash - dt)

    if (ending > 0) {
      ending = Math.max(0, ending - dt)
      for (const item of items) item.z -= v * dt * 0.62
      if (ending === 0) deliver()
      return
    }
    if (!playing) {
      // The start screen: the car weaves gently along the road.
      if (!calm) carX = Math.sin(clock * 0.8) * 0.35
      carTilt = calm ? 0 : Math.cos(clock * 0.8) * 0.035
      return
    }
    carX = clamp(carX + steering * dt * 1.6, -0.85, 0.85)
    carTilt += (steering * 0.09 - carTilt) * Math.min(1, dt * 10)
    if (countdown > 0) {
      countdown = Math.max(0, countdown - dt)
      if (countdown === 0) burst(0, 'Go!', '#ffd27a', true)
      hud()
      return
    }

    driven += dt
    timeLeft -= dt
    if (timeLeft <= 0) {
      timeLeft = 0
      finish()
      return
    }
    chooseEnvironment()
    invulnerable = Math.max(0, invulnerable - dt)
    if (combo > 0) {
      comboTimer -= dt
      if (comboTimer <= 0) {
        combo = 0
        multiplier = 1
      }
    }

    spawnIn -= dt
    if (spawnIn <= 0 && !quiet) {
      spawn()
      spawnIn = Math.max(0.5, 1.05 - driven * 0.009) / (v / 0.55)
    }
    for (const item of items) {
      item.z -= v * dt * 0.62
      item.spin += dt
      if (OBSTACLES.has(item.kind) && !item.passed && item.z < CAR_Z - HIT_DEPTH) nearMiss(item)
      if (item.taken || item.z > CAR_Z + HIT_DEPTH || item.z < CAR_Z - HIT_DEPTH) continue
      if (Math.abs(item.x - carX) > HIT_WIDTH) continue
      if (OBSTACLES.has(item.kind)) crash(item)
      else collect(item)
      if (!playing) return
    }
    items = items.filter((item) => item.z > -0.1 && !(item.taken && !OBSTACLES.has(item.kind)))
    hud()
  }

  /* ------------------------------------------------------------- scenery */

  function addScenery(z: number) {
    for (const side of [-1, 1] as const) {
      const seed = Math.random()
      if (seed < 0.25) continue
      const list = side < 0 ? env().scenery.left : env().scenery.right
      scenery.push({
        kind: list[Math.floor(Math.random() * list.length) % list.length],
        x: side * (1.3 + Math.random() * 0.9),
        z,
        seed,
      })
    }
  }

  function seedScenery() {
    scenery = []
    for (let z = 0.02; z < 1; z += 0.07) addScenery(z)
  }

  function moveScenery(v: number, dt: number) {
    for (const item of scenery) item.z -= v * dt * 0.62
    scenery = scenery.filter((item) => item.z > -0.12)
    sceneryIn -= v * dt * 0.62
    if (sceneryIn <= 0) {
      addScenery(1.02)
      sceneryIn = 0.07
    }
    // Cherry petals drift across the Japanese road.
    if (!calm && envIndex === 2 && petals.length < 40 && Math.random() < dt * 14) {
      petals.push({
        x: Math.random() * width,
        y: -10,
        vx: -20 - Math.random() * 30,
        vy: 30 + Math.random() * 40,
        life: 0,
        max: 6,
        color: Math.random() < 0.5 ? '#ffc4d6' : '#ffe1ea',
        size: 2 + Math.random() * 3,
      })
    }
  }

  function updateParticles(dt: number) {
    for (const p of particles) {
      p.life += dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vy += height * 1.4 * dt
    }
    particles = particles.filter((p) => p.life < p.max)
    for (const p of petals) {
      p.life += dt
      p.x += (p.vx + Math.sin(p.life * 3) * 20) * dt
      p.y += p.vy * dt
    }
    petals = petals.filter((p) => p.y < height + 10 && p.life < p.max)
  }

  /* --------------------------------------------------------------- drawing */

  const horizon = () => height * 0.4
  const roadHalf = (s: number) => width * (0.018 + 0.44 * s)
  const yAt = (s: number) => horizon() + (height - horizon()) * s
  /** The road bends gently left and right far ahead (the car's end stays put). */
  const bend = () => Math.sin(travelled * 0.06) * (calm ? 0.35 : 0.7)
  const cxAt = (s: number) => width / 2 + bend() * (1 - s) ** 2 * width * 0.3

  function drawSky(e: Environment) {
    const top = horizon()
    const sky = ctx.createLinearGradient(0, 0, 0, top)
    sky.addColorStop(0, e.sky[0])
    sky.addColorStop(0.62, e.sky[1])
    sky.addColorStop(1, e.sky[2])
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, width, top + 1)
    const sunX = width * (0.62 - bend() * 0.06)
    const sunY = top - height * 0.13
    const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, height * 0.32)
    glow.addColorStop(0, `${e.sun}aa`)
    glow.addColorStop(1, `${e.sun}00`)
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, width, top)
    ctx.fillStyle = e.sun
    ctx.beginPath()
    ctx.arc(sunX, sunY, height * 0.045, 0, Math.PI * 2)
    ctx.fill()
    // Soft clouds drifting.
    ctx.fillStyle = '#ffffff30'
    for (let index = 0; index < 3; index++) {
      const x =
        ((index * 0.37 + (calm ? 0 : clock) * 0.004 * (index + 1)) % 1.3) * width - width * 0.15
      const y = height * (0.07 + index * 0.06)
      ctx.beginPath()
      ctx.ellipse(x, y, width * 0.08, height * 0.018, 0, 0, Math.PI * 2)
      ctx.ellipse(
        x + width * 0.05,
        y - height * 0.012,
        width * 0.05,
        height * 0.02,
        0,
        0,
        Math.PI * 2,
      )
      ctx.fill()
    }
  }

  const wrap = (x: number, span: number) => ((x % span) + span) % span

  /** The far scenery of each country: sea and islands, hills, Fuji, the Alps. */
  function drawFar(e: Environment) {
    const top = horizon()
    const shift = -bend() * width * 0.06 - travelled * 6
    switch (e.id) {
      case 'turkey': {
        // The Aegean with islands on it, white villages on the hills to the right.
        ctx.fillStyle = '#2e74b3'
        ctx.fillRect(0, top - height * 0.012, width, height * 0.012 + 2)
        ctx.fillStyle = '#5a7d8c'
        for (let k = 0; k < 4; k++) {
          const x = wrap((k * 0.29 + 0.05) * width + shift * 0.3, width * 1.2) - width * 0.1
          ctx.beginPath()
          ctx.ellipse(x, top - height * 0.012, width * 0.06, height * 0.022, 0, Math.PI, 0)
          ctx.fill()
        }
        ridge('#7d8a52', 0.5, 0.05, 0.03, 0.011, shift * 0.6, 1)
        ctx.fillStyle = '#f7f4ec'
        for (let k = 0; k < 14; k++) {
          const x = wrap((k * 0.071 + 0.58) * width + shift * 0.6, width * 1.1)
          if (x < width * 0.53) continue
          const h = height * (0.012 + hash(k) * 0.01)
          ctx.fillRect(x, top - height * 0.045 - hash(k + 3) * height * 0.02, h * 1.4, h)
        }
        break
      }
      case 'italy': {
        ridge('#8f7a8f', 0, 0.075, 0.03, 0.006, shift * 0.25)
        ridge('#9b9a52', 0, 0.05, 0.03, 0.009, shift * 0.45)
        ridge('#b9a24a', 0, 0.03, 0.02, 0.014, shift * 0.7)
        // Cypress lines on the ridge and a hilltop farmhouse.
        ctx.fillStyle = '#3d4a28'
        for (let k = 0; k < 9; k++) {
          const x = wrap((k * 0.11 + 0.1) * width + shift * 0.7, width * 1.1)
          ctx.beginPath()
          ctx.ellipse(x, top - height * 0.035, width * 0.004, height * 0.02, 0, 0, Math.PI * 2)
          ctx.fill()
        }
        const fx = wrap(width * 0.3 + shift * 0.45, width)
        ctx.fillStyle = '#e8d2a6'
        ctx.fillRect(fx, top - height * 0.07, width * 0.035, height * 0.022)
        ctx.fillStyle = '#b5562a'
        ctx.beginPath()
        ctx.moveTo(fx - width * 0.004, top - height * 0.07)
        ctx.lineTo(fx + width * 0.0175, top - height * 0.082)
        ctx.lineTo(fx + width * 0.039, top - height * 0.07)
        ctx.fill()
        break
      }
      case 'japan': {
        // Mount Fuji with its snow cap, then low hills and a pagoda.
        const fx = width * 0.35 - bend() * width * 0.05
        ctx.fillStyle = '#6f6597'
        ctx.beginPath()
        ctx.moveTo(fx - width * 0.32, top)
        ctx.lineTo(fx - width * 0.05, top - height * 0.2)
        ctx.lineTo(fx + width * 0.05, top - height * 0.2)
        ctx.lineTo(fx + width * 0.32, top)
        ctx.fill()
        ctx.fillStyle = '#f6f2fb'
        ctx.beginPath()
        ctx.moveTo(fx - width * 0.1, top - height * 0.135)
        ctx.lineTo(fx - width * 0.05, top - height * 0.2)
        ctx.lineTo(fx + width * 0.05, top - height * 0.2)
        ctx.lineTo(fx + width * 0.1, top - height * 0.135)
        for (let k = 0; k < 5; k++) {
          ctx.lineTo(fx + width * (0.06 - k * 0.04), top - height * (k % 2 ? 0.15 : 0.13))
        }
        ctx.fill()
        ridge('#7b6a8a', 0, 0.035, 0.02, 0.012, shift * 0.5)
        const px = wrap(width * 0.78 + shift * 0.5, width)
        ctx.fillStyle = '#4a3a5c'
        for (let level = 0; level < 4; level++) {
          const w = width * (0.03 - level * 0.005)
          const y = top - height * (0.04 + level * 0.018)
          ctx.fillRect(px - w / 2, y, w, height * 0.006)
          ctx.fillRect(px - w * 0.3, y + height * 0.006, w * 0.6, height * 0.012)
        }
        break
      }
      case 'switzerland': {
        // Jagged snowy peaks in two ranges.
        peaks('#7c95b8', 0.22, shift * 0.15, 7)
        peaks('#5d7898', 0.14, shift * 0.3, 11)
        ridge('#4f7a45', 0, 0.03, 0.015, 0.012, shift * 0.6)
        break
      }
    }
  }

  function ridge(
    color: string,
    from: number,
    base: number,
    amp: number,
    freq: number,
    shift: number,
    to = 1,
  ) {
    const top = horizon()
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(width * from, top)
    for (let x = width * from; x <= width * to + 20; x += 20) {
      const wave = Math.sin((x - shift) * freq) * 0.6 + Math.sin((x - shift) * freq * 2.3) * 0.4
      ctx.lineTo(x, top - height * (base + amp * wave))
    }
    ctx.lineTo(width * to + 20, top)
    ctx.closePath()
    ctx.fill()
  }

  function peaks(color: string, tall: number, shift: number, count: number) {
    const top = horizon()
    const stride = width / (count - 1)
    const offset = wrap(shift, stride)
    const first = Math.floor(shift / stride)
    const tips: [number, number][] = []
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(-stride * 2, top)
    for (let k = -1; k <= count + 1; k++) {
      const x = k * stride + offset
      const h = height * tall * (0.55 + hash(k - first) * 0.45)
      ctx.lineTo(x - stride * 0.5, top - h * 0.45)
      ctx.lineTo(x, top - h)
      tips.push([x, h])
    }
    ctx.lineTo(width + stride * 2, top)
    ctx.fill()
    ctx.fillStyle = '#f4f8ff'
    for (const [x, h] of tips) {
      ctx.beginPath()
      ctx.moveTo(x, top - h)
      ctx.lineTo(x - stride * 0.16, top - h * 0.78)
      ctx.lineTo(x - stride * 0.05, top - h * 0.82)
      ctx.lineTo(x + stride * 0.03, top - h * 0.76)
      ctx.lineTo(x + stride * 0.14, top - h * 0.8)
      ctx.closePath()
      ctx.fill()
    }
  }

  function drawGround(e: Environment) {
    const top = horizon()
    ctx.fillStyle = e.ground[0]
    ctx.fillRect(0, top, width, height - top)
    const bands = 26
    for (let index = 0; index < bands; index++) {
      const z0 = index / bands
      const z1 = (index + 1) / bands
      if (Math.floor(z0 * bands * 1.5 + travelled * 9) % 2 !== 0) continue
      const y0 = yAt(scaleAt(z0))
      const y1 = yAt(scaleAt(z1))
      ctx.fillStyle = e.ground[1]
      ctx.fillRect(0, y1, width, y0 - y1 + 1)
    }
    if (e.id === 'turkey') {
      // The sea comes up to a rocky shore left of the road, with moving wave lines.
      ctx.fillStyle = '#2f78b8'
      ctx.beginPath()
      ctx.moveTo(0, top)
      for (let k = 0; k <= 12; k++) {
        const s = k / 12
        const edge = cxAt(s) - roadHalf(s) * (1.55 + 0.15 * Math.sin(k * 1.7))
        ctx.lineTo(Math.max(0, edge), yAt(s))
      }
      ctx.lineTo(0, height)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = '#ffffff55'
      ctx.lineWidth = 1.5
      for (let k = 0; k < 7; k++) {
        const s = ((k / 7 + travelled * 0.5) % 1) ** 2
        const y = yAt(s)
        const x = cxAt(s) - roadHalf(s) * 2.4
        if (x < 4) continue
        ctx.beginPath()
        ctx.moveTo(Math.max(0, x - roadHalf(s) * 0.6), y)
        ctx.lineTo(x, y)
        ctx.stroke()
      }
    } else if (e.id === 'italy') {
      // Vineyard rows running towards the horizon.
      ctx.strokeStyle = '#6f7a2c88'
      ctx.lineWidth = 1.4
      for (const side of [-1, 1]) {
        for (let k = 0; k < 7; k++) {
          const offset = 1.5 + k * 0.55
          ctx.beginPath()
          ctx.moveTo(cxAt(0) + side * roadHalf(0) * offset, yAt(0))
          ctx.lineTo(cxAt(1) + side * roadHalf(1) * offset, yAt(1))
          ctx.stroke()
        }
      }
    } else if (e.id === 'japan') {
      // Fallen petals on the verges.
      ctx.fillStyle = '#ffc4d6aa'
      for (let k = 0; k < 60; k++) {
        const s = ((hash(k) + travelled * 0.9) % 1) ** 2
        const side = k % 2 ? 1 : -1
        const x = cxAt(s) + side * roadHalf(s) * (1.12 + hash(k + 9) * 1.6)
        ctx.fillRect(x, yAt(s), 1 + s * 3, 1 + s * 2)
      }
    } else {
      // Snow patches on the Alpine meadows.
      ctx.fillStyle = '#f2f7ff'
      for (let k = 0; k < 18; k++) {
        const s = ((hash(k) + travelled * 0.9) % 1) ** 2
        const side = k % 2 ? 1 : -1
        const x = cxAt(s) + side * roadHalf(s) * (1.3 + hash(k + 4) * 1.4)
        ctx.beginPath()
        ctx.ellipse(x, yAt(s), roadHalf(s) * 0.18, roadHalf(s) * 0.03, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  /** A strip between two depths: centres c0/c1, half-widths w0/w1. */
  function strip(
    color: string,
    c0: number,
    w0: number,
    c1: number,
    w1: number,
    y0: number,
    y1: number,
  ) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(c0 - w0, y0 + 0.5)
    ctx.lineTo(c0 + w0, y0 + 0.5)
    ctx.lineTo(c1 + w1, y1)
    ctx.lineTo(c1 - w1, y1)
    ctx.closePath()
    ctx.fill()
  }

  function drawRoad(e: Environment) {
    const bands = 26
    for (let index = 0; index < bands; index++) {
      const z0 = index / bands
      const z1 = (index + 1) / bands
      const stripe = Math.floor(z0 * bands * 1.5 + travelled * 9) % 2 === 0
      const s0 = scaleAt(z0)
      const s1 = scaleAt(z1)
      const y0 = yAt(s0)
      const y1 = yAt(s1)
      const c0 = cxAt(s0)
      const c1 = cxAt(s1)
      const h0 = roadHalf(s0)
      const h1 = roadHalf(s1)
      strip(e.road[stripe ? 0 : 1], c0, h0, c1, h1, y0, y1)
      // Kerbs, striped in the country's colours.
      for (const side of [-1, 1]) {
        const kerb = stripe ? e.kerb[0] : e.kerb[1]
        strip(kerb, c0 + side * h0 * 1.035, h0 * 0.035, c1 + side * h1 * 1.035, h1 * 0.035, y0, y1)
      }
      // Lane markings move toward the car; the Alpine road has a solid yellow centre pair.
      if (e.id === 'switzerland') {
        for (const lane of [-0.31, 0.31]) {
          strip(e.line, c0 + lane * h0, h0 * 0.016, c1 + lane * h1, h1 * 0.016, y0, y1)
        }
      } else if (stripe) {
        for (const lane of [-0.31, 0.31]) {
          strip(e.line, c0 + lane * h0, h0 * 0.022, c1 + lane * h1, h1 * 0.022, y0, y1)
        }
      }
      // Guard rails: on the sea side of the Aegean road, on both sides in the Alps.
      if (e.id === 'turkey' || e.id === 'switzerland') {
        for (const side of e.id === 'turkey' ? [-1] : [-1, 1]) {
          const x0 = c0 + side * h0 * 1.16
          const post = h0 * 0.07
          if (stripe) {
            ctx.fillStyle = '#9aa1ad'
            ctx.fillRect(x0 - post * 0.12, y0 - post * 1.4, post * 0.24 + 1, post * 1.4)
          }
          if (index < bands - 1) {
            const x1 = c1 + side * h1 * 1.16
            ctx.strokeStyle = '#e4e8ef'
            ctx.lineWidth = Math.max(1, post * 0.35)
            ctx.beginPath()
            ctx.moveTo(x0, y0 - post * 1.2)
            ctx.lineTo(x1, y1 - h1 * 0.07 * 1.2)
            ctx.stroke()
          }
        }
      }
    }
    // A haze at the horizon.
    const top = horizon()
    const haze = ctx.createLinearGradient(0, top - 8, 0, top + height * 0.08)
    haze.addColorStop(0, `${e.haze}bb`)
    haze.addColorStop(1, `${e.haze}00`)
    ctx.fillStyle = haze
    ctx.fillRect(0, top - 8, width, height * 0.08 + 8)
  }

  function trunk(x: number, g: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x - w / 2, g - h, w, h)
  }

  function blob(x: number, y: number, rx: number, ry: number, color: string) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  function drawScenery(item: Scenery) {
    if (item.z > 1.02 || item.z < -0.1) return
    const s = scaleAt(clamp(item.z, 0, 1))
    const x = cxAt(s) + item.x * roadHalf(s)
    if (x < -width * 0.3 || x > width * 1.3) return
    const g = yAt(s)
    const u = Math.max(1.5, roadHalf(s) * 0.2) * (0.85 + item.seed * 0.3)
    ctx.fillStyle = '#00000033'
    ctx.beginPath()
    ctx.ellipse(x, g, u * 0.9, u * 0.18, 0, 0, Math.PI * 2)
    ctx.fill()
    switch (item.kind) {
      case 'olive':
        trunk(x, g, u * 0.18, u * 1.1, '#6a5a44')
        blob(x, g - u * 1.4, u * 1.1, u * 0.7, '#7c8a5a')
        blob(x + u * 0.4, g - u * 1.6, u * 0.6, u * 0.45, '#97a473')
        break
      case 'house':
        ctx.fillStyle = '#f7f4ec'
        ctx.fillRect(x - u, g - u * 1.5, u * 2, u * 1.5)
        ctx.fillStyle = '#e4ded0'
        ctx.fillRect(x + u * 0.5, g - u * 1.5, u * 0.5, u * 1.5)
        ctx.fillStyle = '#2f7fc1'
        ctx.fillRect(x - u * 0.6, g - u * 0.9, u * 0.4, u * 0.9)
        ctx.fillRect(x, g - u * 1.2, u * 0.35, u * 0.35)
        break
      case 'boulder':
        ctx.fillStyle = '#9a8f7a'
        ctx.beginPath()
        ctx.ellipse(x, g, u * 0.8, u * 0.55, 0, Math.PI, 0)
        ctx.fill()
        break
      case 'cypress':
        trunk(x, g, u * 0.1, u * 0.4, '#4a3b28')
        blob(x, g - u * 2.1, u * 0.38, u * 1.9, '#2f3d22')
        blob(x - u * 0.1, g - u * 2.3, u * 0.18, u * 1.4, '#41522e')
        break
      case 'farm':
        ctx.fillStyle = '#e3c99a'
        ctx.fillRect(x - u * 1.2, g - u * 1.3, u * 2.4, u * 1.3)
        ctx.fillStyle = '#b5562a'
        ctx.beginPath()
        ctx.moveTo(x - u * 1.4, g - u * 1.3)
        ctx.lineTo(x, g - u * 1.9)
        ctx.lineTo(x + u * 1.4, g - u * 1.3)
        ctx.fill()
        ctx.fillStyle = '#5a4030'
        ctx.fillRect(x - u * 0.2, g - u * 0.7, u * 0.4, u * 0.7)
        break
      case 'vine':
        for (let k = -1; k <= 1; k++)
          blob(x + k * u * 0.6, g - u * 0.4, u * 0.35, u * 0.35, '#6d7d2e')
        blob(x, g - u * 0.3, u * 0.12, u * 0.12, '#5b2a52')
        break
      case 'sakura':
        trunk(x, g, u * 0.16, u * 1.2, '#4b3236')
        blob(x, g - u * 1.6, u * 1.2, u * 0.8, '#f4a7c0')
        blob(x - u * 0.5, g - u * 1.9, u * 0.7, u * 0.5, '#ffc7d8')
        blob(x + u * 0.6, g - u * 1.75, u * 0.6, u * 0.45, '#ffd9e5')
        break
      case 'torii':
        ctx.fillStyle = '#d23a2a'
        ctx.fillRect(x - u * 0.9, g - u * 2, u * 0.18, u * 2)
        ctx.fillRect(x + u * 0.72, g - u * 2, u * 0.18, u * 2)
        ctx.fillRect(x - u * 1.1, g - u * 1.6, u * 2.2, u * 0.16)
        ctx.fillStyle = '#2a2026'
        ctx.beginPath()
        ctx.moveTo(x - u * 1.35, g - u * 2.05)
        ctx.quadraticCurveTo(x, g - u * 1.9, x + u * 1.35, g - u * 2.05)
        ctx.lineTo(x + u * 1.25, g - u * 2.25)
        ctx.quadraticCurveTo(x, g - u * 2.1, x - u * 1.25, g - u * 2.25)
        ctx.fill()
        break
      case 'lantern':
        ctx.fillStyle = '#a49c90'
        ctx.fillRect(x - u * 0.12, g - u * 0.9, u * 0.24, u * 0.9)
        ctx.fillRect(x - u * 0.35, g - u * 1.25, u * 0.7, u * 0.35)
        ctx.fillStyle = '#ffd27a'
        ctx.fillRect(x - u * 0.15, g - u * 1.18, u * 0.3, u * 0.2)
        ctx.fillStyle = '#7f786e'
        ctx.beginPath()
        ctx.moveTo(x - u * 0.55, g - u * 1.25)
        ctx.lineTo(x, g - u * 1.55)
        ctx.lineTo(x + u * 0.55, g - u * 1.25)
        ctx.fill()
        break
      case 'pine':
      case 'snowpine':
        trunk(x, g, u * 0.14, u * 0.5, '#4a3726')
        for (let level = 0; level < 3; level++) {
          const w = u * (1 - level * 0.25)
          const y = g - u * (0.4 + level * 0.65)
          ctx.fillStyle = level % 2 ? '#2f5a36' : '#24492c'
          ctx.beginPath()
          ctx.moveTo(x - w, y)
          ctx.lineTo(x, y - u * 1.1)
          ctx.lineTo(x + w, y)
          ctx.fill()
          if (item.kind === 'snowpine') {
            ctx.fillStyle = '#f4f8ff'
            ctx.beginPath()
            ctx.moveTo(x - w * 0.35, y - u * 0.7)
            ctx.lineTo(x, y - u * 1.1)
            ctx.lineTo(x + w * 0.35, y - u * 0.7)
            ctx.fill()
          }
        }
        break
      case 'chalet':
        ctx.fillStyle = '#8a5a34'
        ctx.fillRect(x - u * 1.1, g - u * 1.3, u * 2.2, u * 1.3)
        ctx.fillStyle = '#f4f8ff'
        ctx.beginPath()
        ctx.moveTo(x - u * 1.5, g - u * 1.25)
        ctx.lineTo(x, g - u * 2.1)
        ctx.lineTo(x + u * 1.5, g - u * 1.25)
        ctx.fill()
        ctx.fillStyle = '#ffd27a'
        ctx.fillRect(x - u * 0.7, g - u * 0.95, u * 0.4, u * 0.35)
        ctx.fillRect(x + u * 0.3, g - u * 0.95, u * 0.4, u * 0.35)
        ctx.fillStyle = '#d8343a'
        ctx.fillRect(x - u * 0.1, g - u * 1.25, u * 0.2, u * 0.25)
        break
    }
  }

  function star(cx: number, cy: number, r: number) {
    ctx.beginPath()
    for (let point = 0; point < 10; point++) {
      const radius = point % 2 === 0 ? r : r * 0.45
      const angle = -Math.PI / 2 + (point * Math.PI) / 5
      ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius)
    }
    ctx.closePath()
  }

  function drawItem(item: Item) {
    if (item.z > 1.02 || item.z < -0.08) return
    const s = scaleAt(clamp(item.z, 0, 1))
    const cx = cxAt(s) + item.x * roadHalf(s)
    const ground = yAt(s)
    const size = Math.max(2, roadHalf(s) * 0.26)
    ctx.save()
    ctx.fillStyle = '#00000055'
    ctx.beginPath()
    ctx.ellipse(cx, ground, size * 0.7, size * 0.18, 0, 0, Math.PI * 2)
    ctx.fill()
    const bob = calm ? 0 : Math.sin(item.spin * 5) * size * 0.08
    switch (item.kind) {
      case 'cone': {
        ctx.fillStyle = '#2b2f3a'
        ctx.fillRect(cx - size * 0.6, ground - size * 0.12, size * 1.2, size * 0.12)
        const cone = ctx.createLinearGradient(cx - size * 0.5, 0, cx + size * 0.5, 0)
        cone.addColorStop(0, '#ff9a4f')
        cone.addColorStop(1, '#e0561a')
        ctx.fillStyle = cone
        ctx.beginPath()
        ctx.moveTo(cx - size * 0.08, ground - size * 1.3)
        ctx.lineTo(cx + size * 0.08, ground - size * 1.3)
        ctx.lineTo(cx + size * 0.48, ground - size * 0.12)
        ctx.lineTo(cx - size * 0.48, ground - size * 0.12)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(cx - size * 0.3, ground - size * 0.72, size * 0.6, size * 0.15)
        ctx.fillRect(cx - size * 0.2, ground - size * 1.0, size * 0.4, size * 0.1)
        break
      }
      case 'rock': {
        ctx.fillStyle = '#6f7386'
        ctx.beginPath()
        ctx.moveTo(cx - size * 0.8, ground)
        ctx.lineTo(cx - size * 0.6, ground - size * 0.6)
        ctx.lineTo(cx - size * 0.1, ground - size * 0.9)
        ctx.lineTo(cx + size * 0.55, ground - size * 0.62)
        ctx.lineTo(cx + size * 0.8, ground)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#9599ab'
        ctx.beginPath()
        ctx.moveTo(cx - size * 0.5, ground - size * 0.58)
        ctx.lineTo(cx - size * 0.1, ground - size * 0.84)
        ctx.lineTo(cx + size * 0.12, ground - size * 0.45)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#4f5263'
        ctx.beginPath()
        ctx.moveTo(cx + size * 0.2, ground)
        ctx.lineTo(cx + size * 0.55, ground - size * 0.62)
        ctx.lineTo(cx + size * 0.8, ground)
        ctx.fill()
        break
      }
      case 'barrier': {
        const w = size * 1.6
        const h = size * 0.48
        const lift = size * 0.42
        ctx.fillStyle = '#3a4054'
        ctx.fillRect(cx - w / 2 + size * 0.1, ground - lift, size * 0.12, lift)
        ctx.fillRect(cx + w / 2 - size * 0.22, ground - lift, size * 0.12, lift)
        ctx.fillStyle = '#f4f7fc'
        ctx.fillRect(cx - w / 2, ground - h - lift, w, h)
        ctx.fillStyle = '#e8463c'
        for (let index = 0; index < 4; index++) {
          ctx.beginPath()
          const x = cx - w / 2 + (index * w) / 4
          ctx.moveTo(x, ground - lift)
          ctx.lineTo(x + w / 8, ground - lift)
          ctx.lineTo(x + w / 4, ground - h - lift)
          ctx.lineTo(x + w / 8, ground - h - lift)
          ctx.closePath()
          ctx.fill()
        }
        // Blinking warning lights.
        const on = calm || Math.floor(item.spin * 3) % 2 === 0
        ctx.fillStyle = on ? '#ffb02e' : '#7a5a2a'
        for (const side of [-1, 1]) {
          ctx.beginPath()
          ctx.arc(
            cx + side * w * 0.42,
            ground - h - lift - size * 0.08,
            size * 0.09,
            0,
            Math.PI * 2,
          )
          ctx.fill()
        }
        break
      }
      case 'point': {
        // A travel point: a small amber coin, turning.
        const y = ground - size * 0.7 + bob
        const r = size * 0.42
        const squash = calm ? 1 : Math.abs(Math.cos(item.spin * 3)) * 0.7 + 0.3
        blob(cx, y + r * 0.08, r * squash, r, '#c25512')
        blob(cx, y, r * squash, r, '#ffb26b')
        ctx.fillStyle = '#fff1dc'
        ctx.beginPath()
        ctx.ellipse(cx, y, r * 0.55 * squash, r * 0.16, -0.3, 0, Math.PI * 2)
        ctx.fill()
        break
      }
      case 'star': {
        const y = ground - size * 0.9 + bob
        ctx.shadowColor = '#ffe27a'
        ctx.shadowBlur = size * 0.8
        ctx.fillStyle = '#ffe27a'
        star(cx, y, size * 0.62)
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.fillStyle = '#fff8d6'
        star(cx - size * 0.05, y - size * 0.05, size * 0.28)
        ctx.fill()
        break
      }
      case 'fuel': {
        // A green jerrycan.
        const y = ground - size * 1.05 + bob
        const w = size * 0.9
        const h = size * 1.05
        ctx.shadowColor = '#7fe0a8'
        ctx.shadowBlur = size * 0.6
        ctx.fillStyle = '#2fa86a'
        ctx.beginPath()
        ctx.roundRect(cx - w / 2, y - h / 2, w, h, size * 0.12)
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.fillStyle = '#1f7a4b'
        ctx.fillRect(cx - w * 0.3, y - h / 2 - size * 0.14, w * 0.25, size * 0.16)
        ctx.strokeStyle = '#e9fff2'
        ctx.lineWidth = Math.max(1, size * 0.08)
        ctx.beginPath()
        ctx.moveTo(cx - w * 0.28, y - h * 0.28)
        ctx.lineTo(cx + w * 0.28, y + h * 0.28)
        ctx.moveTo(cx + w * 0.28, y - h * 0.28)
        ctx.lineTo(cx - w * 0.28, y + h * 0.28)
        ctx.stroke()
        break
      }
      case 'shield': {
        const y = ground - size * 1.05 + bob
        const r = size * 0.6
        ctx.shadowColor = '#8fd0f5'
        ctx.shadowBlur = size * 0.9
        ctx.fillStyle = '#3d8fd6'
        ctx.beginPath()
        ctx.moveTo(cx, y - r)
        ctx.lineTo(cx + r * 0.85, y - r * 0.6)
        ctx.lineTo(cx + r * 0.7, y + r * 0.35)
        ctx.lineTo(cx, y + r)
        ctx.lineTo(cx - r * 0.7, y + r * 0.35)
        ctx.lineTo(cx - r * 0.85, y - r * 0.6)
        ctx.closePath()
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.fillStyle = '#d9f1ff'
        star(cx, y - r * 0.05, r * 0.42)
        ctx.fill()
        break
      }
      case 'stamp': {
        const y = ground - size * 1.05 + bob
        const r = size * 0.72
        ctx.translate(cx, y)
        ctx.rotate(calm ? 0 : Math.sin(item.spin * 2) * 0.25)
        ctx.shadowColor = '#f47721'
        ctx.shadowBlur = size * 0.7
        ctx.fillStyle = '#fff4e6'
        ctx.beginPath()
        ctx.arc(0, 0, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.strokeStyle = env().stamp
        ctx.lineWidth = Math.max(1, r * 0.1)
        ctx.setLineDash([r * 0.22, r * 0.12])
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = env().stamp
        ctx.beginPath()
        ctx.moveTo(-r * 0.5, r * 0.05)
        ctx.lineTo(r * 0.5, -r * 0.08)
        ctx.lineTo(r * 0.12, r * 0.12)
        ctx.lineTo(r * 0.05, r * 0.42)
        ctx.lineTo(-r * 0.08, r * 0.14)
        ctx.closePath()
        ctx.fill()
        break
      }
    }
    ctx.restore()
  }

  /** The car from behind: body, rear window, lights, exhausts, roof box and wheels. */
  function drawCar() {
    const s = scaleAt(CAR_Z)
    const cx = cxAt(s) + carX * roadHalf(s)
    const ground = yAt(s) + height * 0.02
    const w = Math.min(width * 0.2, height * 0.28)
    const h = w * 0.62
    ctx.save()
    ctx.translate(cx, ground)
    ctx.rotate(carTilt)
    if (invulnerable > 0 && Math.floor(invulnerable * 12) % 2 === 0) ctx.globalAlpha = 0.5
    ctx.fillStyle = '#00000070'
    ctx.beginPath()
    ctx.ellipse(0, 0, w * 0.6, h * 0.13, 0, 0, Math.PI * 2)
    ctx.fill()
    // Tyres with rolling tread.
    const roll = (travelled * 40) % 1
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#0b0f1c'
      ctx.beginPath()
      ctx.roundRect(side * w * 0.39 - w * 0.08, -h * 0.3, w * 0.16, h * 0.32, w * 0.03)
      ctx.fill()
      ctx.fillStyle = '#262c3d'
      for (let k = 0; k < 3; k++) {
        const y = -h * 0.28 + ((k + roll) / 3) * h * 0.28
        ctx.fillRect(side * w * 0.39 - w * 0.06, y, w * 0.12, h * 0.025)
      }
    }
    // Body and bumper.
    const body = ctx.createLinearGradient(0, -h * 0.95, 0, 0)
    body.addColorStop(0, '#ffa865')
    body.addColorStop(0.55, '#f47721')
    body.addColorStop(1, '#b8460f')
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.moveTo(-w * 0.5, -h * 0.2)
    ctx.lineTo(-w * 0.5, -h * 0.5)
    ctx.quadraticCurveTo(-w * 0.49, -h * 0.64, -w * 0.38, -h * 0.66)
    ctx.lineTo(w * 0.38, -h * 0.66)
    ctx.quadraticCurveTo(w * 0.49, -h * 0.64, w * 0.5, -h * 0.5)
    ctx.lineTo(w * 0.5, -h * 0.2)
    ctx.quadraticCurveTo(w * 0.48, -h * 0.1, w * 0.4, -h * 0.1)
    ctx.lineTo(-w * 0.4, -h * 0.1)
    ctx.quadraticCurveTo(-w * 0.48, -h * 0.1, -w * 0.5, -h * 0.2)
    ctx.fill()
    ctx.fillStyle = '#1b2236'
    ctx.beginPath()
    ctx.roundRect(-w * 0.44, -h * 0.2, w * 0.88, h * 0.09, h * 0.03)
    ctx.fill()
    // Cabin, rear window and its reflection.
    ctx.fillStyle = '#e26a24'
    ctx.beginPath()
    ctx.moveTo(-w * 0.36, -h * 0.64)
    ctx.quadraticCurveTo(-w * 0.32, -h * 0.98, -w * 0.18, -h * 0.99)
    ctx.lineTo(w * 0.18, -h * 0.99)
    ctx.quadraticCurveTo(w * 0.32, -h * 0.98, w * 0.36, -h * 0.64)
    ctx.closePath()
    ctx.fill()
    const glass = ctx.createLinearGradient(0, -h * 0.95, 0, -h * 0.66)
    glass.addColorStop(0, '#2a3b63')
    glass.addColorStop(1, '#0f1730')
    ctx.fillStyle = glass
    ctx.beginPath()
    ctx.moveTo(-w * 0.3, -h * 0.67)
    ctx.quadraticCurveTo(-w * 0.27, -h * 0.92, -w * 0.16, -h * 0.93)
    ctx.lineTo(w * 0.16, -h * 0.93)
    ctx.quadraticCurveTo(w * 0.27, -h * 0.92, w * 0.3, -h * 0.67)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#ffffff22'
    ctx.beginPath()
    ctx.moveTo(-w * 0.2, -h * 0.9)
    ctx.lineTo(-w * 0.08, -h * 0.9)
    ctx.lineTo(-w * 0.18, -h * 0.69)
    ctx.lineTo(-w * 0.27, -h * 0.69)
    ctx.closePath()
    ctx.fill()
    // Spoiler and roof box with an amber stripe.
    ctx.fillStyle = '#1b2236'
    ctx.fillRect(-w * 0.3, -h * 1.02, w * 0.6, h * 0.05)
    ctx.fillStyle = '#16223f'
    ctx.beginPath()
    ctx.roundRect(-w * 0.2, -h * 1.17, w * 0.4, h * 0.15, h * 0.05)
    ctx.fill()
    ctx.fillStyle = '#ffd27a'
    ctx.fillRect(-w * 0.2, -h * 1.1, w * 0.4, h * 0.018)
    // Tail-light bars and the light strip between them.
    ctx.shadowColor = '#ff4d5e'
    ctx.shadowBlur = calm ? 0 : w * 0.06
    ctx.fillStyle = '#ff4d5e'
    ctx.beginPath()
    ctx.roundRect(-w * 0.47, -h * 0.55, w * 0.17, h * 0.08, h * 0.02)
    ctx.roundRect(w * 0.3, -h * 0.55, w * 0.17, h * 0.08, h * 0.02)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.fillStyle = '#ff4d5e88'
    ctx.fillRect(-w * 0.3, -h * 0.525, w * 0.6, h * 0.025)
    // Plate.
    ctx.fillStyle = '#f4f7fc'
    ctx.beginPath()
    ctx.roundRect(-w * 0.12, -h * 0.4, w * 0.24, h * 0.11, h * 0.015)
    ctx.fill()
    ctx.fillStyle = '#16223f'
    ctx.font = `800 ${Math.round(h * 0.075)}px system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('TRIPLY', 0, -h * 0.345)
    // Exhausts, with a puff now and then while driving.
    for (const side of [-1, 1]) {
      blob(side * w * 0.3, -h * 0.12, w * 0.03, h * 0.025, '#9aa3b5')
      if (!calm && playing) {
        const puff = (clock * 2 + (side > 0 ? 0.5 : 0)) % 1
        ctx.fillStyle = `rgb(220 225 235 / ${(0.35 * (1 - puff)).toFixed(2)})`
        ctx.beginPath()
        ctx.arc(
          side * w * (0.3 + puff * 0.05),
          -h * 0.1 + puff * h * 0.12,
          w * (0.02 + puff * 0.05),
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }
    }
    // The shield: a soft blue bubble around the car.
    if (shield) {
      ctx.globalAlpha = 1
      const pulse = calm ? 0 : Math.sin(clock * 5) * 0.04
      ctx.strokeStyle = '#8fd0f5'
      ctx.lineWidth = Math.max(2, w * 0.02)
      ctx.fillStyle = 'rgb(143 208 245 / 0.12)'
      ctx.beginPath()
      ctx.ellipse(0, -h * 0.55, w * (0.68 + pulse), h * (0.8 + pulse), 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

  function drawEffects() {
    const s = scaleAt(CAR_Z)
    for (const p of particles) {
      ctx.globalAlpha = 1 - p.life / p.max
      ctx.fillStyle = p.color
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
    }
    for (const p of petals) {
      ctx.globalAlpha = 0.85
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.ellipse(p.x, p.y, p.size, p.size * 0.6, p.life * 2, 0, Math.PI * 2)
      ctx.fill()
    }
    for (const item of bursts) {
      const cx = cxAt(s) + item.x * roadHalf(s)
      const rise = calm ? 0 : item.age * height * (item.big ? 0.05 : 0.12)
      const y = (item.big ? height * 0.4 : yAt(s) - height * 0.22) - rise
      const pop = calm ? 1 : 1 + Math.max(0, 0.25 - item.age) * 1.2
      const size = Math.max(14, height * (item.big ? 0.055 : 0.038)) * pop
      ctx.globalAlpha = Math.max(0, 1 - item.age / 1.1)
      ctx.fillStyle = item.color
      ctx.font = `800 ${Math.round(size)}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.shadowColor = '#000000aa'
      ctx.shadowBlur = 6
      ctx.fillText(item.text, item.big ? width / 2 : cx, y)
      ctx.shadowBlur = 0
    }
    ctx.globalAlpha = 1
  }

  function drawOverlay() {
    if (countdown > 0) {
      const t = countdown - Math.floor(countdown)
      const scale = calm ? 1 : 0.8 + t * 0.6
      ctx.save()
      ctx.globalAlpha = calm ? 1 : Math.min(1, t * 2.5 + 0.2)
      ctx.fillStyle = '#ffd27a'
      ctx.shadowColor = '#000000aa'
      ctx.shadowBlur = 14
      ctx.font = `800 ${Math.round(height * 0.2 * scale)}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(Math.ceil(countdown)), width / 2, height * 0.42)
      ctx.restore()
    }
    if (flash > 0) {
      ctx.fillStyle = `rgb(255 80 80 / ${(flash * 0.8).toFixed(2)})`
      ctx.fillRect(0, 0, width, height)
    }
    if (ending > 0) {
      ctx.fillStyle = `rgb(6 10 20 / ${((1 - ending) * 0.55).toFixed(2)})`
      ctx.fillRect(0, 0, width, height)
    }
    const cx = width / 2
    const cy = height * 0.55
    const vignette = ctx.createRadialGradient(cx, cy, height * 0.35, cx, cy, height * 0.95)
    vignette.addColorStop(0, '#00000000')
    vignette.addColorStop(1, '#00000059')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, width, height)
  }

  function drawWorld(e: Environment) {
    drawSky(e)
    drawFar(e)
    drawGround(e)
    drawRoad(e)
  }

  function draw() {
    ctx.save()
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake * 26, (Math.random() - 0.5) * shake * 18)
    }
    // A new country fades in over the last one.
    if (blend < 1) {
      drawWorld(ENVIRONMENTS[envFrom])
      ctx.globalAlpha = blend
    }
    drawWorld(env())
    ctx.globalAlpha = 1
    // Scenery and road objects, far first.
    const things: { z: number; draw: () => void }[] = []
    for (const item of scenery) things.push({ z: item.z, draw: () => drawScenery(item) })
    for (const item of items) {
      if (!item.taken) things.push({ z: item.z, draw: () => drawItem(item) })
    }
    things.sort((a, b) => b.z - a.z)
    for (const thing of things) thing.draw()
    drawCar()
    drawEffects()
    drawOverlay()
    ctx.restore()
  }

  function loop(now: number) {
    frame = requestAnimationFrame(loop)
    const dt = last === 0 ? 0 : Math.min(0.05, (now - last) / 1000)
    last = now
    if (paused) return
    step(dt)
    draw()
  }
  seedScenery()
  frame = requestAnimationFrame(loop)

  return {
    start() {
      driven = 0
      timeLeft = ROUND_SECONDS
      countdown = COUNTDOWN_SECONDS
      ending = 0
      pendingResult = null
      carX = 0
      carTilt = 0
      lives = LIVES
      score = 0
      shield = false
      combo = 0
      comboTimer = 0
      multiplier = 1
      fuelAdded = 0
      invulnerable = 0
      shake = 0
      flash = 0
      spawnIn = 0.4
      envIndex = 0
      envFrom = 0
      blend = 1
      items = []
      bursts = []
      particles = []
      stats = emptyStats()
      lastHud = ''
      paused = false
      playing = true
      seedScenery()
      hud()
    },
    pause() {
      paused = true
    },
    resume() {
      paused = false
      last = 0
    },
    steer(direction) {
      steering = direction
    },
    destroy() {
      cancelAnimationFrame(frame)
      observer.disconnect()
    },
    debug: {
      place,
      quiet(on) {
        quiet = on
        if (on) items = []
      },
      skip(seconds) {
        // Moves the round's clock on (country and difficulty), not the fuel.
        driven += seconds
        if (playing) chooseEnvironment()
      },
      state: () => ({
        timeLeft,
        lives,
        shield,
        multiplier,
        combo,
        score,
        nearMisses: stats.nearMisses,
        fuelAdded,
        speed: speed(),
        driven,
        country: env().country,
        counting: countdown > 0,
      }),
    },
  }
}

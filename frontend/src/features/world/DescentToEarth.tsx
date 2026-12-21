import type { CSSProperties } from 'react'
import { LogoEarth } from '../../components/brand/Logo.tsx'
import { SkipIntro } from '../trips/pages/SkipIntro.tsx'

/** A field of stars as one box-shadow list (a fixed pseudo-random pattern, same every time). */
function starField(count: number, seed: number, size: number, color: string): CSSProperties {
  let n = seed
  const next = () => {
    n = (n * 9301 + 49297) % 233280
    return n / 233280
  }
  const dots: string[] = []
  for (let index = 0; index < count; index += 1) {
    const x = Math.round((next() - 0.5) * 2400)
    const y = Math.round((next() - 0.5) * 1500)
    const alpha = (0.35 + next() * 0.65).toFixed(2)
    dots.push(`${x}px ${y}px 0 ${size}px rgb(${color} / ${alpha})`)
  }
  return { boxShadow: dots.join(',') }
}

const FAR = starField(90, 7, 0, '220 230 255')
const MID = starField(55, 19, 0.4, '235 240 255')
const NEAR = starField(26, 41, 0.9, '255 226 200')

/**
 * "Descent to Earth", the opening of My World (every entry of the page, see usePageIntro).
 * While the page's data loads (`go` false) the Earth waits far off among the stars. Then the
 * camera speeds towards it, through the atmosphere's clouds with a short controlled shake,
 * and slows into the map's own perspective (the map's side of it is in myWorld.css:
 * .mw-awaken), where the passport countries light up and the routes draw.
 *
 * Only CSS transforms, opacity and a little blur; `lite` drops the blur, the streaks and half
 * of the clouds. Decorative: no click reaches it but Skip intro's. Never shown with
 * prefers-reduced-motion.
 */
export function DescentToEarth({
  go,
  lite,
  onSkip,
}: {
  go: boolean
  lite: boolean
  onSkip: () => void
}) {
  return (
    <div
      className={`mw-descent pointer-events-none absolute inset-x-0 top-0 z-20 h-[100svh] overflow-hidden ${
        go ? 'mw-d-go' : ''
      } ${lite ? 'mw-d-lite' : ''}`}
    >
      <div aria-hidden="true" className="mw-d-scene absolute inset-0">
        <div className="mw-d-camera absolute inset-0">
          <div className="mw-d-space absolute inset-0" />
          <span className="mw-d-stars mw-d-far absolute top-1/2 left-1/2 size-px" style={FAR} />
          <span className="mw-d-stars mw-d-mid absolute top-1/2 left-1/2 size-px" style={MID} />
          <span className="mw-d-stars mw-d-near absolute top-1/2 left-1/2 size-px" style={NEAR} />
          {!lite && <div className="mw-d-warp absolute inset-0" />}
          <div className="mw-d-earth absolute top-[46%] left-1/2">
            <span className="mw-d-halo absolute rounded-full" />
            <LogoEarth className="size-full" />
            <span className="mw-d-rim absolute inset-0 rounded-full" />
          </div>
          <div className="mw-d-cloud mw-d-c1 absolute" />
          <div className="mw-d-cloud mw-d-c2 absolute" />
          {!lite && <div className="mw-d-cloud mw-d-c3 absolute" />}
          {!lite && <div className="mw-d-cloud mw-d-c4 absolute" />}
        </div>
      </div>
      <SkipIntro onSkip={onSkip} />
    </div>
  )
}

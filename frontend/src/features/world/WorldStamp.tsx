import { useId } from 'react'
import type { PassportStamp } from '../passport/types.ts'

/**
 * My World's passport stamps: rubber-stamp ink on the passport's paper, in four inks (red,
 * green, yellow, blue) and four shapes (round, rectangular, oval, octagonal). Each country
 * always gets the same ink, shape and tilt. The ink is a little uneven (an SVG filter roughens
 * the edges and leaves a few gaps), as a real stamp is. Text only, no flag emoji: Windows draws
 * those as two letters.
 */

const INKS = ['#c62828', '#2e7d32', '#c58b00', '#1e5aa8'] as const
const SHAPES = ['round', 'rect', 'oval', 'octagon'] as const
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const DISPLAY = "'Fraunces Variable', 'Fraunces', ui-serif, Georgia, serif"

/** A stable small number for a country code, so each stamp keeps its ink, shape and tilt. */
function hashOf(code: string): number {
  let hash = 0
  for (const char of code) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash
}

/** "2019-07-14" → "14 JUL 2019"; no date noted → "VISITED". */
function stampDate(date: string | null): string {
  if (date === null) return 'VISITED'
  const [year, month, day] = date.slice(0, 10).split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''} ${year}`
}

/** A name short enough for a stamp (the few very long official names are cut). */
function shortName(name: string, max: number): string {
  const upper = name.toUpperCase()
  return upper.length <= max ? upper : `${upper.slice(0, max - 1).trimEnd()}…`
}

/** Straight text squeezed to `max` units when it would be wider (about 0.66 em a letter). */
function fit(text: string, size: number, max: number) {
  return text.length * size * 0.66 > max
    ? { textLength: max, lengthAdjust: 'spacingAndGlyphs' as const }
    : {}
}

export function WorldStamp({
  stamp,
  size = 'md',
}: {
  stamp: PassportStamp
  /** xs: the postage on a postcard. */
  size?: 'xs' | 'sm' | 'md'
}) {
  const id = useId().replace(/:/g, '')
  const hash = hashOf(stamp.countryCode)
  const ink = INKS[hash % INKS.length] ?? INKS[0]
  const shape = SHAPES[Math.floor(hash / 7) % SHAPES.length] ?? 'round'
  const tilt = (hash % 15) - 7
  const date = stampDate(stamp.firstVisitedOn)
  const code = stamp.countryCode
  const dimension =
    size === 'xs' ? 'size-[4.4rem]' : size === 'sm' ? 'size-[5.6rem]' : 'size-[6.6rem]'

  const text = { fill: ink, fontFamily: 'inherit', fontWeight: 800 }
  let body
  if (shape === 'round') {
    const name = shortName(stamp.country, 20)
    const nameSize = Math.max(7.5, Math.min(11, 84 / (name.length * 0.68)))
    body = (
      <>
        <circle cx="60" cy="60" r="55" fill="none" stroke={ink} strokeWidth="3.4" />
        <circle cx="60" cy="60" r="47" fill="none" stroke={ink} strokeWidth="1.3" />
        <path id={`${id}-top`} d="M 24 60 A 36 36 0 0 1 96 60" fill="none" />
        <path id={`${id}-bottom`} d="M 17 60 A 43 43 0 0 0 103 60" fill="none" />
        <text style={{ ...text, fontSize: nameSize, letterSpacing: 0.6 }} textAnchor="middle">
          <textPath href={`#${id}-top`} startOffset="50%">
            {name}
          </textPath>
        </text>
        <text style={{ ...text, fontSize: 8.5, letterSpacing: 1 }} textAnchor="middle">
          <textPath href={`#${id}-bottom`} startOffset="50%">
            {date}
          </textPath>
        </text>
        <text
          x="60"
          y="72"
          textAnchor="middle"
          style={{ ...text, fontFamily: DISPLAY, fontSize: 30, fontWeight: 700 }}
        >
          {code}
        </text>
        <text x="31" y="66" textAnchor="middle" style={{ ...text, fontSize: 9 }}>
          ★
        </text>
        <text x="89" y="66" textAnchor="middle" style={{ ...text, fontSize: 9 }}>
          ★
        </text>
      </>
    )
  } else if (shape === 'rect') {
    const name = shortName(stamp.country, 18)
    body = (
      <>
        <rect
          x="6"
          y="20"
          width="108"
          height="80"
          rx="7"
          fill="none"
          stroke={ink}
          strokeWidth="3.4"
        />
        <rect
          x="12"
          y="26"
          width="96"
          height="68"
          rx="3"
          fill="none"
          stroke={ink}
          strokeWidth="1.2"
        />
        <text
          x="60"
          y="43"
          textAnchor="middle"
          style={{ ...text, fontSize: 10.5, letterSpacing: 0.8 }}
          {...fit(name, 10.5, 84)}
        >
          {name}
        </text>
        <line x1="20" y1="49" x2="100" y2="49" stroke={ink} strokeWidth="1" />
        <text
          x="60"
          y="76"
          textAnchor="middle"
          style={{ ...text, fontFamily: DISPLAY, fontSize: 27, fontWeight: 700 }}
        >
          {code}
        </text>
        <text x="60" y="88" textAnchor="middle" style={{ ...text, fontSize: 8, letterSpacing: 1 }}>
          {date}
        </text>
      </>
    )
  } else if (shape === 'oval') {
    const name = shortName(stamp.country, 18)
    body = (
      <>
        <ellipse cx="60" cy="60" rx="56" ry="41" fill="none" stroke={ink} strokeWidth="3.4" />
        <ellipse cx="60" cy="60" rx="49" ry="34" fill="none" stroke={ink} strokeWidth="1.2" />
        <text
          x="60"
          y="48"
          textAnchor="middle"
          style={{ ...text, fontSize: 9.5, letterSpacing: 0.8 }}
          {...fit(name, 9.5, 74)}
        >
          {name}
        </text>
        <text
          x="60"
          y="73"
          textAnchor="middle"
          style={{ ...text, fontFamily: DISPLAY, fontSize: 25, fontWeight: 700 }}
        >
          {code}
        </text>
        <text
          x="60"
          y="85"
          textAnchor="middle"
          style={{ ...text, fontSize: 7.5, letterSpacing: 1 }}
        >
          {date}
        </text>
      </>
    )
  } else {
    const name = shortName(stamp.country, 16)
    body = (
      <>
        <polygon
          points="38,5 82,5 115,38 115,82 82,115 38,115 5,82 5,38"
          fill="none"
          stroke={ink}
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <polygon
          points="41,12 79,12 108,41 108,79 79,108 41,108 12,79 12,41"
          fill="none"
          stroke={ink}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <text
          x="60"
          y="40"
          textAnchor="middle"
          style={{ ...text, fontSize: 10, letterSpacing: 0.8 }}
          {...fit(name, 10, 76)}
        >
          {name}
        </text>
        <text
          x="60"
          y="73"
          textAnchor="middle"
          style={{ ...text, fontFamily: DISPLAY, fontSize: 30, fontWeight: 700 }}
        >
          {code}
        </text>
        <text x="60" y="90" textAnchor="middle" style={{ ...text, fontSize: 8, letterSpacing: 1 }}>
          {date}
        </text>
      </>
    )
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 120"
      className={`${dimension} block shrink-0 overflow-visible mix-blend-multiply`}
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      <defs>
        {/* Rubber-stamp ink: slightly ragged edges and a few spots where the ink missed. */}
        <filter id={`${id}-ink`} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.9"
            numOctaves="2"
            seed={hash % 97}
            result="grain"
          />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale="1.8" result="rough" />
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.55"
            numOctaves="2"
            seed={(hash >> 3) % 97}
            result="spots"
          />
          <feColorMatrix
            in="spots"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -4.5 3.55"
            result="kept"
          />
          <feComposite in="rough" in2="kept" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#${id}-ink)`} opacity="0.9">
        {body}
      </g>
    </svg>
  )
}

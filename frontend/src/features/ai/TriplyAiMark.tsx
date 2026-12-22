import { useId } from 'react'

/**
 * Triply AI's mark: a gold north star (the traveller's guide) with a soft halo, inside an
 * orbit on which two points of light travel, like a route around the globe.
 *
 * Pure SVG + CSS (the .ai-mark styles in aiWorkspace.css): the orbit turns slowly and the halo
 * breathes; `thinking` makes both quicker and brighter while Triply AI prepares an answer.
 * Under prefers-reduced-motion every animation stops and the mark is static. Decorative: the
 * surrounding text names Triply AI, so the SVG is hidden from assistive technology.
 */
export function TriplyAiMark({
  thinking = false,
  className = '',
}: {
  thinking?: boolean
  className?: string
}) {
  const id = useId().replace(/:/g, '')
  const core = `${id}-core`
  const halo = `${id}-halo`
  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden="true"
      focusable="false"
      className={`ai-mark ${className}`}
      data-thinking={thinking ? 'true' : undefined}
    >
      <defs>
        <radialGradient id={halo}>
          <stop offset="0%" stopColor="#ffe9b0" stopOpacity="0.75" />
          <stop offset="55%" stopColor="#e5c879" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#e5c879" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={core} x1="12" y1="10" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff3cf" />
          <stop offset="55%" stopColor="#e5c879" />
          <stop offset="100%" stopColor="#b88d42" />
        </linearGradient>
      </defs>

      <circle className="ai-mark-halo" cx="20" cy="20" r="11" fill={`url(#${halo})`} />

      {/* The orbit, with its two travelling lights (the whole ring turns). */}
      <g className="ai-mark-orbit">
        <circle
          cx="20"
          cy="20"
          r="16.5"
          fill="none"
          stroke="#e5c879"
          strokeOpacity="0.42"
          strokeWidth="0.8"
          strokeDasharray="1.6 3.1"
        />
        <circle cx="20" cy="3.5" r="1.8" fill="#fff1c6" />
        <circle cx="20" cy="36.5" r="1.15" fill="#e5c879" opacity="0.75" />
      </g>

      {/* The north star: four long points and four short ones. */}
      <g className="ai-mark-core">
        <path
          d="M20 8.5 L22.1 17.9 L31.5 20 L22.1 22.1 L20 31.5 L17.9 22.1 L8.5 20 L17.9 17.9 Z"
          fill={`url(#${core})`}
        />
        <path
          d="M20 14.2 L21.2 18.8 L25.8 20 L21.2 21.2 L20 25.8 L18.8 21.2 L14.2 20 L18.8 18.8 Z"
          transform="rotate(45 20 20)"
          fill="#fff3cf"
          opacity="0.55"
        />
        <circle cx="20" cy="20" r="1.6" fill="#fffaf0" />
      </g>
    </svg>
  )
}

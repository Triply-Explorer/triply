import './triplyAiMark.css'
import { useId } from 'react'

/**
 * Triply AI's mascot: a warm golden sun with a small, friendly face. It bobs gently, its rays
 * turn slowly, it blinks now and then, and it glows when the button or tile around it is
 * hovered or focused. `thinking` (an answer is being prepared) makes the rays turn faster and
 * the glow pulse.
 *
 * Pure SVG + CSS (triplyAiMark.css). Under prefers-reduced-motion it stays still; only the
 * hover glow remains. Decorative: the surrounding text names Triply AI, so the SVG is hidden
 * from assistive technology. Sized by its container or a className (1em by default).
 */
export function TriplyAiMark({
  thinking = false,
  className = '',
}: {
  thinking?: boolean
  className?: string
}) {
  const id = useId().replace(/:/g, '')
  const face = `${id}-face`
  const glow = `${id}-glow`
  return (
    <svg
      viewBox="0 0 40 40"
      width="1em"
      height="1em"
      aria-hidden="true"
      focusable="false"
      className={`ai-mark ${className}`}
      data-thinking={thinking ? 'true' : undefined}
    >
      <defs>
        <radialGradient id={glow}>
          <stop offset="0%" stopColor="#ffd75e" stopOpacity="0.55" />
          <stop offset="70%" stopColor="#ffb938" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#ffb938" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={face} cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#fff3b8" />
          <stop offset="45%" stopColor="#ffd457" />
          <stop offset="100%" stopColor="#f4a62a" />
        </radialGradient>
      </defs>

      <g className="ai-sun">
        <circle className="ai-sun-glow" cx="20" cy="20" r="19" fill={`url(#${glow})`} />

        {/* Twelve soft rays, alternating long and short. */}
        <g className="ai-sun-rays" fill="#ffc83d">
          {Array.from({ length: 12 }, (_, index) => (
            <rect
              key={index}
              x="19"
              y={index % 2 === 0 ? 1.6 : 3.4}
              width="2"
              height={index % 2 === 0 ? 5.2 : 3.6}
              rx="1"
              transform={`rotate(${index * 30} 20 20)`}
              opacity={index % 2 === 0 ? 1 : 0.8}
            />
          ))}
        </g>

        <circle cx="20" cy="20" r="11.2" fill={`url(#${face})`} />
        <circle
          cx="20"
          cy="20"
          r="11.2"
          fill="none"
          stroke="#e8921f"
          strokeOpacity="0.45"
          strokeWidth="0.8"
        />

        {/* The face: two eyes that blink, rosy cheeks and a small smile. */}
        <g className="ai-sun-eyes" fill="#5a3410">
          <ellipse cx="16.1" cy="18.6" rx="1.25" ry="1.55" />
          <ellipse cx="23.9" cy="18.6" rx="1.25" ry="1.55" />
          <circle cx="16.2" cy="18.1" r="0.42" fill="#fffaf0" />
          <circle cx="24" cy="18.1" r="0.42" fill="#fffaf0" />
        </g>
        <circle cx="13.7" cy="22.2" r="1.7" fill="#f48a5c" opacity="0.38" />
        <circle cx="26.3" cy="22.2" r="1.7" fill="#f48a5c" opacity="0.38" />
        <path
          d="M17.3 22.4 Q20 25.1 22.7 22.4"
          fill="none"
          stroke="#5a3410"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}

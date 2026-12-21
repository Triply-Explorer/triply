/** A fine-line compass rose; its needle turns with the map (heading in degrees). */
export function CompassRose({ heading, className = '' }: { heading: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={`size-full ${className}`}>
      <circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" strokeOpacity="0.55" />
      <circle cx="32" cy="32" r="25" fill="none" stroke="currentColor" strokeOpacity="0.3" />
      {Array.from({ length: 32 }, (_, i) => {
        const angle = (i * Math.PI) / 16
        const inner = i % 4 === 0 ? 25 : 27.5
        return (
          <line
            key={i}
            x1={32 + Math.sin(angle) * inner}
            y1={32 - Math.cos(angle) * inner}
            x2={32 + Math.sin(angle) * 30}
            y2={32 - Math.cos(angle) * 30}
            stroke="currentColor"
            strokeOpacity={i % 4 === 0 ? 0.7 : 0.35}
            strokeWidth={i % 4 === 0 ? 1 : 0.6}
          />
        )
      })}
      <g style={{ transform: `rotate(${-heading}deg)`, transformOrigin: '32px 32px' }}>
        <path d="M32 9 L36 32 L32 30 L28 32 Z" fill="var(--ja-gold)" />
        <path d="M32 55 L28 32 L32 34 L36 32 Z" fill="currentColor" fillOpacity="0.45" />
        <path
          d="M9 32 L32 29 L32 35 Z M55 32 L32 35 L32 29 Z"
          fill="currentColor"
          fillOpacity="0.25"
        />
        <text
          x="32"
          y="7.5"
          textAnchor="middle"
          fontSize="6"
          fontFamily="var(--font-display)"
          fill="var(--ja-gold)"
        >
          N
        </text>
      </g>
      <circle cx="32" cy="32" r="1.6" fill="var(--ja-gold)" />
    </svg>
  )
}

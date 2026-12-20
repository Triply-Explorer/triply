import type { ReactNode } from 'react'
import { CompassRose } from './CompassRose.tsx'

/**
 * The closed atlas: shown instead of the map while there is nothing to map yet (signed out,
 * no trips, or trips without cities). A dark cloth cover with a gold frame, a compass and a
 * faint graticule; the actions start the journal.
 */
export function AtlasCover({
  eyebrow,
  title,
  children,
  actions,
}: {
  eyebrow: string
  title: ReactNode
  children: ReactNode
  actions: ReactNode
}) {
  return (
    <section className="ja-cover" aria-labelledby="atlas-cover-title">
      <svg
        aria-hidden="true"
        className="ja-cover-graticule"
        viewBox="0 0 800 420"
        preserveAspectRatio="xMidYMid slice"
      >
        {Array.from({ length: 9 }, (_, i) => (
          <path
            key={`m${i}`}
            d={`M${400 + (i - 4) * 120} -10 Q ${400 + (i - 4) * 70} 210 ${400 + (i - 4) * 120} 430`}
            fill="none"
          />
        ))}
        {Array.from({ length: 6 }, (_, i) => (
          <path
            key={`p${i}`}
            d={`M-10 ${40 + i * 70} Q 400 ${20 + i * 76} 810 ${40 + i * 70}`}
            fill="none"
          />
        ))}
      </svg>
      <div className="ja-cover-inner">
        <div className="ja-cover-compass">
          <CompassRose heading={0} />
        </div>
        <p className="ja-eyebrow">{eyebrow}</p>
        <h2 id="atlas-cover-title" className="ja-serif ja-cover-title">
          {title}
        </h2>
        <p className="ja-cover-text">{children}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">{actions}</div>
      </div>
    </section>
  )
}

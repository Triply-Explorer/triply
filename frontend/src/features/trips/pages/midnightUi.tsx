import type { ReactNode } from 'react'
import { AIRPLANE_PATHS, AIRPLANE_VIEWBOX } from '../../../components/brand/airplane.ts'
import { delay, useCountUp, useInView } from './midnightMotion.ts'
import './midnight.css'
import '../../../styles/sky.css'

/**
 * Building blocks of the Midnight Journey look (trip details page). Styles live in
 * midnight.css under mj- classes, so none of this reaches Explore or the other pages.
 */

export const mjPrimary =
  'mj-btn-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[0.95rem] font-bold text-white disabled:opacity-60'
export const mjGlassButton =
  'mj-btn-glass inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-[0.95rem] font-bold text-[#F4F7FC] disabled:opacity-50'
export const mjSmallGlassButton =
  'mj-btn-glass inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold text-[#F4F7FC] disabled:opacity-50'

/** The dark, full-screen page under the floating glass navigation bar. */
export function MidnightShell({
  label,
  children,
  className = '',
}: {
  label: string
  children: ReactNode
  /** An extra class on the root (My Trips: the paper tone of the travel journal). */
  className?: string
}) {
  return (
    <div className={`mj-root mj-enter absolute inset-0 z-30 overflow-hidden ${className}`}>
      <div aria-hidden="true" className="mj-ambient" />
      {/* Content scrolling up fades out under the floating navigation bar. */}
      <div
        aria-hidden="true"
        className="mj-topfade pointer-events-none absolute inset-x-0 top-0 z-10 h-[5.5rem] bg-gradient-to-b from-[#080D19] from-70% to-transparent"
      />
      <div
        role="region"
        aria-label={label}
        className="thin-scrollbar mj-scroll absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain"
      >
        {children}
      </div>
    </div>
  )
}

/** The page's content column below the hero. */
export function MidnightContainer({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={`relative mx-auto w-full max-w-[76rem] px-4 sm:px-8 lg:px-12 ${className}`}>
      {children}
    </div>
  )
}

/** Fades and rises once it scrolls into view; `index` staggers siblings. */
export function Reveal({
  children,
  index = 0,
  className = '',
  as: Tag = 'div',
}: {
  children: ReactNode
  index?: number
  className?: string
  as?: 'div' | 'li' | 'section'
}) {
  const [ref, shown] = useInView<HTMLElement>()
  return (
    <Tag
      ref={ref as never}
      data-shown={shown ? '' : undefined}
      className={`mj-reveal ${className}`}
      style={delay(Math.min(index, 8) * 80)}
    >
      {children}
    </Tag>
  )
}

export function MjEyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-3 text-[0.7rem] font-extrabold tracking-[0.26em] text-[#F47721] uppercase">
      <span aria-hidden="true" className="h-px w-8 bg-[#F47721]/70" />
      {children}
    </p>
  )
}

/** Eyebrow, large title and an optional element on the right. */
export function MjHeading({
  eyebrow,
  title,
  aside,
}: {
  eyebrow: string
  title: ReactNode
  aside?: ReactNode
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-3">
        <MjEyebrow>{eyebrow}</MjEyebrow>
        <h2 className="text-[1.75rem] leading-[1.08] font-extrabold tracking-[-0.03em] text-[#F4F7FC] sm:text-[2.25rem]">
          {title}
        </h2>
      </div>
      {aside}
    </div>
  )
}

/** Honest "not available yet" note: the feature needs more from the TRIPLY service. */
export function MjSoon({ children }: { children: ReactNode }) {
  return (
    <p className="mj-glass flex items-start gap-3 rounded-2xl px-4 py-3.5 text-sm leading-6 text-[#9AAAC0]">
      <span className="mt-0.5 shrink-0 rounded-full bg-[#F47721]/15 px-2.5 py-0.5 text-[0.62rem] font-extrabold tracking-[0.18em] text-[#FFB27A] uppercase ring-1 ring-[#F47721]/30">
        Soon
      </span>
      <span>{children}</span>
    </p>
  )
}

/** A calm message on the dark surface (signed out, error, empty). */
export function MjNotice({
  title,
  children,
  action,
  tone = 'plain',
}: {
  title: string
  children?: ReactNode
  action?: ReactNode
  tone?: 'plain' | 'error'
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={`mj-glass flex flex-col items-center gap-3 rounded-[1.75rem] px-6 py-14 text-center ${
        tone === 'error' ? 'ring-1 ring-rose-400/25' : ''
      }`}
    >
      <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
      {children !== undefined && (
        <div className="max-w-md text-[0.95rem] leading-6 text-[#9AAAC0]">{children}</div>
      )}
      {action !== undefined && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">{action}</div>
      )}
    </div>
  )
}

/** The TRIPLY plane, nose to the right. */
export function PlaneGlyph({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox={AIRPLANE_VIEWBOX} aria-hidden="true" className={className}>
      <g transform="rotate(90 32 32)">
        {AIRPLANE_PATHS.map((path, index) => (
          <path key={index} d={path.d} fill={path.fill} />
        ))}
      </g>
    </svg>
  )
}

/**
 * One figure as a glass card: icon, a number that counts up when the card comes into view,
 * its label and a quiet detail line.
 */
export function StatCard({
  icon,
  value,
  format = (n) => Math.round(n).toLocaleString('en'),
  label,
  detail,
  index = 0,
}: {
  icon: ReactNode
  value: number
  format?: (value: number) => string
  label: string
  detail?: string
  index?: number
}) {
  const [ref, inView] = useInView<HTMLDivElement>()
  const shown = useCountUp(value, inView, 1300 + index * 120)
  const text = format(shown)
  const match = /^(.*?\d)\s*([^\d\s]+)$/.exec(text)
  return (
    <Reveal index={index}>
      <div
        ref={ref}
        className="mj-glass mj-card mj-edge group flex h-full flex-col gap-5 overflow-hidden rounded-[1.5rem] p-5 sm:p-6"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-16 size-40 rounded-full bg-[#F47721]/10 opacity-0 blur-2xl transition-opacity duration-700 group-hover:opacity-100"
        />
        <span className="mj-icon flex size-11 items-center justify-center rounded-2xl bg-[#F47721]/12 text-[#FF9A52] ring-1 ring-[#F47721]/25">
          {icon}
        </span>
        <div className="flex flex-col gap-1.5">
          <dt className="order-2 text-sm font-bold text-[#F4F7FC]/90">{label}</dt>
          <dd className="order-1 text-[2.4rem] leading-none font-extrabold tracking-[-0.04em] tabular-nums sm:text-[2.9rem]">
            {match === null ? (
              text
            ) : (
              <>
                {match[1]}
                <span className="ml-1 text-[0.45em] font-bold tracking-normal text-[#9AAAC0]">
                  {match[2]}
                </span>
              </>
            )}
          </dd>
          {detail !== undefined && (
            <dd className="order-3 truncate text-xs font-medium text-[#9AAAC0]">{detail}</dd>
          )}
        </div>
      </div>
    </Reveal>
  )
}

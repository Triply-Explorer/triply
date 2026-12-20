import type { ReactNode } from 'react'
import { Reveal } from '../pages/midnightUi.tsx'
import './journey.css'
import { CHAPTERS, type ChapterId, chapterDomId } from './journey.ts'

/** The opening of a chapter: outlined numeral, eyebrow, a display title and an optional lede. */
export function ChapterHeader({
  id,
  title,
  lede,
  aside,
}: {
  id: ChapterId
  title: ReactNode
  lede?: ReactNode
  aside?: ReactNode
}) {
  const chapter = CHAPTERS.find((item) => item.id === id)
  return (
    <Reveal className="mb-12 grid gap-6 sm:mb-16 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
      <div className="flex items-start gap-5 sm:gap-8">
        <span aria-hidden="true" className="jr-numeral text-[4.5rem] sm:text-[7.5rem]">
          {chapter?.numeral}
        </span>
        <div className="flex min-w-0 flex-col gap-3 pt-1 sm:pt-3">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#FF9A52] uppercase">
            Chapter {chapter?.numeral} · {chapter?.label}
          </p>
          <h2
            id={`${chapterDomId(id)}-title`}
            className="jr-display text-[clamp(2.1rem,5.2vw,4rem)] leading-[1.02] font-semibold text-[#F4F7FC]"
          >
            {title}
          </h2>
          {lede !== undefined && (
            <p className="max-w-2xl text-base leading-7 text-[#C9D3E1] sm:text-lg">{lede}</p>
          )}
        </div>
      </div>
      {aside !== undefined && <div className="lg:pb-2">{aside}</div>}
    </Reveal>
  )
}

/** A quiet, designed empty state: never a fake result. */
export function JourneyEmpty({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="relative flex flex-col items-start gap-3 overflow-hidden rounded-[1.5rem] border border-dashed border-white/12 bg-white/[0.02] p-6 sm:p-8">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-6 text-[#F47721]/[0.07] [&>svg]:size-40"
      >
        {icon}
      </span>
      <span className="flex size-11 items-center justify-center rounded-2xl bg-white/5 text-[#FF9A52] ring-1 ring-white/10 [&>svg]:size-5">
        {icon}
      </span>
      <p className="jr-display text-xl font-semibold text-[#F4F7FC]">{title}</p>
      <p className="max-w-md text-sm leading-6 text-[#9AAAC0]">{children}</p>
      {action}
    </div>
  )
}

/** Opens a link in a new tab, for outside services (maps, flights, sources). */
export function OutLink({
  href,
  className,
  children,
}: {
  href: string
  className?: string
  children: ReactNode
}) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  )
}

import type { PassportStamp } from './types.ts'

/** Ink colours of the stamps (one per country, always the same). */
const INKS = ['#c2410c', '#1d5fa8', '#0f766e', '#7c3aed', '#be123c', '#15803d', '#a16207']
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** A stable small number for a country code, so each stamp keeps its colour and tilt. */
function hashOf(code: string): number {
  let hash = 0
  for (const char of code) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash
}

/** "2019-07-14" → "14 JUL 2019" (the date is a calendar date: no time zone involved). */
function stampDate(date: string | null): string {
  if (date === null) return 'VISITED'
  const [year, month, day] = date.split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''} ${year}`
}

/** One passport stamp: a double-ringed ink seal with the flag, the country and the date. */
export function Stamp({ stamp, size = 'md' }: { stamp: PassportStamp; size?: 'sm' | 'md' }) {
  const hash = hashOf(stamp.countryCode)
  const ink = INKS[hash % INKS.length] ?? INKS[0]
  const tilt = (hash % 17) - 8
  const dimension = size === 'sm' ? 'size-[5.3rem]' : 'size-[6.2rem]'
  return (
    <div
      aria-hidden="true"
      className={`${dimension} relative flex shrink-0 flex-col items-center justify-center rounded-full text-center mix-blend-multiply`}
      style={{
        color: ink,
        transform: `rotate(${tilt}deg)`,
        boxShadow: `inset 0 0 0 2.5px ${ink}, inset 0 0 0 5px transparent, inset 0 0 0 6.5px ${ink}`,
        background: `radial-gradient(circle at 30% 25%, ${ink}14, transparent 60%)`,
      }}
    >
      <span className={size === 'sm' ? 'text-xl leading-none' : 'text-2xl leading-none'}>
        {stamp.flagEmoji ?? '🌍'}
      </span>
      <span className="mt-0.5 line-clamp-2 max-w-[74%] text-[0.55rem] leading-[1.05] font-black tracking-wide break-words uppercase">
        {stamp.country}
      </span>
      <span className="mt-px max-w-[78%] text-[0.48rem] leading-tight font-bold tracking-wider whitespace-nowrap opacity-80">
        {stampDate(stamp.firstVisitedOn)}
      </span>
    </div>
  )
}

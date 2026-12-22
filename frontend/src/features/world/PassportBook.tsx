import { type ReactNode, useEffect, useRef, useState } from 'react'
import { CheckIcon, CloseIcon, StampIcon } from '../../components/icons.tsx'
import { useAuth } from '../auth/authContext.ts'
import type { CountryOption } from '../destinations/types.ts'
import { usePassport } from '../passport/passportContext.ts'
import { PASSPORT_COUNTRY_FIELD_ID } from './format.ts'
import { StampForm } from './StampForm.tsx'
import { WorldStamp } from './WorldStamp.tsx'

/** The continents as the passport API names them (backend/src/utils/continent.ts). */
const CONTINENTS = [
  'Africa',
  'Antarctica',
  'Asia',
  'Europe',
  'North America',
  'Oceania',
  'South America',
] as const

/**
 * The heart of My World: an open passport. The left page is the holder's page (name, the
 * figures, adding a stamp by hand); the right page holds the stamps (GET /users/me/passport),
 * those added by hand and those of finished trips. A stamp picks its country on the map below.
 * An empty passport is drawn compact: the figures in one line, and on the right page the
 * outline of the first stamp to come.
 */
export function PassportBook({
  countries,
  selected,
  onSelect,
  onStamped,
  pressed = null,
}: {
  countries: CountryOption[]
  selected: string | null
  onSelect: (code: string | null) => void
  /** A stamp added here was saved. */
  onStamped: (code: string, name: string) => void
  /** The stamp Passport Replay is on: pressed into the page again. */
  pressed?: string | null
}) {
  const passport = usePassport()
  const { user } = useAuth()
  const [message, setMessage] = useState<string | null>(null)
  /** The stamp whose removal waits for a yes (only stamps added by hand can be removed). */
  const [removing, setRemoving] = useState<{
    code: string
    country: string
    /** The remove button that asked, to give focus back to if the stamp is kept. */
    opener: HTMLElement | null
  } | null>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  const stampsRef = useRef<HTMLDivElement>(null)
  // The question takes focus on its safe answer, so Enter never removes a stamp by accident.
  useEffect(() => {
    if (removing !== null) keepRef.current?.focus()
  }, [removing])
  const data = passport.passport
  const stamped = new Set((data?.stamps ?? []).map((stamp) => stamp.countryCode))
  const empty = data !== null && data.stamps.length === 0

  async function removeStamp(countryCode: string) {
    setMessage(null)
    try {
      await passport.remove(countryCode)
      setRemoving(null)
      // The stamp and its button are gone: focus stays on the stamps' page.
      stampsRef.current?.focus({ preventScroll: true })
      if (selected === countryCode) onSelect(null)
    } catch {
      setMessage('That did not work. Please try again.')
    }
  }

  let page: ReactNode
  if (passport.error !== null && data === null) {
    // The page's own banner says what failed and offers the retry; the page stays quiet.
    page = (
      <p className="mw-paper-ink p-7 text-[0.95rem] leading-7">
        Your stamps are not available right now.
      </p>
    )
  } else if (data === null) {
    page = <div aria-hidden="true" className="h-56 motion-safe:animate-pulse" />
  } else if (data.stamps.length === 0) {
    page = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-8 text-center">
        <span
          aria-hidden="true"
          className="mw-stamp-ghost flex size-[5.3rem] items-center justify-center rounded-full"
        >
          <StampIcon className="size-7" strokeWidth="1.6" />
        </span>
        <p className="mt-display text-lg text-[#5b4a31]">Your first stamp goes here</p>
        <p className="mw-paper-ink max-w-xs text-xs leading-5 opacity-80">
          Add a country you have been to, or finish a trip: its countries are stamped by themselves.
        </p>
      </div>
    )
  } else {
    page = (
      <ul className="grid grid-cols-3 gap-x-1 gap-y-4 p-5 sm:grid-cols-4 sm:p-6 lg:grid-cols-4">
        {data.stamps.map((stamp) => {
          const active = selected === stamp.countryCode
          return (
            <li key={stamp.countryCode} className="group relative flex justify-center">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(active ? null : stamp.countryCode)}
                className={`mw-stamp rounded-full ${active ? 'mw-stamp-on' : ''}`}
              >
                <span
                  key={pressed === stamp.countryCode ? 'press' : 'still'}
                  className={`block ${pressed === stamp.countryCode ? 'mw-press' : ''}`}
                >
                  <WorldStamp stamp={stamp} size="sm" />
                </span>
                <span className="sr-only">
                  {stamp.country}
                  {stamp.firstVisitedOn !== null ? `, first visited ${stamp.firstVisitedOn}` : ''}
                  {stamp.source === 'TRIP' ? ', from a finished trip' : ''}: show on the map
                </span>
              </button>
              {stamp.source === 'TRIP' ? (
                <span
                  title="Stamped by a finished trip"
                  className="absolute -top-1 right-0 rounded-full bg-[#1a2236] px-1.5 py-0.5 text-[0.55rem] font-extrabold tracking-[0.12em] text-[#FFD2AD] uppercase shadow"
                >
                  Trip
                </span>
              ) : (
                <button
                  type="button"
                  onClick={(event) =>
                    setRemoving({
                      code: stamp.countryCode,
                      country: stamp.country,
                      opener: event.currentTarget,
                    })
                  }
                  disabled={passport.pending.has(stamp.countryCode)}
                  className={`mw-stamp-remove absolute -top-1 right-0 flex size-6 items-center justify-center rounded-full bg-white text-[#6b5a40] shadow ring-1 ring-black/10 before:absolute before:-inset-2 hover:text-rose-700 ${
                    active || removing?.code === stamp.countryCode ? 'mw-stamp-remove-on' : ''
                  }`}
                >
                  <CloseIcon className="size-3.5" />
                  <span className="sr-only">Remove the stamp of {stamp.country}</span>
                </button>
              )}
            </li>
          )
        })}
      </ul>
    )
  }

  const stats = data?.stats ?? null

  return (
    <section aria-labelledby="world-passport-title" className="flex flex-col gap-5">
      <div className="mw-book grid grid-cols-1 overflow-hidden rounded-[1.75rem] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        {/* Left page: the holder's page. */}
        <div
          className={`mw-paper mw-page-left relative flex min-w-0 flex-col p-6 sm:p-8 ${empty ? 'gap-5' : 'gap-6'}`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="mw-paper-ink text-[0.62rem] font-extrabold tracking-[0.32em] uppercase opacity-70">
                Passport · Passeport · Pasaport
              </p>
              <h2
                id="world-passport-title"
                className="mt-display text-[clamp(1.9rem,3.2vw,2.5rem)] leading-none font-medium text-[#2b2114]"
              >
                Your <span className="mt-italic text-[#b4541b]">passport</span>
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="mt-display rounded-md border border-[#5b4a31]/30 px-2 py-1 text-xs tracking-[0.2em] text-[#5b4a31]"
            >
              TRIPLY
            </span>
          </div>

          <dl className="mw-paper-ink grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div className="col-span-2 flex flex-col">
              <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                Holder
              </dt>
              <dd className="mt-display text-xl text-[#2b2114]">{user?.displayName ?? '—'}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                Countries &amp; territories
              </dt>
              <dd
                className={`mt-display text-[#2b2114] tabular-nums ${empty ? 'text-2xl' : 'text-3xl'}`}
              >
                {stats?.countries ?? 0}
                <span className="ml-1 text-sm opacity-60">/ {stats?.totalCountries ?? 0}</span>
              </dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                Continents
              </dt>
              <dd
                className={`mt-display text-[#2b2114] tabular-nums ${empty ? 'text-2xl' : 'text-3xl'}`}
              >
                {stats?.continents ?? 0}
                <span className="ml-1 text-sm opacity-60">/ 7</span>
              </dd>
            </div>
            {!empty && (
              <>
                <div className="col-span-2 flex flex-col gap-1.5">
                  <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                    Of the world
                  </dt>
                  <dd className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#5b4a31]/15"
                    >
                      <span
                        className="block h-full origin-left rounded-full bg-[#b4541b]"
                        style={{
                          transform: `scaleX(${Math.min(1, (stats?.percentOfWorld ?? 0) / 100)})`,
                        }}
                      />
                    </span>
                    <span className="font-bold tabular-nums">{stats?.percentOfWorld ?? 0}%</span>
                  </dd>
                </div>
                <div className="col-span-2 flex flex-col gap-2">
                  <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                    Continents visited
                  </dt>
                  <dd>
                    <ul className="flex flex-wrap gap-1.5">
                      {CONTINENTS.map((continent) => {
                        const visited = stats?.continentsVisited.includes(continent) === true
                        return (
                          <li
                            key={continent}
                            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[0.7rem] font-bold ${
                              visited
                                ? 'bg-[#b4541b] text-white'
                                : 'border border-dashed border-[#5b4a31]/40 text-[#6b5a40]'
                            }`}
                          >
                            {visited && (
                              <CheckIcon aria-hidden="true" className="size-3" strokeWidth="3" />
                            )}
                            {continent}
                            <span className="sr-only">{visited ? ', visited' : ', not yet'}</span>
                          </li>
                        )
                      })}
                    </ul>
                  </dd>
                </div>
              </>
            )}
          </dl>

          <div className="mt-auto flex flex-col gap-2">
            <p className="mw-paper-ink text-xs font-semibold opacity-70">
              {empty
                ? 'Where have you been? Add your first country.'
                : 'Been somewhere without a trip in TRIPLY? Stamp it by hand.'}
            </p>
            <StampForm
              countries={countries}
              stamped={stamped}
              fieldId={PASSPORT_COUNTRY_FIELD_ID}
              tone="paper"
              onStamped={onStamped}
            />
          </div>
        </div>

        {/* Right page: the stamps. */}
        <div
          ref={stampsRef}
          tabIndex={-1}
          aria-label="Stamps"
          role="region"
          className="mw-paper mw-page-right mw-focus-target relative flex min-w-0 flex-col"
        >
          <div className="flex items-center justify-between gap-3 px-6 pt-5 sm:px-7">
            <p className="mw-paper-ink text-[0.62rem] font-extrabold tracking-[0.28em] uppercase opacity-70">
              Visas · Stamps
            </p>
            {data !== null && data.stamps.length > 0 && (
              <p className="mw-paper-ink text-xs opacity-70">Pick a stamp to see it on the map</p>
            )}
          </div>
          {page}
          {removing !== null && (
            <div
              role="group"
              aria-label={`Remove the stamp of ${removing.country}?`}
              className="mx-5 mb-5 flex flex-col gap-2.5 rounded-2xl bg-white/60 p-3.5 ring-1 ring-[#5b4a31]/20 sm:mx-6 sm:mb-6"
            >
              <p className="mw-paper-ink text-sm">
                Remove the stamp of <strong className="text-[#2b2114]">{removing.country}</strong>?
                It leaves your passport and your map.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void removeStamp(removing.code)}
                  disabled={passport.pending.has(removing.code)}
                  className="inline-flex h-10 items-center justify-center rounded-full bg-rose-700 px-4 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-60"
                >
                  {passport.pending.has(removing.code) ? 'Removing…' : 'Remove stamp'}
                </button>
                <button
                  ref={keepRef}
                  type="button"
                  onClick={() => {
                    removing.opener?.focus()
                    setRemoving(null)
                  }}
                  className="inline-flex h-10 items-center justify-center rounded-full bg-[#1a2236] px-4 text-sm font-bold text-white"
                >
                  Keep it
                </button>
              </div>
              {message !== null && (
                <p role="alert" className="text-sm text-[#9b2c12]">
                  {message}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

import { useEffect, useState } from 'react'
import { AirplaneMark, BRAND_NAME } from '../components/brand/Logo.tsx'
import { ArrowRightIcon, CalendarIcon } from '../components/icons.tsx'
import { type ApiError, toApiError } from '../lib/api/client.ts'
import { ItineraryView } from '../features/trips/ItineraryView.tsx'
import {
  type SharedTripPlan,
  downloadSharedPdf,
  fetchSharedTrip,
  pdfName,
  saveBlob,
} from '../features/trips/planApi.ts'

const RANGE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const format = (date: string) => RANGE.format(new Date(`${date}T00:00:00Z`))

/**
 * The public, read-only page of a shared trip (/shared/<token>): no account and no globe,
 * just the plan, its photos and the PDF. Search engines are asked not to index it.
 */
export default function SharedTripPage({ token }: { token: string }) {
  const [trip, setTrip] = useState<SharedTripPlan | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [pdfError, setPdfError] = useState(false)

  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.append(robots)
    return () => robots.remove()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchSharedTrip(token, controller.signal).then(
      (next) => {
        setTrip(next)
        document.title = `${next.name} · ${BRAND_NAME}`
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setError(toApiError(caught))
      },
    )
    return () => controller.abort()
  }, [token])

  async function download() {
    if (trip === null) return
    setDownloading(true)
    setPdfError(false)
    try {
      saveBlob(await downloadSharedPdf(token), pdfName(trip.name))
    } catch {
      setPdfError(true)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="fixed inset-0 overflow-y-auto bg-gradient-to-b from-sky to-sky-light">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:py-10">
        <a href="/" className="flex items-center gap-2 self-start rounded-xl py-1 pr-2">
          <AirplaneMark className="size-8" />
          <span className="text-[1.55rem] leading-none font-extrabold text-navy">{BRAND_NAME}</span>
        </a>

        {trip === null && error === null && (
          <p className="animate-pulse text-ink-muted">Loading the shared trip…</p>
        )}

        {error !== null && (
          <section className="rounded-3xl bg-surface p-6 shadow-card">
            <h1 className="text-2xl font-black text-navy">
              {error.status === 404
                ? 'This link does not work any more'
                : 'The trip could not be loaded'}
            </h1>
            <p className="mt-2 text-ink-muted">
              {error.status === 404
                ? 'The owner may have turned the link off or made a new one. Ask them for the current link.'
                : 'Please check your connection and try again in a moment.'}
            </p>
          </section>
        )}

        {trip !== null && (
          <>
            <header className="rounded-3xl bg-surface p-5 shadow-card sm:p-7">
              <p className="text-xs font-black tracking-[0.2em] text-brand-text uppercase">
                Shared travel plan
              </p>
              <h1 className="mt-1 text-3xl font-black text-navy sm:text-4xl">{trip.name}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-muted">
                <span className="flex items-center gap-1.5">
                  <CalendarIcon className="size-4" />
                  {trip.startDate === trip.endDate
                    ? format(trip.startDate)
                    : `${format(trip.startDate)} – ${format(trip.endDate)}`}
                </span>
                <span>Planned by {trip.owner.displayName}</span>
              </p>
              {trip.destinations.length > 0 && (
                <p className="mt-4 flex flex-wrap items-center gap-2 font-bold text-navy">
                  {trip.destinations.map((city, index) => (
                    <span key={city.id} className="flex items-center gap-2">
                      {index > 0 && <ArrowRightIcon className="size-4 text-brand" />}
                      <span className="rounded-full bg-sky-light px-3 py-1 text-sm">
                        {city.name}, {city.country}
                      </span>
                    </span>
                  ))}
                </p>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void download()}
                  className="h-11 rounded-full bg-midnight px-5 text-sm font-bold text-white hover:bg-midnight-soft disabled:opacity-50"
                >
                  {downloading ? 'Preparing PDF…' : 'Download PDF'}
                </button>
                {pdfError && (
                  <span role="alert" className="text-sm text-rose-900">
                    The PDF could not be created. Please try again.
                  </span>
                )}
              </div>
            </header>

            <ItineraryView
              days={trip.days}
              destinations={trip.destinations}
              source={{ kind: 'shared', token }}
              actions={null}
            />

            <a
              href="/"
              className="flex items-center justify-center gap-2 self-center rounded-full bg-accent px-6 py-3 text-sm font-bold text-white shadow-cta hover:bg-accent-strong"
            >
              Plan your own trip on {BRAND_NAME}
              <ArrowRightIcon className="size-4" strokeWidth="2.6" />
            </a>
          </>
        )}
      </div>
    </div>
  )
}

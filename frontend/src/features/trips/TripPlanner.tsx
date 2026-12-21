import { type FormEvent, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarIcon,
  CloseIcon,
  RouteIcon,
} from '../../components/icons.tsx'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import { describePlanError } from './planErrors.ts'
import { useAuth } from '../auth/authContext.ts'
import { type ItineraryActions, ItineraryView } from './ItineraryView.tsx'
import { PeoplePanel } from './PeoplePanel.tsx'
import { RouteSuggestion } from './RouteSuggestion.tsx'
import {
  type TripDay,
  type TripPlan,
  addStop,
  deleteStop,
  deleteStopPhoto,
  deleteTrip,
  downloadTripPdf,
  fetchTripPlan,
  pdfName,
  removeCity,
  removeMember,
  reorderCities,
  reorderDay,
  saveBlob,
  updateStop,
  updateTripDetails,
  uploadStopPhoto,
} from './planApi.ts'
import { prepareImage } from './imageUpload.ts'
import { SharePanel } from './SharePanel.tsx'
import { useTrips } from './tripsContext.ts'

type Tab = 'plan' | 'people' | 'share'

const ROLE_LABEL = { OWNER: 'Owner', EDITOR: 'Editor', VIEWER: 'Viewer' } as const

const RANGE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const formatRange = (start: string, end: string) =>
  start === end
    ? RANGE.format(new Date(`${start}T00:00:00Z`))
    : `${RANGE.format(new Date(`${start}T00:00:00Z`))} – ${RANGE.format(new Date(`${end}T00:00:00Z`))}`

function DetailsForm({
  plan,
  onSave,
  onCancel,
}: {
  plan: TripPlan
  onSave: (changes: { name: string; startDate: string; endDate: string }) => Promise<boolean>
  onCancel: () => void
}) {
  const [name, setName] = useState(plan.name)
  const [startDate, setStartDate] = useState(plan.startDate)
  const [endDate, setEndDate] = useState(plan.endDate)
  const [saving, setSaving] = useState(false)
  const field =
    'h-10 w-full rounded-xl border border-ink/15 bg-white px-3 text-sm text-navy focus:border-navy focus:outline-none'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    const ok = await onSave({ name: name.trim(), startDate, endDate })
    setSaving(false)
    if (ok) onCancel()
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="grid gap-2 rounded-2xl bg-sky-light/70 p-3 sm:grid-cols-[1fr_9rem_9rem_auto] sm:items-end"
    >
      <label className="flex flex-col gap-1">
        <span className="text-xs font-bold text-navy">Trip name</span>
        <input
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-bold text-navy">Start</span>
        <input
          type="date"
          required
          value={startDate}
          onChange={(event) => setStartDate(event.target.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-bold text-navy">End</span>
        <input
          type="date"
          required
          min={startDate}
          value={endDate}
          onChange={(event) => setEndDate(event.target.value)}
          className={field}
        />
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-10 rounded-full px-3 text-sm font-bold text-navy hover:bg-white"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving || name.trim() === '' || endDate < startDate}
          className="h-10 rounded-full bg-accent px-4 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
        >
          Save
        </button>
      </div>
    </form>
  )
}

/**
 * The trip planner: a modal with the day-by-day itinerary (stops, notes, photos), the trip's
 * cities, its people (members and invitations) and sharing (public link, PDF). What can be
 * changed depends on the user's role on the trip.
 */
export function TripPlanner({ tripId, onClose }: { tripId: string; onClose: () => void }) {
  const { withToken, user } = useAuth()
  const trips = useTrips()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const [tab, setTab] = useState<Tab>('plan')
  const [editingDetails, setEditingDetails] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus()
    }
  }, [])

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchTripPlan(token, tripId, signal)),
  )

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (next) => {
        setPlan(next)
        setLoadError(null)
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setLoadError(toApiError(caught))
      },
    )
    return () => controller.abort()
  }, [tripId, attempt])

  const reload = () => setAttempt((value) => value + 1)

  /** Runs a change, then reloads the plan (and the dashboard list). */
  async function run(
    action: (token: string) => Promise<unknown>,
    conflict?: string,
    done?: string,
  ): Promise<boolean> {
    setBusy(true)
    setMessage(null)
    try {
      await withToken(action)
      if (done !== undefined) setMessage({ tone: 'info', text: done })
      return true
    } catch (caught) {
      setMessage({ tone: 'error', text: describePlanError(toApiError(caught), conflict) })
      return false
    } finally {
      setBusy(false)
      reload()
      trips.retry()
    }
  }

  const actions: ItineraryActions = {
    addStop: (stop) =>
      run((token) => addStop(token, tripId, stop), 'This day already has 30 stops.'),
    updateStop: (stopId, changes) =>
      run((token) => updateStop(token, tripId, stopId, changes), 'That day already has 30 stops.'),
    deleteStop: (stopId) => run((token) => deleteStop(token, tripId, stopId)),
    moveStop: (day: TripDay, stopId, direction) => {
      const ids = day.stops.map((stop) => stop.id)
      const index = ids.indexOf(stopId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= ids.length) return Promise.resolve(false)
      ;[ids[index], ids[target]] = [ids[target], ids[index]]
      return run(
        (token) => reorderDay(token, tripId, day.dayNumber, ids),
        'The day changed meanwhile; try again.',
      )
    },
    uploadPhoto: async (stopId, file) => {
      let blob: Blob
      try {
        blob = await prepareImage(file)
      } catch {
        setMessage({
          tone: 'error',
          text: 'That file is not a photo we can use. Try a JPEG, PNG or WebP image.',
        })
        return false
      }
      return run(
        (token) => uploadStopPhoto(token, tripId, stopId, blob),
        'A stop can have at most 6 photos.',
      )
    },
    deletePhoto: (stopId, photoId) =>
      run((token) => deleteStopPhoto(token, tripId, stopId, photoId)),
  }

  async function moveCity(index: number, direction: -1 | 1) {
    if (plan === null) return
    const ids = plan.destinations.map((city) => city.id)
    const target = index + direction
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    await run((token) => reorderCities(token, tripId, ids))
  }

  async function downloadPdf() {
    if (plan === null) return
    setBusy(true)
    setMessage(null)
    try {
      const blob = await withToken((token) => downloadTripPdf(token, tripId))
      saveBlob(blob, pdfName(plan.name))
    } catch (caught) {
      setMessage({ tone: 'error', text: describePlanError(toApiError(caught)) })
    } finally {
      setBusy(false)
    }
  }

  async function removeTrip() {
    if (
      plan === null ||
      !window.confirm(`Delete “${plan.name}” with all its stops and photos? This cannot be undone.`)
    )
      return
    if (await run((token) => deleteTrip(token, tripId))) onClose()
  }

  async function leaveTrip() {
    if (
      plan === null ||
      user === null ||
      !window.confirm(`Leave “${plan.name}”? You will need a new invitation to come back.`)
    )
      return
    if (await run((token) => removeMember(token, tripId, user.id))) onClose()
  }

  const canEdit = plan !== null && plan.role !== 'VIEWER'
  const isOwner = plan?.role === 'OWNER'
  const tabs: { id: Tab; label: string }[] = [
    { id: 'plan', label: 'Itinerary' },
    { id: 'people', label: 'People' },
    { id: 'share', label: isOwner ? 'Share & PDF' : 'PDF' },
  ]

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="pointer-events-auto m-auto h-[min(52rem,calc(100dvh-1.5rem))] w-[min(60rem,calc(100vw-1.5rem))] overflow-hidden rounded-[1.75rem] bg-[#f6fbff] p-0 text-navy shadow-[0_30px_80px_-20px_rgb(7_29_64/0.55)] backdrop:bg-navy/45 backdrop:backdrop-blur-sm"
    >
      <div className="flex h-full flex-col">
        <header className="flex flex-col gap-3 border-b border-ink/10 bg-white px-4 pt-4 pb-3 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand">
              <RouteIcon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={`${id}-title`} className="truncate text-xl font-black sm:text-2xl">
                {plan?.name ?? 'Trip plan'}
              </h2>
              {plan !== null && (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                  <span className="flex items-center gap-1">
                    <CalendarIcon className="size-4" />
                    {formatRange(plan.startDate, plan.endDate)} · {plan.days.length}{' '}
                    {plan.days.length === 1 ? 'day' : 'days'}
                  </span>
                  <span className="rounded-full bg-sky-light px-2 py-0.5 text-xs font-bold text-navy">
                    {ROLE_LABEL[plan.role]}
                  </span>
                  {!isOwner && <span>Planned by {plan.owner.displayName}</span>}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex size-10 shrink-0 items-center justify-center rounded-full text-slate hover:bg-sky-light hover:text-navy"
            >
              <CloseIcon className="size-5" />
              <span className="sr-only">Close the trip planner</span>
            </button>
          </div>
          <div role="tablist" aria-label="Trip planner sections" className="flex gap-1">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`${id}-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`${id}-panel`}
                onClick={() => {
                  setTab(item.id)
                  setMessage(null)
                }}
                className={`h-9 rounded-full px-4 text-sm font-bold ${tab === item.id ? 'bg-navy text-white' : 'text-navy hover:bg-sky-light'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </header>

        <div
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${tab}`}
          className="flex-1 overflow-y-auto px-4 py-4 sm:px-6"
        >
          {message !== null && (
            <p
              role={message.tone === 'error' ? 'alert' : 'status'}
              className={`mb-3 rounded-xl px-3 py-2 text-sm font-semibold ${message.tone === 'error' ? 'bg-rose-50 text-rose-900 ring-1 ring-rose-200' : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200'}`}
            >
              {message.text}
            </p>
          )}

          {plan === null && loadError === null && (
            <p className="animate-pulse text-sm text-ink-muted">Loading the plan…</p>
          )}
          {plan === null && loadError !== null && (
            <div className="flex flex-col items-start gap-2">
              <p role="alert" className="text-sm text-rose-900">
                {loadError.status === 404
                  ? 'This trip no longer exists or is not shared with you.'
                  : describePlanError(loadError)}
              </p>
              {loadError.status !== 404 && (
                <button
                  type="button"
                  onClick={reload}
                  className="h-9 rounded-full bg-accent px-4 text-sm font-bold text-white"
                >
                  Try again
                </button>
              )}
            </div>
          )}

          {plan !== null && tab === 'plan' && (
            <div className="flex flex-col gap-4">
              {canEdit &&
                (editingDetails ? (
                  <DetailsForm
                    plan={plan}
                    onCancel={() => setEditingDetails(false)}
                    onSave={(changes) =>
                      run(
                        (token) => updateTripDetails(token, tripId, changes),
                        'Some stops are on days the shorter trip would not have. Move or delete them first.',
                      )
                    }
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingDetails(true)}
                    className="self-start rounded-full px-3 py-1.5 text-sm font-bold text-brand-text ring-1 ring-brand/30 hover:bg-brand-soft"
                  >
                    Edit name and dates
                  </button>
                ))}

              <section
                aria-labelledby={`${id}-cities`}
                className="rounded-3xl bg-white/70 p-3.5 ring-1 ring-ink/10 sm:p-4"
              >
                <h3
                  id={`${id}-cities`}
                  className="mb-2 text-sm font-black tracking-wide text-navy uppercase"
                >
                  Route
                </h3>
                {plan.destinations.length === 0 ? (
                  <p className="text-sm text-ink-muted">
                    No cities yet. Open a destination on the globe and use “Plan a trip” to add it.
                  </p>
                ) : (
                  <ol className="flex flex-wrap items-center gap-2">
                    {plan.destinations.map((city, index) => (
                      <li key={city.id} className="flex items-center gap-1.5">
                        {index > 0 && <ArrowRightIcon className="size-4 text-brand" />}
                        <span className="flex items-center gap-1 rounded-full bg-white py-1 pr-1 pl-3 text-sm font-bold ring-1 ring-ink/10">
                          {city.name}
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                disabled={busy || index === 0}
                                onClick={() => void moveCity(index, -1)}
                                className="flex size-7 items-center justify-center rounded-full hover:bg-sky-light disabled:opacity-30"
                              >
                                <ArrowLeftIcon className="size-3.5" strokeWidth="2.6" />
                                <span className="sr-only">Move {city.name} earlier</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy || index === plan.destinations.length - 1}
                                onClick={() => void moveCity(index, 1)}
                                className="flex size-7 items-center justify-center rounded-full hover:bg-sky-light disabled:opacity-30"
                              >
                                <ArrowRightIcon className="size-3.5" strokeWidth="2.6" />
                                <span className="sr-only">Move {city.name} later</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Remove ${city.name} from the trip? Its stops stay in the plan.`,
                                    )
                                  ) {
                                    void run((token) => removeCity(token, tripId, city.id))
                                  }
                                }}
                                className="flex size-7 items-center justify-center rounded-full text-rose-800 hover:bg-rose-50 disabled:opacity-30"
                              >
                                <CloseIcon className="size-3.5" strokeWidth="2.6" />
                                <span className="sr-only">Remove {city.name}</span>
                              </button>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                <RouteSuggestion
                  tripId={tripId}
                  cities={plan.destinations}
                  canEdit={canEdit}
                  busy={busy}
                  onApply={(order) => run((token) => reorderCities(token, tripId, order))}
                />
              </section>

              {!canEdit && (
                <p className="rounded-xl bg-sky-light px-3 py-2 text-sm text-navy">
                  You are a viewer of this trip: you can see the plan and download the PDF.
                </p>
              )}

              <ItineraryView
                days={plan.days}
                destinations={plan.destinations}
                source={{ kind: 'member', tripId }}
                actions={canEdit ? actions : null}
                busy={busy}
              />
            </div>
          )}

          {plan !== null && tab === 'people' && (
            <PeoplePanel tripId={tripId} role={plan.role} onLeave={() => void leaveTrip()} />
          )}

          {plan !== null && tab === 'share' && (
            <SharePanel
              tripId={tripId}
              isOwner={isOwner}
              busy={busy}
              onDownloadPdf={() => void downloadPdf()}
            />
          )}
        </div>

        {plan !== null && (
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 bg-white px-4 py-3 sm:px-6">
            {isOwner ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void removeTrip()}
                className="h-10 rounded-full px-4 text-sm font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
              >
                Delete trip
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void leaveTrip()}
                className="h-10 rounded-full px-4 text-sm font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
              >
                Leave trip
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void downloadPdf()}
              className="h-10 rounded-full bg-navy px-5 text-sm font-bold text-white hover:bg-navy-soft disabled:opacity-50"
            >
              Download PDF
            </button>
          </footer>
        )}
      </div>
    </dialog>
  )
}

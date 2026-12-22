import './aiWorkspace.css'
import './aiItinerary.css'
import {
  type CSSProperties,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { CloseIcon, ForkKnifeIcon, PinIcon, RouteIcon } from '../../components/icons.tsx'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import {
  downloadTripPdf,
  fetchTripPlan,
  pdfName,
  saveBlob,
  type TripPlan,
} from '../trips/planApi.ts'
import { describePlanError } from '../trips/planErrors.ts'
import { useTrips } from '../trips/tripsContext.ts'
import {
  type AiPreferences,
  applyTripProposal,
  cleanPreferences,
  describeAiError,
  generateTripItinerary,
  MAX_AI_DAYS,
  type TripItinerary,
} from './aiApi.ts'
import { dayColor } from './dayColors.ts'
import {
  draftItineraryView,
  type ItineraryDayView,
  type ItineraryViewModel,
  planItinerary,
} from './itineraryInsights.ts'
import { PreferencesFields } from './PreferencesFields.tsx'
import { TriplyAiMark } from './TriplyAiMark.tsx'

const DATE = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const RANGE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const day = (iso: string) => DATE.format(new Date(`${iso}T00:00:00Z`))
const range = (start: string, end: string) =>
  start === end
    ? RANGE.format(new Date(`${start}T00:00:00Z`))
    : `${RANGE.format(new Date(`${start}T00:00:00Z`))} – ${RANGE.format(new Date(`${end}T00:00:00Z`))}`
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

type Notice = { tone: 'error' | 'success' | 'info'; text: string }

/**
 * The AI itinerary of one saved trip, from My Trips: the trip's days arranged into morning,
 * afternoon and evening, with the places' own descriptions, map links and distance-based tips
 * for getting around. Owners and editors can generate a complete plan (or a fresh one), review
 * it as a preview, and save it to the trip; nothing is written until they choose Save. The PDF
 * is the backend's trip PDF. Opening hours, prices and travel times are never shown: Triply
 * has no reliable data for them, so the page says so instead of guessing.
 */
export default function AiItineraryDialog({
  tripId,
  onClose,
  onRefine,
}: {
  tripId: string
  onClose: () => void
  /** Opens the full Triply AI workspace on this trip (chat, map, editing). */
  onRefine: () => void
}) {
  const { withToken } = useAuth()
  const trips = useTrips()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()

  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [itinerary, setItinerary] = useState<TripItinerary | null>(null)
  const [phase, setPhase] = useState<'idle' | 'generating' | 'saving'>('idle')
  const [notice, setNotice] = useState<Notice | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [preferences, setPreferences] = useState<AiPreferences>({})
  const [pdfLoading, setPdfLoading] = useState(false)
  // A preview the user set aside: the next request asks for a fresh plan instead of reusing it.
  const setAside = useRef<string | null>(null)
  const generation = useRef<AbortController | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => {
      generation.current?.abort()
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

  const saved = useMemo(() => (plan === null ? null : planItinerary(plan)), [plan])
  const preview = useMemo(
    () => (itinerary === null ? null : draftItineraryView(itinerary)),
    [itinerary],
  )

  const canEdit = plan !== null && plan.role !== 'VIEWER'
  const hasStops = (saved?.stopCount ?? 0) > 0
  const tripDays = plan?.days.length ?? 0
  const blocked =
    plan === null
      ? null
      : plan.destinations.length === 0
        ? 'Add at least one city to this trip, then Triply AI can plan its days.'
        : tripDays > MAX_AI_DAYS
          ? `Triply AI plans trips of up to ${MAX_AI_DAYS} days; this one has ${tripDays}.`
          : null

  function requestClose() {
    if (
      itinerary !== null &&
      phase !== 'saving' &&
      !window.confirm('Close the itinerary? The unsaved AI plan will be lost.')
    )
      return
    onClose()
  }

  async function generate() {
    if (plan === null || phase !== 'idle') return
    const previousProposalId = itinerary?.proposal.proposalId ?? setAside.current ?? undefined
    generation.current?.abort()
    const controller = new AbortController()
    generation.current = controller
    setPhase('generating')
    setNotice(null)
    try {
      const result = await withToken((token) =>
        generateTripItinerary(
          token,
          tripId,
          {
            preferences: cleanPreferences(preferences),
            replace: hasStops || undefined,
            previousProposalId,
          },
          controller.signal,
        ),
      )
      setAside.current = null
      setItinerary(result)
      setConfirmReplace(false)
    } catch (caught) {
      if (controller.signal.aborted) return
      const error = toApiError(caught)
      // A failed Regenerate leaves the plan on screen as it was: the server keeps it applicable
      // until a new plan exists, so it can still be saved, or Regenerate tried again.
      const kept =
        itinerary !== null && error.code !== 'ITINERARY_EXISTS'
          ? ' Your current plan is unchanged: save it, or try Regenerate again.'
          : ''
      setNotice({ tone: 'error', text: `${describeAiError(error)}${kept}` })
      // The trip gained stops elsewhere: show them, so Regenerate replaces them knowingly.
      if (error.code === 'ITINERARY_EXISTS') reload()
    } finally {
      if (generation.current === controller) generation.current = null
      if (!controller.signal.aborted) setPhase('idle')
    }
  }

  async function save() {
    if (itinerary === null || phase !== 'idle') return
    const removals = itinerary.proposal.removals.length
    if (removals > 0 && !confirmReplace) {
      setNotice({
        tone: 'info',
        text: `Confirm that the new plan replaces the ${plural(removals, 'stop')} already on this trip.`,
      })
      return
    }
    setPhase('saving')
    setNotice(null)
    try {
      await withToken((token) =>
        applyTripProposal(token, tripId, itinerary.proposal.proposalId, removals > 0),
      )
      const saved = `Saved to your trip: ${plural(preview?.stopCount ?? 0, 'stop')} across ${plural(itinerary.draft.days.length, 'day')}.`
      reload()
      trips.retry()
      // The saved plan as a document too: the trip's PDF, now with the new stops.
      const file = await savePdf()
      setItinerary(null)
      setNotice(
        file !== null
          ? { tone: 'success', text: `${saved} The PDF was downloaded as ${file}.` }
          : {
              tone: 'info',
              text: `${saved} The PDF could not be downloaded right now: use Download PDF to try again.`,
            },
      )
    } catch (caught) {
      const error = toApiError(caught)
      setNotice({ tone: 'error', text: describeAiError(error) })
      if (error.code === 'PROPOSAL_EXPIRED' || error.code === 'PROPOSAL_STALE') {
        setItinerary(null)
        reload()
      }
    } finally {
      setPhase('idle')
    }
  }

  function discard() {
    if (itinerary === null) return
    setAside.current = itinerary.proposal.proposalId
    setItinerary(null)
    setNotice({ tone: 'info', text: 'The AI plan was discarded. Your trip is unchanged.' })
  }

  /** Downloads the trip's PDF; the file name on success, null (and why, in `failure`) if not. */
  async function savePdf(failure?: (error: ApiError) => void): Promise<string | null> {
    if (plan === null) return null
    setPdfLoading(true)
    try {
      const blob = await withToken((token) => downloadTripPdf(token, tripId))
      const file = pdfName(plan.name)
      saveBlob(blob, file)
      return file
    } catch (caught) {
      failure?.(toApiError(caught))
      return null
    } finally {
      setPdfLoading(false)
    }
  }

  async function downloadPdf() {
    if (plan === null || pdfLoading) return
    setNotice(null)
    const file = await savePdf((error) =>
      setNotice({ tone: 'error', text: describePlanError(error) }),
    )
    if (file !== null) setNotice({ tone: 'success', text: `Downloaded ${file}.` })
  }

  const busy = phase !== 'idle'
  const subtitle =
    plan === null
      ? 'Your day-by-day plan'
      : [
          range(plan.startDate, plan.endDate),
          plural(tripDays, 'day'),
          ...plan.destinations.map((city) => city.name),
        ]
          .filter(Boolean)
          .join(' · ')

  let body
  if (plan === null) {
    body =
      loadError === null ? (
        <div className="aii-skeleton" aria-hidden="true">
          <div />
          <div />
          <div />
        </div>
      ) : (
        <div className="ai-empty">
          <p role="alert" className="ai-hint ai-hint-error">
            {loadError.status === 404
              ? 'This trip no longer exists or is not shared with you.'
              : describePlanError(loadError)}
          </p>
          {loadError.status !== 404 && (
            <button type="button" className="ai-btn ai-btn-gold" onClick={reload}>
              Try again
            </button>
          )}
        </div>
      )
  } else if (phase === 'generating') {
    body = (
      <div className="ai-empty aii-generating" role="status">
        <span className="aii-sun" aria-hidden="true">
          <TriplyAiMark thinking />
        </span>
        <p className="ai-empty-title">Triply AI is planning your days…</p>
        <p className="ai-hint">
          Finding real places in {plan.destinations.map((city) => city.name).join(', ')} and
          arranging them into mornings, afternoons and evenings. This can take up to a minute.
        </p>
        <div className="ai-shimmer" aria-hidden="true" />
      </div>
    )
  } else if (itinerary !== null && preview !== null) {
    body = (
      <>
        <div className="aii-banner" data-tone="preview">
          <TriplyAiMark className="size-6" />
          <div>
            <p className="aii-banner-title">
              Preview: {plural(preview.stopCount, 'stop')} over {plural(preview.days.length, 'day')}
            </p>
            <p className="ai-hint">
              Nothing is saved yet. Review the plan, then save it to the trip or ask for another.
              {itinerary.reused && ' (Your last preview, still open.)'}
            </p>
          </div>
        </div>
        <ItineraryDays view={preview} />
        <Caveats itinerary={itinerary} />
      </>
    )
  } else if (saved !== null && hasStops) {
    body = (
      <>
        <Summary view={saved} />
        <ItineraryDays view={saved} />
        <Caveats itinerary={null} />
      </>
    )
  } else {
    body = (
      <div className="ai-empty aii-start">
        <span className="aii-sun" aria-hidden="true">
          <TriplyAiMark />
        </span>
        <p className="ai-empty-title">
          {canEdit ? 'Let Triply AI plan every day of this trip' : 'No day-by-day plan yet'}
        </p>
        <p className="ai-hint">
          {!canEdit
            ? 'The owner or an editor can generate an AI itinerary for this trip.'
            : (blocked ??
              'A complete plan from your dates and cities: real places from OpenStreetMap and local dishes from the Triply catalog, arranged into mornings, afternoons and evenings. You review it before anything is saved.')}
        </p>
      </div>
    )
  }

  const removals = itinerary?.proposal.removals.length ?? 0
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-sub`}
      onCancel={(event) => {
        event.preventDefault()
        requestClose()
      }}
      className="ai-ws aii"
    >
      <div className="ai-shell">
        <header className="ai-header">
          <span className="ai-header-mark" aria-hidden="true">
            <TriplyAiMark thinking={phase === 'generating'} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="ai-eyebrow">AI itinerary</p>
            <h2 id={`${id}-title`} className="ai-title">
              {plan?.name ?? 'Your trip'}
            </h2>
            <p id={`${id}-sub`} className="aii-sub">
              {subtitle}
            </p>
          </div>
          {plan !== null && itinerary === null && hasStops && (
            <button
              type="button"
              className="ai-header-pdf"
              disabled={busy}
              aria-busy={pdfLoading}
              onClick={() => void downloadPdf()}
            >
              {pdfLoading ? (
                <span className="ai-header-pdf-spinner" aria-hidden="true" />
              ) : (
                <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4" fill="none">
                  <path
                    d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 14.5V16h12v-1.5"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              <span className="ai-header-pdf-label">
                {pdfLoading ? 'Preparing PDF…' : 'Download PDF'}
              </span>
            </button>
          )}
          <button type="button" className="ai-close" onClick={requestClose}>
            <CloseIcon className="size-5" />
            <span className="sr-only">Close the AI itinerary</span>
          </button>
        </header>

        <div className="aii-scroll">
          <div className="aii-column">
            {notice !== null && (
              <p
                className="aii-notice"
                data-tone={notice.tone}
                role={notice.tone === 'error' ? 'alert' : 'status'}
              >
                {notice.text}
              </p>
            )}
            {body}
          </div>
        </div>

        {plan !== null && phase !== 'generating' && (
          <footer className="aii-footer">
            <div className="aii-column aii-footer-inner">
              {itinerary !== null ? (
                <>
                  {removals > 0 && (
                    <label className="aii-confirm">
                      <input
                        type="checkbox"
                        checked={confirmReplace}
                        disabled={busy}
                        onChange={(event) => setConfirmReplace(event.target.checked)}
                      />
                      <span>
                        Replace the {plural(removals, 'stop')} already on this trip with this plan
                      </span>
                    </label>
                  )}
                  <div className="aii-actions">
                    <button
                      type="button"
                      className="ai-btn ai-btn-gold"
                      disabled={busy || (removals > 0 && !confirmReplace)}
                      aria-busy={phase === 'saving'}
                      onClick={() => void save()}
                    >
                      {phase !== 'saving'
                        ? 'Save to trip'
                        : pdfLoading
                          ? 'Downloading PDF…'
                          : 'Saving…'}
                    </button>
                    <button
                      type="button"
                      className="ai-btn ai-btn-outline"
                      disabled={busy}
                      onClick={() => void generate()}
                    >
                      Regenerate
                    </button>
                    <button
                      type="button"
                      className="ai-btn ai-btn-ghost"
                      disabled={busy}
                      onClick={discard}
                    >
                      Discard
                    </button>
                  </div>
                  <p className="ai-hint aii-footnote">
                    Save to trip adds the plan to this trip and downloads it as a PDF.
                  </p>
                </>
              ) : (
                <>
                  {canEdit && blocked === null && (
                    <details className="aii-style">
                      <summary>Travel style (optional)</summary>
                      <PreferencesFields
                        value={preferences}
                        onChange={setPreferences}
                        disabled={busy}
                      />
                    </details>
                  )}
                  <div className="aii-actions">
                    {canEdit && (
                      <button
                        type="button"
                        className="ai-btn ai-btn-gold"
                        disabled={busy || blocked !== null}
                        onClick={() => void generate()}
                      >
                        <TriplyAiMark className="size-5" />
                        {hasStops ? 'Regenerate with AI' : 'Generate AI itinerary'}
                      </button>
                    )}
                    {hasStops && (
                      <button
                        type="button"
                        className="ai-btn ai-btn-outline"
                        disabled={pdfLoading}
                        aria-busy={pdfLoading}
                        onClick={() => void downloadPdf()}
                      >
                        {pdfLoading ? 'Preparing PDF…' : 'Download PDF'}
                      </button>
                    )}
                    <button type="button" className="ai-btn ai-btn-ghost" onClick={onRefine}>
                      Refine with Triply AI
                    </button>
                  </div>
                  {canEdit && hasStops && blocked === null && (
                    <p className="ai-hint aii-footnote">
                      Regenerate makes a new plan to review first; your current stops stay until you
                      save it.
                    </p>
                  )}
                </>
              )}
            </div>
          </footer>
        )}
      </div>
    </dialog>
  )
}

function Summary({ view }: { view: ItineraryViewModel }) {
  return (
    <dl className="aii-summary">
      <div>
        <dt>Days</dt>
        <dd>{view.days.length}</dd>
      </div>
      <div>
        <dt>Stops</dt>
        <dd>{view.stopCount}</dd>
      </div>
      <div>
        <dt>From Triply AI</dt>
        <dd>{view.aiStopCount}</dd>
      </div>
      <div>
        <dt>{view.cities.length === 1 ? 'City' : 'Cities'}</dt>
        <dd>{view.cities.length}</dd>
      </div>
    </dl>
  )
}

function ItineraryDays({ view }: { view: ItineraryViewModel }) {
  return (
    <ol className="aii-days">
      {view.days.map((item) => (
        <DayCard key={item.dayNumber} day={item} />
      ))}
    </ol>
  )
}

function DayCard({ day: item }: { day: ItineraryDayView }) {
  const headingId = useId()
  let order = 0
  return (
    <li
      className="aii-day"
      style={{ '--aii-day': dayColor(item.dayNumber) } as CSSProperties}
      aria-labelledby={headingId}
    >
      <header className="aii-day-head">
        <span className="aii-day-num" aria-hidden="true">
          {item.dayNumber}
        </span>
        <div className="min-w-0">
          <h3 id={headingId} className="aii-day-title">
            Day {item.dayNumber}
            <span className="aii-day-date"> · {day(item.date)}</span>
            {item.city !== null && <span className="aii-day-city"> · {item.city}</span>}
          </h3>
          {item.theme !== null && <p className="aii-day-theme">{item.theme}</p>}
        </div>
      </header>

      {item.transfer !== null && (
        <p className="aii-transfer">
          <RouteIcon className="size-4" aria-hidden="true" />
          <span>
            <strong>
              {item.transfer.from} → {item.transfer.to}
            </strong>{' '}
            · about {item.transfer.km} km in a straight line. {item.transfer.text}
          </span>
        </p>
      )}

      {item.stopCount === 0 ? (
        <p className="aii-free">A free day: nothing planned yet.</p>
      ) : (
        item.sections.map((section, index) => (
          <section key={`${section.part}-${index}`} className="aii-part" data-part={section.part}>
            <h4 className="aii-part-title">{section.label}</h4>
            <ol className="aii-stops">
              {section.stops.map((stop) => {
                order += 1
                return (
                  <li key={stop.key} className="aii-stop">
                    <span className="aii-stop-order" aria-hidden="true">
                      {order}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="aii-stop-name">
                        {stop.isFood && <ForkKnifeIcon className="size-4" aria-hidden="true" />}
                        {stop.name}
                      </p>
                      <p className="aii-stop-meta">
                        {stop.startTime !== null && (
                          <span className="aii-time">{stop.startTime}</span>
                        )}
                        {stop.address !== null && <span>{stop.address}</span>}
                        {stop.mapUrl !== null && (
                          <a href={stop.mapUrl} target="_blank" rel="noreferrer noopener">
                            <PinIcon className="size-3.5" aria-hidden="true" />
                            Map<span className="sr-only">: {stop.name} on OpenStreetMap</span>
                          </a>
                        )}
                      </p>
                      {stop.note !== null && <p className="aii-stop-note">{stop.note}</p>}
                      {stop.credit !== null && <p className="aii-stop-credit">{stop.credit}</p>}
                    </div>
                  </li>
                )
              })}
            </ol>
          </section>
        ))
      )}

      {item.hint !== null && (
        <p className="aii-hint" data-mode={item.hint.mode}>
          <span className="aii-hint-label">Getting around</span>
          {item.hint.text}
          {item.km !== null && (
            <span className="ai-muted"> (about {item.km} km between stops, straight line)</span>
          )}
        </p>
      )}
    </li>
  )
}

/** What the plan does not include, and what was left out of it. */
function Caveats({ itinerary }: { itinerary: TripItinerary | null }) {
  const notes = itinerary?.draft.notes ?? []
  const skipped = itinerary?.skipped ?? []
  const unavailable = itinerary?.placesUnavailable ?? []
  return (
    <aside className="aii-caveats" aria-label="Good to know">
      <p className="aii-caveats-title">Good to know</p>
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
      {unavailable.length > 0 && (
        <p>
          Places could not be loaded for {unavailable.join(', ')} right now, so those days lean on
          local dishes. Regenerate later for more places.
        </p>
      )}
      <p>
        Places come from OpenStreetMap and dishes from the Triply catalog. Opening hours, prices and
        travel times are not included: check them locally before you go. Costs are not estimated, as
        Triply has no reliable price data.
      </p>
      {skipped.length > 0 && (
        <details>
          <summary>{plural(skipped.length, 'suggestion')} left out</summary>
          <ul>
            {skipped.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      )}
    </aside>
  )
}

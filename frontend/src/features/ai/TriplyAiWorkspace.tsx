import './aiWorkspace.css'
import '../trips/TripPlanner.css'
import { type ReactNode, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react'
import {
  CalendarIcon,
  CloseIcon,
  MapIcon,
  RouteIcon,
  SparklesIcon,
  SuitcaseIcon,
} from '../../components/icons.tsx'
import { type ApiError, toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { prepareImage } from '../trips/imageUpload.ts'
import { type ItineraryActions, ItineraryView } from '../trips/ItineraryView.tsx'
import {
  addStop,
  deleteStop,
  deleteStopPhoto,
  downloadTripPdf,
  fetchTripPlan,
  pdfName,
  reorderDay,
  saveBlob,
  type TripDay,
  type TripPlan,
  updateStop,
  uploadStopPhoto,
} from '../trips/planApi.ts'
import { describePlanError } from '../trips/planErrors.ts'
import { SharePanel } from '../trips/SharePanel.tsx'
import { useTrips } from '../trips/tripsContext.ts'
import {
  type AiPreferences,
  cleanPreferences,
  applyItinerary,
  applyTripProposal,
  chatAboutTrip,
  type ChatMessage,
  describeAiError,
  type EditProposal,
  generateItinerary,
  type ItineraryPreview,
  MAX_CHAT_MESSAGES,
  MAX_NOTES_LENGTH,
} from './aiApi.ts'
import { AssistantChat, type ChatEntry } from './AssistantChat.tsx'
import { DraftItinerary } from './DraftItinerary.tsx'
import { TriplyAiMark } from './TriplyAiMark.tsx'
import { ItineraryMap } from './ItineraryMap.tsx'
import { draftModel, type MapModel, planModel, proposalModel } from './mapModels.ts'
import { type GenerateRequest, PlanSetup } from './PlanSetup.tsx'
import { PreferencesFields } from './PreferencesFields.tsx'
import { ProposalPreview } from './ProposalPreview.tsx'

/** How the workspace opens: a new plan (optionally prefilled), or an existing trip. */
export type AiWorkspaceStart =
  { kind: 'new'; seed?: Partial<GenerateRequest> } | { kind: 'trip'; tripId: string }

type Pane = 'setup' | 'plan' | 'map' | 'chat'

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

const EMPTY_MODEL: MapModel = { days: [], stops: [], fallback: [] }
const DRAFT_PROMPTS = [
  'Slower mornings, later starts',
  'More local food',
  'More museums and history',
  'More nature and parks',
]

let entrySeq = 0
const entry = (fields: Omit<ChatEntry, 'id'>): ChatEntry => ({ id: `e${++entrySeq}`, ...fields })

/** The conversation as the API takes it: last turns only, starting with the user's. */
function chatHistory(entries: ChatEntry[], next: string): ChatMessage[] {
  const turns: ChatMessage[] = entries
    .filter((item): item is ChatEntry & { role: 'user' | 'assistant' } => item.role !== 'event')
    .map((item) => ({ role: item.role, content: item.content }))
  turns.push({ role: 'user', content: next })
  let recent = turns.slice(-MAX_CHAT_MESSAGES)
  while (recent.length > 1 && recent[0]?.role !== 'user') recent = recent.slice(1)
  return recent
}

/**
 * Triply AI: plan a trip from a destination, dates and a travel style, preview it on the map,
 * save it as a new trip, then keep refining it in conversation. Every change Triply AI suggests
 * is a preview with Apply and Discard; nothing is written without the user's say-so.
 */
export function TriplyAiWorkspace({
  start,
  onClose,
}: {
  start: AiWorkspaceStart
  onClose: () => void
}) {
  const { withToken } = useAuth()
  const trips = useTrips()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()

  const [mode, setMode] = useState<'new' | 'trip'>(start.kind)
  const [tripId, setTripId] = useState<string | null>(start.kind === 'trip' ? start.tripId : null)
  const [seed, setSeed] = useState<Partial<GenerateRequest>>(
    start.kind === 'new' ? (start.seed ?? {}) : {},
  )
  const [setupKey, setSetupKey] = useState(0)
  const [pane, setPane] = useState<Pane>(start.kind === 'new' ? 'setup' : 'plan')
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const push = (...items: ChatEntry[]) => setEntries((current) => [...current, ...items])

  // ---- New plan: generation and the draft ----
  const [preview, setPreview] = useState<ItineraryPreview | null>(null)
  const [lastRequest, setLastRequest] = useState<GenerateRequest | null>(null)
  const [omitted, setOmitted] = useState<Set<string>>(new Set())
  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)

  // ---- Saved trip: the plan, its editing, the assistant ----
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  // The PDF is being prepared (the header and the side panel both show it).
  const [pdfLoading, setPdfLoading] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const [preferences, setPreferences] = useState<AiPreferences>({})
  const [asking, setAsking] = useState(false)
  const [proposal, setProposal] = useState<EditProposal | null>(null)
  const [readOnly, setReadOnly] = useState(false)
  const [applying, setApplying] = useState(false)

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

  const load = useEffectEvent((signal: AbortSignal, planId: string) =>
    withToken((token) => fetchTripPlan(token, planId, signal)),
  )
  useEffect(() => {
    if (mode !== 'trip' || tripId === null) return
    const controller = new AbortController()
    load(controller.signal, tripId).then(
      (next) => {
        setPlan(next)
        setLoadError(null)
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setLoadError(toApiError(caught))
      },
    )
    return () => controller.abort()
  }, [mode, tripId, attempt])
  const reload = () => setAttempt((value) => value + 1)

  function requestClose() {
    if (
      preview !== null &&
      !saving &&
      !window.confirm('Close Triply AI? The unsaved draft will be lost.')
    )
      return
    onClose()
  }

  // ---- Generation ----
  async function generate(request: GenerateRequest) {
    setGenerating(true)
    try {
      const result = await withToken((token) =>
        generateItinerary(token, {
          cities: request.cities.map((city) => city.slug),
          startDate: request.startDate,
          endDate: request.endDate,
          name: request.name,
          preferences: cleanPreferences(request.preferences),
        }),
      )
      setPreview(result)
      setLastRequest(request)
      setOmitted(new Set())
      setSelectedDay(null)
      const stops = result.draft.days.reduce((sum, day) => sum + day.stops.length, 0)
      push(
        entry({
          role: 'event',
          tone: 'success',
          content: `Draft ready: ${result.draft.days.length} days, ${stops} stops. Nothing is saved yet.`,
        }),
      )
      if (result.draft.notes.length > 0) {
        push(
          entry({
            role: 'assistant',
            content: result.draft.notes.join('\n\n'),
            skipped: result.skipped,
          }),
        )
      }
      setPane('plan')
    } catch (caught) {
      push(entry({ role: 'event', tone: 'error', content: describeAiError(toApiError(caught)) }))
      setPane((current) => (current === 'setup' ? 'chat' : current))
    } finally {
      setGenerating(false)
    }
  }

  /** In draft mode, a chat message regenerates the draft with it as an extra wish. */
  function refineDraft(text: string) {
    if (lastRequest === null) return
    push(entry({ role: 'user', content: text }))
    const previous = lastRequest.preferences.notes?.trim() ?? ''
    const notes = (previous === '' ? text : `${previous}\n${text}`).slice(-MAX_NOTES_LENGTH)
    void generate({ ...lastRequest, preferences: { ...lastRequest.preferences, notes } })
  }

  async function saveDraft(name: string) {
    if (preview === null) return
    setSaving(true)
    try {
      const newId = await withToken((token) =>
        applyItinerary(token, preview.proposalId, { name, omitStops: [...omitted] }),
      )
      trips.refresh(newId).catch(() => trips.retry())
      setPreview(null)
      setLastRequest(null)
      setPlan(null)
      setTripId(newId)
      setMode('trip')
      setSelectedDay(null)
      setEntries([
        entry({
          role: 'event',
          tone: 'success',
          content: `Saved “${name}” as a new trip. Ask Triply AI here to change it.`,
        }),
      ])
      setPane('plan')
    } catch (caught) {
      const error = toApiError(caught)
      push(entry({ role: 'event', tone: 'error', content: describeAiError(error) }))
      if (error.code === 'PROPOSAL_EXPIRED') setPreview(null)
    } finally {
      setSaving(false)
    }
  }

  // ---- Trip editing (the same actions as the trip planner) ----
  async function run(
    action: (token: string) => Promise<unknown>,
    conflict?: string,
  ): Promise<boolean> {
    setBusy(true)
    setMessage(null)
    try {
      await withToken(action)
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

  const actions: ItineraryActions | null =
    tripId === null
      ? null
      : {
          addStop: (stop) =>
            run((token) => addStop(token, tripId, stop), 'This day already has 30 stops.'),
          updateStop: (stopId, changes) =>
            run(
              (token) => updateStop(token, tripId, stopId, changes),
              'That day already has 30 stops.',
            ),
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

  // The whole saved trip as the backend's PDF (GET /trips/:id/pdf); read-only, saves nothing.
  async function downloadPdf() {
    if (plan === null || tripId === null || pdfLoading) return
    setBusy(true)
    setPdfLoading(true)
    setMessage(null)
    try {
      const blob = await withToken((token) => downloadTripPdf(token, tripId))
      saveBlob(blob, pdfName(plan.name))
    } catch (caught) {
      setMessage({ tone: 'error', text: describePlanError(toApiError(caught)) })
    } finally {
      setBusy(false)
      setPdfLoading(false)
    }
  }

  // ---- The assistant ----
  async function ask(text: string) {
    if (tripId === null) return
    const messages = chatHistory(entries, text)
    push(entry({ role: 'user', content: text }))
    setAsking(true)
    try {
      const answer = await withToken((token) =>
        chatAboutTrip(token, tripId, { messages, preferences: cleanPreferences(preferences) }),
      )
      push(
        entry({
          role: 'assistant',
          content: answer.reply,
          impractical: answer.impractical,
          skipped: answer.skipped,
        }),
      )
      setReadOnly(answer.readOnly)
      setProposal(answer.proposal)
      if (answer.proposal !== null) {
        const firstChanged = answer.proposal.days.find((day) => day.changed)
        setSelectedDay(firstChanged?.dayNumber ?? null)
      }
    } catch (caught) {
      push(entry({ role: 'event', tone: 'error', content: describeAiError(toApiError(caught)) }))
    } finally {
      setAsking(false)
    }
  }

  async function applyProposal(confirmRemovals: boolean) {
    if (tripId === null || proposal === null) return
    setApplying(true)
    try {
      await withToken((token) =>
        applyTripProposal(token, tripId, proposal.proposalId, confirmRemovals),
      )
      setProposal(null)
      push(entry({ role: 'event', tone: 'success', content: 'Applied: the trip is updated.' }))
      reload()
      trips.refresh(tripId).catch(() => trips.retry())
    } catch (caught) {
      const error = toApiError(caught)
      push(entry({ role: 'event', tone: 'error', content: describeAiError(error) }))
      if (error.code === 'PROPOSAL_STALE' || error.code === 'PROPOSAL_EXPIRED') {
        setProposal(null)
        reload()
      }
    } finally {
      setApplying(false)
    }
  }

  function discardProposal() {
    setProposal(null)
    push(entry({ role: 'event', tone: 'info', content: 'Suggestion discarded. Nothing changed.' }))
  }

  /** A fresh AI plan from this trip's cities and dates, saved as another trip if wanted. */
  function planFreshVersion() {
    if (plan === null) return
    setSeed({
      cities: plan.destinations.map((city) => ({
        slug: city.cityId,
        name: city.name,
        country: city.country,
      })),
      startDate: plan.startDate,
      endDate: plan.endDate,
      name: `${plan.name} · new version`.slice(0, 120),
      preferences,
    })
    setSetupKey((value) => value + 1)
    setProposal(null)
    setEntries([])
    setSelectedDay(null)
    setMode('new')
    setPane('setup')
  }

  function backToTrip() {
    if (preview !== null && !window.confirm('Leave this draft? It has not been saved.')) return
    setPreview(null)
    setLastRequest(null)
    setEntries([])
    setSelectedDay(null)
    setMode('trip')
    setPane('plan')
  }

  // ---- What the map shows ----
  const model = useMemo<MapModel>(() => {
    if (mode === 'new') return preview === null ? EMPTY_MODEL : draftModel(preview, omitted)
    if (plan === null) return EMPTY_MODEL
    return proposal === null ? planModel(plan) : proposalModel(plan, proposal)
  }, [mode, preview, omitted, plan, proposal])
  const mapKind = mode === 'new' ? 'draft' : proposal === null ? 'saved' : 'proposal'

  const canEdit = plan !== null && plan.role !== 'VIEWER'
  const isOwner = plan?.role === 'OWNER'
  const firstCity = plan?.destinations[0]?.name
  const tripPrompts =
    entries.filter((item) => item.role === 'user').length === 0
      ? [
          ...(firstCity === undefined ? [] : [`What should I know before visiting ${firstCity}?`]),
          'Make day 1 more relaxed',
          'Add a local food stop to each day',
          'Suggest an alternative to the first stop of day 1',
          'Find a nature spot for a quiet afternoon',
        ]
      : []

  const title = mode === 'trip' ? (plan?.name ?? 'Your trip') : 'Plan a new trip'
  const status =
    mode === 'new'
      ? preview === null
        ? 'New plan'
        : 'Draft · not saved'
      : proposal !== null
        ? 'Suggestion to review'
        : 'Saved trip'

  const panes: { id: Pane; label: string }[] = [
    { id: 'setup', label: mode === 'new' ? 'Setup' : 'Trip' },
    { id: 'plan', label: 'Itinerary' },
    { id: 'map', label: 'Map' },
    { id: 'chat', label: 'Chat' },
  ]

  // ---- Panels ----
  let left: ReactNode
  if (mode === 'new') {
    left = (
      <>
        {tripId !== null && (
          <button type="button" className="ai-btn ai-btn-ghost ai-btn-block" onClick={backToTrip}>
            ← Back to the saved trip
          </button>
        )}
        <PlanSetup
          key={setupKey}
          initial={seed}
          busy={generating || saving}
          onGenerate={(request) => void generate(request)}
        />
      </>
    )
  } else if (plan === null) {
    left = <p className="ai-hint">{loadError === null ? 'Loading the trip…' : ''}</p>
  } else {
    left = (
      <>
        <section className="ai-card ai-trip-card">
          <p className="ai-eyebrow">Your trip</p>
          <h3 className="ai-trip-name">{plan.name}</h3>
          <p className="ai-trip-meta">
            <CalendarIcon className="size-4" aria-hidden="true" />
            {formatRange(plan.startDate, plan.endDate)} · {plan.days.length}{' '}
            {plan.days.length === 1 ? 'day' : 'days'}
          </p>
          {plan.destinations.length > 0 && (
            <ol className="ai-trip-cities">
              {plan.destinations.map((city) => (
                <li key={city.id}>{city.name}</li>
              ))}
            </ol>
          )}
          {!canEdit && (
            <p className="ai-hint">
              You are a viewer: you can ask Triply AI about this trip, but not change it.
            </p>
          )}
        </section>

        <section className="ai-card">
          <h3 className="ai-card-title">How Triply AI should plan</h3>
          <PreferencesFields value={preferences} onChange={setPreferences} disabled={asking} />
        </section>

        <section className="ai-card">
          <h3 className="ai-card-title">Share &amp; PDF</h3>
          <button
            type="button"
            className="ai-btn ai-btn-outline ai-btn-block"
            disabled={busy}
            aria-busy={pdfLoading}
            onClick={() => void downloadPdf()}
          >
            {pdfLoading ? 'Preparing PDF…' : 'Download PDF'}
          </button>
          <details className="ai-share">
            <summary>{isOwner ? 'Share link and people' : 'Sharing'}</summary>
            <SharePanel
              tripId={plan.id}
              isOwner={isOwner}
              busy={busy}
              onDownloadPdf={() => void downloadPdf()}
            />
          </details>
        </section>

        {isOwner && (
          <button
            type="button"
            className="ai-btn ai-btn-ghost ai-btn-block"
            onClick={planFreshVersion}
          >
            <SparklesIcon className="size-4" />
            Plan a fresh version as a new trip
          </button>
        )}
      </>
    )
  }

  let center: ReactNode
  if (mode === 'new') {
    center =
      preview === null ? (
        <div className="ai-empty">
          <span className="ai-empty-mark" aria-hidden="true">
            <TriplyAiMark thinking={generating} />
          </span>
          <p className="ai-empty-title">
            {generating ? 'Triply AI is planning your days…' : 'Your itinerary appears here'}
          </p>
          <p className="ai-hint">
            {generating
              ? 'Finding real places nearby and arranging them day by day. This can take up to a minute.'
              : 'Choose cities or a country, dates and a travel style, then generate a draft.'}
          </p>
          {generating && <div className="ai-shimmer" aria-hidden="true" />}
        </div>
      ) : (
        <DraftItinerary
          key={preview.proposalId}
          preview={preview}
          omitted={omitted}
          onToggle={(ref) =>
            setOmitted((current) => {
              const next = new Set(current)
              if (next.has(ref)) next.delete(ref)
              else next.add(ref)
              return next
            })
          }
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          saving={saving}
          onSave={(name) => void saveDraft(name)}
        />
      )
  } else if (plan === null) {
    center =
      loadError === null ? (
        <p className="ai-hint ai-loading">Loading the trip…</p>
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
  } else if (proposal !== null) {
    center = (
      <ProposalPreview
        plan={plan}
        proposal={proposal}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
      />
    )
  } else {
    center = (
      <div className="ai-saved">
        {message !== null && (
          <p
            role={message.tone === 'error' ? 'alert' : 'status'}
            data-tone={message.tone}
            className="tp-msg rounded-xl px-3 py-2 text-sm font-semibold"
          >
            {message.text}
          </p>
        )}
        <ItineraryView
          days={plan.days}
          destinations={plan.destinations}
          source={{ kind: 'member', tripId: plan.id }}
          actions={canEdit ? actions : null}
          busy={busy || applying}
        />
      </div>
    )
  }

  const chat =
    mode === 'new' ? (
      <AssistantChat
        entries={entries}
        pending={generating}
        pendingLabel="Planning your days…"
        placeholder="Ask for changes to this draft, e.g. “slower mornings, more seafood”"
        disabledReason={preview === null ? 'Generate a draft first' : null}
        emptyText="Generate a draft first. Then tell Triply AI what to change here, and once the plan is saved, ask it anything about the trip."
        quickPrompts={preview === null ? [] : DRAFT_PROMPTS}
        proposal={null}
        readOnly={false}
        applying={saving}
        onSend={refineDraft}
        onApply={() => undefined}
        onDiscard={() => undefined}
      />
    ) : (
      <AssistantChat
        entries={entries}
        pending={asking}
        pendingLabel="Triply AI is thinking…"
        placeholder="Ask about the trip, or for a change…"
        disabledReason={plan === null ? 'Loading the trip…' : null}
        quickPrompts={tripPrompts}
        proposal={proposal}
        readOnly={readOnly || !canEdit}
        applying={applying}
        onSend={(text) => void ask(text)}
        onApply={(confirm) => void applyProposal(confirm)}
        onDiscard={discardProposal}
      />
    )

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        requestClose()
      }}
      className="ai-ws tp-scope"
    >
      <div className="ai-shell">
        <header className="ai-header">
          <span className="ai-header-mark" aria-hidden="true">
            <TriplyAiMark thinking={generating || asking} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="ai-eyebrow">Triply AI</p>
            <h2 id={`${id}-title`} className="ai-title">
              {title}
            </h2>
          </div>
          <span className="ai-status" data-state={mapKind}>
            {status}
          </span>
          {mode === 'trip' && plan !== null && (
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
            <span className="sr-only">Close Triply AI</span>
          </button>
        </header>

        <nav className="ai-panes" aria-label="Workspace sections">
          {panes.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={pane === item.id}
              onClick={() => setPane(item.id)}
            >
              {item.id === 'setup' ? (
                <SuitcaseIcon className="size-4" aria-hidden="true" />
              ) : item.id === 'plan' ? (
                <RouteIcon className="size-4" aria-hidden="true" />
              ) : item.id === 'map' ? (
                <MapIcon className="size-4" aria-hidden="true" />
              ) : (
                <SparklesIcon className="size-4" aria-hidden="true" />
              )}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="ai-grid">
          <aside className="ai-left" data-active={pane === 'setup'} aria-label="Trip settings">
            {left}
          </aside>
          <div className="ai-map-pane" data-active={pane === 'map'}>
            <ItineraryMap
              days={model.days}
              stops={model.stops}
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
              fallback={model.fallback}
              kind={mapKind}
            />
          </div>
          <main className="ai-center" data-active={pane === 'plan'} aria-label="Itinerary">
            {center}
          </main>
          <div className="ai-right" data-active={pane === 'chat'}>
            {chat}
          </div>
        </div>
      </div>
    </dialog>
  )
}

export default TriplyAiWorkspace

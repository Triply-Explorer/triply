import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react'
import { AirplaneMark } from '../../components/brand/Logo.tsx'
import {
  CalendarIcon,
  CloseIcon,
  PinSolidIcon,
  PlusIcon,
  SearchIcon,
} from '../../components/icons.tsx'
import { useDebouncedValue } from '../../hooks/useDebouncedValue.ts'
import { toApiError } from '../../lib/api/client.ts'
import { ALL_COUNTRIES } from '../destinations/filtering.ts'
import { useCountryCities } from '../countries/api.ts'
import { useDestinations } from '../destinations/hooks/useDestinations.ts'
import { describeTripError } from './api.ts'
import { initialDraftCities } from './plannerDraft.ts'
import { type PlannerRequest, useTrips } from './tripsContext.ts'
import {
  formatTripDates,
  MAX_TRIP_CITIES,
  MAX_TRIP_NAME_LENGTH,
  type Trip,
  type TripDraft,
  ROLE_LABEL,
  canEditTrip,
  isTripOwner,
  tripStatus,
  validateDraft,
} from './types.ts'
import './TripDialog.css'

interface TripDialogProps {
  request: PlannerRequest
  onClose: () => void
}

interface PickedCity {
  id: string
  name: string
}

const inputClass =
  'h-12 w-full rounded-xl border border-ink/15 bg-surface px-4 text-base text-navy placeholder:text-slate focus:border-navy focus:outline-none aria-[invalid=true]:border-rose-500'
const primaryButton =
  'h-12 rounded-full bg-accent px-6 text-base font-bold text-white shadow-cta transition-colors hover:bg-accent-strong disabled:opacity-70'
const secondaryButton =
  'h-11 rounded-full bg-surface px-5 text-sm font-bold text-navy ring-1 ring-ink/10 hover:bg-sky-light disabled:opacity-60'
const detailsPrimaryButton =
  'trip-details-primary h-11 rounded-full px-5 text-sm font-bold transition disabled:opacity-60'
const detailsSecondaryButton =
  'trip-details-secondary h-11 rounded-full px-5 text-sm font-bold transition disabled:opacity-60'

const STATUS_LABEL = { upcoming: 'Upcoming', ongoing: 'On the road', completed: 'Completed' }

export function StatusBadge({ trip }: { trip: Pick<Trip, 'startDate' | 'endDate'> }) {
  const status = tripStatus(trip)
  const tone =
    status === 'ongoing'
      ? 'bg-brand-soft text-brand-text'
      : status === 'upcoming'
        ? 'bg-sky-light text-navy'
        : 'bg-ink/5 text-ink-muted'
  return (
    <span
      data-status={status}
      className={`trip-details-status rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}
    >
      {STATUS_LABEL[status]}
    </span>
  )
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900">
      {children}
    </p>
  )
}

/** Name and date fields, shared by "new trip" and "edit trip". */
function TripFields({
  draft,
  errors,
  onChange,
}: {
  draft: TripDraft
  errors: Partial<Record<keyof TripDraft, string>>
  onChange: (draft: TripDraft) => void
}) {
  const id = useId()
  const field = (name: keyof TripDraft) => ({
    id: `${id}-${name}`,
    value: draft[name],
    'aria-invalid': errors[name] !== undefined,
    'aria-describedby': errors[name] !== undefined ? `${id}-${name}-error` : undefined,
    onChange: (event: { target: { value: string } }) =>
      onChange({ ...draft, [name]: event.target.value }),
    className: inputClass,
  })
  const message = (name: keyof TripDraft) =>
    errors[name] !== undefined && (
      <p id={`${id}-${name}-error`} className="text-xs font-semibold text-rose-700">
        {errors[name]}
      </p>
    )
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-name`} className="text-sm font-semibold">
          Trip name
        </label>
        <input
          {...field('name')}
          maxLength={MAX_TRIP_NAME_LENGTH}
          placeholder="Summer in the Balkans"
          autoComplete="off"
        />
        {message('name')}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-startDate`} className="text-sm font-semibold">
            Start date
          </label>
          <input {...field('startDate')} type="date" min="1900-01-01" max="2999-12-31" />
          {message('startDate')}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-endDate`} className="text-sm font-semibold">
            End date
          </label>
          <input
            {...field('endDate')}
            type="date"
            min={draft.startDate || '1900-01-01'}
            max="2999-12-31"
          />
          {message('endDate')}
        </div>
      </div>
    </>
  )
}

function CityResults({
  query,
  exclude,
  onPick,
}: {
  query: string
  exclude: ReadonlySet<string>
  onPick: (city: PickedCity) => void
}) {
  const result = useDestinations({ query, countryCode: ALL_COUNTRIES, page: 1 })
  const list = (result.data?.items ?? []).filter((item) => !exclude.has(item.id)).slice(0, 6)
  if (result.error !== null) {
    return <p className="px-2 py-2 text-sm text-rose-900">Cities could not be searched.</p>
  }
  if (result.data === null) {
    return <p className="px-2 py-2 text-sm text-ink-muted">Searching…</p>
  }
  if (list.length === 0) {
    return <p className="px-2 py-2 text-sm text-ink-muted">No matching cities.</p>
  }
  return (
    <ul className="flex flex-col">
      {list.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onPick({ id: item.id, name: item.name })}
            className="flex h-10 w-full items-center gap-2 rounded-xl px-2 text-left text-sm font-semibold text-navy hover:bg-sky-light"
          >
            <PlusIcon className="size-4 text-brand" strokeWidth="2.6" />
            {item.name}
            <span className="truncate font-normal text-ink-muted">{item.country}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Search the catalog and pick a city. */
export function CitySearch({
  exclude,
  onPick,
  disabled,
}: {
  exclude: ReadonlySet<string>
  onPick: (city: PickedCity) => void
  disabled?: boolean
}) {
  const id = useId()
  const [text, setText] = useState('')
  const query = useDebouncedValue(text.trim(), 300)
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        Add a city
      </label>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-slate" />
        <input
          id={id}
          type="search"
          value={text}
          disabled={disabled}
          onChange={(event) => setText(event.target.value)}
          placeholder="Search a city"
          autoComplete="off"
          maxLength={100}
          className={`${inputClass} pl-10`}
        />
      </div>
      {query.length >= 2 && text.trim().length >= 2 && (
        <div
          aria-live="polite"
          className="trip-details-city-results rounded-xl bg-sky-light/50 p-1"
        >
          <CityResults
            query={query}
            exclude={exclude}
            onPick={(city) => {
              setText('')
              onPick(city)
            }}
          />
        </div>
      )}
    </div>
  )
}

const SUGGESTION_COUNT = 8

/** The largest cities of the chosen country (from the catalog), one tap to add. */
function CountrySuggestions({
  country,
  exclude,
  onPick,
}: {
  country: { code: string; name: string }
  exclude: ReadonlySet<string>
  onPick: (city: PickedCity) => void
}) {
  const result = useCountryCities(country.code)
  if (result.error !== null || (result.data !== null && result.data.items.length === 0)) return null
  const list = (result.data?.items ?? [])
    .filter((item) => !exclude.has(item.id))
    .slice(0, SUGGESTION_COUNT)
  // Every suggestion is already in the trip (e.g. a prefilled draft): nothing left to offer.
  if (result.data !== null && list.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-semibold text-ink-muted">Suggested in {country.name}</p>
      {result.data === null ? (
        <div
          aria-hidden="true"
          className="h-8 w-2/3 rounded-full bg-sky-light motion-safe:animate-pulse"
        />
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {list.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onPick({ id: item.id, name: item.name })}
                className="flex h-9 items-center gap-1 rounded-full bg-surface px-3 text-sm font-semibold text-navy ring-1 ring-ink/10 hover:bg-sky-light"
              >
                <PlusIcon className="size-3.5 text-brand" strokeWidth="2.6" />
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CreateTrip({
  initial,
  country,
  prefilled,
  onCreated,
  onCancel,
}: {
  initial?: PickedCity
  country?: { code: string; name: string }
  /** Cities the draft starts with (still editable); nothing is saved before "Create trip". */
  prefilled?: PickedCity[]
  onCreated: (trip: Trip) => void
  onCancel: () => void
}) {
  const trips = useTrips()
  const [draft, setDraft] = useState<TripDraft>({
    name: initial ? `Trip to ${initial.name}` : country ? `Trip to ${country.name}` : '',
    startDate: '',
    endDate: '',
  })
  const [cities, setCities] = useState<PickedCity[]>(() => initialDraftCities(initial, prefilled))
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errors = submitted ? validateDraft(draft) : {}

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    if (busy || Object.keys(validateDraft(draft)).length > 0) return
    setBusy(true)
    setError(null)
    try {
      onCreated(
        await trips.create(
          draft,
          cities.map((city) => city.id),
        ),
      )
    } catch (caught) {
      setError(describeTripError(toApiError(caught)))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="flex flex-col gap-4">
      <TripFields draft={draft} errors={errors} onChange={setDraft} />
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Destinations</p>
        {cities.length === 0 ? (
          <p className="text-sm text-ink-muted">Optional. You can add cities now or later.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {cities.map((city) => (
              <li
                key={city.id}
                className="flex items-center gap-1.5 rounded-full bg-brand-soft py-1 pr-1 pl-3 text-sm font-semibold text-navy"
              >
                <PinSolidIcon className="size-3.5 text-brand" />
                {city.name}
                <button
                  type="button"
                  onClick={() => setCities((list) => list.filter((item) => item.id !== city.id))}
                  className="flex size-7 items-center justify-center rounded-full hover:bg-surface"
                >
                  <CloseIcon className="size-3.5" />
                  <span className="sr-only">Remove {city.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {country !== undefined && cities.length < MAX_TRIP_CITIES && (
          <CountrySuggestions
            country={country}
            exclude={new Set(cities.map((city) => city.id))}
            onPick={(city) => setCities((list) => [...list, city])}
          />
        )}
        {cities.length < MAX_TRIP_CITIES && (
          <CitySearch
            exclude={new Set(cities.map((city) => city.id))}
            onPick={(city) => setCities((list) => [...list, city])}
          />
        )}
      </div>
      {error !== null && <ErrorNote>{error}</ErrorNote>}
      <div className="mt-1 flex flex-col-reverse gap-2 min-[420px]:flex-row min-[420px]:justify-end">
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? 'Creating…' : 'Create trip'}
        </button>
      </div>
    </form>
  )
}

function EditTrip({ trip, onDone }: { trip: Trip; onDone: () => void }) {
  const trips = useTrips()
  const [draft, setDraft] = useState<TripDraft>({
    name: trip.name,
    startDate: trip.startDate,
    endDate: trip.endDate,
  })
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errors = submitted ? validateDraft(draft) : {}

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    if (busy || Object.keys(validateDraft(draft)).length > 0) return
    setBusy(true)
    setError(null)
    try {
      trips.completeSave(await trips.update(trip.id, draft), 'saved')
    } catch (caught) {
      setError(describeTripError(toApiError(caught)))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="flex flex-col gap-4">
      <TripFields draft={draft} errors={errors} onChange={setDraft} />
      {error !== null && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-col-reverse gap-2 min-[420px]:flex-row min-[420px]:justify-end">
        <button type="button" onClick={onDone} disabled={busy} className={detailsSecondaryButton}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className={detailsPrimaryButton}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}

function ViewTrip({ tripId, onClose }: { tripId: string; onClose: () => void }) {
  const trips = useTrips()
  const trip = trips.items?.find((item) => item.id === tripId) ?? null
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState<{ attempt: number; message: string } | null>(null)
  const loadError = failure?.attempt === attempt ? failure.message : null
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Always read the trip from the server: it checks it still exists and belongs to the user.
  const refresh = useEffectEvent((signal: AbortSignal) => trips.refresh(tripId, signal))
  useEffect(() => {
    const controller = new AbortController()
    refresh(controller.signal).catch((caught: unknown) => {
      if (!controller.signal.aborted)
        setFailure({ attempt, message: describeTripError(toApiError(caught)) })
    })
    return () => controller.abort()
  }, [tripId, attempt])

  async function run(key: string, action: () => Promise<unknown>) {
    if (busy !== null) return
    setBusy(key)
    setError(null)
    try {
      await action()
    } catch (caught) {
      setError(describeTripError(toApiError(caught)))
    } finally {
      setBusy(null)
    }
  }

  if (trip === null) {
    return loadError !== null ? (
      <div className="flex flex-col items-start gap-3">
        <ErrorNote>{loadError}</ErrorNote>
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className={detailsSecondaryButton}
        >
          Try again
        </button>
      </div>
    ) : (
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="h-7 w-2/3 rounded-lg bg-sky-light motion-safe:animate-pulse" />
        <div className="h-24 rounded-2xl bg-sky-light motion-safe:animate-pulse" />
      </div>
    )
  }

  if (editing && canEditTrip(trip)) return <EditTrip trip={trip} onDone={() => setEditing(false)} />

  const editable = canEditTrip(trip)
  const owner = isTripOwner(trip)
  const existing = new Set(trip.destinations.map((item) => item.cityId))
  return (
    <div className="trip-details-body flex flex-col gap-4">
      <div className="trip-details-meta flex flex-wrap items-center gap-2 text-sm text-ink-muted">
        <CalendarIcon className="size-4 text-brand" strokeWidth="2.2" />
        <span className="trip-details-date font-semibold text-navy">{formatTripDates(trip)}</span>
        <StatusBadge trip={trip} />
        {!owner && (
          <span className="trip-details-shared rounded-full bg-navy/8 px-2.5 py-0.5 text-xs font-bold text-navy">
            Shared · {ROLE_LABEL[trip.role]}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p className="trip-details-route-heading text-sm font-semibold">
          Route{' '}
          <span className="font-normal text-ink-muted">
            · {trip.destinations.length} {trip.destinations.length === 1 ? 'city' : 'cities'}
          </span>
        </p>
        {trip.destinations.length === 0 ? (
          <p className="trip-details-empty rounded-2xl p-4 text-sm text-ink-muted">
            {editable ? 'No cities yet. Search below to add your first stop.' : 'No cities yet.'}
          </p>
        ) : (
          <ol className="trip-details-route flex max-h-[30vh] flex-col gap-1.5 overflow-y-auto overscroll-contain">
            {trip.destinations.map((city, index) => (
              <li
                key={city.id}
                className="trip-details-city flex items-center gap-3 rounded-xl border px-3 py-2"
              >
                <span className="trip-details-stop-number flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-navy">{city.name}</span>
                  <span className="block truncate text-xs text-ink-muted">{city.country}</span>
                </span>
                {editable && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run(city.id, () => trips.removeCity(trip.id, city.id))}
                    className="trip-details-remove-city flex size-9 shrink-0 items-center justify-center rounded-full text-slate disabled:opacity-50"
                  >
                    <CloseIcon className="size-4" />
                    <span className="sr-only">Remove {city.name}</span>
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
        {editable && trip.destinations.length < MAX_TRIP_CITIES && (
          <CitySearch
            exclude={existing}
            disabled={busy !== null}
            onPick={(city) => void run(`add-${city.id}`, () => trips.addCity(trip.id, city.id))}
          />
        )}
      </div>

      {error !== null && <ErrorNote>{error}</ErrorNote>}

      {!editable ? (
        <p className="trip-details-empty rounded-2xl p-4 text-sm leading-6 text-ink-muted">
          You can view this trip. Only its owner and editors can change it.
        </p>
      ) : !owner ? (
        <div className="flex justify-end">
          <button type="button" onClick={() => setEditing(true)} className={detailsSecondaryButton}>
            Edit name &amp; dates
          </button>
        </div>
      ) : confirmDelete ? (
        <div
          role="group"
          aria-label="Confirm delete"
          className="trip-details-delete-confirm flex flex-col gap-3 rounded-2xl p-4"
        >
          <p className="text-sm text-rose-900">
            Delete <strong>{trip.name}</strong>? This cannot be undone.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run('delete', async () => {
                  await trips.remove(trip.id)
                  onClose()
                })
              }
              className="trip-details-delete-button h-11 rounded-full px-5 text-sm font-bold disabled:opacity-60"
            >
              {busy === 'delete' ? 'Deleting…' : 'Delete trip'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className={detailsSecondaryButton}
            >
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <div className="trip-details-actions flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="trip-details-delete-link h-11 rounded-full px-4 text-sm font-bold"
          >
            Delete
          </button>
          <button type="button" onClick={() => setEditing(true)} className={detailsSecondaryButton}>
            Edit name &amp; dates
          </button>
        </div>
      )}
    </div>
  )
}

/** Create or open a trip, in a modal dialog styled like the sign-in dialog. */
function TripDialog({ request, onClose }: TripDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const trips = useTrips()
  const id = useId()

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

  const viewed =
    request.kind === 'view'
      ? (trips.items?.find((item) => item.id === request.tripId) ?? null)
      : null
  const title = request.kind === 'create' ? 'Plan a new trip' : (viewed?.name ?? 'Your trip')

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
      className={
        request.kind === 'view'
          ? 'trip-details-dialog m-auto max-h-[calc(100dvh-2rem)] w-[min(38rem,calc(100vw-2rem))] overflow-y-auto rounded-[1.5rem] p-0 text-[#f3f6fb] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.72)] backdrop:bg-midnight/55 backdrop:backdrop-blur-sm'
          : 'ui-dark ui-dark-glass m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl bg-surface p-0 text-navy shadow-[0_30px_80px_-20px_rgb(0_0_0/0.72)] backdrop:bg-midnight/45 backdrop:backdrop-blur-sm'
      }
    >
      <div
        className={
          request.kind === 'view'
            ? 'trip-details-shell relative flex flex-col'
            : 'relative flex flex-col gap-5 p-6 sm:p-8'
        }
      >
        <button
          type="button"
          onClick={onClose}
          className={
            request.kind === 'view'
              ? 'trip-details-close absolute top-3 right-3 z-10 flex size-10 items-center justify-center rounded-full'
              : 'absolute top-4 right-4 flex size-10 items-center justify-center rounded-full text-slate hover:bg-sky-light hover:text-navy'
          }
        >
          <CloseIcon className="size-5" />
          <span className="sr-only">Close</span>
        </button>

        <div
          className={
            request.kind === 'view'
              ? 'trip-details-header flex items-center gap-3 border-b px-4 py-3 pr-16 sm:px-5'
              : 'flex flex-col items-start gap-3 pr-10'
          }
        >
          {request.kind === 'view' ? (
            <span className="trip-details-icon flex size-10 shrink-0 items-center justify-center rounded-2xl">
              <PinSolidIcon className="size-5" />
            </span>
          ) : (
            <AirplaneMark className="size-10" />
          )}
          {request.kind === 'view' ? (
            <div className="min-w-0">
              <p className="trip-details-eyebrow mb-0.5 text-sm font-semibold">Trip details</p>
              <h2
                id={`${id}-title`}
                className="text-xl leading-tight font-black tracking-tight break-words sm:text-2xl"
              >
                {title}
              </h2>
            </div>
          ) : (
            <h2 id={`${id}-title`} className="text-2xl font-extrabold tracking-tight break-words">
              {title}
            </h2>
          )}
          {request.kind === 'create' && (
            <p className="text-sm leading-6 text-ink-muted">
              Name your trip, pick your dates and choose where you are going.
            </p>
          )}
        </div>

        {request.kind === 'create' ? (
          <CreateTrip
            initial={request.destination}
            country={request.country}
            prefilled={request.cities}
            onCancel={onClose}
            onCreated={(trip) => trips.completeSave(trip, 'created')}
          />
        ) : (
          <div className="trip-details-content px-4 py-4 sm:px-5">
            <ViewTrip key={request.tripId} tripId={request.tripId} onClose={onClose} />
          </div>
        )}
      </div>
    </dialog>
  )
}

export default TripDialog

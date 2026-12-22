import { type FormEvent, useId, useRef, useState } from 'react'
import { ArrowLeftIcon, CloseIcon, PinSolidIcon, PlusIcon } from '../../components/icons.tsx'
import type { StopInput, TripDay, TripPlanCity, TripStop } from './planApi.ts'
import { type PhotoSource, StopPhotoImage } from './photos.tsx'
import { PlaceSearchField } from './PlaceSearchField.tsx'

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const formatDay = (date: string) => DAY_FORMAT.format(new Date(`${date}T00:00:00Z`))

/** What an editor can do; every action resolves to true when it worked (the parent reloads). */
export interface ItineraryActions {
  addStop: (stop: StopInput) => Promise<boolean>
  updateStop: (stopId: string, changes: Partial<StopInput>) => Promise<boolean>
  deleteStop: (stopId: string) => Promise<boolean>
  moveStop: (day: TripDay, stopId: string, direction: -1 | 1) => Promise<boolean>
  uploadPhoto: (stopId: string, file: File) => Promise<boolean>
  deletePhoto: (stopId: string, photoId: string) => Promise<boolean>
}

interface ItineraryViewProps {
  days: TripDay[]
  destinations: TripPlanCity[]
  source: PhotoSource
  /** null: read-only (viewer or public link). */
  actions: ItineraryActions | null
  busy?: boolean
}

const fieldClass =
  'tp-field h-10 w-full rounded-xl border border-ink/15 bg-surface px-3 text-sm text-navy placeholder:text-slate focus:border-navy focus:outline-none'
const smallButton =
  'tp-mini flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-bold text-navy ring-1 ring-ink/10 hover:bg-sky-light disabled:opacity-40'

const MAX_PHOTOS = 6

function StopForm({
  initial,
  days,
  destinations,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: StopInput
  days: TripDay[]
  destinations: TripPlanCity[]
  submitLabel: string
  onSubmit: (stop: StopInput) => Promise<boolean>
  onCancel: () => void
}) {
  const id = useId()
  const [name, setName] = useState(initial.name)
  const [startTime, setStartTime] = useState(initial.startTime ?? '')
  const [note, setNote] = useState(initial.note ?? '')
  const [destinationId, setDestinationId] = useState(initial.destinationId ?? '')
  const [dayNumber, setDayNumber] = useState(initial.dayNumber)
  const [location, setLocation] = useState<{
    address: string | null
    latitude: number
    longitude: number
  } | null>(
    initial.latitude !== undefined &&
      initial.latitude !== null &&
      initial.longitude !== undefined &&
      initial.longitude !== null
      ? {
          address: initial.address ?? null,
          latitude: initial.latitude,
          longitude: initial.longitude,
        }
      : null,
  )
  const [saving, setSaving] = useState(false)
  const nearSlug =
    destinations.find((city) => city.id === destinationId)?.cityId ??
    destinations[0]?.cityId ??
    null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || name.trim() === '') return
    setSaving(true)
    const ok = await onSubmit({
      dayNumber,
      name: name.trim(),
      startTime: startTime === '' ? null : startTime,
      note: note.trim() === '' ? null : note.trim(),
      destinationId: destinationId === '' ? null : destinationId,
      ...(location === null && initial.latitude == null
        ? {}
        : { address: location?.address ?? null }),
      latitude: location?.latitude ?? null,
      longitude: location?.longitude ?? null,
    })
    setSaving(false)
    if (ok) onCancel()
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="tp-surface tp-form flex flex-col gap-2.5 rounded-2xl bg-sky-light/70 p-3 ring-1 ring-sky"
    >
      <PlaceSearchField
        key={nearSlug}
        near={nearSlug}
        onPick={(place) => {
          setName(place.name.slice(0, 120))
          setLocation({
            address: place.address?.slice(0, 300) ?? null,
            latitude: place.latitude,
            longitude: place.longitude,
          })
        }}
      />
      {location !== null && (
        <p className="tp-muted -mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
          <PinSolidIcon className="size-3.5 text-brand" />
          <span className="min-w-0 truncate">
            {location.address ??
              `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`}
          </span>
          <button
            type="button"
            onClick={() => setLocation(null)}
            className="tp-link ml-auto shrink-0 font-bold text-navy underline"
          >
            clear
          </button>
        </p>
      )}
      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <label className="flex flex-col gap-1">
          <span className="tp-label text-xs font-bold text-navy">Place or activity</span>
          <input
            id={`${id}-name`}
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Colosseum, dinner at Trastevere"
            className={fieldClass}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="tp-label text-xs font-bold text-navy">Time</span>
          <input
            type="time"
            value={startTime}
            onChange={(event) => setStartTime(event.target.value)}
            className={fieldClass}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="tp-label text-xs font-bold text-navy">City</span>
          <select
            value={destinationId}
            onChange={(event) => setDestinationId(event.target.value)}
            className={fieldClass}
          >
            <option value="">No city</option>
            {destinations.map((city) => (
              <option key={city.id} value={city.id}>
                {city.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="tp-label text-xs font-bold text-navy">Day</span>
          <select
            value={dayNumber}
            onChange={(event) => setDayNumber(Number(event.target.value))}
            className={fieldClass}
          >
            {days.map((day) => (
              <option key={day.dayNumber} value={day.dayNumber}>
                Day {day.dayNumber} · {formatDay(day.date)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="tp-label text-xs font-bold text-navy">Note</span>
        <textarea
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Tickets, opening hours, what to try…"
          className="tp-field w-full rounded-xl border border-ink/15 bg-surface px-3 py-2 text-sm text-navy placeholder:text-slate focus:border-navy focus:outline-none"
        />
      </label>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="tp-btn-ghost h-9 rounded-full px-4 text-sm font-bold text-navy hover:bg-surface"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving || name.trim() === ''}
          className="tp-btn-gold h-9 rounded-full bg-accent px-4 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
        >
          {saving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}

function StopCard({
  stop,
  day,
  index,
  count,
  days,
  destinations,
  source,
  actions,
  busy,
}: {
  stop: TripStop
  day: TripDay
  index: number
  count: number
  days: TripDay[]
  destinations: TripPlanCity[]
  source: PhotoSource
  actions: ItineraryActions | null
  busy: boolean
}) {
  const [editing, setEditing] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const city = destinations.find((item) => item.id === stop.destinationId)

  if (editing && actions !== null) {
    return (
      <StopForm
        initial={stop}
        days={days}
        destinations={destinations}
        submitLabel="Save stop"
        onSubmit={(changes) => actions.updateStop(stop.id, changes)}
        onCancel={() => setEditing(false)}
      />
    )
  }

  return (
    <article
      className="tp-stop relative flex flex-col gap-2 rounded-2xl bg-surface p-3.5 ring-1 ring-ink/10"
      aria-label={stop.name}
    >
      <div className="flex items-start gap-3">
        <span className="tp-time mt-0.5 flex h-6 min-w-12 items-center justify-center rounded-full bg-brand-soft px-2 text-xs font-extrabold text-brand-text">
          {stop.startTime ?? '—'}
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="tp-stop-name text-base leading-6 font-extrabold text-navy">{stop.name}</h4>
          {(city !== undefined || stop.address !== null) && (
            <p className="tp-muted flex items-center gap-1 text-xs text-ink-muted">
              <PinSolidIcon className="size-3.5 text-brand" />
              {[city?.name, stop.address].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>
      {stop.note !== null && (
        <p className="tp-stop-note text-sm leading-6 whitespace-pre-line text-navy/90">
          {stop.note}
        </p>
      )}
      {stop.photos.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Photos">
          {stop.photos.map((photo) => (
            <li key={photo.id} className="relative">
              <StopPhotoImage
                source={source}
                stopId={stop.id}
                photoId={photo.id}
                className="size-20 rounded-xl"
              />
              {actions !== null && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void actions.deletePhoto(stop.id, photo.id)}
                  className="tp-photo-del absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-midnight text-white shadow disabled:opacity-40"
                >
                  <CloseIcon className="size-3.5" strokeWidth="3" />
                  <span className="sr-only">Delete photo</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {actions !== null && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <button
            type="button"
            className={smallButton}
            disabled={busy || index === 0}
            onClick={() => void actions.moveStop(day, stop.id, -1)}
            aria-label={`Move ${stop.name} up`}
          >
            <ArrowLeftIcon className="size-3.5 rotate-90" strokeWidth="2.6" />
          </button>
          <button
            type="button"
            className={smallButton}
            disabled={busy || index === count - 1}
            onClick={() => void actions.moveStop(day, stop.id, 1)}
            aria-label={`Move ${stop.name} down`}
          >
            <ArrowLeftIcon className="size-3.5 -rotate-90" strokeWidth="2.6" />
          </button>
          <button
            type="button"
            className={smallButton}
            disabled={busy}
            onClick={() => setEditing(true)}
          >
            Edit
          </button>
          <button
            type="button"
            className={smallButton}
            disabled={busy || stop.photos.length >= MAX_PHOTOS}
            onClick={() => fileRef.current?.click()}
          >
            <PlusIcon className="size-3.5" strokeWidth="2.6" />
            Photo
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file !== undefined) void actions.uploadPhoto(stop.id, file)
            }}
          />
          <button
            type="button"
            className={`${smallButton} tp-mini-danger ml-auto text-rose-800`}
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Delete “${stop.name}”?`)) void actions.deleteStop(stop.id)
            }}
          >
            Delete
          </button>
        </div>
      )}
    </article>
  )
}

/** Every day of the trip with its stops: editable for owners and editors, read-only otherwise. */
export function ItineraryView({
  days,
  destinations,
  source,
  actions,
  busy = false,
}: ItineraryViewProps) {
  const [addingTo, setAddingTo] = useState<number | null>(null)

  if (days.length === 0) {
    return <p className="tp-muted text-sm text-ink-muted">This trip has no days to plan.</p>
  }

  return (
    <ol className="tp-days flex flex-col gap-4">
      {days.map((day) => (
        <li
          key={day.dayNumber}
          className="tp-day rounded-3xl bg-surface/70 p-3.5 ring-1 ring-ink/10 sm:p-4"
        >
          <div className="mb-3 flex items-baseline gap-3">
            <h3 className="tp-day-title text-lg font-black text-navy">Day {day.dayNumber}</h3>
            <span className="tp-day-date text-sm font-semibold text-ink-muted">
              {formatDay(day.date)}
            </span>
            <span
              className="tp-day-count ml-auto text-xs text-ink-muted"
              data-free={day.stops.length === 0 || undefined}
            >
              {day.stops.length === 0
                ? 'Free day'
                : `${day.stops.length} ${day.stops.length === 1 ? 'stop' : 'stops'}`}
            </span>
          </div>
          {day.stops.length > 0 && (
            <ol className="tp-stops relative flex flex-col gap-2.5 border-l-2 border-dashed border-brand/30 pl-4">
              {day.stops.map((stop, index) => (
                <li key={stop.id} className="relative">
                  <span
                    aria-hidden="true"
                    className="tp-dot absolute top-4 -left-[1.4rem] size-3 rounded-full bg-brand ring-4 ring-brand-soft"
                  />
                  <StopCard
                    stop={stop}
                    day={day}
                    index={index}
                    count={day.stops.length}
                    days={days}
                    destinations={destinations}
                    source={source}
                    actions={actions}
                    busy={busy}
                  />
                </li>
              ))}
            </ol>
          )}
          {actions !== null &&
            (addingTo === day.dayNumber ? (
              <div className="mt-3">
                <StopForm
                  initial={{
                    dayNumber: day.dayNumber,
                    name: '',
                    destinationId: destinations.length === 1 ? (destinations[0]?.id ?? null) : null,
                  }}
                  days={days}
                  destinations={destinations}
                  submitLabel="Add stop"
                  onSubmit={actions.addStop}
                  onCancel={() => setAddingTo(null)}
                />
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setAddingTo(day.dayNumber)}
                className="tp-add-stop mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-ink/15 text-sm font-bold text-brand-text hover:border-brand/50 hover:bg-brand-soft disabled:opacity-50"
              >
                <PlusIcon className="size-4" strokeWidth="2.6" />
                Add a stop to day {day.dayNumber}
              </button>
            ))}
        </li>
      ))}
    </ol>
  )
}

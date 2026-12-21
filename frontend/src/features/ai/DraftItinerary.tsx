import { type CSSProperties, type FormEvent, useState } from 'react'
import { CheckIcon, ForkKnifeIcon, PinSolidIcon } from '../../components/icons.tsx'
import type { ItineraryPreview } from './aiApi.ts'
import { dayColor } from './dayColors.ts'

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const formatDay = (date: string) => DAY_FORMAT.format(new Date(`${date}T00:00:00Z`))

const CATEGORY_LABEL: Record<string, string> = {
  attraction: 'Sight',
  museum: 'Museum',
  historic: 'Historic site',
  nature: 'Nature',
  restaurant: 'Restaurant',
  cafe: 'Café',
  'local-food': 'Local dish',
}

/**
 * A generated draft, day by day, before anything is saved. Each suggested stop can be left out;
 * "Save as a new trip" creates a trip from the rest (never changes an existing one).
 */
export function DraftItinerary({
  preview,
  omitted,
  onToggle,
  selectedDay,
  onSelectDay,
  saving,
  onSave,
}: {
  preview: ItineraryPreview
  omitted: ReadonlySet<string>
  onToggle: (ref: string) => void
  selectedDay: number | null
  onSelectDay: (dayNumber: number | null) => void
  saving: boolean
  onSave: (name: string) => void
}) {
  const { draft } = preview
  const [name, setName] = useState(draft.name)
  const cityName = new Map(draft.cities.map((city) => [city.slug, city.name]))
  const kept = draft.days.reduce(
    (sum, day) => sum + day.stops.filter((stop) => !omitted.has(stop.ref)).length,
    0,
  )

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (name.trim() !== '') onSave(name.trim())
  }

  return (
    <div className="ai-draft">
      <div className="ai-banner" role="status">
        <span className="ai-badge">Draft</span>
        <p>
          Not saved yet. Review the stops, leave out any you don’t want, then save the plan as a new
          trip.
        </p>
      </div>

      {(preview.placesUnavailable.length > 0 || preview.skipped.length > 0) && (
        <details className="ai-callout">
          <summary>
            {preview.placesUnavailable.length > 0
              ? `Place search was unavailable for ${preview.placesUnavailable.join(', ')}`
              : `${preview.skipped.length} suggestion${preview.skipped.length === 1 ? ' was' : 's were'} left out`}
          </summary>
          {preview.placesUnavailable.length > 0 && (
            <p>Only local dishes from the Triply catalog could be suggested there.</p>
          )}
          {preview.skipped.length > 0 && (
            <ul>
              {preview.skipped.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </details>
      )}

      <ol className="ai-days">
        {draft.days.map((day) => (
          <li
            key={day.dayNumber}
            className="ai-day"
            data-selected={selectedDay === day.dayNumber}
            style={{ '--im-day': dayColor(day.dayNumber) } as CSSProperties}
          >
            <button
              type="button"
              className="ai-day-head"
              aria-pressed={selectedDay === day.dayNumber}
              onClick={() => onSelectDay(selectedDay === day.dayNumber ? null : day.dayNumber)}
            >
              <span className="ai-day-number">Day {day.dayNumber}</span>
              <span className="ai-day-date">{formatDay(day.date)}</span>
              <span className="ai-day-city">{cityName.get(day.citySlug) ?? day.citySlug}</span>
            </button>
            {day.theme !== '' && <p className="ai-day-theme">{day.theme}</p>}
            {day.transfer !== null && (
              <p className="ai-transfer">
                {day.transfer.from} → {day.transfer.to} · about {day.transfer.straightLineKm} km in
                a straight line (check transport separately)
              </p>
            )}
            {day.stops.length === 0 ? (
              <p className="ai-hint">A free day: nothing suggested.</p>
            ) : (
              <ol className="ai-stops">
                {day.stops.map((stop) => {
                  const left = omitted.has(stop.ref)
                  return (
                    <li key={stop.ref} className="ai-stop" data-omitted={left}>
                      <label className="ai-stop-toggle">
                        <input
                          type="checkbox"
                          checked={!left}
                          onChange={() => onToggle(stop.ref)}
                        />
                        <span className="sr-only">Keep {stop.name}</span>
                        <CheckIcon className="size-3.5" strokeWidth="3" aria-hidden="true" />
                      </label>
                      <div className="ai-stop-body">
                        <p className="ai-stop-line">
                          {stop.startTime !== null && (
                            <span className="ai-stop-time">{stop.startTime}</span>
                          )}
                          <span className="ai-stop-name">{stop.name}</span>
                          <span className="ai-stop-cat">
                            {stop.category === 'local-food' ? (
                              <ForkKnifeIcon className="size-3" aria-hidden="true" />
                            ) : (
                              <PinSolidIcon className="size-3" aria-hidden="true" />
                            )}
                            {CATEGORY_LABEL[stop.category] ?? stop.category}
                          </span>
                        </p>
                        {stop.address !== null && <p className="ai-stop-address">{stop.address}</p>}
                        {stop.description !== null && (
                          <p className="ai-stop-desc">{stop.description}</p>
                        )}
                        {stop.aiNote !== '' && (
                          <p className="ai-stop-note">
                            <span>Triply AI</span> {stop.aiNote}
                          </p>
                        )}
                        <p className="ai-stop-source">{stop.attribution}</p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </li>
        ))}
      </ol>

      {draft.notes.length > 0 && (
        <section className="ai-callout" aria-label="Notes from Triply AI">
          <p className="ai-callout-title">Notes from Triply AI</p>
          <ul>
            {draft.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      )}

      <form className="ai-save" onSubmit={submit}>
        <label className="ai-field-row">
          <span className="ai-label">Trip name</span>
          <input
            className="ai-input"
            required
            maxLength={120}
            value={name}
            disabled={saving}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className="ai-btn ai-btn-gold"
          disabled={saving || name.trim() === '' || kept === 0}
        >
          {saving ? 'Saving…' : `Save as a new trip · ${kept} ${kept === 1 ? 'stop' : 'stops'}`}
        </button>
      </form>
    </div>
  )
}

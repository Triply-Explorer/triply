import type { CSSProperties } from 'react'
import type { TripPlan } from '../trips/planApi.ts'
import type { EditProposal } from './aiApi.ts'
import { dayColor } from './dayColors.ts'

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const formatDay = (date: string) => DAY_FORMAT.format(new Date(`${date}T00:00:00Z`))

/**
 * The itinerary as it would be after applying a Triply AI proposal: new stops, moved stops and
 * removals are marked; unchanged days are folded so the changes stand out. Read-only.
 */
export function ProposalPreview({
  plan,
  proposal,
  selectedDay,
  onSelectDay,
}: {
  plan: TripPlan
  proposal: EditProposal
  selectedDay: number | null
  onSelectDay: (dayNumber: number | null) => void
}) {
  const removedByDay = new Map<number, string[]>()
  for (const removal of proposal.removals) {
    removedByDay.set(removal.dayNumber, [
      ...(removedByDay.get(removal.dayNumber) ?? []),
      removal.name,
    ])
  }
  const savedDays = new Set(plan.days.map((day) => day.dayNumber))

  return (
    <div className="ai-draft">
      <div className="ai-banner" role="status">
        <span className="ai-badge ai-badge-proposal">Preview</span>
        <p>
          This is how the trip would look after applying the suggestion. Nothing has changed yet —
          use Apply or Discard in the chat.
        </p>
      </div>

      <ol className="ai-days">
        {proposal.days.map((day) => {
          const removed = removedByDay.get(day.dayNumber) ?? []
          const isNewDay = !savedDays.has(day.dayNumber)
          return (
            <li
              key={day.dayNumber}
              className="ai-day"
              data-changed={day.changed}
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
                {isNewDay ? (
                  <span className="ai-tag" data-kind="new">
                    New day
                  </span>
                ) : (
                  day.changed && (
                    <span className="ai-tag" data-kind="moved">
                      Changed
                    </span>
                  )
                )}
              </button>
              {day.changed || isNewDay ? (
                <ol className="ai-stops">
                  {day.stops.map((stop, index) => (
                    <li
                      key={stop.id ?? `new-${index}`}
                      className="ai-stop ai-stop-plain"
                      data-state={stop.isNew ? 'new' : stop.moved ? 'moved' : 'saved'}
                    >
                      <span className="ai-stop-order">{index + 1}</span>
                      <div className="ai-stop-body">
                        <p className="ai-stop-line">
                          {stop.startTime !== null && (
                            <span className="ai-stop-time">{stop.startTime}</span>
                          )}
                          <span className="ai-stop-name">{stop.name}</span>
                          {stop.isNew && (
                            <span className="ai-tag" data-kind="new">
                              New
                            </span>
                          )}
                          {!stop.isNew && stop.moved && (
                            <span className="ai-tag" data-kind="moved">
                              Moved
                            </span>
                          )}
                        </p>
                      </div>
                    </li>
                  ))}
                  {removed.map((name) => (
                    <li
                      key={`removed-${name}`}
                      className="ai-stop ai-stop-plain"
                      data-state="removed"
                    >
                      <span className="ai-stop-order">×</span>
                      <div className="ai-stop-body">
                        <p className="ai-stop-line">
                          <span className="ai-stop-name">{name}</span>
                          <span className="ai-tag" data-kind="removed">
                            Removed
                          </span>
                        </p>
                      </div>
                    </li>
                  ))}
                  {day.stops.length === 0 && removed.length === 0 && (
                    <li className="ai-hint">A free day.</li>
                  )}
                </ol>
              ) : (
                <p className="ai-hint">
                  Unchanged · {day.stops.length} {day.stops.length === 1 ? 'stop' : 'stops'}
                </p>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

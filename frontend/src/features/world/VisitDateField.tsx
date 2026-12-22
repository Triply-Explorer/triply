import { useId } from 'react'
import { todayLocal } from './format.ts'
import { DAYS, type DateParts, FIRST_YEAR, MONTHS } from './visitDate.ts'

/**
 * "First visit (optional)": day, month and year in the app's own language and order (English,
 * day month year, as every date in TRIPLY is written), instead of the browser's date picker,
 * whose language and format follow the browser rather than the app.
 */
export function VisitDateField({
  value,
  onChange,
  tone,
  error,
}: {
  value: DateParts
  onChange: (next: DateParts) => void
  /** paper: on the passport's page; glass: on the dark country panel. */
  tone: 'paper' | 'glass'
  error: string | null
}) {
  const id = useId()
  const currentYear = Number(todayLocal().slice(0, 4))
  const years = Array.from({ length: currentYear - FIRST_YEAR + 1 }, (_, index) =>
    String(currentYear - index),
  )
  const field = `${tone === 'paper' ? 'mw-field-paper' : 'mw-field'} mw-date-select h-11 min-w-0 rounded-full pl-3 text-sm`
  const muted = tone === 'paper' ? 'mw-paper-ink' : 'text-[#9AAAC0]'
  const set = (key: keyof DateParts) => (event: { target: { value: string } }) =>
    onChange({ ...value, [key]: event.target.value })
  return (
    <fieldset
      aria-describedby={`${id}-hint${error === null ? '' : ` ${id}-error`}`}
      className="flex min-w-0 flex-col gap-1.5"
    >
      <legend className={`mb-1.5 text-xs font-bold ${muted}`}>
        First visit <span className="font-semibold opacity-75">(optional)</span>
      </legend>
      <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)_minmax(0,1fr)] gap-1.5">
        <label className="sr-only" htmlFor={`${id}-day`}>
          Day
        </label>
        <select id={`${id}-day`} value={value.day} onChange={set('day')} className={field}>
          <option value="">Day</option>
          {DAYS.map((day) => (
            <option key={day} value={day}>
              {day}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor={`${id}-month`}>
          Month
        </label>
        <select id={`${id}-month`} value={value.month} onChange={set('month')} className={field}>
          <option value="">Month</option>
          {MONTHS.map((month, index) => (
            <option key={month} value={String(index + 1)}>
              {month}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor={`${id}-year`}>
          Year
        </label>
        <select id={`${id}-year`} value={value.year} onChange={set('year')} className={field}>
          <option value="">Year</option>
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </div>
      <p id={`${id}-hint`} className={`text-[0.72rem] ${muted} opacity-80`}>
        Leave it empty if you do not remember.
      </p>
      {error !== null && (
        <p
          id={`${id}-error`}
          className={`text-[0.8rem] font-semibold ${tone === 'paper' ? 'text-[#9b2c12]' : 'text-rose-300'}`}
        >
          {error}
        </p>
      )}
    </fieldset>
  )
}

import { useState } from 'react'
import { StampIcon } from '../../components/icons.tsx'
import type { CountryOption } from '../destinations/types.ts'
import { usePassport } from '../passport/passportContext.ts'
import { mjPrimary } from '../trips/pages/midnightUi.tsx'
import { VisitDateField } from './VisitDateField.tsx'
import { type DateParts, EMPTY_DATE, readDateParts } from './visitDate.ts'

/**
 * Adding a stamp by hand, the same form wherever it opens: on the passport's page (any country
 * not stamped yet) and in a country's panel on the map (that country already chosen). The date
 * is optional; a visit without one is saved without a date (firstVisitedOn null), never with a
 * guessed one. A failed save keeps what was chosen, so trying again is one press.
 */
export function StampForm({
  countries,
  stamped,
  initialCode = '',
  fieldId,
  tone,
  onStamped,
}: {
  countries: CountryOption[]
  /** Country codes already in the passport (left out of the choices). */
  stamped: ReadonlySet<string>
  /** A country chosen beforehand (picked on the map or in the search). */
  initialCode?: string
  /** The id of the country picker, for whatever sends focus to it. */
  fieldId?: string
  tone: 'paper' | 'glass'
  onStamped?: (code: string, name: string) => void
}) {
  const passport = usePassport()
  const [code, setCode] = useState(initialCode)
  const [date, setDate] = useState<DateParts>(EMPTY_DATE)
  const [dateError, setDateError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const choices = countries.filter((option) => !stamped.has(option.code) || option.code === code)
  const busy = code !== '' && passport.pending.has(code)

  async function submit() {
    const option = countries.find((item) => item.code === code)
    if (option === undefined) return
    const visit = readDateParts(date)
    setDateError(visit.error)
    if (visit.error !== null) return
    setFailed(false)
    try {
      await passport.stamp(option.code, option.name, visit.value ?? undefined)
      setCode('')
      setDate(EMPTY_DATE)
      onStamped?.(option.code, option.name)
    } catch {
      setFailed(true)
    }
  }

  const paper = tone === 'paper'
  const label = `text-xs font-bold ${paper ? 'mw-paper-ink' : 'text-[#9AAAC0]'}`
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId ?? `${tone}-stamp-country`} className={label}>
          Country
        </label>
        <select
          id={fieldId ?? `${tone}-stamp-country`}
          value={code}
          onChange={(event) => {
            setCode(event.target.value)
            setFailed(false)
          }}
          className={`${paper ? 'mw-field-paper' : 'mw-field'} h-11 w-full min-w-0 rounded-full px-4 text-sm`}
        >
          <option value="">Choose a country…</option>
          {choices.map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}
            </option>
          ))}
        </select>
      </div>
      <VisitDateField
        value={date}
        onChange={(next) => {
          setDate(next)
          setDateError(null)
        }}
        tone={tone}
        error={dateError}
      />
      <button
        type="submit"
        disabled={code === '' || busy}
        className={
          paper
            ? 'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#1a2236] px-5 text-sm font-bold text-white disabled:opacity-50'
            : `${mjPrimary} h-11`
        }
      >
        <StampIcon className="size-4" strokeWidth="2.2" />
        {busy ? 'Stamping…' : failed ? 'Try again' : 'Stamp it'}
      </button>
      {failed && (
        <p role="alert" className={`text-sm ${paper ? 'text-[#9b2c12]' : 'text-rose-300'}`}>
          The stamp could not be saved. Check your connection and try again: your choices are kept.
        </p>
      )}
    </form>
  )
}

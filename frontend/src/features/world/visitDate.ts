import { isCalendarDate } from '../trips/types.ts'
import { todayLocal } from './format.ts'

/** A first-visit date as three choices; all three empty means "not noted". */
export interface DateParts {
  day: string
  month: string
  year: string
}

export const EMPTY_DATE: DateParts = { day: '', month: '', year: '' }

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
export const DAYS = Array.from({ length: 31 }, (_, index) => String(index + 1))
/** The backend accepts years from 1900 (isCalendarDate); none in the future. */
export const FIRST_YEAR = 1900

/**
 * The date a set of choices stands for: null when nothing was chosen (the visit stays undated,
 * no date is ever assumed), or a reason it cannot be saved.
 */
export function readDateParts(parts: DateParts): { value: string | null; error: string | null } {
  const { day, month, year } = parts
  if (day === '' && month === '' && year === '') return { value: null, error: null }
  if (day === '' || month === '' || year === '')
    return { value: null, error: 'Choose a day, a month and a year, or leave all three empty.' }
  const value = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  if (!isCalendarDate(value))
    return {
      value: null,
      error: `${day} ${MONTHS[Number(month) - 1] ?? ''} ${year} is not a date.`,
    }
  if (value > todayLocal())
    return { value: null, error: 'The first visit cannot be in the future.' }
  return { value, error: null }
}

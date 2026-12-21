import { useId } from 'react'
import {
  type AiPreferences,
  INTERESTS,
  type Interest,
  MAX_FOOD_LENGTH,
  MAX_NOTES_LENGTH,
} from './aiApi.ts'

const PACES = [
  { value: 'relaxed', label: 'Relaxed' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'packed', label: 'Packed' },
] as const
const BUDGETS = [
  { value: 'low', label: 'Thrifty' },
  { value: 'medium', label: 'Comfort' },
  { value: 'high', label: 'Lavish' },
] as const

const INTEREST_LABEL: Record<Interest, string> = {
  history: 'History',
  culture: 'Culture',
  museums: 'Museums',
  architecture: 'Architecture',
  art: 'Art',
  nature: 'Nature',
  food: 'Food',
  shopping: 'Shopping',
  nightlife: 'Nightlife',
  entertainment: 'Entertainment',
  relaxation: 'Relaxation',
}

/** Travel style for Triply AI: pace, budget, interests, food and free notes. */
export function PreferencesFields({
  value,
  onChange,
  disabled = false,
  showNotes = true,
}: {
  value: AiPreferences
  onChange: (next: AiPreferences) => void
  disabled?: boolean
  showNotes?: boolean
}) {
  const id = useId()
  const interests = value.interests ?? []
  const toggle = (interest: Interest) =>
    onChange({
      ...value,
      interests: interests.includes(interest)
        ? interests.filter((item) => item !== interest)
        : [...interests, interest],
    })

  return (
    <div className="ai-prefs">
      <fieldset className="ai-fieldset" disabled={disabled}>
        <legend className="ai-label">Pace</legend>
        <div className="ai-segment" role="radiogroup" aria-label="Pace">
          {PACES.map((pace) => (
            <button
              key={pace.value}
              type="button"
              role="radio"
              aria-checked={value.pace === pace.value}
              onClick={() =>
                onChange({ ...value, pace: value.pace === pace.value ? undefined : pace.value })
              }
            >
              {pace.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="ai-fieldset" disabled={disabled}>
        <legend className="ai-label">Budget</legend>
        <div className="ai-segment" role="radiogroup" aria-label="Budget">
          {BUDGETS.map((budget) => (
            <button
              key={budget.value}
              type="button"
              role="radio"
              aria-checked={value.budget === budget.value}
              onClick={() =>
                onChange({
                  ...value,
                  budget: value.budget === budget.value ? undefined : budget.value,
                })
              }
            >
              {budget.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="ai-fieldset" disabled={disabled}>
        <legend className="ai-label">Interests</legend>
        <div className="ai-chips">
          {INTERESTS.map((interest) => (
            <button
              key={interest}
              type="button"
              aria-pressed={interests.includes(interest)}
              onClick={() => toggle(interest)}
              className="ai-chip"
            >
              {INTEREST_LABEL[interest]}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="ai-field-row" htmlFor={`${id}-food`}>
        <span className="ai-label">Food wishes</span>
        <input
          id={`${id}-food`}
          className="ai-input"
          maxLength={MAX_FOOD_LENGTH}
          disabled={disabled}
          placeholder="e.g. vegetarian, street food, seafood"
          value={value.food ?? ''}
          onChange={(event) => onChange({ ...value, food: event.target.value })}
        />
      </label>

      {showNotes && (
        <label className="ai-field-row" htmlFor={`${id}-notes`}>
          <span className="ai-label">Anything else</span>
          <textarea
            id={`${id}-notes`}
            className="ai-input ai-textarea"
            rows={3}
            maxLength={MAX_NOTES_LENGTH}
            disabled={disabled}
            placeholder="e.g. travelling with kids, late starts, no long walks"
            value={value.notes ?? ''}
            onChange={(event) => onChange({ ...value, notes: event.target.value })}
          />
        </label>
      )}
    </div>
  )
}

import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { CloseIcon } from '../../components/icons.tsx'
import { ApiError } from '../../lib/api/client.ts'
import { useCountries } from '../destinations/hooks/useCountries.ts'
import { useAuth } from './authContext.ts'

type Tab = 'profile' | 'password' | 'sessions'

/** Currencies offered for "compare prices in"; the exchange-rate service knows all of them. */
const CURRENCIES = [
  'EUR',
  'USD',
  'GBP',
  'TRY',
  'CHF',
  'JPY',
  'CAD',
  'AUD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
]

const field =
  'h-11 w-full rounded-xl border border-ink/15 bg-surface px-3.5 text-base text-navy focus:border-navy focus:outline-none'
const labelText = 'text-sm font-bold'

function errorText(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  if (error.kind === 'network')
    return 'We could not reach Triply. Check your connection and try again.'
  if (error.status === 429) return 'Too many attempts. Please wait a few minutes.'
  return fallback
}

function ProfileForm() {
  const { user, updateProfile } = useAuth()
  const countries = useCountries()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [bio, setBio] = useState(user?.bio ?? '')
  const [home, setHome] = useState(user?.homeCountryCode ?? '')
  const [currency, setCurrency] = useState(user?.preferredCurrency ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      await updateProfile({
        displayName: displayName.trim(),
        bio: bio.trim() === '' ? null : bio.trim(),
        homeCountryCode: home === '' ? null : home,
        preferredCurrency: currency === '' ? null : currency,
      })
      setMessage({ ok: true, text: 'Saved.' })
    } catch (caught) {
      setMessage({
        ok: false,
        text: errorText(
          caught,
          'Please check the fields: a name of 1–50 characters and a bio of up to 500.',
        ),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5">
        <span className={labelText}>Name</span>
        <input
          required
          maxLength={50}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelText}>About you</span>
        <textarea
          rows={3}
          maxLength={500}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Where you love to travel, what you look for…"
          className="w-full rounded-xl border border-ink/15 bg-surface px-3.5 py-2.5 text-base text-navy focus:border-navy focus:outline-none"
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className={labelText}>Home country</span>
          <select value={home} onChange={(e) => setHome(e.target.value)} className={field}>
            <option value="">Not set</option>
            {home !== '' && !(countries.data ?? []).some((c) => c.code === home) && (
              <option value={home}>{home}</option>
            )}
            {(countries.data ?? []).map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={labelText}>Compare prices in</span>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={field}>
            <option value="">Euro (default)</option>
            {currency !== '' && !CURRENCIES.includes(currency) && (
              <option value={currency}>{currency}</option>
            )}
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
      </div>
      {message !== null && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={`text-sm font-semibold ${message.ok ? 'text-emerald-800' : 'text-rose-900'}`}
        >
          {message.text}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || displayName.trim() === ''}
        className="h-11 self-end rounded-full bg-accent px-6 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
      >
        {busy ? 'Saving…' : 'Save profile'}
      </button>
    </form>
  )
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const { changePassword, openDialog } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mismatch = repeat !== '' && next !== repeat

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mismatch) return
    setBusy(true)
    setError(null)
    try {
      await changePassword(current, next)
      onDone()
      openDialog('sign-in', 'Your password was changed. Sign in with the new one.')
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 400
          ? 'The current password is wrong, or the new one is not 8–128 characters or is the same as the old one.'
          : errorText(caught, 'The password could not be changed. Please try again.'),
      )
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5">
        <span className={labelText}>Current password</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelText}>New password</span>
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={labelText}>New password again</span>
        <input
          type="password"
          autoComplete="new-password"
          required
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          aria-invalid={mismatch}
          className={field}
        />
      </label>
      {mismatch && <p className="text-sm text-rose-900">The two new passwords are not the same.</p>}
      {error !== null && (
        <p role="alert" className="text-sm font-semibold text-rose-900">
          {error}
        </p>
      )}
      <p className="text-xs text-ink-muted">
        After the change you are signed out everywhere and sign in again with the new password.
      </p>
      <button
        type="submit"
        disabled={busy || mismatch || current === '' || next.length < 8}
        className="h-11 self-end rounded-full bg-accent px-6 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
      >
        {busy ? 'Changing…' : 'Change password'}
      </button>
    </form>
  )
}

function SessionsPanel({ onDone }: { onDone: () => void }) {
  const { signOutEverywhere } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run() {
    setBusy(true)
    setError(null)
    try {
      await signOutEverywhere()
      onDone()
    } catch (caught) {
      setError(errorText(caught, 'That did not work. Please try again.'))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-6 text-ink-muted">
        Signed in on a shared or lost device? This ends every session of your account on every phone
        and computer, this one included.
      </p>
      {error !== null && (
        <p role="alert" className="text-sm font-semibold text-rose-900">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        className="h-11 self-start rounded-full bg-midnight px-6 text-sm font-bold text-white hover:bg-midnight-soft disabled:opacity-50"
      >
        {busy ? 'Signing out…' : 'Sign out everywhere'}
      </button>
    </div>
  )
}

/** Profile, password and sessions of the signed-in account, from the account menu. */
export default function AccountSettingsDialog({ onClose }: { onClose: () => void }) {
  const { user } = useAuth()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [tab, setTab] = useState<Tab>('profile')

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  const tabs: { id: Tab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    { id: 'password', label: 'Password' },
    { id: 'sessions', label: 'Sessions' },
  ]

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="ui-dark ui-dark-glass pointer-events-auto m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-1.5rem))] overflow-y-auto rounded-3xl bg-surface p-0 text-navy shadow-[0_30px_80px_-20px_rgb(0_0_0/0.72)] backdrop:bg-midnight/45 backdrop:backdrop-blur-sm"
    >
      <div className="flex flex-col gap-5 p-6 sm:p-8">
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-title`} className="text-2xl font-black">
              Account settings
            </h2>
            <p className="truncate text-sm text-ink-muted">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-10 items-center justify-center rounded-full text-slate hover:bg-sky-light hover:text-navy"
          >
            <CloseIcon className="size-5" />
            <span className="sr-only">Close account settings</span>
          </button>
        </header>
        <div role="tablist" aria-label="Account settings sections" className="flex gap-1">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${id}-tab-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls={`${id}-panel`}
              onClick={() => setTab(item.id)}
              className={`h-9 rounded-full px-4 text-sm font-bold ${tab === item.id ? 'bg-midnight text-white' : 'text-navy hover:bg-sky-light'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${tab}`}>
          {tab === 'profile' && <ProfileForm />}
          {tab === 'password' && <PasswordForm onDone={onClose} />}
          {tab === 'sessions' && <SessionsPanel onDone={onClose} />}
        </div>
      </div>
    </dialog>
  )
}

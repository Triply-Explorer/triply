import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { AirplaneMark } from '../../components/brand/Logo.tsx'
import { CloseIcon } from '../../components/icons.tsx'
import { describeAuthError } from './api.ts'
import { type AuthDialogMode, useAuth } from './authContext.ts'

interface AuthDialogProps {
  initialMode: AuthDialogMode
  reason?: string
  onClose: () => void
}

const inputClass =
  'h-12 w-full rounded-xl border border-ink/15 bg-surface px-4 text-base text-navy placeholder:text-slate focus:border-navy focus:outline-none'

/**
 * Sign in or create an account, in a modal dialog (native <dialog>: focus stays inside,
 * Escape closes it, focus returns to the button that opened it).
 */
function AuthDialog({ initialMode, reason, onClose }: AuthDialogProps) {
  const { signIn, register } = useAuth()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState(initialMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (mode === 'sign-in') await signIn(email.trim(), password)
      else await register(email.trim(), password, name.trim())
      onClose()
    } catch (caught) {
      setError(describeAuthError(caught, mode))
      setBusy(false)
    }
  }

  const registering = mode === 'register'
  const title = registering ? 'Create your account' : 'Welcome back'

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        // A click on the backdrop (outside the card) closes the dialog.
        if (event.target === event.currentTarget) onClose()
      }}
      className="ui-dark ui-dark-glass m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl bg-surface p-0 text-navy shadow-[0_30px_80px_-20px_rgb(0_0_0/0.72)] backdrop:bg-midnight/45 backdrop:backdrop-blur-sm"
    >
      <div className="relative flex flex-col gap-5 p-6 sm:p-8">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full text-slate hover:bg-sky-light hover:text-navy"
        >
          <CloseIcon className="size-5" />
          <span className="sr-only">Close</span>
        </button>

        <div className="flex flex-col items-start gap-3">
          <AirplaneMark className="size-10" />
          <h2 id={`${id}-title`} className="text-2xl font-extrabold tracking-tight">
            {title}
          </h2>
          <p className="text-sm leading-6 text-ink-muted">
            {reason ??
              (registering
                ? 'Save destinations and keep your travel ideas in one place.'
                : 'Sign in to see your saved destinations and trips.')}
          </p>
        </div>

        <div
          role="group"
          aria-label="Account"
          className="grid grid-cols-2 rounded-full bg-sky-light p-1"
        >
          {(['sign-in', 'register'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              onClick={() => {
                setMode(option)
                setError(null)
              }}
              className={`h-10 rounded-full text-sm font-bold transition-colors ${
                mode === option
                  ? 'bg-surface text-navy shadow-sm'
                  : 'text-ink-muted hover:text-navy'
              }`}
            >
              {option === 'sign-in' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-4"
          noValidate={false}
        >
          {registering && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-name`} className="text-sm font-semibold">
                Your name
              </label>
              <input
                id={`${id}-name`}
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={50}
                autoComplete="name"
                className={inputClass}
              />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-email`} className="text-sm font-semibold">
              Email
            </label>
            <input
              id={`${id}-email`}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
              autoComplete="email"
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-password`} className="text-sm font-semibold">
              Password
            </label>
            <input
              id={`${id}-password`}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={8}
              maxLength={128}
              autoComplete={registering ? 'new-password' : 'current-password'}
              aria-describedby={registering ? `${id}-password-hint` : undefined}
              className={inputClass}
            />
            {registering && (
              <p id={`${id}-password-hint`} className="text-xs text-ink-muted">
                At least 8 characters.
              </p>
            )}
          </div>

          {error !== null && (
            <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-1 h-12 rounded-full bg-accent text-base font-bold text-white shadow-cta transition-colors hover:bg-accent-strong disabled:opacity-70"
          >
            {busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}
          </button>
        </form>
      </div>
    </dialog>
  )
}

export default AuthDialog

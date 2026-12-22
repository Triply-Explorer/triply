import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { CloseIcon } from '../../components/icons.tsx'
import { ApiError } from '../../lib/api/client.ts'
import { useAuth } from './authContext.ts'

/**
 * Deletes the signed-in account after the user types their password. Explains what goes with
 * it: own trips (also for the people they were shared with), favorites and passport.
 */
export default function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const { deleteAccount, user } = useAuth()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || password === '') return
    setBusy(true)
    setError(null)
    try {
      await deleteAccount(password)
      onClose()
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 400
          ? 'That password is not correct.'
          : caught instanceof ApiError && caught.status === 429
            ? 'Too many attempts. Please wait a few minutes.'
            : 'The account could not be deleted. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="ui-dark ui-dark-glass pointer-events-auto m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl bg-surface p-0 text-navy shadow-[0_30px_80px_-20px_rgb(0_0_0/0.72)] backdrop:bg-midnight/45 backdrop:backdrop-blur-sm"
    >
      <form
        onSubmit={(event) => void submit(event)}
        className="relative flex flex-col gap-4 p-6 sm:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full text-slate hover:bg-sky-light hover:text-navy"
        >
          <CloseIcon className="size-5" />
          <span className="sr-only">Cancel</span>
        </button>
        <h2 id={`${id}-title`} className="pr-10 text-2xl font-black">
          Delete your account?
        </h2>
        <p className="text-sm leading-6 text-ink-muted">
          This deletes <strong className="text-navy">{user?.email}</strong> for good: your trips
          (also for the people you shared them with), saved destinations and passport stamps. Trips
          others shared with you stay with them. This cannot be undone.
        </p>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-bold">Type your password to confirm</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-12 w-full rounded-xl border border-ink/15 bg-surface px-4 text-base focus:border-navy focus:outline-none"
          />
        </label>
        {error !== null && (
          <p role="alert" className="text-sm font-semibold text-rose-900">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full px-5 text-sm font-bold hover:bg-sky-light"
          >
            Keep my account
          </button>
          <button
            type="submit"
            disabled={busy || password === ''}
            className="h-11 rounded-full bg-rose-700 px-5 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50"
          >
            {busy ? 'Deleting…' : 'Delete account'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

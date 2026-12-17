import { useEffect, useEffectEvent, useState } from 'react'
import { toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import {
  type ShareStatus,
  createShareLink,
  fetchShareStatus,
  revokeShareLink,
  shareUrl,
} from './planApi.ts'
import { describePlanError } from './planErrors.ts'

const WHEN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * The public read-only link (owner only) and the PDF download (everyone on the trip). The
 * link's secret is shown once, right after it is created; a new link turns the old one off.
 */
export function SharePanel({
  tripId,
  isOwner,
  busy,
  onDownloadPdf,
}: {
  tripId: string
  isOwner: boolean
  busy: boolean
  onDownloadPdf: () => void
}) {
  const { withToken } = useAuth()
  const [status, setStatus] = useState<ShareStatus | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchShareStatus(token, tripId, signal)),
  )
  useEffect(() => {
    if (!isOwner) return
    const controller = new AbortController()
    load(controller.signal).then(setStatus, (caught: unknown) => {
      if (!controller.signal.aborted) setMessage(describePlanError(toApiError(caught)))
    })
    return () => controller.abort()
  }, [tripId, isOwner])

  async function create() {
    setWorking(true)
    setMessage(null)
    setCopied(false)
    try {
      const token = await withToken((access) => createShareLink(access, tripId))
      setLink(shareUrl(token))
      setStatus({ active: true, createdAt: new Date().toISOString() })
    } catch (caught) {
      setMessage(describePlanError(toApiError(caught)))
    } finally {
      setWorking(false)
    }
  }

  async function turnOff() {
    setWorking(true)
    setMessage(null)
    try {
      await withToken((access) => revokeShareLink(access, tripId))
      setLink(null)
      setStatus({ active: false, createdAt: null })
    } catch (caught) {
      setMessage(describePlanError(toApiError(caught)))
    } finally {
      setWorking(false)
    }
  }

  async function copy() {
    if (link === null) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-labelledby="share-pdf"
        className="flex flex-col gap-2 rounded-3xl bg-white/70 p-4 ring-1 ring-ink/10"
      >
        <h3 id="share-pdf" className="text-sm font-black tracking-wide uppercase">
          PDF itinerary
        </h3>
        <p className="text-sm text-ink-muted">
          A printable A4 plan: the route, every day with its stops, times, notes and photos.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={onDownloadPdf}
          className="self-start rounded-full bg-navy px-5 py-2.5 text-sm font-bold text-white hover:bg-navy-soft disabled:opacity-50"
        >
          Download PDF
        </button>
      </section>

      {isOwner && (
        <section
          aria-labelledby="share-link"
          className="flex flex-col gap-2 rounded-3xl bg-white/70 p-4 ring-1 ring-ink/10"
        >
          <h3 id="share-link" className="text-sm font-black tracking-wide uppercase">
            Public link
          </h3>
          <p className="text-sm text-ink-muted">
            Anyone with the link can see the plan and download the PDF, without an account. They
            cannot change anything and do not see e-mail addresses.
          </p>
          {message !== null && (
            <p
              role="alert"
              className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-900 ring-1 ring-rose-200"
            >
              {message}
            </p>
          )}
          {link !== null && (
            <div className="flex flex-col gap-2 rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-200">
              <label htmlFor="share-url" className="text-xs font-bold text-emerald-900">
                Your link (copy it now: for safety it is shown only once)
              </label>
              <div className="flex gap-2">
                <input
                  id="share-url"
                  readOnly
                  value={link}
                  onFocus={(event) => event.target.select()}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-emerald-200 bg-white px-3 text-sm"
                />
                <button
                  type="button"
                  onClick={() => void copy()}
                  className="h-10 rounded-full bg-emerald-700 px-4 text-sm font-bold text-white"
                >
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <a
                href={link}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-bold text-emerald-900 underline"
              >
                Open the shared page
              </a>
            </div>
          )}
          {status === null ? (
            <p className="animate-pulse text-sm text-ink-muted">Checking the link…</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${status.active ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700'}`}
              >
                {status.active
                  ? `Link is on${status.createdAt !== null ? ` · since ${WHEN.format(new Date(status.createdAt))}` : ''}`
                  : 'Link is off'}
              </span>
              <button
                type="button"
                disabled={working}
                onClick={() => void create()}
                className="h-10 rounded-full bg-accent px-4 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
              >
                {status.active ? 'Make a new link' : 'Create link'}
              </button>
              {status.active && (
                <button
                  type="button"
                  disabled={working}
                  onClick={() => void turnOff()}
                  className="h-10 rounded-full px-4 text-sm font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                >
                  Turn off
                </button>
              )}
            </div>
          )}
          {status?.active === true && link === null && (
            <p className="text-xs text-ink-muted">
              Lost the link? Make a new one: the old one stops working.
            </p>
          )}
        </section>
      )}
    </div>
  )
}

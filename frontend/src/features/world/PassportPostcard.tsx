import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { PassportStamp } from '../passport/types.ts'
import { mjSmallGlassButton } from '../trips/pages/midnightUi.tsx'
import { readableDate } from './format.ts'
import {
  MAX_POSTCARD_NOTE,
  MAX_POSTCARD_PHOTO_BYTES,
  POSTCARD_PHOTO_TYPES,
  type Postcard,
  noteLength,
  postcardTitle,
} from './postcardApi.ts'
import { type PhotoChange, PhotoNotSavedError, usePostcardPhoto } from './usePostcards.ts'
import { WorldStamp } from './WorldStamp.tsx'

export type PostcardFace = 'stamp' | 'postcard'

/** A small envelope (the postcard's sign, on the map and on the buttons). */
export function EnvelopeIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.5 7 8.5 6 8.5-6" />
    </svg>
  )
}

/** At most 280 characters as a person counts them (an emoji is one). */
const clampNote = (value: string) =>
  noteLength(value) <= MAX_POSTCARD_NOTE ? value : [...value].slice(0, MAX_POSTCARD_NOTE).join('')

/** The back of the card: the title, the note, the photo if there is one, the first visit if noted. */
function PostcardBack({
  stamp,
  card,
  headingRef,
}: {
  stamp: PassportStamp
  card: Postcard
  headingRef: Ref<HTMLHeadingElement>
}) {
  const photo = usePostcardPhoto(card)
  return (
    <div className="mw-paper mw-postcard flex h-full flex-col gap-3 rounded-[1.2rem] p-4">
      <div className="flex items-start justify-between gap-3">
        <h4
          ref={headingRef}
          tabIndex={-1}
          className="mt-display mw-focus-target mw-paper-ink min-w-0 pt-1 text-[1.2rem] leading-tight font-medium"
        >
          {postcardTitle(stamp.country)}
        </h4>
        <span aria-hidden="true" className="mw-postage shrink-0">
          <WorldStamp stamp={stamp} size="xs" />
        </span>
      </div>
      {card.hasPhoto &&
        (photo.src !== null ? (
          <img
            src={photo.src}
            alt={`Photo on the postcard from ${stamp.country}`}
            className="aspect-[4/3] w-full rounded-xl object-cover shadow-[0_10px_24px_-14px_rgb(0_0_0/0.6)]"
          />
        ) : (
          <span
            className={`flex aspect-[4/3] w-full items-center justify-center rounded-xl bg-[#e9dcc0] text-xs text-[#7a6646] ${
              photo.failed ? '' : 'motion-safe:animate-pulse'
            }`}
          >
            {photo.failed ? 'The photo could not be loaded.' : ''}
          </span>
        ))}
      <p className="mw-paper-ink mw-postcard-note text-[0.95rem] leading-7 break-words whitespace-pre-line">
        {card.note}
      </p>
      {stamp.firstVisitedOn !== null && (
        <p className="mw-paper-ink mt-auto text-[0.62rem] font-extrabold tracking-[0.2em] uppercase opacity-70">
          First visited {readableDate(stamp.firstVisitedOn)}
        </p>
      )}
    </div>
  )
}

/** The photo part of the form: the current photo, a new one, or none. */
function PhotoField({
  stamp,
  card,
  photo,
  onChange,
}: {
  stamp: PassportStamp
  card: Postcard | null
  photo: PhotoChange
  onChange: (next: PhotoChange) => void
}) {
  const id = useId()
  const [problem, setProblem] = useState<string | null>(null)
  const current = usePostcardPhoto(card)
  const file = photo.kind === 'replace' ? photo.file : null
  const preview = useMemo(() => (file === null ? null : URL.createObjectURL(file)), [file])
  useEffect(() => () => (preview === null ? undefined : URL.revokeObjectURL(preview)), [preview])
  const shown = preview ?? (photo.kind === 'keep' ? current.src : null)
  const hasPhoto = preview !== null || (photo.kind === 'keep' && card?.hasPhoto === true)

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (chosen === undefined) return
    if (!POSTCARD_PHOTO_TYPES.includes(chosen.type)) {
      setProblem('Choose a JPEG, PNG or WebP image.')
      return
    }
    if (chosen.size > MAX_POSTCARD_PHOTO_BYTES) {
      setProblem('The photo must be at most 3 MB.')
      return
    }
    setProblem(null)
    onChange({ kind: 'replace', file: chosen })
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[0.66rem] font-extrabold tracking-[0.24em] text-[#9AAAC0] uppercase">
        Photo (optional)
      </p>
      {shown !== null && (
        <img
          src={shown}
          alt={`Photo for the postcard from ${stamp.country}`}
          className="aspect-[4/3] w-full rounded-xl object-cover"
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor={`${id}-file`}
          className={`${mjSmallGlassButton} mw-file-button cursor-pointer`}
        >
          {hasPhoto ? 'Choose another photo' : 'Add a photo'}
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept={POSTCARD_PHOTO_TYPES.join(',')}
          onChange={choose}
          aria-describedby={`${id}-hint`}
          className="sr-only"
        />
        {hasPhoto && (
          <button
            type="button"
            onClick={() =>
              onChange(card?.hasPhoto === true ? { kind: 'remove' } : { kind: 'keep' })
            }
            className="h-10 rounded-full px-3 text-sm font-bold text-[#C9D3E1] hover:bg-white/10"
          >
            Remove photo
          </button>
        )}
        {photo.kind === 'remove' && (
          <button
            type="button"
            onClick={() => onChange({ kind: 'keep' })}
            className="h-10 rounded-full px-3 text-sm font-bold text-[#C9D3E1] hover:bg-white/10"
          >
            Keep the photo
          </button>
        )}
      </div>
      <p id={`${id}-hint`} className="text-xs text-[#9AAAC0]">
        {photo.kind === 'remove'
          ? 'The photo comes off when you save.'
          : 'JPEG, PNG or WebP, up to 3 MB. Without one, the card shows your stamp.'}
      </p>
      {problem !== null && (
        <p role="alert" className="text-sm text-rose-300">
          {problem}
        </p>
      )}
    </div>
  )
}

/**
 * "Postcard to Past Me" in a country's panel: the stamp card turns over to a postcard written
 * to the user before that trip. One postcard per country; it can be rewritten at any time.
 * The first-visit date on the card is the stamp's own date, never the day it was written.
 */
export function PassportPostcard({
  stamp,
  front,
  card,
  loading,
  loadFailed,
  onRetryLoad,
  initialFace,
  onSave,
}: {
  stamp: PassportStamp
  /** The front of the card: the stamp and its dates, as the panel shows them. */
  front: ReactNode
  card: Postcard | null
  /** The postcards are still being read. */
  loading: boolean
  loadFailed: boolean
  onRetryLoad: () => void
  /** Opened from a postcard on the map: the card starts turned over. */
  initialFace: PostcardFace
  onSave: (note: string, photo: PhotoChange) => Promise<Postcard>
}) {
  const id = useId()
  const [face, setFace] = useState<PostcardFace>(card !== null ? initialFace : 'stamp')
  const [editing, setEditing] = useState(false)
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' })
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** The last save failed: the button offers to try again. */
  const [failed, setFailed] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const savingRef = useRef(false)
  const turnRef = useRef<HTMLButtonElement>(null)
  const backHeadingRef = useRef<HTMLHeadingElement>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const shownFace: PostcardFace = card === null ? 'stamp' : face

  useEffect(() => {
    if (editing) noteRef.current?.focus()
  }, [editing])

  function openEditor() {
    setNote(card?.note ?? '')
    setPhoto({ kind: 'keep' })
    setProblem(null)
    setFailed(false)
    setEditing(true)
  }

  function closeEditor() {
    setEditing(false)
    setProblem(null)
    requestAnimationFrame(() => turnRef.current?.focus())
  }

  function turn() {
    const next = shownFace === 'stamp' ? 'postcard' : 'stamp'
    setFace(next)
    setAnnouncement(next === 'postcard' ? 'Showing the postcard.' : 'Showing the stamp.')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingRef.current) return
    if (note.trim().length === 0) {
      setProblem('Write a few words to past you first.')
      noteRef.current?.focus()
      return
    }
    savingRef.current = true
    setSaving(true)
    setProblem(null)
    setFailed(false)
    try {
      await onSave(note, photo)
      setEditing(false)
      setFace('postcard')
      setAnnouncement('Postcard saved. Showing the postcard.')
      requestAnimationFrame(() => backHeadingRef.current?.focus({ preventScroll: true }))
    } catch (caught) {
      setFailed(true)
      setProblem(
        caught instanceof PhotoNotSavedError
          ? 'Your note is saved, but the photo could not be saved. Try again to add it.'
          : 'The postcard could not be saved. Your words are still here: try again.',
      )
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const length = noteLength(note)
  return (
    <div className="flex flex-col gap-3">
      <div id={`${id}-card`} className="mw-flip" data-face={shownFace}>
        <div className="mw-flip-inner">
          <div className="mw-flip-face mw-flip-front" inert={shownFace !== 'stamp'}>
            {front}
          </div>
          {card !== null && (
            <div className="mw-flip-face mw-flip-back" inert={shownFace !== 'postcard'}>
              <PostcardBack stamp={stamp} card={card} headingRef={backHeadingRef} />
            </div>
          )}
        </div>
      </div>

      {loadFailed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-[#C9D3E1]">Your postcards could not be loaded.</p>
          <button type="button" onClick={onRetryLoad} className={mjSmallGlassButton}>
            Try again
          </button>
        </div>
      ) : (
        !loading &&
        !editing && (
          <div className="flex flex-wrap gap-2">
            {card === null ? (
              <button
                ref={turnRef}
                type="button"
                onClick={openEditor}
                className="mj-btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold text-white"
              >
                <EnvelopeIcon className="size-4.5" />
                Write a postcard
              </button>
            ) : (
              <>
                <button
                  ref={turnRef}
                  type="button"
                  onClick={turn}
                  aria-controls={`${id}-card`}
                  className="mj-btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold text-white"
                >
                  <EnvelopeIcon className="size-4.5" />
                  {shownFace === 'stamp' ? 'Turn over' : 'Show stamp'}
                </button>
                {shownFace === 'postcard' && (
                  <button type="button" onClick={openEditor} className={mjSmallGlassButton}>
                    Edit postcard
                  </button>
                )}
              </>
            )}
          </div>
        )
      )}

      {editing && (
        <form
          onSubmit={(event) => void submit(event)}
          aria-labelledby={`${id}-form-title`}
          className="flex flex-col gap-3 rounded-2xl bg-white/[0.04] p-3.5 ring-1 ring-white/10"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !saving) {
              event.stopPropagation()
              closeEditor()
            }
          }}
        >
          <h4
            id={`${id}-form-title`}
            className="mt-display text-[1.15rem] leading-tight text-[#F4F7FC]"
          >
            {postcardTitle(stamp.country)}
          </h4>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-note`} className="text-sm font-bold text-[#C9D3E1]">
              A note to past you
            </label>
            <textarea
              ref={noteRef}
              id={`${id}-note`}
              value={note}
              onChange={(event) => setNote(clampNote(event.target.value))}
              rows={4}
              aria-describedby={`${id}-count`}
              placeholder="What would you tell yourself before that first trip?"
              className="mw-note-field min-h-28 w-full resize-y rounded-2xl px-3.5 py-3 text-[0.95rem] leading-6"
            />
            <p
              id={`${id}-count`}
              className={`self-end text-xs tabular-nums ${length >= MAX_POSTCARD_NOTE ? 'text-[#FFB27A]' : 'text-[#9AAAC0]'}`}
            >
              {length} / {MAX_POSTCARD_NOTE} characters
            </p>
          </div>
          <PhotoField stamp={stamp} card={card} photo={photo} onChange={setPhoto} />
          {problem !== null && (
            <p role="alert" className="text-sm text-rose-300">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={saving}
              aria-disabled={saving}
              className="mj-btn-primary inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-bold text-white disabled:opacity-60"
            >
              {saving ? 'Saving…' : failed ? 'Try again' : 'Save postcard'}
            </button>
            <button
              type="button"
              onClick={closeEditor}
              disabled={saving}
              className={mjSmallGlassButton}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}

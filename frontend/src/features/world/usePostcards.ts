import { useEffect, useEffectEvent, useState } from 'react'
import { toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import {
  type Postcard,
  deletePostcardPhoto,
  fetchPostcardPhoto,
  fetchPostcards,
  putPostcard,
  uploadPostcardPhoto,
} from './postcardApi.ts'

/** What a save changes on the photo: a new one, taking it off, or leaving it as it is. */
export type PhotoChange = { kind: 'keep' } | { kind: 'replace'; file: File } | { kind: 'remove' }

/** A save that went only part of the way: the note was kept, the photo change was not. */
export class PhotoNotSavedError extends Error {}

export interface Postcards {
  /** The signed-in user's postcards by country code; null while loading or after a failure. */
  byCode: ReadonlyMap<string, Postcard> | null
  failed: boolean
  retry: () => void
  /**
   * Writes the note, then applies the photo change. Throws when nothing was saved, or a
   * PhotoNotSavedError when the note was saved and the photo was not.
   */
  save: (code: string, note: string, photo: PhotoChange) => Promise<Postcard>
}

/**
 * The postcards to past me of the signed-in user (My World only), read once per visit of the
 * page and kept in step with every save. Nothing here guesses: a postcard shown is one the
 * server returned.
 */
export function usePostcards(): Postcards {
  const { status, user, withToken } = useAuth()
  const userId = status === 'signed-in' ? (user?.id ?? null) : null
  const [state, setState] = useState<{
    owner: string
    byCode: Map<string, Postcard> | null
    failed: boolean
  } | null>(null)
  const [attempt, setAttempt] = useState(0)

  const load = useEffectEvent((signal: AbortSignal) =>
    withToken((token) => fetchPostcards(token, signal)),
  )
  useEffect(() => {
    if (userId === null) return
    const controller = new AbortController()
    load(controller.signal).then(
      (list) =>
        setState({
          owner: userId,
          byCode: new Map(list.map((card) => [card.countryCode, card])),
          failed: false,
        }),
      () => {
        if (!controller.signal.aborted) setState({ owner: userId, byCode: null, failed: true })
      },
    )
    return () => controller.abort()
  }, [userId, attempt])

  const mine = state !== null && state.owner === userId ? state : null

  const store = (card: Postcard) =>
    setState((current) => {
      if (current === null || userId === null || current.owner !== userId) return current
      const byCode = new Map(current.byCode ?? [])
      byCode.set(card.countryCode, card)
      return { ...current, byCode }
    })

  async function save(code: string, note: string, photo: PhotoChange): Promise<Postcard> {
    let card: Postcard
    try {
      card = await withToken((token) => putPostcard(token, code, note))
    } catch (caught) {
      throw toApiError(caught)
    }
    store(card)
    if (photo.kind === 'keep') return card
    try {
      const next = await withToken((token) =>
        photo.kind === 'replace'
          ? uploadPostcardPhoto(token, code, photo.file)
          : deletePostcardPhoto(token, code),
      )
      store(next)
      return next
    } catch {
      throw new PhotoNotSavedError('The photo was not saved')
    }
  }

  return {
    byCode: mine?.byCode ?? null,
    failed: mine?.failed ?? false,
    retry: () => setAttempt((n) => n + 1),
    save,
  }
}

/** Object URLs of postcard photos already loaded on this page, by country and version. */
const photoUrls = new Map<string, string>()

/** The photo of a postcard, fetched with the access token and shown as a blob URL. */
export function usePostcardPhoto(card: Postcard | null): { src: string | null; failed: boolean } {
  const { withToken } = useAuth()
  const code = card?.countryCode ?? null
  const key = card?.hasPhoto === true ? `${card.countryCode}@${card.updatedAt}` : null
  const [loaded, setLoaded] = useState<{ key: string; src: string | null; failed: boolean }>()
  const fetchPhoto = useEffectEvent((code: string, signal: AbortSignal) =>
    withToken((token) => fetchPostcardPhoto(token, code, signal)),
  )
  useEffect(() => {
    if (key === null || code === null || photoUrls.has(key)) return
    const controller = new AbortController()
    fetchPhoto(code, controller.signal).then(
      (blob) => {
        const src = URL.createObjectURL(blob)
        photoUrls.set(key, src)
        setLoaded({ key, src, failed: false })
      },
      () => {
        if (!controller.signal.aborted) setLoaded({ key, src: null, failed: true })
      },
    )
    return () => controller.abort()
  }, [key, code])
  if (key === null) return { src: null, failed: false }
  const cached = photoUrls.get(key)
  if (cached !== undefined) return { src: cached, failed: false }
  return loaded?.key === key
    ? { src: loaded.src, failed: loaded.failed }
    : { src: null, failed: false }
}

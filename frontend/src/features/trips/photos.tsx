import { useEffect, useState } from 'react'
import { apiBlob, apiUrl } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { photoPath, sharedPhotoPath } from './planApi.ts'

/** Object URLs of photos already loaded in this tab (a photo never changes). */
const loaded = new Map<string, string>()

/** A stop photo of a trip the user belongs to: fetched with the access token, shown as a blob URL. */
function MemberPhoto({ tripId, stopId, photoId, className }: PhotoProps & { tripId: string }) {
  const { withToken } = useAuth()
  const [src, setSrc] = useState<string | null>(() => loaded.get(photoId) ?? null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (loaded.has(photoId)) return
    const controller = new AbortController()
    withToken((token) =>
      apiBlob(photoPath(tripId, stopId, photoId), { token, signal: controller.signal }),
    ).then(
      (blob) => {
        const url = URL.createObjectURL(blob)
        loaded.set(photoId, url)
        setSrc(url)
      },
      () => {
        if (!controller.signal.aborted) setFailed(true)
      },
    )
    return () => controller.abort()
    // withToken changes on every render of the provider; the photo itself never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, stopId, photoId])

  if (src === null) {
    return (
      <span
        className={`${className} flex items-center justify-center bg-sky-light text-xs text-ink-muted ${failed ? '' : 'animate-pulse'}`}
      >
        {failed ? 'Photo unavailable' : ''}
      </span>
    )
  }
  return <img src={src} alt="" className={`${className} object-cover`} />
}

interface PhotoProps {
  stopId: string
  photoId: string
  className: string
}

export type PhotoSource = { kind: 'member'; tripId: string } | { kind: 'shared'; token: string }

/** A stop photo from either source: a member's trip (token) or a public share link (plain URL). */
export function StopPhotoImage({ source, ...props }: PhotoProps & { source: PhotoSource }) {
  if (source.kind === 'member') return <MemberPhoto tripId={source.tripId} {...props} />
  return (
    <img
      src={apiUrl(sharedPhotoPath(source.token, props.photoId))}
      alt=""
      loading="lazy"
      className={`${props.className} object-cover`}
    />
  )
}

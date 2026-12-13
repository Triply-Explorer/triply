import type { ReactNode } from 'react'
import type { Destination } from '../destinations/types.ts'
import { type DestinationPhoto as Photo, useDestinationPhotos } from '../destinations/media.ts'

/** A soft brand gradient while a photo loads, or when the destination has none. */
const FALLBACK = 'linear-gradient(135deg, #8fd0f5 0%, #c8eeff 45%, #ffd2ad 100%)'

interface DestinationPhotoProps {
  destination: Pick<Destination, 'id' | 'name'>
  className?: string
  /** Use the small Unsplash rendition (tiles) instead of the large one (cards). */
  small?: boolean
  children?: ReactNode
}

/**
 * The first Unsplash photo of a destination, filling its box (object-cover). Decorative
 * when the name is shown next to it, so the alt text stays empty there.
 */
export function DestinationPhoto({
  destination,
  className = '',
  small = false,
  children,
}: DestinationPhotoProps) {
  const photos = useDestinationPhotos(destination.id, destination.name)
  const photo = photos.data?.[0] ?? null
  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{ background: photo?.color ?? FALLBACK }}
    >
      {photo !== null && (
        <img
          src={small ? photo.thumbnailUrl : photo.url}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover"
          style={photo.position === null ? undefined : { objectPosition: photo.position }}
        />
      )}
      {photos.isLoading && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-white/30 motion-safe:animate-pulse"
        />
      )}
      {children}
    </div>
  )
}

/** Unsplash asks for these referral parameters on every link back to it. */
function withReferral(url: string): string {
  try {
    const link = new URL(url)
    link.searchParams.set('utm_source', 'triply')
    link.searchParams.set('utm_medium', 'referral')
    return link.toString()
  } catch {
    return url
  }
}

const creditLink = 'underline underline-offset-2'

/**
 * The credit next to a photo: "Photo by Name on Unsplash" (Unsplash guidelines), or author,
 * licence and source for a Wikimedia Commons photo (CC licences require all three).
 */
export function PhotoCredit({ photo, className = '' }: { photo: Photo; className?: string }) {
  if (photo.provider === 'wikimedia') {
    return (
      <p className={`text-[0.7rem] leading-4 ${className}`}>
        Photo:{' '}
        <a
          href={photo.photographerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={creditLink}
        >
          {photo.photographer}
        </a>
        {' · '}
        {photo.licenseUrl === null ? (
          photo.license
        ) : (
          <a
            href={photo.licenseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={creditLink}
          >
            {photo.license}
          </a>
        )}
        {' · '}
        <a
          href={photo.sourceUrl ?? photo.photographerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={creditLink}
        >
          Wikimedia Commons
        </a>
      </p>
    )
  }
  return (
    <p className={`text-[0.7rem] leading-4 ${className}`}>
      Photo by{' '}
      <a
        href={withReferral(photo.photographerUrl)}
        target="_blank"
        rel="noopener noreferrer"
        className={creditLink}
      >
        {photo.photographer}
      </a>{' '}
      on{' '}
      <a
        href={withReferral('https://unsplash.com/')}
        target="_blank"
        rel="noopener noreferrer"
        className={creditLink}
      >
        Unsplash
      </a>
    </p>
  )
}

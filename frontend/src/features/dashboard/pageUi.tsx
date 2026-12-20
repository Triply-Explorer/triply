import type { ReactNode } from 'react'
import { initialsOf } from '../auth/authContext.ts'
import { useDestinationPhotos } from '../destinations/media.ts'
import type { Destination } from '../destinations/types.ts'
import { PhotoCredit } from './DestinationPhoto.tsx'

/**
 * Building blocks of the My trips and Saved pages. These pages cover the whole screen with
 * their own surface (the globe stays mounted behind them), so nothing here touches Explore.
 */

export const primaryButton =
  'inline-flex h-12 items-center justify-center gap-2 rounded-full bg-accent px-6 text-[0.95rem] font-bold text-white shadow-cta transition-colors hover:bg-accent-strong disabled:opacity-60'
export const secondaryButton =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-navy ring-1 ring-ink/12 transition-colors hover:bg-sky-light disabled:opacity-60'
export const quietButton =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-bold text-navy transition-colors hover:bg-ink/5 disabled:opacity-50'

/** The full-screen page surface below the navigation bar, scrolling on its own. */
export function PageShell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      {/* Covers the globe and sky; the transparent navigation bar sits on top of it. */}
      <div aria-hidden="true" className="enter-fade absolute inset-0 z-30 bg-[#f6f8fb]" />
      <div
        role="region"
        aria-label={label}
        className="thin-scrollbar absolute inset-x-0 top-[4.5rem] bottom-0 z-30 overflow-y-auto overscroll-contain sm:top-20"
      >
        <div className="enter-fade-up mx-auto w-full max-w-[76rem] px-4 pt-4 pb-20 sm:px-8 lg:px-12">
          {children}
        </div>
      </div>
    </>
  )
}

/** Small orange label above a heading. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-[0.72rem] font-extrabold tracking-[0.18em] text-brand-text uppercase">
      {children}
    </p>
  )
}

/**
 * A destination photo filling its box, with the photographer credit the photo's licence
 * requires (Unsplash guidelines / CC licences), in a small line over the bottom edge.
 */
export function CoverPhoto({
  destination,
  className = '',
  small = false,
  credit = true,
  imageClassName = '',
  children,
}: {
  destination: Pick<Destination, 'id' | 'name'> | null
  className?: string
  small?: boolean
  credit?: boolean
  /** Extra classes on the photo itself (e.g. a slow zoom). */
  imageClassName?: string
  children?: ReactNode
}) {
  const photos = useDestinationPhotos(destination?.id ?? null, destination?.name)
  const photo = photos.data?.[0] ?? null
  return (
    <div
      className={`relative overflow-hidden bg-[linear-gradient(135deg,#8fd0f5_0%,#c8eeff_50%,#ffd2ad_100%)] ${className}`}
      style={photo?.color ? { backgroundColor: photo.color, backgroundImage: 'none' } : undefined}
    >
      {photo !== null && (
        <img
          src={small ? photo.thumbnailUrl : photo.url}
          alt=""
          loading="lazy"
          decoding="async"
          className={`absolute inset-0 size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03] ${imageClassName}`}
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
      {credit && photo !== null && (
        <div className="absolute right-0 bottom-0 left-0 z-10 bg-gradient-to-t from-black/45 to-transparent px-3 pt-4 pb-1.5 text-right text-white/85">
          <PhotoCredit photo={photo} className="truncate" />
        </div>
      )}
    </div>
  )
}

/** A round avatar with the person's photo or initials. */
export function Avatar({
  name,
  url,
  className = 'size-8 text-xs',
}: {
  name: string
  url: string | null
  className?: string
}) {
  return (
    <span
      title={name}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-navy font-extrabold text-white ring-2 ring-white ${className}`}
    >
      {url !== null ? (
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        initialsOf(name)
      )}
      <span className="sr-only">{name}</span>
    </span>
  )
}

/** A calm, centred empty / sign-in / error message with an optional action. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  tone = 'plain',
}: {
  icon?: ReactNode
  title: string
  children?: ReactNode
  action?: ReactNode
  tone?: 'plain' | 'error'
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={`flex flex-col items-center gap-3 rounded-[1.25rem] px-6 py-12 text-center ring-1 ${
        tone === 'error' ? 'bg-rose-50 ring-rose-100' : 'bg-white ring-ink/6'
      }`}
    >
      {icon !== undefined && (
        <span className="flex size-14 items-center justify-center rounded-full bg-brand-soft text-brand">
          {icon}
        </span>
      )}
      <h2 className="text-xl font-extrabold text-navy">{title}</h2>
      {children !== undefined && (
        <div className="max-w-md text-[0.95rem] leading-6 text-ink-muted">{children}</div>
      )}
      {action !== undefined && (
        <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>
      )}
    </div>
  )
}

/** "Coming soon" note for a feature that needs more from the TRIPLY service. */
export function ComingSoon({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-sky-light/70 px-4 py-3 text-sm leading-6 text-ink-muted">
      <span className="mt-0.5 shrink-0 rounded-full bg-white px-2 py-0.5 text-[0.65rem] font-extrabold tracking-wider text-navy uppercase ring-1 ring-ink/10">
        Soon
      </span>
      <span>{children}</span>
    </p>
  )
}

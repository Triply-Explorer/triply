import { type CSSProperties, type PointerEvent, useEffect, useState } from 'react'
import type { TripDestination } from '../types.ts'
import { useInView } from '../pages/midnightMotion.ts'
import { DiscoverShelf } from './DiscoverChapter.tsx'
import { chapterDomId, pad } from './journey.ts'
import { OutLink } from './journeyUi.tsx'
import {
  MIST,
  PORTALS,
  type Portal,
  type PortalView,
  licenceLine,
  usePortalView,
  vtPortal,
} from './worldScene.ts'

/**
 * The five doors of a city (museums, historic places, restaurants, cafés, local food) and
 * the scene each one opens onto: the door's photo grown into the sky of the category, over
 * the Discover shelf of real places. Same design for every city; only the data changes.
 */

/** A full-screen photo that falls back to the smaller rendition, then to nothing. */
export function SceneImage({
  large,
  small,
  position,
  alt,
  className,
  onSettled,
  lazy = false,
}: {
  large: string
  small: string
  position: string | null
  alt: string
  className: string
  onSettled?: (ok: boolean) => void
  lazy?: boolean
}) {
  const [failed, setFailed] = useState<string[]>([])
  const src = [large, small].find((url) => !failed.includes(url))
  const [loaded, setLoaded] = useState<string | null>(null)
  useEffect(() => {
    if (src === undefined) onSettled?.(false)
  }, [src, onSettled])
  if (src === undefined) return null
  return (
    <img
      src={src}
      alt={alt}
      decoding="async"
      loading={lazy ? 'lazy' : undefined}
      data-loaded={loaded === src ? '' : undefined}
      onLoad={() => {
        setLoaded(src)
        onSettled?.(true)
      }}
      onError={() => setFailed((list) => [...list, src])}
      className={className}
      style={{ objectPosition: position ?? undefined }}
    />
  )
}

/* -------------------------------------------------------------------- a door */

function PortalDoor({
  city,
  portal,
  index,
  haze,
  onOpen,
}: {
  city: TripDestination
  portal: Portal
  index: number
  /** A small photo of the city, blurred behind the door while its own photo is found. */
  haze: string | null
  onOpen: (index: number, view: PortalView | null) => void
}) {
  const { base, place, searching, count, failed, retry } = usePortalView(
    city,
    portal.category,
    index,
  )
  const [cell, inView] = useInView<HTMLDivElement>()
  const [loaded, setLoaded] = useState<string[]>([])
  const [broken, setBroken] = useState<string[]>([])
  const usable = (item: PortalView | null): item is PortalView =>
    item !== null && !broken.includes(item.src)
  // The city's photo stands in at once; a verified photo takes over only once it has loaded.
  const view = usable(place) && loaded.includes(place.src) ? place : usable(base) ? base : null
  const layers = [base, place].filter(usable)

  const lean = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== 'mouse') return
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty(
      '--mx',
      String((event.clientX - box.left) / box.width - 0.5),
    )
    event.currentTarget.style.setProperty(
      '--my',
      String((event.clientY - box.top) / box.height - 0.5),
    )
  }

  // A failed listing says so, even over the city photo that stands in for it.
  const caption = failed
    ? 'Could not reach the listing'
    : view === null
      ? searching
        ? 'Finding a photo…'
        : city.name
      : view.kind === 'place'
        ? view.caption
        : `${view.caption} · city view`
  const unit = portal.category === 'food' ? 'dishes' : 'places'

  return (
    <div
      ref={cell}
      data-in={inView ? '' : undefined}
      className={`jw-cell jw-cell-${index + 1}`}
      style={{ '--i': index } as CSSProperties}
    >
      <button
        type="button"
        onClick={() => onOpen(index, view)}
        onPointerMove={lean}
        onPointerLeave={(event) => {
          event.currentTarget.style.setProperty('--mx', '0')
          event.currentTarget.style.setProperty('--my', '0')
        }}
        aria-label={`${portal.title} in ${city.name}${count === null ? '' : `, ${count} listed`}. Step inside.`}
        className="jw-portal"
      >
        <span
          className="jw-portal-frame"
          data-loading={layers.some((item) => loaded.includes(item.src)) ? undefined : ''}
          style={{ viewTransitionName: vtPortal(portal) }}
        >
          <span aria-hidden="true" className="jw-portal-fallback" />
          {haze !== null && (
            <img
              aria-hidden="true"
              src={haze}
              alt=""
              decoding="async"
              loading="lazy"
              className="jw-portal-haze"
            />
          )}
          {layers.map((item) => (
            <img
              key={item.src}
              src={item.src}
              alt=""
              decoding="async"
              loading="lazy"
              data-loaded={loaded.includes(item.src) ? '' : undefined}
              onLoad={() => setLoaded((list) => [...list, item.src])}
              onError={() => setBroken((list) => [...list, item.src])}
              className="jw-portal-img"
              style={{ objectPosition: item.position ?? undefined }}
            />
          ))}
          <span aria-hidden="true" className="jw-portal-shade" />
          <span aria-hidden="true" className="jw-portal-sweep" />
        </span>

        <span aria-hidden="true" className="jw-portal-num">
          {pad(index + 1)}
        </span>
        <span aria-hidden="true" className="jw-portal-caption jw-glass">
          {caption}
        </span>
        <span className="jw-portal-text">
          <span className="jw-portal-title jr-display">{portal.title}</span>
          <span className="jw-portal-italic jr-italic">{portal.italic}</span>
          <span className="jw-portal-meta">
            {count === null ? '' : `${count} ${unit} · `}
            <span className="jw-portal-go">Step inside →</span>
          </span>
        </span>
      </button>
      <p className="jw-portal-credit">
        {failed ? (
          <button
            type="button"
            onClick={retry}
            className="font-bold text-[#FFB27A] underline-offset-4 hover:text-white hover:underline"
          >
            Listing unavailable · Try again
          </button>
        ) : view === null || view.sourceUrl === null ? (
          '\u00a0'
        ) : (
          <OutLink href={view.sourceUrl} className="hover:text-[#F4F7FC]">
            Photo: {licenceLine(view.credit, view.license)}
          </OutLink>
        )}
      </p>
    </div>
  )
}

/** Chapter "Discover": the five doors of one of the trip's cities (a choice when several). */
export function WorldDoors({
  stops,
  city,
  haze,
  onChoose,
  onOpen,
}: {
  stops: TripDestination[]
  city: TripDestination
  haze: string | null
  onChoose: (id: string) => void
  onOpen: (index: number, view: PortalView | null) => void
}) {
  return (
    <section
      id={chapterDomId('discover')}
      aria-labelledby={`${chapterDomId('discover')}-title`}
      className="jw-doors relative px-5 pt-[14svh] pb-24 sm:px-10"
    >
      <div className="mx-auto max-w-330">
        <header className="mb-[8svh] grid gap-6 md:grid-cols-12 md:items-end">
          <div className="md:col-span-7">
            <p className="text-[0.68rem] font-extrabold tracking-[0.36em] text-[#FFB27A] uppercase">
              Five doors into
            </p>
            <h2
              id={`${chapterDomId('discover')}-title`}
              className="jr-display mt-3 text-[clamp(2.4rem,5.6vw,4.8rem)] leading-[0.95] font-semibold"
            >
              {city.name},{' '}
              <span className="jr-italic font-normal text-[#FFB27A]">beyond the map</span>
            </h2>
          </div>
          <div className="flex flex-col gap-5 md:col-span-4 md:col-start-9">
            <p className="max-w-md text-[0.95rem] leading-relaxed text-[#C9D3E1]">
              Each door opens onto the places listed for {city.name}: its museums, old stones,
              tables, cafés and dishes. Step through one to see them.
            </p>
            {stops.length > 1 && (
              <div role="group" aria-label="City" className="flex flex-wrap gap-2">
                {stops.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={item.id === city.id}
                    onClick={() => onChoose(item.id)}
                    className={`jw-glass h-9 rounded-full px-4 text-sm font-bold transition-colors ${
                      item.id === city.id
                        ? 'bg-[#FF9A52]! text-[#140b05]'
                        : 'text-[#E3E9F2] hover:text-white'
                    }`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>

        <div key={city.id} className="jw-portals">
          {PORTALS.map((portal, index) => (
            <PortalDoor
              key={portal.category}
              city={city}
              portal={portal}
              index={index}
              haze={haze}
              onOpen={onOpen}
            />
          ))}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------ category scene */

export function CategoryScene({
  city,
  index,
  opened,
  onBack,
  onSwitch,
}: {
  city: TripDestination
  index: number
  opened: PortalView | null
  onBack: () => void
  onSwitch: (index: number) => void
}) {
  const portal = PORTALS[index]
  const { base, place } = usePortalView(city, portal.category, index)
  // The sky starts as the photo the door showed (so the door grows into it); a verified photo
  // the door was still looking for fades in over it when it arrives.
  const under = opened ?? base
  const over = place !== null && place.src !== under?.src ? place : null
  const [overShown, setOverShown] = useState<string | null>(null)
  const view = over !== null && overShown === over.src ? over : under

  return (
    <div className="jw-cat min-h-full bg-[#05080f] text-[#F4F7FC]">
      <header className="relative h-[78svh] min-h-120 overflow-hidden">
        <div
          className="jw-cat-frame absolute inset-0"
          style={{ viewTransitionName: vtPortal(portal) }}
        >
          <span aria-hidden="true" className="jw-portal-fallback" />
          {[under, over].map(
            (item) =>
              item !== null && (
                <SceneImage
                  key={item.large}
                  large={item.large}
                  small={item.src}
                  position={item.position}
                  alt=""
                  className="jw-cat-img"
                  onSettled={item === over ? (ok) => setOverShown(ok ? item.src : null) : undefined}
                />
              ),
          )}
        </div>
        <div
          aria-hidden="true"
          className="jw-mist jw-mist-cat"
          style={{ '--tex': MIST } as CSSProperties}
        />
        <div aria-hidden="true" className="jw-cat-grade absolute inset-0" />

        <div className="relative mx-auto flex h-full max-w-330 flex-col justify-between px-5 pt-25 pb-10 sm:px-10 md:pb-14">
          <button
            type="button"
            onClick={onBack}
            className="jw-glass self-start rounded-full px-4 py-2.5 text-sm font-bold text-[#F4F7FC] hover:bg-white/15"
          >
            <span aria-hidden="true">←</span> Back to {city.name}
          </button>

          <div className="jw-cat-title">
            <p className="text-[0.68rem] font-extrabold tracking-[0.34em] text-[#FFB27A] uppercase">
              Door {pad(index + 1)} · {city.name}
            </p>
            <h2
              id="jw-category-title"
              tabIndex={-1}
              className="jr-display mt-3 text-[clamp(2.8rem,8vw,6.6rem)] leading-[0.92] font-semibold outline-none"
            >
              {portal.title}{' '}
              <span className="jr-italic block text-[0.55em] font-normal text-[#FFB27A]">
                {portal.italic}
              </span>
            </h2>
            {view !== null && (
              <p className="jw-glass mt-6 inline-flex max-w-full flex-wrap items-center gap-x-2 rounded-full px-4 py-2 text-xs text-[#E3E9F2]">
                <span className="font-bold text-[#F4F7FC]">
                  {view.kind === 'place' ? view.caption : `${view.caption} · city view`}
                </span>
                {view.sourceUrl !== null && (
                  <OutLink href={view.sourceUrl} className="text-[#C9D3E1] hover:text-white">
                    Photo © {licenceLine(view.credit, view.license)}
                  </OutLink>
                )}
              </p>
            )}
          </div>
        </div>
      </header>

      <div className="jw-cat-shelf relative mx-auto max-w-330 px-5 pt-10 pb-16 sm:px-10">
        <DiscoverShelf city={city} category={portal.category} />
      </div>

      <nav aria-label="Other doors" className="border-t border-white/10">
        <ul className="mx-auto flex max-w-330 flex-wrap gap-x-10 gap-y-4 px-5 pt-10 pb-28 sm:px-10">
          {PORTALS.map((other, otherIndex) =>
            otherIndex === index ? null : (
              <li key={other.category}>
                <button
                  type="button"
                  onClick={() => onSwitch(otherIndex)}
                  className="group text-left"
                >
                  <span className="block text-[0.62rem] font-extrabold tracking-[0.3em] text-[#FFB27A]/80 uppercase">
                    Door {pad(otherIndex + 1)}
                  </span>
                  <span className="jr-display text-2xl text-[#E3E9F2] transition-colors group-hover:text-white">
                    {other.title}{' '}
                    <span aria-hidden="true" className="text-[#FFB27A]">
                      →
                    </span>
                  </span>
                </button>
              </li>
            ),
          )}
        </ul>
      </nav>
    </div>
  )
}

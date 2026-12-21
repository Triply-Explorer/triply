import { type CSSProperties, type ReactNode, useState } from 'react'
import { useInView } from '../pages/midnightMotion.ts'
import { Reveal } from '../pages/midnightUi.tsx'
import { type CardPhoto, useCardPhoto } from './cardPhotos.ts'
import { EDITORIAL_GRID, EDITORIAL_ITEM, editorialSpan, pad } from './journey.ts'
import { OutLink } from './journeyUi.tsx'

/** The photo layer: category artwork underneath, then a blurred preview, then the photo. */
function CardVisual({
  photo,
  settled,
  title,
  icon,
  featured,
}: {
  photo: CardPhoto | null
  settled: boolean
  title: string
  icon: ReactNode
  featured: boolean
}) {
  // Keyed by URL so a failure of one photo never hides the next.
  const [loaded, setLoaded] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const showPhoto = photo !== null && failed !== photo.src

  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
      <div className="jr-card-art absolute inset-0">
        <span
          className={`jr-card-initial absolute -right-[0.06em] -bottom-[0.12em] block select-none ${
            featured ? 'text-[16rem] sm:text-[20rem]' : 'text-[11rem]'
          }`}
        >
          {title.trim().charAt(0).toLocaleUpperCase()}
        </span>
        <span
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[color-mix(in_srgb,var(--jr-tone)_55%,transparent)] ${
            featured ? '[&>svg]:size-16' : '[&>svg]:size-11'
          } ${settled ? 'opacity-70' : 'opacity-30 motion-safe:animate-pulse'}`}
        >
          {icon}
        </span>
      </div>
      {showPhoto && (
        <>
          {photo.preview !== null && loaded !== photo.src && (
            <img
              src={photo.preview}
              alt=""
              decoding="async"
              className="jr-card-preview absolute inset-0 size-full object-cover"
            />
          )}
          <img
            src={photo.src}
            alt=""
            loading="lazy"
            decoding="async"
            width={photo.width}
            height={photo.height}
            data-loaded={loaded === photo.src ? '' : undefined}
            onLoad={() => setLoaded(photo.src)}
            onError={() => setFailed(photo.src)}
            className="jr-card-photo absolute inset-0 size-full object-cover"
          />
        </>
      )}
      {/* Readability: a soft fade from the bottom, a lighter one at the top for the labels. */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#050A14] via-[#050A14]/55 via-45% to-transparent" />
      <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#050A14]/55 to-transparent" />
    </div>
  )
}

/** Author and licence of a Commons photo, linked to its file page (required by CC BY / BY-SA). */
function PhotoCredit({ photo }: { photo: CardPhoto }) {
  return (
    <OutLink
      href={photo.sourceUrl}
      className="relative max-w-[60%] truncate rounded-full bg-[#050A14]/60 px-2.5 py-1 text-[0.62rem] font-semibold text-[#C9D3E1]/85 ring-1 ring-white/10 transition-colors hover:text-[#F4F7FC]"
    >
      <span className="sr-only">Photo: </span>© {photo.credit}
      {photo.license !== null && ` · ${photo.license}`}
      <span className="sr-only"> (Wikimedia Commons, opens in a new tab)</span>
    </OutLink>
  )
}

/**
 * One Discover card: a photo (when one can be tied to the item, see cardPhotos.ts) or the
 * category artwork, with the name, a short description and the card's actions over a soft
 * fade. Its size comes from its place in the editorial grid.
 */
export function EditorialCard({
  index,
  total,
  title,
  kind,
  icon,
  tone,
  badge,
  photoKey,
  loadPhoto,
  describe,
  footer,
}: {
  index: number
  total: number
  title: string
  /** Category label ("Museum", "Local dish"). */
  kind: string
  icon: ReactNode
  /** Category colour (hex). */
  tone: string
  badge?: ReactNode
  /** Cache key of the photo lookup. */
  photoKey: string
  loadPhoto: () => Promise<CardPhoto | null>
  /** The description, which may come from the photo's Wikidata item. */
  describe: (photo: CardPhoto | null) => string | null
  footer: ReactNode
}) {
  const { className: span, featured } = editorialSpan(index, total)
  const [ref, near] = useInView<HTMLElement>()
  // Looked up once the card is on screen: shelves are long and Wikimedia asks for restraint.
  const { photo, settled } = useCardPhoto(near ? photoKey : null, loadPhoto)
  const description = describe(photo)

  return (
    <Reveal as="li" index={index % 3} className={`jr-card ${EDITORIAL_ITEM} ${span}`}>
      <article
        ref={ref}
        style={{ '--jr-tone': tone } as CSSProperties}
        className="jr-card-frame relative flex size-full flex-col overflow-hidden rounded-[1.75rem] border border-white/10 bg-[#0B1322] shadow-[0_18px_40px_-30px_rgb(0_0_0/0.8)]"
      >
        <CardVisual photo={photo} settled={settled} title={title} icon={icon} featured={featured} />

        <header className="relative flex items-start justify-between gap-3 p-4 sm:p-5">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#050A14]/55 py-1 pr-3 pl-2 text-[0.64rem] font-extrabold tracking-[0.16em] text-[#F4F7FC] uppercase ring-1 ring-white/12 [&>svg]:size-3.5 [&>svg]:text-[var(--jr-tone)]">
            {icon}
            <span className="text-[#FF9A52] tabular-nums">{pad(index + 1)}</span>
            {kind}
          </span>
          {photo !== null && <PhotoCredit photo={photo} />}
        </header>

        <div className={`relative mt-auto flex flex-col gap-2 ${featured ? 'p-6 sm:p-8' : 'p-5'}`}>
          {badge}
          <h4
            className={`jr-display font-semibold text-[#F4F7FC] [text-shadow:0_2px_18px_rgb(0_0_0/0.45)] ${
              featured
                ? 'text-[clamp(1.8rem,3.2vw,2.9rem)] leading-[1.02]'
                : 'line-clamp-2 text-[1.35rem] leading-tight'
            }`}
          >
            {title}
          </h4>
          <div className="jr-card-more" data-hide={featured ? undefined : ''}>
            <div className="flex flex-col gap-3">
              {description !== null && (
                <p
                  className={`text-sm leading-6 text-[#D5DDE9] ${
                    featured ? 'line-clamp-3 max-w-xl' : 'line-clamp-2'
                  }`}
                >
                  {description}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">{footer}</div>
            </div>
          </div>
        </div>
      </article>
    </Reveal>
  )
}

/** The loading shape of a shelf, laid out like the cards that will replace it. */
export function EditorialSkeleton({ count = 6 }: { count?: number }) {
  return (
    <ul aria-hidden="true" className={EDITORIAL_GRID}>
      {Array.from({ length: count }, (_, index) => (
        <li
          key={index}
          className={`${EDITORIAL_ITEM} ${editorialSpan(index, count).className} rounded-[1.75rem] border border-white/6 bg-white/[0.035] motion-safe:animate-pulse`}
        />
      ))}
    </ul>
  )
}

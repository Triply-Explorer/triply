import type { ReactNode } from 'react'
import {
  CoffeeIcon,
  ExternalIcon,
  ForkKnifeIcon,
  LandmarkIcon,
  MapIcon,
  MuseumIcon,
  SparklesIcon,
} from '../../../components/icons.tsx'
import { describeApiError } from '../../../lib/api/errorMessages.ts'
import { formatDistance } from '../../destinations/distance.ts'
import {
  type Attribution,
  type Place,
  type PlaceCategory,
  foodScopeLabel,
  foodSourceName,
  useCategoryPlaces,
  useFoods,
} from '../../destinations/media.ts'
import type { TripDestination } from '../types.ts'
import { useInView } from '../pages/midnightMotion.ts'
import { Reveal, mjSmallGlassButton } from '../pages/midnightUi.tsx'
import { foodPhoto, placePhoto } from './cardPhotos.ts'
import { EditorialCard, EditorialSkeleton } from './EditorialCard.tsx'
import { EDITORIAL_GRID, osmUrl } from './journey.ts'
import { JourneyEmpty, OutLink } from './journeyUi.tsx'

const SHELF_LIMIT = 12

/** The four place shelves, each its own request (a shared list lets restaurants crowd out museums). */
const SHELVES: {
  category: Exclude<PlaceCategory, 'attraction'>
  title: string
  /** One place of this kind, as the card's label. */
  kind: string
  kicker: string
  icon: ReactNode
  glow: string
  /** Category colour of the cards. */
  tone: string
}[] = [
  {
    category: 'museum',
    kind: 'Museum',
    tone: '#7B95FF',
    title: 'Museums',
    kicker: 'Collections & galleries',
    icon: <MuseumIcon />,
    glow: 'from-[#5B7CFA]/25',
  },
  {
    category: 'historic',
    kind: 'Historic site',
    tone: '#E0B15C',
    title: 'Historic places',
    kicker: 'Monuments, ruins & sacred sites',
    icon: <LandmarkIcon />,
    glow: 'from-[#E0B15C]/25',
  },
  {
    category: 'restaurant',
    kind: 'Restaurant',
    tone: '#F47721',
    title: 'Restaurants',
    kicker: 'Where to sit down and eat',
    icon: <ForkKnifeIcon />,
    glow: 'from-[#F47721]/25',
  },
  {
    category: 'cafe',
    kind: 'Café',
    tone: '#D29A6A',
    title: 'Cafés',
    kicker: 'Coffee, tea & a slow afternoon',
    icon: <CoffeeIcon />,
    glow: 'from-[#C98A5B]/25',
  },
]

function Credits({ items }: { items: Attribution[] }) {
  if (items.length === 0) return null
  return (
    <p className="text-[0.7rem] text-[#9AAAC0]/80">
      Data:{' '}
      {items.map((item, index) => (
        <span key={item.url}>
          {index > 0 && ' · '}
          <OutLink href={item.url} className="underline decoration-white/20 hover:text-[#F4F7FC]">
            {item.text}
          </OutLink>
        </span>
      ))}
    </p>
  )
}

const mapButton =
  'inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-[#F4F7FC] ring-1 ring-white/15 transition-colors hover:bg-[#F47721] hover:ring-[#F47721]'

function PlaceCard({
  place,
  index,
  total,
  shelf,
}: {
  place: Place
  index: number
  total: number
  shelf: (typeof SHELVES)[number]
}) {
  return (
    <EditorialCard
      index={index}
      total={total}
      title={place.name}
      kind={shelf.kind}
      icon={shelf.icon}
      tone={shelf.tone}
      photoKey={`place.${place.id}`}
      loadPhoto={() => placePhoto(place)}
      // Wikidata's line about the matched place reads better than a street address.
      describe={(photo) => photo?.description ?? place.description ?? place.address}
      footer={
        <>
          <span className="text-xs font-bold text-[#C9D3E1] tabular-nums">
            {formatDistance(place.distance)} from the centre
          </span>
          <OutLink href={osmUrl(place.latitude, place.longitude)} className={mapButton}>
            <MapIcon className="size-3.5" />
            Map
            <span className="sr-only">: {place.name} on OpenStreetMap (opens in a new tab)</span>
          </OutLink>
        </>
      }
    />
  )
}

function ShelfFrame({
  title,
  kicker,
  icon,
  glow,
  count,
  children,
}: {
  title: string
  kicker: string
  icon: ReactNode
  glow: string
  count: ReactNode
  children: ReactNode
}) {
  return (
    <Reveal as="section" className="relative">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-16 -left-10 h-48 w-2/3 rounded-full bg-gradient-to-r ${glow} to-transparent opacity-60 blur-3xl`}
      />
      <header className="relative mb-6 flex items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-white/5 text-[#FF9A52] ring-1 ring-white/10 [&>svg]:size-6">
            {icon}
          </span>
          <div>
            <p className="text-[0.68rem] font-extrabold tracking-[0.24em] text-[#9AAAC0] uppercase">
              {kicker}
            </p>
            <h3 className="jr-display text-[1.9rem] leading-tight font-semibold sm:text-[2.3rem]">
              {title}
            </h3>
          </div>
        </div>
        <span className="hidden text-sm font-semibold text-[#9AAAC0] sm:block">{count}</span>
      </header>
      {children}
    </Reveal>
  )
}

function PlaceShelf({ city, shelf }: { city: TripDestination; shelf: (typeof SHELVES)[number] }) {
  const [ref, inView] = useInView<HTMLDivElement>()
  // Requested once the shelf is near the screen: four cities × four shelves add up.
  const places = useCategoryPlaces(inView ? city.cityId : null, shelf.category, SHELF_LIMIT)
  const list = places.data?.places ?? []
  const area = places.data?.area ?? null
  const areaName = places.data?.areaName ?? null

  let body: ReactNode
  if (places.error !== null) {
    body = (
      <JourneyEmpty
        icon={shelf.icon}
        title={`${shelf.title} could not be loaded`}
        action={
          <button type="button" onClick={places.retry} className={`${mjSmallGlassButton} mt-2`}>
            Try again
          </button>
        }
      >
        {describeApiError(places.error).description}
      </JourneyEmpty>
    )
  } else if (places.data === null || (list.length === 0 && area === 'pending')) {
    body = <EditorialSkeleton />
  } else if (list.length === 0) {
    body = (
      <JourneyEmpty
        icon={shelf.icon}
        title={`No ${shelf.title.toLowerCase()} found ${areaName === null ? 'nearby' : `in ${areaName}`}`}
        action={
          <button type="button" onClick={places.retry} className={`${mjSmallGlassButton} mt-2`}>
            Try again
          </button>
        }
      >
        OpenStreetMap lists no named {shelf.title.toLowerCase()}{' '}
        {areaName === null ? `within 5 km of ${city.name}'s centre` : `across ${areaName}`}. The map
        grows every day, so this may change.
      </JourneyEmpty>
    )
  } else {
    body = (
      <>
        <ul className={EDITORIAL_GRID}>
          {list.map((place, index) => (
            <PlaceCard
              key={place.id}
              place={place}
              index={index}
              total={list.length}
              shelf={shelf}
            />
          ))}
        </ul>
        <div className="mt-4">
          <Credits items={places.data.attribution} />
        </div>
      </>
    )
  }

  return (
    <div ref={ref}>
      <ShelfFrame
        title={shelf.title}
        kicker={shelf.kicker}
        icon={shelf.icon}
        glow={shelf.glow}
        count={
          places.data === null
            ? ''
            : area === 'complete' && areaName !== null
              ? `${list.length} across ${areaName}`
              : area === 'pending'
                ? `${list.length} nearest · looking further`
                : `${list.length} nearest`
        }
      >
        {body}
      </ShelfFrame>
    </div>
  )
}

function FoodShelf({ city }: { city: TripDestination }) {
  const [ref, inView] = useInView<HTMLDivElement>()
  const foods = useFoods(inView ? city.cityId : null)
  const list = foods.data ?? []
  const icon = <SparklesIcon />

  let body: ReactNode
  if (foods.error !== null) {
    body = (
      <JourneyEmpty
        icon={icon}
        title="Local foods could not be loaded"
        action={
          <button type="button" onClick={foods.retry} className={`${mjSmallGlassButton} mt-2`}>
            Try again
          </button>
        }
      >
        {describeApiError(foods.error).description}
      </JourneyEmpty>
    )
  } else if (foods.data === null) {
    body = <EditorialSkeleton count={3} />
  } else if (list.length === 0) {
    body = (
      <JourneyEmpty icon={icon} title={`No dishes curated for ${city.name} yet`}>
        TRIPLY's local food guide is written by hand, country by country. {city.country} is not in
        it yet.
      </JourneyEmpty>
    )
  } else {
    body = (
      <ol className={EDITORIAL_GRID}>
        {list.map((food, index) => (
          <EditorialCard
            key={food.id}
            index={index}
            total={list.length}
            title={food.name}
            kind="Local dish"
            icon={icon}
            tone="#FFB27A"
            badge={
              <span
                className={`self-start rounded-full px-2.5 py-1 text-[0.62rem] font-extrabold tracking-wider uppercase ring-1 ${
                  food.scope === 'city'
                    ? 'bg-[#F47721]/20 text-[#FFB27A] ring-[#F47721]/40'
                    : food.scope === 'region'
                      ? 'bg-[#F47721]/10 text-[#FFB27A]/90 ring-[#F47721]/25'
                      : 'bg-white/10 text-white/70 ring-white/15'
                }`}
              >
                {foodScopeLabel(food, city)}
              </span>
            }
            photoKey={`food.${food.id}`}
            loadPhoto={() => foodPhoto(food)}
            describe={() => food.description}
            footer={
              food.sourceUrl !== null && (
                <OutLink href={food.sourceUrl} className={mapButton}>
                  Read more
                  <ExternalIcon className="size-3" />
                  <span className="sr-only">
                    : {food.name} on {foodSourceName(food.sourceUrl)} (opens in a new tab)
                  </span>
                </OutLink>
              )
            }
          />
        ))}
      </ol>
    )
  }

  return (
    <div ref={ref}>
      <ShelfFrame
        title={`Taste of ${city.name}`}
        kicker="Local foods"
        icon={icon}
        glow="from-[#FFB27A]/25"
        count={foods.data === null ? '' : `${list.length} ${list.length === 1 ? 'dish' : 'dishes'}`}
      >
        {body}
      </ShelfFrame>
    </div>
  )
}

/** One shelf on its own, outside the chapter (the cabin prototype opens one per window). */
export function DiscoverShelf({
  city,
  category,
}: {
  city: TripDestination
  category: Exclude<PlaceCategory, 'attraction'> | 'food'
}) {
  if (category === 'food') return <FoodShelf city={city} />
  const shelf = SHELVES.find((item) => item.category === category)
  return shelf === undefined ? null : <PlaceShelf city={city} shelf={shelf} />
}

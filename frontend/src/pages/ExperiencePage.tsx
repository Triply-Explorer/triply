import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type DashboardSection, type ExperienceState, useExperience } from '../app/experience.ts'
import ErrorBoundary from '../components/ErrorBoundary.tsx'
import { type NavTarget, Navbar } from '../components/layout/Navbar.tsx'
import AccountMenu from '../features/auth/AccountMenu.tsx'
import { BackgroundScene, ForegroundScene } from '../features/background/BackgroundScene.tsx'
import { DashboardView } from '../features/dashboard/DashboardView.tsx'
import {
  fetchRandomDestination,
  isFeaturedSearch,
  isMockApiEnabled,
} from '../features/destinations/api.ts'
import DestinationPanel, {
  type MapView,
  type PlacesView,
} from '../features/destinations/components/DestinationPanel.tsx'
import DestinationEmptyState from '../features/destinations/components/DestinationEmptyState.tsx'
import DestinationErrorState from '../features/destinations/components/DestinationErrorState.tsx'
import DestinationListSkeleton from '../features/destinations/components/DestinationListSkeleton.tsx'
import DestinationPagination from '../features/destinations/components/DestinationPagination.tsx'
import DestinationResultsList from '../features/destinations/components/DestinationResultsList.tsx'
import SearchPanel from '../features/destinations/components/SearchPanel.tsx'
import { ALL_COUNTRIES } from '../features/destinations/filtering.ts'
import { useCountries } from '../features/destinations/hooks/useCountries.ts'
import { useDestinationDetail } from '../features/destinations/hooks/useDestinationDetail.ts'
import { useDestinations } from '../features/destinations/hooks/useDestinations.ts'
import { hasCoordinates } from '../features/destinations/distance.ts'
import { type Place, usePlaces } from '../features/destinations/media.ts'
import type { Destination, DestinationPage } from '../features/destinations/types.ts'
import type { RotationState } from '../features/earth/autoRotation.ts'
import MapControls from '../features/earth/components/MapControls.tsx'
import { isDayNightOn, rememberDayNight } from '../features/earth/dayNight.ts'
import type { ExplorationLevel } from '../features/earth/lod.ts'
import type { EarthPin } from '../features/earth/pinOverlay.ts'
import type { TripRoute } from '../features/earth/tripRouteLayer.ts'
import type { EarthHandle } from '../features/earth/types.ts'
import { useFavorites } from '../features/favorites/favoritesContext.ts'
import { SavedPlacesResults } from '../features/favorites/SavedPlacesResults.tsx'
import { filterSaved, savedStatus } from '../features/favorites/savedFilter.ts'
import CountryPanel from '../features/countries/CountryPanel.tsx'
import { HomeHero } from '../features/home/HomeHero.tsx'
import { usePassport } from '../features/passport/passportContext.ts'
import { SpinResultCard } from '../features/spin/SpinResultCard.tsx'
import { SpinTheWorldButton } from '../features/spin/SpinTheWorldButton.tsx'
import { spinTripRequest } from '../features/spin/spinTheWorld.ts'
import { useSpinTheWorld } from '../features/spin/useSpinTheWorld.ts'
import { useReducedMotion } from '../features/trips/pages/midnightMotion.ts'
import { SpaceTransition } from '../features/trips/pages/SpaceTransition.tsx'
import { useTrips } from '../features/trips/tripsContext.ts'
import { tripStatus } from '../features/trips/types.ts'
import { useDebouncedValue } from '../hooks/useDebouncedValue.ts'

// CesiumJS is large: the Earth is downloaded after the page shell, in its own chunk.
const EarthViewer = lazy(() => import('../features/earth/components/EarthViewer.tsx'))
// The street map (MapLibre GL JS) is only downloaded when a user opens it.
const StreetMap = lazy(() => import('../features/streetmap/components/StreetMap.tsx'))

const SEARCH_INPUT_ID = 'destination-search'
const SEARCH_DEBOUNCE_MS = 300
const PHONE_QUERY = '(max-width: 639px)'
const DETAILS_SHEET_SHARE = 0.55
const NO_PINS: EarthPin[] = []
const NO_PLACES: Place[] = []
const NO_CODES: string[] = []
const NO_ROUTES: TripRoute[] = []
const OVERVIEW: PlacesView = { tab: 'overview', category: null, placeId: null }

const countFormat = new Intl.NumberFormat('en-US')

function isMyTripsScreen(state: ExperienceState): boolean {
  return (
    state.mode === 'dashboard' &&
    state.section === 'trips' &&
    state.trip === null &&
    state.invite !== true
  )
}

/** "  New   York " → "New York": the text that is actually sent to the API. */
function cleanQuery(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

function isPhone(): boolean {
  return window.matchMedia(PHONE_QUERY).matches
}

/** Share of the screen covered by the destination card (left on larger screens). */
function destinationCover(): { bottom?: number; left?: number } {
  if (isPhone()) return { bottom: DETAILS_SHEET_SHARE }
  const card = Math.min(400, window.innerWidth * 0.36) + 16
  return { left: card / window.innerWidth }
}

/** Street map padding (px): the navbar and search bar on top, the details card or sheet. */
function streetPadding() {
  if (isPhone()) {
    return {
      top: 140,
      bottom: Math.round(window.innerHeight * DETAILS_SHEET_SHARE),
      left: 0,
      right: 0,
    }
  }
  const card = Math.min(400, window.innerWidth * 0.36) + 32
  return { top: 150, bottom: 40, left: card, right: 70 }
}

/** Text for the screen-reader status line of the results panel. */
function describeResults(
  pageData: DestinationPage | null,
  featured: boolean,
  isUpdating: boolean,
  failed: boolean,
): string {
  if (failed) return 'Destinations could not be loaded.'
  if (pageData === null) return 'Loading destinations…'
  if (isUpdating) return featured ? 'Loading featured destinations…' : 'Searching destinations…'

  const { page, limit, total } = pageData.meta
  if (total === 0) return 'No destinations found.'
  if (featured) return `Showing ${countFormat.format(total)} featured destinations`
  const first = (page - 1) * limit + 1
  const last = first + pageData.items.length - 1
  return `Showing ${countFormat.format(first)}–${countFormat.format(last)} of ${countFormat.format(total)} destinations`
}

/** A small status line (never a dark screen). */
function StatusPill({ message }: { message: string }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex justify-center">
      <p
        role="status"
        className="ui-dark rounded-full bg-surface/85 px-4 py-1.5 text-sm font-medium text-navy shadow-sm backdrop-blur-sm"
      >
        {message}
      </p>
    </div>
  )
}

/**
 * TRIPLY: HOME, Explore, the personal dashboard and the destination view on one page around
 * one 3D Earth. The Earth is created once and only changes its framing between screens; this
 * component stays the single source of truth for the screen, the search and the selection.
 */
function ExperiencePage() {
  const { state: experience, go } = useExperience()
  const mode = experience.mode
  const reducedMotion = useReducedMotion()
  const initialTripsScreen = useRef(isMyTripsScreen(experience))

  const [query, setQuery] = useState('')
  const [countryCode, setCountryCode] = useState(ALL_COUNTRIES)
  // Explore's "Saved places" filter: the results list shows the user's saved destinations.
  const [savedOnly, setSavedOnly] = useState(false)
  // A page number belongs to one combination of filters: when they change, it is page 1 again.
  const [pageState, setPageState] = useState({ filterKey: '', page: 1 })
  // The destination the user picked (known at once, before its details arrive).
  const [pickedDestination, setPickedDestination] = useState<Destination | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [level, setLevel] = useState<ExplorationLevel>(1)
  const [tilesLoading, setTilesLoading] = useState(false)
  const [rotation, setRotation] = useState<RotationState>('waiting')
  const [searchFocused, setSearchFocused] = useState(false)
  const [spaceTransition, setSpaceTransition] = useState(
    () =>
      initialTripsScreen.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  // The map under the destination view: the 3D Earth (satellite) or the street map.
  const [mapView, setMapView] = useState<MapView>('satellite')
  // The country card opened by a click on the globe (Explore only).
  const [countryCard, setCountryCard] = useState<{ code: string; name: string } | null>(null)
  // Tab, category and selected place of the details panel, for one destination.
  const [placesState, setPlacesState] = useState<{ cityId: string | null; view: PlacesView }>({
    cityId: null,
    view: OVERVIEW,
  })
  // Where the last selection came from, so closing the details can return focus there.
  const selectionSourceRef = useRef<'list' | 'globe' | 'other'>('list')
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null)
  const earthRef = useRef<EarthHandle>(null)

  // Arriving on My Trips plays the space transition; leaving it, or reduced motion, ends it.
  // Adjusted during render (React's pattern for state that follows other state), not in an effect.
  const onMyTripsScreen = isMyTripsScreen(experience)
  const [wasMyTripsScreen, setWasMyTripsScreen] = useState(onMyTripsScreen)
  if (onMyTripsScreen !== wasMyTripsScreen) {
    setWasMyTripsScreen(onMyTripsScreen)
    setSpaceTransition(onMyTripsScreen && !reducedMotion)
  }
  if (reducedMotion && spaceTransition) setSpaceTransition(false)
  // The globe is loaded lazily: a destination opened by a link waits until it exists.
  const [earthReady, setEarthReady] = useState(false)
  const attachEarth = useCallback((handle: EarthHandle | null) => {
    earthRef.current = handle
    setEarthReady(handle !== null)
  }, [])
  // The destination the camera last flew to (a link or the back button opens one by slug).
  const flownCityRef = useRef<string | null>(null)
  const favorites = useFavorites()
  const trips = useTrips()
  // After a trip is created or saved, the trips provider opens Dashboard > My trips.
  const openMyTrips = useEffectEvent(() => show({ mode: 'dashboard', section: 'trips' }))
  const { registerNavigator } = trips
  useEffect(() => registerNavigator(() => openMyTrips()), [registerNavigator])
  const favoriteItems = favorites.items
  // Saved destinations as pins on the dashboard globe (a stable list: pins are DOM elements).
  const pins = useMemo<EarthPin[]>(
    () =>
      favoriteItems === null
        ? NO_PINS
        : favoriteItems.map(({ id, name, latitude, longitude }) => ({
            id,
            name,
            latitude,
            longitude,
          })),
    [favoriteItems],
  )

  // Scratch map: the passport's countries, painted gold on the globe.
  const passport = usePassport()
  const stamps = passport.passport?.stamps
  const visitedCountries = useMemo(
    () => (stamps === undefined ? NO_CODES : stamps.map((stamp) => stamp.countryCode)),
    [stamps],
  )
  // The user's trips as glowing routes on the dashboard globe.
  const tripItems = trips.items
  const tripRoutes = useMemo<TripRoute[]>(
    () =>
      tripItems === null
        ? NO_ROUTES
        : tripItems.map((trip) => ({
            id: trip.id,
            title: trip.name,
            stops: trip.destinations.map(({ name, latitude, longitude }) => ({
              name,
              latitude,
              longitude,
            })),
          })),
    [tripItems],
  )
  const [pickedTripId, setPickedTripId] = useState<string | null>(null)
  // Until the user picks one, the trip on the road now (or the next one) glows brightest.
  const selectedTripId =
    tripItems?.some((trip) => trip.id === pickedTripId) === true
      ? pickedTripId
      : (tripItems?.find((trip) => {
          const status = tripStatus(trip)
          return status === 'ongoing' || status === 'upcoming'
        })?.id ??
        tripItems?.[0]?.id ??
        null)
  const [spinning, setSpinning] = useState(false)
  // Day & night on the Explore globe (the real sun); on unless the user switched it off.
  const [dayNight, setDayNight] = useState(isDayNightOn)
  const [spinError, setSpinError] = useState<string | null>(null)
  // Spin the World (Explore): the globe spins onto a random country and offers to plan a trip.
  const worldSpin = useSpinTheWorld(
    (code) => earthRef.current?.spinToCountry(code) ?? Promise.resolve(),
  )
  const worldSpinState = worldSpin.state
  const worldSpinning = worldSpinState.phase === 'spinning'
  const worldCountry =
    worldSpinState.phase === 'spinning' || worldSpinState.phase === 'result'
      ? worldSpinState.country
      : null
  const worldResult = worldSpinState.phase === 'result' ? worldSpinState.country : null

  // Search starts 300 ms after the user stops typing; clearing the box applies immediately.
  const typedText = cleanQuery(query)
  const debouncedText = useDebouncedValue(typedText, SEARCH_DEBOUNCE_MS)
  const searchText = typedText === '' ? '' : debouncedText
  const isTyping = searchText !== typedText

  const filterKey = `${searchText}|${countryCode}`
  const page = pageState.filterKey === filterKey ? pageState.page : 1
  const search = { query: searchText, countryCode, page }
  const featured = isFeaturedSearch(search)

  // Data from the REST API (each hook cancels its outdated requests).
  const destinations = useDestinations(search)
  const countries = useCountries()
  const citySlug = mode === 'destination' ? experience.city : null
  const details = useDestinationDetail(citySlug)
  const selectedDestination: Destination | null =
    citySlug === null
      ? null
      : pickedDestination?.id === citySlug
        ? pickedDestination
        : (details.data ?? null)
  const places = usePlaces(citySlug)
  // A new destination starts on its overview (derived: the old markers disappear at once).
  const placesView = placesState.cityId === citySlug ? placesState.view : OVERVIEW
  const placeList = places.data?.places ?? NO_PLACES
  const selectedPlace = placeList.find((item) => item.id === placesView.placeId) ?? null
  // Markers: the places listed in the Places tab (category filter), or the selected one.
  // Places without real coordinates are never drawn.
  const markerPlaces = useMemo(() => {
    if (placesView.tab !== 'places') {
      return selectedPlace !== null && hasCoordinates(selectedPlace) ? [selectedPlace] : NO_PLACES
    }
    return placeList.filter(
      (item) =>
        hasCoordinates(item) &&
        (placesView.category === null || item.category === placesView.category),
    )
  }, [placeList, placesView.tab, placesView.category, selectedPlace])

  // While a new page or search loads, the previous results stay on screen (dimmed).
  const pageData = destinations.data ?? destinations.lastData
  const shownDestinations = pageData?.items ?? []
  const isUpdating = destinations.isLoading || isTyping
  const countryOptions = countries.lastData ?? []
  const countryName = countryOptions.find((option) => option.code === countryCode)?.name

  // The street map belongs to the selected destination: no destination, no street map.
  const showStreetMap =
    mapView === 'street' && mode === 'destination' && selectedDestination !== null
  // In Explore the Earth keeps turning; it holds still only while the user types a search
  // or reads a country card. An open results panel or a country filter does not stop it.
  // Spin the World turns the globe itself and then holds it on the chosen country.
  const rotationBlocked =
    mode !== 'explore' || searchFocused || countryCard !== null || worldCountry !== null

  let heading = 'Search results'
  if (featured) heading = 'Featured destinations'
  else if (searchText === '' && countryName !== undefined)
    heading = `Destinations in ${countryName}`

  // Opened by a link or the back button: fly to the destination once its position is known.
  useEffect(() => {
    if (selectedDestination === null) {
      flownCityRef.current = null
      return
    }
    if (!earthReady || flownCityRef.current === selectedDestination.id) return
    flownCityRef.current = selectedDestination.id
    earthRef.current?.flyToCity(selectedDestination, destinationCover())
  }, [selectedDestination, earthReady])

  // A selected place on the 3D Earth: fly close to it (also after coming back from the
  // street map, which keeps the selection).
  const flownPlaceRef = useRef<string | null>(null)
  useEffect(() => {
    if (selectedPlace === null || showStreetMap) {
      flownPlaceRef.current = null
      return
    }
    if (!earthReady || flownPlaceRef.current === selectedPlace.id) return
    if (!hasCoordinates(selectedPlace)) return
    flownPlaceRef.current = selectedPlace.id
    earthRef.current?.flyToPlace(selectedPlace, destinationCover())
  }, [selectedPlace, showStreetMap, earthReady])

  // ---- Screens --------------------------------------------------------------------------

  function show(next: Partial<ExperienceState> & Pick<ExperienceState, 'mode'>) {
    setMapView('satellite')
    if (next.mode !== 'explore') {
      setCountryCard(null)
      worldSpin.reset()
    }
    go({ city: null, section: experience.section, trip: null, ...next })
  }

  function handleNavigate(target: NavTarget) {
    if (target === 'home') show({ mode: 'home' })
    else if (target === 'explore') {
      if (mode === 'explore') earthRef.current?.flyHome()
      show({ mode: 'explore' })
    } else navigateDashboard(target)
  }

  function navigateDashboard(section: DashboardSection) {
    show({ mode: 'dashboard', section })
  }

  /** HOME search: Explore opens with the results of that search. */
  function handleHomeSearch(text: string) {
    setQuery(text)
    setCountryCode(ALL_COUNTRIES)
    setPanelOpen(true)
    show({ mode: 'explore' })
  }

  /** "Plan a trip": choosing a destination is the first step, so Explore opens with the search ready. */
  function handlePlanTrip() {
    setPanelOpen(true)
    show({ mode: 'explore' })
    requestAnimationFrame(() => document.getElementById(SEARCH_INPUT_ID)?.focus())
  }

  // Escape in Explore (nothing else open) goes back to HOME.
  useEffect(() => {
    if (mode !== 'explore') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || panelOpen) return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return
      if (document.querySelector('[role="menu"]') !== null) return
      go({ mode: 'home', city: null, section: experience.section, trip: null })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode, panelOpen, go, experience.section])

  // ---- Every change of search, country or city goes through these handlers ---------------

  /** Country from the filter, a "Countries" search result or a click on the globe. */
  function selectCountry(code: string, clearQuery: boolean) {
    if (countryCard !== null && countryCard.code !== code) setCountryCard(null)
    setCountryCode(code)
    if (clearQuery) setQuery('')
    // Keep the globe and the filter in step: a chosen country is always shown.
    if (code !== ALL_COUNTRIES) earthRef.current?.flyToCountry(code)
  }

  function handleCountryResult(code: string) {
    selectCountry(code, true)
    setPanelOpen(!isPhone())
  }

  /** A click on a country: its card opens at once (replacing a city card) and the camera flies there. */
  function handleCountryPickOnGlobe(code: string | null, name: string) {
    if (code === null) return
    worldSpin.reset()
    if (countryOptions.some((option) => option.code === code)) {
      selectCountry(code, true)
    } else {
      // A country without TRIPLY destinations: show it, but there is nothing to filter by.
      earthRef.current?.flyToCountry(code)
    }
    setCountryCard({ code, name })
    setPanelOpen(false)
    if (mode !== 'explore') show({ mode: 'explore' })
  }

  function selectDestination(destination: Destination, source: 'list' | 'globe' | 'other') {
    selectionSourceRef.current = source
    setPickedDestination(destination)
    setPanelOpen(false)
    flownCityRef.current = destination.id
    earthRef.current?.flyToCity(destination, destinationCover())
    show({ mode: 'destination', city: destination.id })
  }

  /** "Spin the globe": the Earth spins while the server picks a destination, then flies there. */
  async function handleSpin() {
    // One globe animation at a time: Spin the World may be turning the Earth already.
    if (spinning || worldSpinning) return
    setSpinning(true)
    setSpinError(null)
    try {
      const [destination] = await Promise.all([
        fetchRandomDestination(),
        earthRef.current?.spin() ?? Promise.resolve(),
      ])
      selectDestination(destination, 'other')
    } catch {
      setSpinError('The globe could not pick a destination. Please try again.')
    } finally {
      setSpinning(false)
    }
  }

  /** "Spin the World": the result card replaces a country card; the phone's results sheet closes. */
  function handleSpinTheWorld() {
    if (spinning) return
    setSpinError(null)
    setCountryCard(null)
    if (isPhone()) setPanelOpen(false)
    worldSpin.spin(countryOptions)
  }

  /**
   * "Plan This Trip": My Trips opens with the existing trip planner, prefilled with the
   * country and its suggested cities. Nothing is saved until the user creates the trip.
   */
  function handlePlanSpunTrip(cities: Destination[]) {
    if (worldResult === null) return
    const request = spinTripRequest(worldResult, cities)
    show({ mode: 'dashboard', section: 'trips' })
    trips.openPlanner(request)
  }

  function handleReset() {
    setQuery('')
    setCountryCode(ALL_COUNTRIES)
    // The Reset button disappears with the empty state: keep focus in a sensible place.
    document.getElementById(SEARCH_INPUT_ID)?.focus()
  }

  function handleResetView() {
    setCountryCard(null)
    setCountryCode(ALL_COUNTRIES)
    if (mode === 'destination') show({ mode: 'explore' })
    else earthRef.current?.flyHome()
  }

  function handlePageChange(nextPage: number) {
    setPageState({ filterKey, page: nextPage })
    // Bring keyboard and screen reader users back to the top of the new page.
    resultsHeadingRef.current?.focus()
  }

  function handlePlacesView(view: PlacesView) {
    setPlacesState({ cityId: citySlug, view })
  }

  /** A place marker (on either map): select it, in the Places tab. */
  function handlePlacePick(id: string) {
    const picked = placeList.find((item) => item.id === id)
    if (picked === undefined) return
    const category =
      placesView.category === null || placesView.category === picked.category
        ? placesView.category
        : null
    handlePlacesView({ tab: 'places', category, placeId: id })
  }

  function handleCloseDetails() {
    const closedId = selectedDestination?.id
    show({ mode: 'explore' })
    // Return focus to whatever opened the details: the result row, or the Earth.
    requestAnimationFrame(() => {
      if (selectionSourceRef.current === 'globe') {
        earthRef.current?.focus()
        return
      }
      const row = document.getElementById(`destination-${closedId}-button`)
      const rowIsVisible = row !== null && row.offsetParent !== null
      ;(rowIsVisible ? row : document.getElementById(SEARCH_INPUT_ID))?.focus()
    })
  }

  let results
  if (destinations.error !== null) {
    results = <DestinationErrorState error={destinations.error} onRetry={destinations.retry} />
  } else if (pageData === null || (isUpdating && shownDestinations.length === 0)) {
    results = <DestinationListSkeleton />
  } else if (shownDestinations.length === 0) {
    results = <DestinationEmptyState onReset={handleReset} />
  } else {
    results = (
      <div
        aria-busy={isUpdating}
        className={`transition-opacity ${isUpdating ? 'opacity-60' : ''}`}
      >
        <DestinationResultsList
          destinations={shownDestinations}
          selectedDestinationId={selectedDestination?.id ?? null}
          onSelectDestination={(destination) => selectDestination(destination, 'list')}
        />
      </div>
    )
  }

  const exploring = mode === 'explore' || mode === 'destination'

  return (
    <div
      className="fixed inset-0 overflow-hidden text-navy"
      data-mode={mode}
      data-theme={mode === 'explore' ? 'dark' : 'light'}
    >
      <BackgroundScene mode={mode} />

      <ErrorBoundary
        name="The 3D Earth"
        fallback={<StatusPill message="The 3D Earth could not be loaded." />}
      >
        <Suspense fallback={<StatusPill message="Loading the Earth…" />}>
          <EarthViewer
            ref={attachEarth}
            mode={mode}
            dayNight={dayNight}
            pins={pins}
            visitedCountries={visitedCountries}
            tripRoutes={tripRoutes}
            selectedTripId={selectedTripId}
            places={mode === 'destination' ? markerPlaces : NO_PLACES}
            selectedPlaceId={selectedPlace?.id ?? null}
            onPlacePick={handlePlacePick}
            onPinPick={(pin) => {
              const destination = favoriteItems?.find((item) => item.id === pin.id)
              if (destination !== undefined) selectDestination(destination, 'other')
            }}
            onActivate={() => show({ mode: 'explore' })}
            countries={countryOptions}
            selectedCountryCode={
              countryCard?.code ??
              worldResult?.code ??
              (countryCode === ALL_COUNTRIES ? null : countryCode)
            }
            selectedDestination={selectedDestination}
            onCountryPick={handleCountryPickOnGlobe}
            onCityPick={(destination) => selectDestination(destination, 'globe')}
            onLevelChange={setLevel}
            onTilesLoadingChange={setTilesLoading}
            onRotationChange={setRotation}
            rotationBlocked={rotationBlocked}
            suspended={showStreetMap}
          />
        </Suspense>
      </ErrorBoundary>

      <ForegroundScene mode={mode} />

      {showStreetMap && (
        <ErrorBoundary
          name="The street map"
          fallback={<StatusPill message="The street map could not be loaded." />}
        >
          <Suspense fallback={<StatusPill message="Loading the street map…" />}>
            <StreetMap
              destination={selectedDestination}
              places={markerPlaces}
              selectedPlace={selectedPlace}
              onPlacePick={handlePlacePick}
              padding={streetPadding}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      <Navbar
        mode={mode}
        section={experience.section}
        onNavigate={handleNavigate}
        midnight={mode === 'dashboard'}
        renderAccount={(variant) => (
          <AccountMenu variant={variant} onOpenSection={navigateDashboard} />
        )}
      />

      {spaceTransition && isMyTripsScreen(experience) && (
        <SpaceTransition onComplete={() => setSpaceTransition(false)} />
      )}

      {mode === 'home' && (
        <HomeHero
          onSearch={handleHomeSearch}
          onPlanTrip={handlePlanTrip}
          onSpin={() => void handleSpin()}
          spinning={spinning}
        />
      )}

      {spinError !== null && (mode === 'home' || mode === 'explore') && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4">
          <p
            role="alert"
            className="ui-dark ui-dark-glass pointer-events-auto rounded-full bg-surface px-4 py-2 text-sm font-semibold text-rose-900 shadow-lg"
          >
            {spinError}
          </p>
        </div>
      )}

      {mode === 'dashboard' && (
        <DashboardView
          section={experience.section}
          tripId={experience.trip}
          onOpenTrip={(tripId) => show({ mode: 'dashboard', section: 'trips', trip: tripId })}
          onCloseTrip={() => show({ mode: 'dashboard', section: 'trips' })}
          onOpenDestination={(destination) => selectDestination(destination, 'other')}
          onExplore={() => show({ mode: 'explore' })}
          onSelectTrip={setPickedTripId}
          countries={countryOptions}
          invite={experience.invite === true}
          transitionComplete={!spaceTransition}
          onJoinedTrip={(tripId) =>
            // Replaces the invitation page in the history: Back does not return to a used link.
            go({ mode: 'dashboard', city: null, section: 'trips', trip: tripId }, { replace: true })
          }
        />
      )}

      {/* Hidden (not unmounted) outside Explore: search text, page and focus targets stay. */}
      <div
        className="contents"
        hidden={!exploring}
        onFocus={() => setSearchFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSearchFocused(false)
        }}
      >
        {exploring && (
          <SearchPanel
            query={query}
            countryCode={countryCode}
            countryOptions={countryOptions}
            countriesStatus={
              countries.error !== null ? 'error' : countries.data !== null ? 'ready' : 'loading'
            }
            open={panelOpen}
            heading={savedOnly ? 'Saved places' : heading}
            headingRef={resultsHeadingRef}
            status={
              savedOnly
                ? savedStatus(
                    favorites.items,
                    favorites.items === null
                      ? 0
                      : filterSaved(favorites.items, query, countryCode).length,
                  )
                : describeResults(pageData, featured, isUpdating, destinations.error !== null)
            }
            scope={{
              saved: savedOnly,
              savedCount: favorites.items?.length ?? null,
              onChange: setSavedOnly,
            }}
            notice={
              isMockApiEnabled && (
                <p className="rounded-lg bg-amber-200 px-3 py-2 text-sm text-amber-950">
                  Offline mode: showing the bundled sample data, not the live catalog.
                </p>
              )
            }
            onQueryChange={setQuery}
            onCountryChange={(code) => selectCountry(code, false)}
            onCountryResult={handleCountryResult}
            onRetryCountries={countries.retry}
            onOpenChange={setPanelOpen}
          >
            {savedOnly ? (
              <SavedPlacesResults
                query={query}
                countryCode={countryCode}
                selectedId={selectedDestination?.id ?? null}
                onSelect={(destination) => selectDestination(destination, 'list')}
                onOpenCollection={() => show({ mode: 'dashboard', section: 'saved' })}
              />
            ) : (
              results
            )}
            {!savedOnly &&
              destinations.error === null &&
              pageData !== null &&
              pageData.meta.totalPages > 1 && (
                <DestinationPagination
                  page={pageData.meta.page}
                  totalPages={pageData.meta.totalPages}
                  isLoading={isUpdating}
                  onPageChange={handlePageChange}
                />
              )}
          </SearchPanel>
        )}
      </div>

      {exploring && !showStreetMap && (
        <MapControls
          level={level}
          tilesLoading={tilesLoading}
          rotation={rotation}
          showRotation={mode === 'explore'}
          onToggleRotation={() => earthRef.current?.toggleRotation()}
          onZoomIn={() => earthRef.current?.zoomIn()}
          onZoomOut={() => earthRef.current?.zoomOut()}
          onResetNorth={() => earthRef.current?.resetNorth()}
          onResetView={handleResetView}
          onSpin={mode === 'explore' ? () => void handleSpin() : undefined}
          spinning={spinning}
          dayNight={dayNight}
          onToggleDayNight={
            mode === 'explore'
              ? () => {
                  rememberDayNight(!dayNight)
                  setDayNight(!dayNight)
                }
              : undefined
          }
        />
      )}

      {mode === 'explore' && (
        <SpinTheWorldButton
          spinning={worldSpinning}
          disabled={spinning}
          onSpin={handleSpinTheWorld}
          hideOnPhone={panelOpen || countryCard !== null || worldResult !== null}
        />
      )}

      {mode === 'explore' && (
        <p role="status" className="sr-only">
          {worldSpinning
            ? 'Spinning the world…'
            : worldResult !== null
              ? `The globe stopped on ${worldResult.name}.`
              : ''}
        </p>
      )}

      {mode === 'explore' && worldSpinState.phase === 'error' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4">
          <p
            role="alert"
            className="ui-dark ui-dark-glass pointer-events-auto rounded-full bg-surface px-4 py-2 text-sm font-semibold text-rose-900 shadow-lg"
          >
            {worldSpinState.message}
          </p>
        </div>
      )}

      {mode === 'explore' && countryCard === null && worldCountry !== null && (
        <div
          data-earth-obstacle=""
          hidden={worldResult === null}
          className="fixed inset-x-0 bottom-0 z-30 flex max-h-[60dvh] flex-col p-2 sm:absolute sm:inset-x-auto sm:top-[5.75rem] sm:bottom-auto sm:left-4 sm:max-h-[calc(100dvh-6.75rem)] sm:w-[min(36vw,25rem)] sm:min-w-[21rem] sm:p-0"
        >
          <SpinResultCard
            key={worldCountry.code}
            country={worldCountry}
            revealed={worldResult !== null}
            onPlan={handlePlanSpunTrip}
            onSpinAgain={handleSpinTheWorld}
            onClose={() => {
              worldSpin.reset()
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>('[data-spin-world]')?.focus(),
              )
            }}
          />
        </div>
      )}

      {mode === 'explore' && countryCard !== null && (
        <div
          data-earth-obstacle=""
          className="fixed inset-x-0 bottom-0 z-30 flex max-h-[60dvh] flex-col p-2 sm:absolute sm:inset-x-auto sm:top-[5.75rem] sm:bottom-auto sm:left-4 sm:max-h-[calc(100dvh-6.75rem)] sm:w-[min(36vw,25rem)] sm:min-w-[21rem] sm:p-0"
        >
          <CountryPanel
            code={countryCard.code}
            name={countryCard.name}
            onClose={() => setCountryCard(null)}
            onOpenCity={(destination) => selectDestination(destination, 'other')}
          />
        </div>
      )}

      {mode === 'destination' && citySlug !== null && (
        <div
          data-earth-obstacle=""
          className="fixed inset-x-0 bottom-0 z-30 flex max-h-[60dvh] flex-col p-2 sm:absolute sm:inset-x-auto sm:top-[5.75rem] sm:bottom-auto sm:left-4 sm:max-h-[calc(100dvh-6.75rem)] sm:w-[min(36vw,25rem)] sm:min-w-[21rem] sm:p-0"
        >
          <DestinationPanel
            destinationId={citySlug}
            summary={selectedDestination}
            detail={details.data}
            error={details.error}
            onRetry={details.retry}
            onClose={handleCloseDetails}
            places={places}
            view={placesView}
            onViewChange={handlePlacesView}
            mapView={showStreetMap ? 'street' : 'satellite'}
            onToggleMapView={() => setMapView(showStreetMap ? 'satellite' : 'street')}
          />
        </div>
      )}
    </div>
  )
}

export default ExperiencePage

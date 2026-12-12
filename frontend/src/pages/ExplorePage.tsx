import { useRef, useState } from 'react'
import DestinationDetails from '../features/destinations/components/DestinationDetails.tsx'
import DestinationEmptyState from '../features/destinations/components/DestinationEmptyState.tsx'
import DestinationFilters from '../features/destinations/components/DestinationFilters.tsx'
import DestinationList from '../features/destinations/components/DestinationList.tsx'
import {
  ALL_COUNTRIES,
  filterDestinations,
  getCountryOptions,
} from '../features/destinations/filtering.ts'
import type { Destination } from '../features/destinations/types.ts'
import GlobePanel from '../features/globe/components/GlobePanel.tsx'
import destinationsData from '../mocks/destinations.json'

// Local mock data for now. Later this will come from the backend REST API.
const destinations: Destination[] = destinationsData
const countryOptions = getCountryOptions(destinations)

const GLOBE_ID = 'destination-globe'

function ExplorePage() {
  // The only state: what the user typed, chose and selected.
  const [query, setQuery] = useState('')
  const [countryCode, setCountryCode] = useState(ALL_COUNTRIES)
  const [selectedDestinationId, setSelectedDestinationId] = useState<string | null>(null)
  // Where the last selection came from, so closing the details can return focus there.
  // A ref, not state: it never changes what is drawn on screen.
  const selectionSourceRef = useRef<'list' | 'globe'>('list')

  // Derived on every render from the data and the state above (never stored in state).
  const visibleDestinations = filterDestinations(destinations, query, countryCode)
  const selectedDestination =
    destinations.find((destination) => destination.id === selectedDestinationId) ?? null

  // Called whenever the filters change. If the selected city is filtered out,
  // the selection is cleared here, in the event handler, instead of in a useEffect.
  function updateFilters(nextQuery: string, nextCountryCode: string) {
    setQuery(nextQuery)
    setCountryCode(nextCountryCode)

    const selectionStillVisible = filterDestinations(destinations, nextQuery, nextCountryCode).some(
      (destination) => destination.id === selectedDestinationId,
    )
    if (!selectionStillVisible) {
      setSelectedDestinationId(null)
    }
  }

  // The list and the globe share the same selection state; only the focus target differs.
  function handleSelectFromList(id: string) {
    selectionSourceRef.current = 'list'
    setSelectedDestinationId(id)
  }

  function handleSelectFromGlobe(id: string) {
    selectionSourceRef.current = 'globe'
    setSelectedDestinationId(id)
  }

  function handleCloseDetails() {
    const closedId = selectedDestinationId
    setSelectedDestinationId(null)
    // Return keyboard focus to whatever opened the details: the card button or the globe.
    const focusTarget =
      selectionSourceRef.current === 'globe'
        ? document.getElementById(GLOBE_ID)
        : document.getElementById(`destination-${closedId}-button`)
    focusTarget?.focus()
  }

  return (
    <div className="flex flex-col gap-12">
      {/* Mobile: one column in source order. Desktop: controls on the left, globe on the right. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-8">
        <header className="flex flex-col gap-2 lg:col-start-1">
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">
            Explore destinations
          </h1>
          <p className="text-lg text-stone-600">
            Find a city and start imagining your next journey.
          </p>
        </header>

        <div className="flex flex-col gap-4 lg:col-start-1">
          <DestinationFilters
            query={query}
            countryCode={countryCode}
            countryOptions={countryOptions}
            onQueryChange={(nextQuery) => updateFilters(nextQuery, countryCode)}
            onCountryChange={(nextCountryCode) => updateFilters(query, nextCountryCode)}
          />
          {/* role="status" makes screen readers announce the new count after each change. */}
          <p role="status" className="text-sm text-stone-600">
            Showing {visibleDestinations.length} of {destinations.length} destinations
          </p>
        </div>

        {/* Fixed height, placed in rows 1–3 of the right column: selecting a city never moves it. */}
        <div className="aspect-square w-full sm:aspect-[4/3] lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:aspect-auto lg:h-[min(78vh,46rem)]">
          <GlobePanel
            id={GLOBE_ID}
            destinations={visibleDestinations}
            selectedDestinationId={selectedDestinationId}
            onSelectDestination={handleSelectFromGlobe}
          />
        </div>

        {selectedDestination && (
          <div className="lg:col-start-1 lg:row-start-3">
            <DestinationDetails destination={selectedDestination} onClose={handleCloseDetails} />
          </div>
        )}
      </div>

      <section aria-labelledby="results-heading" className="flex flex-col gap-4">
        <h2 id="results-heading" className="text-xl font-semibold text-stone-900">
          Destinations
        </h2>

        {visibleDestinations.length > 0 ? (
          <DestinationList
            destinations={visibleDestinations}
            selectedDestinationId={selectedDestinationId}
            onSelectDestination={handleSelectFromList}
          />
        ) : (
          <DestinationEmptyState onReset={() => updateFilters('', ALL_COUNTRIES)} />
        )}
      </section>
    </div>
  )
}

export default ExplorePage

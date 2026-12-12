import { useRef } from 'react'
import { ALL_COUNTRIES } from '../filtering.ts'
import type { CountryOption } from '../types.ts'

interface DestinationFiltersProps {
  query: string
  countryCode: string
  countryOptions: CountryOption[]
  onQueryChange: (query: string) => void
  onCountryChange: (countryCode: string) => void
}

function DestinationFilters({
  query,
  countryCode,
  countryOptions,
  onQueryChange,
  onCountryChange,
}: DestinationFiltersProps) {
  const searchInputRef = useRef<HTMLInputElement>(null)

  function handleClearSearch() {
    onQueryChange('')
    // Keep the keyboard user in the search box after clearing it.
    searchInputRef.current?.focus()
  }

  return (
    <form
      role="search"
      // Results update while typing, so pressing Enter must not reload the page.
      onSubmit={(event) => event.preventDefault()}
      // @container: the two fields sit side by side only when the form itself is wide enough
      // (it is narrow in the desktop sidebar but wide on tablets).
      className="@container rounded-2xl border border-stone-200 bg-stone-50 p-4 sm:p-6"
    >
      <div className="grid gap-4 @lg:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="flex flex-col gap-2">
          <label htmlFor="destination-search" className="text-sm font-medium text-stone-700">
            Search by city or country
          </label>
          <div className="relative">
            <input
              ref={searchInputRef}
              id="destination-search"
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="e.g. Tokyo or Japan"
              autoComplete="off"
              className="h-12 w-full rounded-xl border border-stone-300 bg-white pr-24 pl-4 text-base text-stone-900 placeholder:text-stone-500 [&::-webkit-search-cancel-button]:appearance-none"
            />
            {query !== '' && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="absolute top-2 right-2 h-8 rounded-lg px-4 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="destination-country" className="text-sm font-medium text-stone-700">
            Country
          </label>
          <select
            id="destination-country"
            value={countryCode}
            onChange={(event) => onCountryChange(event.target.value)}
            className="h-12 w-full rounded-xl border border-stone-300 bg-white px-4 text-base text-stone-900"
          >
            <option value={ALL_COUNTRIES}>All countries</option>
            {countryOptions.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </form>
  )
}

export default DestinationFilters

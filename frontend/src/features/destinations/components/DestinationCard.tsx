import type { Destination } from '../types.ts'

interface DestinationCardProps {
  destination: Destination
  isSelected: boolean
  onSelect: () => void
}

function DestinationCard({ destination, isSelected, onSelect }: DestinationCardProps) {
  const { id, name, country, description } = destination

  return (
    <article
      className={`flex h-full flex-col gap-4 rounded-2xl border bg-stone-50 p-6 transition-colors ${
        isSelected
          ? 'border-teal-700 ring-2 ring-teal-700'
          : 'border-stone-200 hover:border-stone-300'
      }`}
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-stone-900">{name}</h3>
          <p className="text-sm text-stone-600">{country}</p>
        </div>
        {/* Selection is shown as text too, not only as a border colour. */}
        {isSelected && (
          <span className="shrink-0 rounded-full bg-teal-700 px-2 py-1 text-xs font-medium text-stone-50">
            Selected
          </span>
        )}
      </header>

      <p className="line-clamp-3 text-sm leading-6 text-stone-700">{description}</p>

      <button
        id={`destination-${id}-button`}
        type="button"
        onClick={onSelect}
        className="mt-auto h-10 self-start rounded-xl border border-stone-300 px-4 text-sm font-medium text-stone-900 hover:border-teal-700 hover:text-teal-800"
      >
        View details<span className="sr-only"> for {name}</span>
      </button>
    </article>
  )
}

export default DestinationCard

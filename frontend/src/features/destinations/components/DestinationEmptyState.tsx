interface DestinationEmptyStateProps {
  onReset: () => void
}

function DestinationEmptyState({ onReset }: DestinationEmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-stone-300 px-6 py-12 text-center">
      <h3 className="text-lg font-semibold text-stone-900">No destinations found</h3>
      <p className="max-w-sm text-stone-600">
        Try another city or country name, choose a different country, or reset the filters to see
        every destination.
      </p>
      <button
        type="button"
        onClick={onReset}
        className="h-10 rounded-xl bg-teal-700 px-4 text-sm font-medium text-stone-50 hover:bg-teal-800"
      >
        Reset filters
      </button>
    </div>
  )
}

export default DestinationEmptyState

interface DestinationEmptyStateProps {
  onReset: () => void
}

function DestinationEmptyState({ onReset }: DestinationEmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-sky-deep px-4 py-6 text-center">
      <h3 className="text-base font-semibold text-ink">No destinations found</h3>
      <p className="max-w-sm text-sm text-ink-muted">
        Check the spelling, try another city or country name, or reset the filters to return to the
        featured destinations.
      </p>
      <button
        type="button"
        onClick={onReset}
        className="h-10 rounded-full bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-strong"
      >
        Reset filters
      </button>
    </div>
  )
}

export default DestinationEmptyState

interface DestinationPaginationProps {
  page: number
  totalPages: number
  /** True while the next page is loading: the buttons wait instead of queueing clicks. */
  isLoading: boolean
  onPageChange: (page: number) => void
}

const buttonClass =
  'h-10 rounded-full border border-ink/15 bg-surface px-4 text-sm font-semibold text-navy hover:border-accent hover:text-brand-text disabled:cursor-not-allowed disabled:border-ink/10 disabled:text-ink-muted/60 disabled:hover:border-ink/10 disabled:hover:text-ink-muted/60'

/** Previous / Next navigation using the page numbers from the server's metadata. */
function DestinationPagination({
  page,
  totalPages,
  isLoading,
  onPageChange,
}: DestinationPaginationProps) {
  return (
    <nav aria-label="Destination pages" className="flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1 || isLoading}
        className={buttonClass}
      >
        <span aria-hidden="true">← </span>Previous<span className="sr-only"> page</span>
      </button>
      <p className="text-sm text-ink-muted">
        Page <span className="font-semibold text-ink">{page}</span> of{' '}
        <span className="font-semibold text-ink">{totalPages}</span>
      </p>
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages || isLoading}
        className={buttonClass}
      >
        Next<span className="sr-only"> page</span>
        <span aria-hidden="true"> →</span>
      </button>
    </nav>
  )
}

export default DestinationPagination

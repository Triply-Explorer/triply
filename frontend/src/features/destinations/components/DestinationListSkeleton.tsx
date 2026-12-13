const PLACEHOLDER_COUNT = 6

/** Placeholder rows with the same height as the real result rows (no layout jump). */
function DestinationListSkeleton() {
  return (
    <ul aria-hidden="true" className="flex flex-col gap-1">
      {Array.from({ length: PLACEHOLDER_COUNT }, (_, index) => (
        <li
          key={index}
          className="flex h-14 items-center gap-3 rounded-xl px-2.5 motion-safe:animate-pulse"
        >
          <div className="size-9 shrink-0 rounded-full bg-ink/10" />
          {/* Clearly visible grey bars on the light panel. */}
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-3.5 w-1/2 rounded bg-ink/20" />
            <div className="h-3 w-1/3 rounded bg-ink/15" />
          </div>
        </li>
      ))}
    </ul>
  )
}

export default DestinationListSkeleton

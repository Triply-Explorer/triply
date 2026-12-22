import { mjPrimary, PlaneGlyph } from '../trips/pages/midnightUi.tsx'
import { MAP_FRAME } from './format.ts'

/** Signed out: what My World is, and a way in. */
export function WorldSignedOut({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section className="mt-blank mt-rise relative isolate overflow-hidden rounded-[2rem] px-6 py-16 sm:px-14 sm:py-24">
      <PlaneGlyph className="mt-plane absolute top-[18%] right-[12%] size-9 text-[#FF9A52]" />
      <div className="flex max-w-xl flex-col items-start gap-5">
        <h2 className="mt-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1] font-medium text-[#F4F7FC]">
          Your world, <span className="mt-italic text-[#FFB27A]">stamped</span>
        </h2>
        <p className="max-w-md text-base leading-7 text-[#C9D3E1] sm:text-lg">
          Sign in to collect a stamp for every country you visit and see your journeys on one map.
        </p>
        <button type="button" onClick={onSignIn} className={mjPrimary}>
          Sign in
        </button>
      </div>
    </section>
  )
}

const block = 'rounded-full bg-white/[0.06]'

/**
 * Loading: the page's own shapes (heading, the open passport, the map, the timeline) in
 * outline, so nothing moves when the content arrives. Screen readers hear one status line.
 */
export function WorldSkeleton() {
  return (
    <>
      <p role="status" className="sr-only">
        Loading your world…
      </p>
      <div aria-hidden="true" className="flex flex-col gap-14 motion-safe:animate-pulse sm:gap-20">
        <div className="flex flex-col gap-4">
          <span className={`${block} h-3 w-24`} />
          <span className={`${block} h-12 w-[min(34rem,85%)] rounded-2xl sm:h-16`} />
          <span className={`${block} h-4 w-[min(22rem,70%)]`} />
        </div>
        <div className="grid grid-cols-1 overflow-hidden rounded-[1.75rem] bg-white/[0.04] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <div className="flex flex-col gap-6 p-6 sm:p-8">
            <span className={`${block} h-9 w-48 rounded-xl`} />
            <span className={`${block} h-24 w-full rounded-2xl`} />
            <span className={`${block} h-11 w-full`} />
            <span className={`${block} h-11 w-full`} />
          </div>
          <div className="hidden grid-cols-4 gap-4 p-6 lg:grid">
            {Array.from({ length: 8 }, (_, index) => (
              <span key={index} className="aspect-square rounded-full bg-white/[0.05]" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <span className={`${block} h-3 w-28`} />
          <span className={`${block} h-10 w-[min(26rem,80%)] rounded-2xl`} />
          <div className="@container">
            <div className={`${MAP_FRAME} bg-white/[0.04]`} />
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <span className={`${block} h-24 w-full rounded-[1.25rem]`} />
          <span className={`${block} h-24 w-full rounded-[1.25rem]`} />
        </div>
      </div>
    </>
  )
}

/**
 * The page's one error message: says which part did not load and retries only that part. The
 * rest of the page stays usable with what did load.
 */
export function WorldErrorBanner({
  passportFailed,
  tripsFailed,
  onRetry,
}: {
  passportFailed: boolean
  tripsFailed: boolean
  onRetry: () => void
}) {
  if (!passportFailed && !tripsFailed) return null
  const what =
    passportFailed && tripsFailed
      ? 'Your passport and your trips'
      : passportFailed
        ? 'Your passport'
        : 'Your trips'
  return (
    <div
      role="alert"
      className="mw-panel flex flex-col items-start gap-3 rounded-[1.4rem] px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm leading-6 text-[#F4F7FC]">
        <span className="font-bold text-rose-300">{what} could not be loaded.</span>{' '}
        <span className="text-[#C9D3E1]">
          What is shown below may be incomplete. Check your connection and try again.
        </span>
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mj-btn-glass inline-flex h-10 shrink-0 items-center justify-center rounded-full px-4 text-sm font-bold text-[#F4F7FC]"
      >
        Try again
      </button>
    </div>
  )
}

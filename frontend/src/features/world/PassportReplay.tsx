import { type KeyboardEvent, type Ref, useEffect, useRef } from 'react'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  PauseIcon,
  PlayIcon,
} from '../../components/icons.tsx'
import type { PassportStamp } from '../passport/types.ts'
import { readableDate } from './format.ts'
import { WorldStamp } from './WorldStamp.tsx'

const control =
  'mt-chip mt-chip-button flex size-11 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-40'

/**
 * Passport Replay's player, under the map: the stop on screen (its stamp pressed in again, the
 * country and the visit date), play / pause, previous / next, and every dated stop as a button
 * (arrow keys, Home and End move between them). Stamps without a visit date are listed apart,
 * under "Visit date unknown": they have no place in the order.
 */
export function PassportReplay({
  ref,
  dated,
  undated,
  index,
  playing,
  onGo,
  onPlayPause,
  onExit,
}: {
  ref?: Ref<HTMLElement>
  dated: PassportStamp[]
  undated: PassportStamp[]
  /** The stop on screen (an index into `dated`). */
  index: number
  playing: boolean
  onGo: (index: number) => void
  onPlayPause: () => void
  onExit: () => void
}) {
  const stopsRef = useRef<HTMLOListElement>(null)
  const current = dated[index] ?? null
  const last = dated.length - 1

  // Keeps the stop on screen in view inside the strip (without moving the page).
  useEffect(() => {
    const list = stopsRef.current
    const item = list?.children[index] as HTMLElement | undefined
    if (list === null || item === undefined) return
    const left = item.offsetLeft - list.clientWidth / 2 + item.clientWidth / 2
    list.scrollTo({ left: Math.max(0, left), behavior: 'auto' })
  }, [index])

  function focusStop(next: number) {
    onGo(next)
    const button = stopsRef.current?.children[next]?.querySelector('button')
    button?.focus()
  }

  function onStopsKey(event: KeyboardEvent<HTMLOListElement>) {
    const moves: Record<string, number> = {
      ArrowRight: Math.min(last, index + 1),
      ArrowLeft: Math.max(0, index - 1),
      Home: 0,
      End: last,
    }
    const next = moves[event.key]
    if (next === undefined) return
    event.preventDefault()
    focusStop(next)
  }

  return (
    <section
      ref={ref}
      aria-label="Passport Replay"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onExit()
        }
      }}
      className="mw-panel mw-panel-in flex scroll-mb-6 flex-col gap-4 rounded-[1.6rem] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          {current !== null ? (
            <span
              key={`press-${current.countryCode}`}
              className="mw-paper mw-replay-stamp flex size-[5.4rem] shrink-0 items-center justify-center rounded-2xl sm:size-[6.2rem]"
            >
              <span className="mw-press block">
                <WorldStamp stamp={current} size="sm" />
              </span>
            </span>
          ) : (
            <span
              aria-hidden="true"
              className="flex size-[5.4rem] shrink-0 items-center justify-center rounded-2xl bg-white/5 text-[#9AAAC0] sm:size-[6.2rem]"
            >
              <PlayIcon className="size-6" />
            </span>
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-[0.66rem] font-extrabold tracking-[0.24em] text-[#FF9A52] uppercase">
              {current !== null ? `Stop ${index + 1} of ${dated.length}` : 'Passport Replay'}
            </p>
            {current !== null ? (
              <>
                <p className="mt-display truncate text-[1.6rem] leading-tight text-[#F4F7FC] sm:text-[1.9rem]">
                  {current.country}
                </p>
                <p className="text-sm font-semibold text-[#FFD2AD]">
                  First visited {readableDate(current.firstVisitedOn ?? '')}
                </p>
              </>
            ) : (
              <p className="max-w-md text-sm leading-6 text-[#C9D3E1]">
                None of your stamps has a visit date yet, so there is nothing to replay in order.
                Stamps with a first-visit date join the replay.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="-mt-1 -mr-1 flex size-10 shrink-0 items-center justify-center rounded-full text-[#9AAAC0] hover:bg-white/10 hover:text-[#F4F7FC]"
        >
          <CloseIcon className="size-4.5" />
          <span className="sr-only">Exit replay</span>
        </button>
      </div>

      {/* Read out as the replay moves on. */}
      <p role="status" className="sr-only">
        {current !== null
          ? `Stop ${index + 1} of ${dated.length}: ${current.country}, first visited ${readableDate(current.firstVisitedOn ?? '')}`
          : ''}
      </p>

      {dated.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onGo(index - 1)}
              disabled={index <= 0}
              className={control}
            >
              <ArrowLeftIcon className="size-4.5" strokeWidth="2.4" />
              <span className="sr-only">Previous stop</span>
            </button>
            <button
              type="button"
              onClick={onPlayPause}
              className="mj-btn-primary flex size-12 shrink-0 items-center justify-center rounded-full text-white"
            >
              {playing ? <PauseIcon className="size-5" /> : <PlayIcon className="size-5" />}
              <span className="sr-only">{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => onGo(index + 1)}
              disabled={index >= last}
              className={control}
            >
              <ArrowRightIcon className="size-4.5" strokeWidth="2.4" />
              <span className="sr-only">Next stop</span>
            </button>
          </div>
          <ol
            ref={stopsRef}
            aria-label="Stops by visit date"
            onKeyDown={onStopsKey}
            className="flex min-w-0 flex-1 [scrollbar-width:thin] gap-1.5 overflow-x-auto pb-1"
          >
            {dated.map((stamp, at) => {
              const on = at === index
              const seen = at < index
              return (
                <li key={stamp.countryCode} className="shrink-0">
                  <button
                    type="button"
                    aria-current={on ? 'step' : undefined}
                    tabIndex={on ? 0 : -1}
                    onClick={() => onGo(at)}
                    className={`flex h-12 flex-col items-start justify-center rounded-xl px-3 text-left transition-colors motion-reduce:transition-none ${
                      on
                        ? 'bg-[#FF9A52] text-[#1d1611]'
                        : seen
                          ? 'bg-white/10 text-[#F4F7FC] hover:bg-white/15'
                          : 'bg-white/[0.04] text-[#9AAAC0] hover:bg-white/10'
                    }`}
                  >
                    <span className="text-[0.8rem] leading-tight font-extrabold">
                      {stamp.countryCode}
                      <span className="sr-only">, {stamp.country}</span>
                    </span>
                    <span className="text-[0.68rem] leading-tight font-semibold whitespace-nowrap tabular-nums">
                      {readableDate(stamp.firstVisitedOn ?? '')}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      )}

      {undated.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
          <p className="text-[0.66rem] font-extrabold tracking-[0.24em] text-[#9AAAC0] uppercase">
            Visit date unknown
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {undated.map((stamp) => (
              <li
                key={stamp.countryCode}
                className="inline-flex h-8 items-center rounded-full bg-white/[0.05] px-3 text-xs font-semibold text-[#C9D3E1] ring-1 ring-white/10"
              >
                {stamp.country}
              </li>
            ))}
          </ul>
          <p className="text-xs text-[#9AAAC0]">
            They stay in your passport and on your map, out of the replay&rsquo;s order.
          </p>
        </div>
      )}
    </section>
  )
}

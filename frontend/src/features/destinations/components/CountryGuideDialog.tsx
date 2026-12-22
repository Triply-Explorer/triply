import { useEffect, useId, useRef } from 'react'
import { openDestination } from '../../../app/experience.ts'
import { ArrowRightIcon, CloseIcon, ForkKnifeIcon } from '../../../components/icons.tsx'
import type { CountryGuide } from '../cityNow.ts'

const PEOPLE = new Intl.NumberFormat('en-US', { notation: 'compact' })
const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' })

/** "tr-TR", "ku", "az" → "Turkish, Kurdish, Azerbaijani" (codes the browser does not know are left out). */
function languageNames(codes: string[]): string | null {
  const names = codes.flatMap((code) => {
    const base = code.split('-')[0] ?? code
    try {
      const name = LANGUAGE_NAMES.of(base)
      // An unknown code comes back as a code (sometimes another one, "diq" → "zza"): leave
      // it out rather than show it.
      return name === undefined || /^[a-z]{2,3}$/i.test(name) ? [] : [name]
    } catch {
      return []
    }
  })
  const unique = [...new Set(names)].slice(0, 4)
  return unique.length > 0 ? unique.join(', ') : null
}

/**
 * A short guide to a country (GET /countries/:code): its facts, its largest destinations
 * (each opens on the globe) and its local dishes.
 */
export function CountryGuideDialog({
  guide,
  onClose,
}: {
  guide: CountryGuide
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  const facts = [
    { term: 'Capital', value: guide.capital },
    { term: 'Continent', value: guide.continent },
    {
      term: 'Currency',
      value:
        guide.currency === null
          ? null
          : `${guide.currency.name ?? ''} (${guide.currency.code})`.trim(),
    },
    {
      term: 'Languages',
      value: languageNames(guide.languages),
    },
  ].filter(
    (fact): fact is { term: string; value: string } => fact.value !== null && fact.value !== '',
  )

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="ui-dark ui-dark-glass pointer-events-auto m-auto max-h-[min(44rem,calc(100dvh-2rem))] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto rounded-[1.75rem] bg-surface p-0 text-navy shadow-[0_30px_80px_-20px_rgb(0_0_0/0.72)] backdrop:bg-midnight/45 backdrop:backdrop-blur-sm"
    >
      <div className="flex flex-col gap-5 p-5 sm:p-7">
        <header className="flex items-start gap-3">
          {guide.flagEmoji !== null && (
            <span aria-hidden="true" className="text-4xl leading-none">
              {guide.flagEmoji}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-title`} className="text-2xl font-black">
              {guide.name}
            </h2>
            <p className="text-sm text-ink-muted">
              {guide.destinationCount}{' '}
              {guide.destinationCount === 1 ? 'destination' : 'destinations'} on Triply
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-slate hover:bg-sky-light hover:text-navy"
          >
            <CloseIcon className="size-5" />
            <span className="sr-only">Close the country guide</span>
          </button>
        </header>

        {facts.length > 0 && (
          <dl className="grid grid-cols-2 gap-2">
            {facts.map((fact) => (
              <div key={fact.term} className="rounded-xl bg-surface px-3 py-2 ring-1 ring-ink/5">
                <dt className="text-[0.7rem] font-semibold tracking-wide text-ink-muted uppercase">
                  {fact.term}
                </dt>
                <dd className="text-sm font-bold">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {guide.topDestinations.length > 0 && (
          <section aria-labelledby={`${id}-cities`} className="flex flex-col gap-2">
            <h3 id={`${id}-cities`} className="text-sm font-extrabold tracking-wide uppercase">
              Largest destinations
            </h3>
            <ul className="grid grid-cols-2 gap-2">
              {guide.topDestinations.map((city) => (
                <li key={city.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      openDestination(city.id)
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-left text-sm ring-1 ring-ink/10 hover:ring-brand/50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-bold">
                        {city.name}
                        {city.isCapital && (
                          <span className="ml-1 text-xs font-semibold text-brand-text">
                            capital
                          </span>
                        )}
                      </span>
                      {city.population !== null && (
                        <span className="text-xs text-ink-muted">
                          {PEOPLE.format(city.population)} people
                        </span>
                      )}
                    </span>
                    <ArrowRightIcon className="size-4 shrink-0 text-brand" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {guide.localFoods.length > 0 && (
          <section aria-labelledby={`${id}-foods`} className="flex flex-col gap-2">
            <h3
              id={`${id}-foods`}
              className="flex items-center gap-1.5 text-sm font-extrabold tracking-wide uppercase"
            >
              <ForkKnifeIcon className="size-4 text-brand" />
              What to eat
            </h3>
            <ul className="flex flex-col gap-2">
              {guide.localFoods.slice(0, 8).map((food) => (
                <li
                  key={food.id}
                  className="rounded-xl bg-surface px-3 py-2 text-sm ring-1 ring-ink/5"
                >
                  <span className="font-bold">{food.name}</span>
                  {food.city !== null && (
                    <span className="ml-1.5 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-text">
                      {food.city.name}
                    </span>
                  )}
                  <p className="mt-0.5 text-ink-muted">{food.description}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </dialog>
  )
}

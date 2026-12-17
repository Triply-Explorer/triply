import { ExternalIcon, ForkKnifeIcon } from '../../../components/icons.tsx'
import { useFoods } from '../media.ts'

/**
 * "Local flavours" in the destination's overview: the curated dishes of the city first (with
 * an "Only in …" badge), then those of its country. Each links to more reading. Hidden when
 * nothing has been curated yet; a failed request is not worth an error box here.
 */
export function LocalFoods({
  destinationId,
  cityName,
}: {
  destinationId: string
  cityName: string
}) {
  const foods = useFoods(destinationId)
  const list = foods.data ?? []

  if (foods.isLoading && foods.data === null) {
    return (
      <div aria-hidden="true" className="flex gap-2 motion-safe:animate-pulse">
        <div className="h-16 flex-1 rounded-xl bg-ink/10" />
        <div className="h-16 flex-1 rounded-xl bg-ink/10" />
      </div>
    )
  }
  if (list.length === 0) return null

  return (
    <section aria-labelledby={`${destinationId}-food-title`} className="flex flex-col gap-2">
      <h3
        id={`${destinationId}-food-title`}
        className="flex items-center gap-1.5 text-sm font-extrabold tracking-wide text-navy uppercase"
      >
        <ForkKnifeIcon className="size-4 text-brand" />
        Local flavours
      </h3>
      <ul className="flex flex-col gap-2">
        {list.map((food) => (
          <li
            key={food.id}
            className={`rounded-xl px-3 py-2.5 ring-1 ${
              food.scope === 'city' ? 'bg-brand-soft ring-brand/25' : 'bg-white ring-ink/10'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-bold text-navy">{food.name}</span>
              {food.scope === 'city' && (
                <span className="rounded-full bg-brand px-2 py-0.5 text-[0.7rem] font-bold text-white">
                  Only in {cityName}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm leading-5 text-ink-muted">{food.description}</p>
            {food.sourceUrl !== null && (
              <a
                href={food.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#1d5fa8] underline-offset-2 hover:underline"
              >
                Read about {food.name} on Wikipedia
                <ExternalIcon className="size-3.5" />
              </a>
            )}
          </li>
        ))}
      </ul>
      <p className="text-[0.7rem] text-ink-muted">Dishes curated by the Triply team.</p>
    </section>
  )
}

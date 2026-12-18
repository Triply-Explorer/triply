import { useEffect, useState } from 'react'

// Bundled SVG flags (flag-icons, MIT), 4:3, one small lazy asset per country.
const FLAG_LOADERS = import.meta.glob<string>('../../../node_modules/flag-icons/flags/4x3/*.svg', {
  query: '?url',
  import: 'default',
})

const loaderFor = (code: string) =>
  /^[A-Za-z]{2}$/.test(code)
    ? FLAG_LOADERS[`../../../node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`]
    : undefined

/** A country's flag (32×24, rounded; `large` 128×96), or nothing when no flag exists for the ISO code. */
export function CountryFlag({ code, large = false }: { code: string; large?: boolean }) {
  const [loaded, setLoaded] = useState<{ code: string; url: string } | null>(null)
  const url = loaded?.code === code ? loaded.url : null

  useEffect(() => {
    const load = loaderFor(code)
    if (load === undefined) return
    let active = true
    load().then(
      (value) => {
        if (active) setLoaded({ code, url: value })
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [code])

  if (loaderFor(code) === undefined) return null
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 overflow-hidden bg-ink/5 ring-1 ring-ink/10 ${
        large ? 'h-24 w-32 rounded-lg shadow-md' : 'h-6 w-8 rounded-[4px]'
      }`}
    >
      {url !== null && (
        <img
          src={url}
          alt=""
          width={32}
          height={24}
          decoding="async"
          className="size-full object-cover"
        />
      )}
    </span>
  )
}

import { useEffect, useState } from 'react'

export const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)
export const pad = (value: number) => String(value).padStart(2, '0')

export const CHAPTERS = [
  { id: 'discover', numeral: 'I', label: 'Discover' },
  { id: 'journey', numeral: 'II', label: 'Journey' },
  { id: 'itinerary', numeral: 'III', label: 'Itinerary' },
  { id: 'flights', numeral: 'IV', label: 'Flights' },
  { id: 'guide', numeral: 'V', label: 'Guide' },
] as const
export type ChapterId = (typeof CHAPTERS)[number]['id']

export const chapterDomId = (id: ChapterId) => `journey-${id}`

/**
 * The chapter in view: the last chapter whose top has passed the upper third of the scroller.
 * Scrolling is observed on the trip page's own scroll region.
 */
export function useActiveChapter(scroller: HTMLElement | null): ChapterId {
  const [active, setActive] = useState<ChapterId>(CHAPTERS[0].id)
  useEffect(() => {
    if (scroller === null) return
    let frame = 0
    const measure = () => {
      frame = 0
      const line = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.35
      let current: ChapterId = CHAPTERS[0].id
      for (const chapter of CHAPTERS) {
        const element = document.getElementById(chapterDomId(chapter.id))
        if (element !== null && element.getBoundingClientRect().top <= line) current = chapter.id
      }
      setActive(current)
    }
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(measure)
    }
    measure()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [scroller])
  return active
}

/** OpenStreetMap at a point (an outside map; no key, no tracking). */
export function osmUrl(latitude: number, longitude: number): string {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`
}

/**
 * The editorial grid of the Discover shelves: on phones a horizontal, snapping row of cards;
 * from md up a 12-column grid (dense flow) whose card sizes follow `editorialSpan`.
 */
export const EDITORIAL_GRID =
  'jr-shelf -mx-5 flex gap-3 overflow-x-auto px-5 pt-1 pb-3 md:mx-0 md:grid md:grid-flow-dense md:auto-rows-[15.5rem] md:grid-cols-12 md:gap-4 md:overflow-visible md:p-0'

/** The width of a card on phones (its height follows a 4:5 ratio there). */
export const EDITORIAL_ITEM = 'w-[82%] shrink-0 aspect-[4/5] sm:w-[46%] md:aspect-auto md:w-auto'

/**
 * Size of card `index` of `total` in blocks of six: a large feature (7×2) with two cards
 * beside it, then a row of three. Every other block mirrors the feature to the right, and a
 * short last row stretches so the grid never ends with a hole.
 */
export function editorialSpan(
  index: number,
  total: number,
): { className: string; featured: boolean } {
  const block = Math.floor(index / 6)
  const at = index % 6
  const inBlock = Math.min(6, total - block * 6)
  const mirrored = block % 2 === 1
  const featureAt = mirrored ? 1 : 0
  if (at < 3) {
    if (inBlock === 1) return { className: 'md:col-span-12 md:row-span-2', featured: true }
    if (at === featureAt) {
      return { className: 'md:col-span-7 md:row-span-2', featured: true }
    }
    // With only two cards in the block the partner takes the full height beside the feature.
    return {
      className: inBlock === 2 ? 'md:col-span-5 md:row-span-2' : 'md:col-span-5',
      featured: false,
    }
  }
  const inRow = inBlock - 3
  if (inRow === 1) return { className: 'md:col-span-12', featured: false }
  if (inRow === 2) return { className: 'md:col-span-6', featured: false }
  return { className: 'md:col-span-4', featured: false }
}

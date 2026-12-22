import { type KeyboardEvent, useEffect, useRef } from 'react'
import type { MapCity } from '../cityCatalog.ts'
import type { ClusterMenuState } from '../EarthController.ts'

interface ClusterMenuProps {
  cluster: ClusterMenuState
  onSelect: (city: MapCity) => void
  onClose: () => void
}

const MENU_WIDTH = 224
const MAX_ITEMS = 12

/**
 * Lists the destinations hidden behind a marker ("+3"), so cities that overlap on screen
 * (Hong Kong and Wan Chai, Tokyo and Kawasaki…) can each be selected without zooming.
 */
function ClusterMenu({ cluster, onSelect, onClose }: ClusterMenuProps) {
  const listRef = useRef<HTMLUListElement>(null)
  const cities = [cluster.anchor, ...cluster.cities].slice(0, MAX_ITEMS)
  const hidden = cluster.cities.length + 1 - cities.length

  useEffect(() => {
    listRef.current?.querySelector('button')?.focus()
  }, [cluster])

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (
        !(event.target instanceof Node) ||
        !listRef.current?.parentElement?.contains(event.target)
      ) {
        onClose()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [onClose])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = [...(listRef.current?.querySelectorAll('button') ?? [])]
    const index = buttons.findIndex((button) => button === document.activeElement)
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1
    buttons[(next + buttons.length) % buttons.length]?.focus()
    event.preventDefault()
  }

  const left = Math.max(8, Math.min(cluster.x - 12, window.innerWidth - MENU_WIDTH - 8))
  const top = Math.max(8, Math.min(cluster.y + 6, window.innerHeight - 320))

  return (
    <div
      role="dialog"
      aria-label="Destinations at this spot"
      onKeyDown={handleKeyDown}
      style={{ left, top, width: MENU_WIDTH }}
      className="ui-dark fixed z-30 rounded-xl border border-ink/10 bg-surface/95 p-2 text-ink shadow-[0_8px_24px_rgb(0_0_0/0.45)] backdrop-blur-md"
    >
      <p className="px-2 pt-1 pb-2 text-xs font-medium text-ink-muted">
        {cluster.cities.length + 1} destinations here
      </p>
      <ul ref={listRef} className="max-h-64 overflow-y-auto">
        {cities.map((city) => (
          <li key={city.id}>
            <button
              type="button"
              onClick={() => onSelect(city)}
              className="flex w-full flex-col rounded-lg px-2 py-1.5 text-left hover:bg-ink/5"
            >
              <span className="text-sm font-medium text-ink">{city.name}</span>
              <span className="text-xs text-ink-muted">{city.country}</span>
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <p className="px-2 pt-2 text-xs text-ink-muted">Zoom in to see {hidden} more.</p>
      )}
    </div>
  )
}

export default ClusterMenu

import { useEffect } from 'react'

/**
 * "Skip intro" over a page's opening scene (Escape does the same). The scene itself never
 * takes a click: only this button does.
 */
export function SkipIntro({ onSkip }: { onSkip: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSkip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onSkip])
  return (
    <button
      type="button"
      onClick={onSkip}
      className="intro-skip pointer-events-auto absolute right-4 bottom-6 z-10 inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-bold text-white/90 sm:right-8 sm:bottom-8"
    >
      Skip intro
      <span aria-hidden="true" className="text-xs text-white/50">
        Esc
      </span>
    </button>
  )
}

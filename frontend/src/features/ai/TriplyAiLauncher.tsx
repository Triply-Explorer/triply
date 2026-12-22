import { TriplyAiMark } from './TriplyAiMark.tsx'

/**
 * The floating Triply AI launcher: only the sun mascot, in the bottom-right corner, clear of the
 * page's content and controls (the page leaves room for it at the bottom). The name stays
 * available to assistive technology and as a tooltip. Styled in triplyAiMark.css (.ai-launcher).
 */
export function TriplyAiLauncher({
  label = 'Plan with Triply AI',
  onClick,
}: {
  label?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="ai-launcher"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <TriplyAiMark className="ai-launcher-sun" />
    </button>
  )
}

/** The TRIPLY brand: an orange paper plane and the wordmark. */

export const BRAND_NAME = 'TRIPLY'

export function PaperPlaneMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <path d="M2 13.5 30 2 12.5 18.5Z" fill="#ff9a4d" />
      <path d="M12.5 18.5 30 2 18 29.5Z" fill="#ff740f" />
      <path d="M12.5 18.5 14.5 26.5 17.6 21.4Z" fill="#d94f00" />
    </svg>
  )
}

interface LogoProps {
  /** White wordmark for the dark Explore mode. */
  inverted?: boolean
  onClick: () => void
}

/** The logo is also the way back to the HOME screen. */
export function Logo({ inverted = false, onClick }: LogoProps) {
  return (
    <a
      href="?"
      onClick={(event) => {
        event.preventDefault()
        onClick()
      }}
      className="flex shrink-0 items-center gap-2 rounded-xl py-1 pr-2"
    >
      <PaperPlaneMark className="size-8 sm:size-9" />
      <span
        className={`text-[1.55rem] leading-none font-extrabold tracking-[0.02em] sm:text-[1.75rem] ${
          inverted ? 'text-white' : 'text-navy'
        }`}
      >
        {BRAND_NAME}
      </span>
      <span className="sr-only">, home</span>
    </a>
  )
}

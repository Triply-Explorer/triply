import { GlobeIcon } from '../../components/icons.tsx'
import './spinTheWorld.css'

interface SpinTheWorldButtonProps {
  spinning: boolean
  /** Another globe animation is running ("Spin the globe"): wait for it. */
  disabled: boolean
  onSpin: () => void
  /** On phones the open results sheet covers the bottom of the screen: the button steps aside. */
  hideOnPhone: boolean
}

/** Explore's "Spin the World" button, centred at the bottom of the globe. */
export function SpinTheWorldButton({
  spinning,
  disabled,
  onSpin,
  hideOnPhone,
}: SpinTheWorldButtonProps) {
  return (
    <div className={`spin-world-dock ${hideOnPhone ? 'max-sm:hidden' : ''}`}>
      <button
        type="button"
        data-earth-obstacle=""
        data-spin-world=""
        onClick={onSpin}
        disabled={spinning || disabled}
        aria-busy={spinning}
        aria-describedby="spin-world-hint"
        className="spin-world-button"
      >
        <span aria-hidden="true" className="spin-world-orb">
          <GlobeIcon className="size-5" strokeWidth="2" />
        </span>
        <span>{spinning ? 'Spinning the world…' : 'Spin the World'}</span>
      </button>
      <span id="spin-world-hint" className="sr-only">
        The globe spins and stops on a random country you can plan a trip to.
      </span>
    </div>
  )
}

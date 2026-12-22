import { useState } from 'react'
import type { CountryOption } from '../destinations/types.ts'
import { createSpinner, SPIN_IDLE, type SpinState } from './spinTheWorld.ts'

/**
 * Spin the World's state for the page: `spin` (ignored while a spin runs) and `reset`.
 * `spinTo` turns the globe onto a country; it is read when a spin starts, never during render.
 */
export function useSpinTheWorld(spinTo: (code: string) => Promise<void>) {
  const [state, setState] = useState<SpinState>(SPIN_IDLE)
  const [spinner] = useState(() =>
    createSpinner({ spinTo: (code) => spinTo(code), onChange: setState }),
  )
  return {
    state,
    spin: (options: readonly CountryOption[] | null) => spinner.spin(options),
    reset: () => {
      if (spinner.state.phase !== 'idle') spinner.reset()
    },
  }
}

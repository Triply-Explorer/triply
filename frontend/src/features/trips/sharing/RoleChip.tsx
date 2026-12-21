import { ROLE_HINT, ROLE_LABEL, type TripRole } from '../types.ts'

const DOT: Record<TripRole, string> = {
  owner: 'bg-[#FFB27A] shadow-[0_0_8px_1px_rgb(255_154_82/0.6)]',
  editor: 'bg-[#9CC8FF] shadow-[0_0_8px_1px_rgb(156_200_255/0.5)]',
  viewer: 'bg-white/60',
}

/**
 * The user's role on a trip as a small glass label with a coloured light: on a photo
 * (`photo`, the card chip look) or on the dark glass panels.
 */
export function RoleChip({
  role,
  variant = 'glass',
  shared = false,
  className = '',
}: {
  role: TripRole
  variant?: 'photo' | 'glass'
  /** Prefix "Shared ·" (a trip someone else owns). */
  shared?: boolean
  className?: string
}) {
  const look =
    variant === 'photo'
      ? 'mt-chip h-8 px-3 text-[0.68rem] text-white'
      : 'h-6 bg-white/[0.07] px-2.5 text-[0.62rem] text-[#E3E9F2] ring-1 ring-white/12'
  return (
    <span
      title={ROLE_HINT[role]}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-extrabold tracking-[0.16em] uppercase ${look} ${className}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${DOT[role]}`} />
      {shared && <span className="text-white/65">Shared ·</span>}
      {ROLE_LABEL[role]}
    </span>
  )
}

import { type CSSProperties, useState } from 'react'
import { ShareTripButton } from '../pages/TripCard.tsx'
import { RoleChip } from '../sharing/RoleChip.tsx'
import { Avatar, TravelTogetherDialog } from '../sharing/TravelTogether.tsx'
import { useTravellers } from '../sharing/useTravellers.ts'
import { type Trip, isTripOwner } from '../types.ts'

const SHOWN = 4

/**
 * "Travel together" beside the trip's title: the travellers' faces and names from the server,
 * the user's own role, and the one action that fits it (the owner invites, others can open the
 * list to see who is coming or leave). Share still sends a summary of the route and dates.
 */
export function TravellersStrip({
  trip,
  className = '',
  style,
}: {
  trip: Trip
  className?: string
  style?: CSSProperties
}) {
  const travellers = useTravellers(trip)
  const [open, setOpen] = useState(false)
  const owner = isTripOwner(trip)
  const members = travellers.members
  const names =
    members === null
      ? null
      : members.length === 1
        ? owner
          ? 'Just you so far'
          : members[0]?.displayName
        : members.length === 2
          ? `${members[0]?.displayName} & ${members[1]?.displayName}`
          : `${members[0]?.displayName} & ${members.length - 1} others`

  return (
    <div
      className={`jw-glass flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[1.4rem] py-2.5 pr-2.5 pl-3 ${className}`}
      style={style}
    >
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-full text-left"
      >
        <span className="tt-stack flex shrink-0 items-center">
          {members === null ? (
            <span
              aria-hidden="true"
              className="size-9 rounded-full bg-white/10 motion-safe:animate-pulse"
            />
          ) : (
            <>
              {members.slice(0, SHOWN).map((member) => (
                <Avatar
                  key={member.userId}
                  member={member}
                  size="sm"
                  className="shadow-[0_0_0_2px_rgb(8_13_25/0.9)]"
                />
              ))}
              {members.length > SHOWN && (
                <span className="flex size-9 items-center justify-center rounded-full bg-white/12 text-[0.7rem] font-extrabold text-[#F4F7FC] ring-2 ring-white/25">
                  +{members.length - SHOWN}
                </span>
              )}
            </>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2 text-[0.65rem] font-extrabold tracking-[0.22em] text-[#9AAAC0] uppercase">
            Travellers
            {members !== null && members.length > 1 && (
              <span className="text-[#FFB27A] tabular-nums">{members.length}</span>
            )}
          </span>
          <span className="truncate text-sm font-semibold text-[#F4F7FC]">
            {travellers.error !== null && members === null
              ? 'Travellers could not be loaded'
              : (names ?? 'Loading travellers…')}
          </span>
        </span>
        <span className="sr-only">: see who is travelling</span>
      </button>
      <span className="flex flex-wrap items-center gap-2">
        {!owner && <RoleChip role={trip.role} shared />}
        {owner ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mj-btn-primary inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold text-white"
          >
            <PeopleIcon />
            Invite friends
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mj-btn-glass inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold text-[#F4F7FC]"
          >
            <PeopleIcon />
            Travellers
          </button>
        )}
        <ShareTripButton
          trip={trip}
          className="mj-btn-glass inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold text-[#F4F7FC]"
        />
      </span>
      {open && (
        <TravelTogetherDialog trip={trip} travellers={travellers} onClose={() => setOpen(false)} />
      )}
    </div>
  )
}

function PeopleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="size-4"
    >
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 19.5c.6-3.2 3.1-5 6-5s5.4 1.8 6 5M16 5.2a3 3 0 0 1 0 5.6M18 14.8c1.6.6 2.7 2.1 3 4.7" />
    </svg>
  )
}

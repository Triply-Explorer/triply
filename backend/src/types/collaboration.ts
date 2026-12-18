/** Collaboration and sharing DTOs (api-contract §7.8, §7.9). */
import type { TripDay, TripDestination } from './trip.js';

export type MemberRole = 'EDITOR' | 'VIEWER';

export interface TripPerson {
  userId: string;
  displayName: string;
  /** Only in the owner's view (the owner invited them by e-mail). */
  email?: string;
}

export interface TripMemberDto extends TripPerson {
  role: MemberRole;
  joinedAt: string;
}

/** A pending invitation, as the trip owner sees it. */
export interface TripInvitationDto {
  id: string;
  email: string;
  role: MemberRole;
  createdAt: string;
}

/** GET /trips/:tripId/members */
export interface TripMembers {
  owner: TripPerson;
  members: TripMemberDto[];
  /** Pending invitations: only for the owner, empty for members. */
  invitations: TripInvitationDto[];
}

/** A pending invitation, as the invited user sees it (GET /users/me/invitations). */
export interface MyInvitation {
  id: string;
  role: MemberRole;
  createdAt: string;
  invitedBy: { displayName: string };
  trip: { id: string; name: string; startDate: string; endDate: string; cities: string[] };
}

/** GET /trips/:tripId/share-link: whether a public link is active (the token itself is shown once). */
export interface ShareLinkStatus {
  active: boolean;
  createdAt: string | null;
}

/** POST /trips/:tripId/share-link: the new token; the public page is /shared/<token>. */
export interface CreatedShareLink {
  token: string;
  createdAt: string;
}

/** GET /shared/:token: a read-only copy of the trip for anyone with the link. No user ids or e-mails. */
export interface SharedTrip {
  name: string;
  startDate: string;
  endDate: string;
  coverImageUrl: string | null;
  owner: { displayName: string };
  destinations: TripDestination[];
  days: TripDay[];
}

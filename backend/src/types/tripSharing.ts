/** Shared-trip DTOs (api-contract §7.6). Instants are ISO 8601 in UTC. No e-mail addresses. */
import type { TripRole } from './trip.js';

export type InvitationRole = Exclude<TripRole, 'owner'>;
export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

/** An invitation as its trip's owner sees it. The token is never part of it. */
export interface TripInvitation {
  id: string;
  role: InvitationRole;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  acceptedBy: { displayName: string } | null;
}

/** POST /trips/:tripId/invitations: the invitation and its token, shown this one time only. */
export interface CreatedTripInvitation extends TripInvitation {
  token: string;
}

/** A traveller of a trip. */
export interface TripMember {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: TripRole;
  joinedAt: string;
}

/** What the holder of a pending invitation may see before accepting it. */
export interface InvitationPreview {
  trip: {
    name: string;
    startDate: string;
    endDate: string;
    destinations: { name: string; country: string; countryCode: string }[];
  };
  role: InvitationRole;
  invitedBy: { displayName: string };
  expiresAt: string;
}

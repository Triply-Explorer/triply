import { prisma } from '../config/database.js';
import type { UserProfile } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import type { UpdateProfileBody } from '../validators/auth.validators.js';

/** Columns that may leave the server. password_hash and token_version are never selected. */
export const PROFILE_SELECT = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  bio: true,
  homeCountryCode: true,
  preferredCurrency: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface ProfileRecord {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  homeCountryCode: string | null;
  preferredCurrency: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toUserProfile(user: ProfileRecord): UserProfile {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    homeCountryCode: user.homeCountryCode,
    preferredCurrency: user.preferredCurrency,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

const sessionGone = () => new AppError('Session is no longer valid', 401, 'UNAUTHENTICATED');

export async function getProfile(userId: string): Promise<UserProfile> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT });
  if (user === null) throw sessionGone();
  return toUserProfile(user);
}

export async function updateProfile(userId: string, changes: UpdateProfileBody): Promise<UserProfile> {
  if (changes.homeCountryCode) {
    const country = await prisma.country.findUnique({ where: { code: changes.homeCountryCode }, select: { code: true } });
    if (country === null) {
      throw new AppError('Invalid request body', 400, 'VALIDATION_ERROR', [
        { field: 'homeCountryCode', message: 'Unknown country code' },
      ]);
    }
  }
  // updateMany: a deleted user is a count of 0, not a Prisma "record not found" error.
  const { count } = await prisma.user.updateMany({ where: { id: userId }, data: changes });
  if (count === 0) throw sessionGone();
  return getProfile(userId);
}

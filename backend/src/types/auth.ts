/** Public profile of the signed-in user (never the password hash or tokens). */
export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  /** ISO 3166-1 alpha-2, upper case. */
  homeCountryCode: string | null;
  /** ISO 4217, upper case. */
  preferredCurrency: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Body of register, login and refresh. The refresh token travels only in the HttpOnly cookie. */
export interface AuthSession {
  accessToken: string;
  tokenType: 'Bearer';
  /** Access token lifetime in seconds. */
  expiresIn: number;
  user: UserProfile;
}

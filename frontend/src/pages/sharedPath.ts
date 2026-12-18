/** The share token of /shared/<token>, or null for any other address. */
export function sharedTokenFromPath(pathname: string): string | null {
  const match = /^\/shared\/([A-Za-z0-9_-]{20,64})\/?$/.exec(pathname)
  return match?.[1] ?? null
}

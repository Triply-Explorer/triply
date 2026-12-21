/**
 * One colour per itinerary day, chosen to sit together on the midnight navy map: champagne
 * gold first (the Triply accent), then cool and warm tones of similar brightness so no day
 * shouts louder than another. Longer trips repeat the cycle.
 */
const DAY_COLORS = [
  '#e5c879', // champagne gold
  '#6fc7d9', // lagoon
  '#ef9a7a', // terracotta
  '#a99cf0', // lavender
  '#8fd1a1', // sage
  '#f0b35c', // amber
  '#e993b9', // rose
  '#7fa8f0', // cornflower
] as const

export function dayColor(dayNumber: number): string {
  return DAY_COLORS[(Math.max(1, dayNumber) - 1) % DAY_COLORS.length] ?? DAY_COLORS[0]
}

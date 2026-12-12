import { prisma } from '../config/database.js';
import type { DestinationTime } from '../types/destinationExtras.js';

/** Local date and time of an IANA timezone at `now`, computed with Intl (no external call). */
export function localTime(timezone: string, now: Date = new Date()): Omit<DestinationTime, 'id'> {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'long',
      timeZoneName: 'longOffset',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );

  // "GMT+03:00", "GMT-09:30" or plain "GMT" for UTC.
  const match = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(parts.timeZoneName ?? '');
  if (!match) {
    throw new RangeError(`Unexpected offset format for ${timezone}`);
  }
  const sign = match[1] === '-' ? -1 : 1;
  const minutes = match[1] ? sign * (Number(match[2]) * 60 + Number(match[3])) : 0;
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}:${parts.second}`;

  return {
    timezone,
    localDate,
    localTime: time,
    localDateTime: `${localDate}T${time}`,
    weekday: parts.weekday!,
    utcOffset: match[1] ? `${match[1]}${match[2]}:${match[3]}` : '+00:00',
    utcOffsetMinutes: minutes,
    utcDateTime: new Date(Math.floor(now.getTime() / 1000) * 1000).toISOString(),
  };
}

/** Current local time of a destination, or null for an unknown slug. */
export async function getDestinationTime(slug: string, now: Date = new Date()): Promise<DestinationTime | null> {
  const city = await prisma.city.findUnique({ where: { slug }, select: { slug: true, timezone: true } });
  return city === null ? null : { id: city.slug, ...localTime(city.timezone, now) };
}

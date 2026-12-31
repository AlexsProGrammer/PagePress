// Wall clock times in a time zone, for scheduled publishing and repeating jobs. API and admin use it

export interface WallTime {
  year: number;
  /** 1 to 12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** `2027-03-28T09:00`, as `<input type="datetime-local">` writes it */
export const WALL_TIME_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/;

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value !== '';
  } catch {
    return false;
  }
}

/** What a clock in the zone shows at this moment */
export function wallTimeIn(date: Date, timeZone: string): WallTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)!.value);
  return { year: read('year'), month: read('month'), day: read('day'), hour: read('hour'), minute: read('minute') };
}

const utcOf = (wall: WallTime) => Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);

/** Minutes the zone is ahead of UTC at this moment */
function offsetAt(instant: number, timeZone: string): number {
  return Math.round((utcOf(wallTimeIn(new Date(instant), timeZone)) - Math.floor(instant / 60_000) * 60_000) / 60_000);
}

/**
 * The moment at which a clock in the zone shows this time. A time that is skipped when the clock jumps
 * forward becomes the same time after the jump, a time that comes twice is the first of the two
 */
export function zonedToUtc(wall: WallTime, timeZone: string): Date {
  const naive = utcOf(wall);
  // The offsets before and after a change of the clock
  const before = offsetAt(naive - 86_400_000, timeZone);
  const after = offsetAt(naive + 86_400_000, timeZone);
  const candidates = [before, after]
    .map((offset) => naive - offset * 60_000)
    .filter((instant) => utcOf(wallTimeIn(new Date(instant), timeZone)) === naive)
    .sort((a, b) => a - b);
  return new Date(candidates[0] ?? naive - before * 60_000);
}

export function parseWallTime(value: string): WallTime {
  const [year, month, day, hour, minute] = value.split(/[-T:]/).map(Number) as [number, number, number, number, number];
  return { year, month, day, hour, minute };
}

export function formatWallTime({ year, month, day, hour, minute }: WallTime): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}`;
}

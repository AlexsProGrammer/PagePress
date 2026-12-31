// The times of repeating jobs: `hourly`, `daily` or five cron fields (minute hour day month weekday),
// read in the time zone of the site

import { wallTimeIn, zonedToUtc } from '@pagepress/types';

const ALIASES: Record<string, string> = { hourly: '0 * * * *', daily: '0 3 * * *' };
/** minute, hour, day of month, month, day of week (0 and 7 are Sunday) */
const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const;

interface Cron {
  fields: Set<number>[];
  anyDay: boolean;
  anyWeekday: boolean;
}

export function parseCron(schedule: string): Cron {
  const parts = (ALIASES[schedule] ?? schedule).trim().split(/\s+/);
  if (parts.length !== 5) throw new Error(`"${schedule}" is not a schedule: use hourly, daily or five cron fields`);
  const fields = parts.map((part, index) => {
    const [min, max] = RANGES[index]!;
    const values = new Set<number>();
    for (const item of part.split(',')) {
      const match = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(item);
      const from = match?.[1] === '*' ? min : Number(match?.[2]);
      const to = match?.[1] === '*' ? max : Number(match?.[3] ?? (match?.[4] ? max : from));
      const step = Number(match?.[4] ?? 1);
      if (!match || from < min || to > max || from > to || step < 1) throw new Error(`"${schedule}" is not a schedule: bad field "${item}"`);
      for (let value = from; value <= to; value += step) values.add(index === 4 ? value % 7 : value);
    }
    return values;
  });
  return { fields, anyDay: parts[2] === '*', anyWeekday: parts[4] === '*' };
}

/** The first matching moment after `after` */
export function nextRun(schedule: string, after: Date, timeZone: string): Date {
  const { fields: [minutes, hours, days, months, weekdays], anyDay, anyWeekday } = parseCron(schedule);
  const sorted = (values: Set<number>) => [...values].sort((a, b) => a - b);
  const start = wallTimeIn(after, timeZone);
  // A day calendar without a zone, to walk through the dates
  const date = new Date(Date.UTC(start.year, start.month - 1, start.day));

  for (let i = 0; i <= 366 * 5; i++, date.setUTCDate(date.getUTCDate() + 1)) {
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const onDay = days!.has(day);
    const onWeekday = weekdays!.has(date.getUTCDay());
    // As in cron: when both are restricted, either one is enough
    const dayMatches = !anyDay && !anyWeekday ? onDay || onWeekday : onDay && onWeekday;
    if (!months!.has(month) || !dayMatches) continue;
    for (const hour of sorted(hours!)) {
      for (const minute of sorted(minutes!)) {
        const instant = zonedToUtc({ year: date.getUTCFullYear(), month, day, hour, minute }, timeZone);
        if (instant > after) return instant;
      }
    }
  }
  throw new Error(`"${schedule}" never happens`);
}

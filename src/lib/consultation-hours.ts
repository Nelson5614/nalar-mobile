/**
 * The hours a consultation service can be booked in (FEATURE_PLAN §6, revised
 * 2026-12-04): each block is a date and a time range, and a weekly one recurs
 * on that date's weekday from then on. Dates are plain `YYYY-MM-DD` strings,
 * worked out in UTC so the phone's own timezone never shifts them.
 */

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Dated = { date: string; repeats_weekly: boolean };
type Block = Dated & { start_time: string; end_time: string };

const parts = (date: string) => date.split('-').map(Number) as [number, number, number];
const asUtc = (date: string) => {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d));
};
const hhmm = (time: string) => time.slice(0, 5);

/** Today's date where the creator's hours are, as the server reads them. */
export function todayIn(timezone: string, at: Date = new Date()): string {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

export function addDays(date: string, days: number): string {
  const next = asUtc(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** 0 is Sunday, as the server's `day_of_week`. */
export const weekday = (date: string) => asUtc(date).getUTCDay();

export function dateLabel(date: string): string {
  const day = asUtc(date);
  return `${DAYS[day.getUTCDay()].slice(0, 3)} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}

export const repeatLabel = (date: string) => `Repeat every ${DAYS[weekday(date)]}`;

export function blockSummary(block: Block): string {
  const hours = `${hhmm(block.start_time)} to ${hhmm(block.end_time)}`;
  return block.repeats_weekly ? `Every ${DAYS[weekday(block.date)]}, ${hours}` : `${dateLabel(block.date)}, ${hours}`;
}

/** A one-off date that has passed can never be booked again; a weekly block keeps going. */
export const stillOffered = (block: Dated, today: string) => block.repeats_weekly || block.date >= today;

export type Shortcut = 'weekdays' | 'everyday';

const SHORTCUT_DAYS: Record<Shortcut, number[]> = { weekdays: [1, 2, 3, 4, 5], everyday: [0, 1, 2, 3, 4, 5, 6] };
// Monday first, as people read a week.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** The next date on or after `from` that falls on `day`. */
const nextOn = (day: number, from: string) => addDays(from, (day - weekday(from) + 7) % 7);

/** "Weekdays" or "Every day" as the weekly blocks the server stores, one per day. */
export function weeklyBlocks(shortcut: Shortcut, from: string, start_time: string, end_time: string): Block[] {
  return SHORTCUT_DAYS[shortcut].map((day) => ({
    date: nextOn(day, from),
    start_time,
    end_time,
    repeats_weekly: true,
  }));
}

/** Saved hours that are exactly a shortcut, so an edit can show them as one. */
export function patternOf(blocks: Block[]): { pattern: Shortcut; start_time: string; end_time: string } | null {
  if (!blocks.length || blocks.some((b) => !b.repeats_weekly)) return null;
  const start = hhmm(blocks[0].start_time);
  const end = hhmm(blocks[0].end_time);
  if (blocks.some((b) => hhmm(b.start_time) !== start || hhmm(b.end_time) !== end)) return null;
  const days = [...new Set(blocks.map((b) => weekday(b.date)))].sort().join();
  if (blocks.length === 5 && days === SHORTCUT_DAYS.weekdays.join())
    return { pattern: 'weekdays', start_time: start, end_time: end };
  if (blocks.length === 7 && days === SHORTCUT_DAYS.everyday.join())
    return { pattern: 'everyday', start_time: start, end_time: end };
  return null;
}

export type HoursGroup = { label: string; hours: string; weekly: boolean };

/** A service's hours as a short list: weekly days with the same times together, then one-off dates. */
export function groupHours(blocks: Block[]): HoursGroup[] {
  const byTimes = new Map<string, Set<number>>();
  for (const block of blocks.filter((b) => b.repeats_weekly)) {
    const hours = `${hhmm(block.start_time)} to ${hhmm(block.end_time)}`;
    byTimes.set(hours, (byTimes.get(hours) ?? new Set()).add(weekday(block.date)));
  }

  const weekly = [...byTimes.entries()]
    .map(([hours, set]) => {
      const days = WEEK_ORDER.filter((d) => set.has(d));
      const label =
        days.length === 7
          ? 'Every day'
          : days.join() === '1,2,3,4,5'
            ? 'Weekdays'
            : days.length === 1
              ? `${DAYS[days[0]]}s`
              : days.map((d) => DAYS[d].slice(0, 3)).join(', ');
      return { label, hours, weekly: true, first: WEEK_ORDER.indexOf(days[0]) };
    })
    .sort((a, b) => a.first - b.first || a.hours.localeCompare(b.hours))
    .map(({ first: _first, ...group }) => group);

  const dated = blocks
    .filter((b) => !b.repeats_weekly)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time))
    .map((b) => ({ label: dateLabel(b.date), hours: `${hhmm(b.start_time)} to ${hhmm(b.end_time)}`, weekly: false }));

  return [...weekly, ...dated];
}

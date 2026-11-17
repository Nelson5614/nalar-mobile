const UNITS: [string, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "5 minutes ago", as YouTube labels comments. */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));

  for (const [unit, size] of UNITS) {
    const count = Math.floor(seconds / size);
    if (count >= 1) return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
  }

  return 'just now';
}

/** "Ends in 23 hours" for a poll, or "Ended" once it has. */
export function timeLeft(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const seconds = Math.floor((new Date(iso).getTime() - now) / 1000);
  if (seconds <= 0) return 'Ended';

  for (const [unit, size] of UNITS) {
    const count = Math.floor(seconds / size);
    if (count >= 1) return `Ends in ${count} ${unit}${count === 1 ? '' : 's'}`;
  }

  return 'Ends in under a minute';
}

/** "Nov 2, 2026", the web's formatDate. */
export const shortDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null;

/** "45 min", "1 h", "1 h 30 min": the web Studio's formatDuration. */
export function serviceLength(minutes: number): string {
  const total = Number(minutes) || 0;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest} min`;

  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** "1.2K", "15K", "2.5M" for like and view counts. */
export function compactCount(count: number): string {
  const scaled = (value: number, suffix: string) => `${Number(value.toFixed(value < 10 ? 1 : 0))}${suffix}`;
  if (count >= 1_000_000) return scaled(count / 1_000_000, 'M');
  if (count >= 1_000) return scaled(count / 1_000, 'K');

  return String(count);
}

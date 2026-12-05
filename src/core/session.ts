/**
 * Session words: the net words added to a project today. A baseline (the
 * project's words when the day's first count was taken) is stored per
 * project per calendar day; today's words are the current total minus it.
 */
import { formatNumber, formatWords } from './words';

export interface SessionRecord {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  /** The project's words at the first count of that day. */
  baseline: number;
}

/** The local calendar day of `date` as `YYYY-MM-DD`. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Today's session words for a project with `total` words. A record from
 * another day (or none) starts a new session with `total` as baseline.
 * Returns the record to store and the words, which can be negative.
 */
export function sessionWords(
  record: SessionRecord | undefined,
  day: string,
  total: number,
): { record: SessionRecord; words: number } {
  if (record?.day === day && Number.isFinite(record.baseline)) {
    return { record, words: total - record.baseline };
  }
  return { record: { day, baseline: total }, words: 0 };
}

/** A count with its sign: `+345`, `−20` (a real minus sign), `0`. */
export function formatSigned(count: number, locale: string): string {
  const number = formatNumber(Math.abs(count), locale);
  if (count > 0) {
    return `+${number}`;
  }
  return count < 0 ? `−${number}` : number;
}

/**
 * The status bar text for a scribble: `$(pencil) 1,234 words`, or
 * `$(pencil) 350 / 1,000` with a target.
 */
export function statusBarText(
  words: number,
  target: number | undefined,
  locale: string,
): string {
  return target === undefined
    ? `$(pencil) ${formatWords(words, locale)}`
    : `$(pencil) ${formatNumber(words, locale)} / ${formatNumber(target, locale)}`;
}

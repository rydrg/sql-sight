/** Numbers and dates as Windows shows them, in one way for the whole app. */

const numbers = new Intl.NumberFormat();
const dateTimes = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** 1000 gives "1,000" (or "1.000", as the person's Windows writes it). */
export function formatCount(count: number): string {
  return numbers.format(count);
}

/** A time, in the person's own time zone. */
export function formatDateTime(time: Date): string {
  return dateTimes.format(time);
}

export function formatDate(time: Date | number): string {
  return dates.format(time);
}

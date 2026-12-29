// Dates are plain "yyyy-mm-dd" text in local time, so no time zone can move a day.
const two = (n: number) => String(n).padStart(2, '0');
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const toDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => dayOf(new Date());
/** The local day of a saved time stamp. */
export const dayOfStamp = (t: string) => dayOf(new Date(t));
export const daysBetween = (later: string, earlier: string) => Math.round((toDate(later).getTime() - toDate(earlier).getTime()) / 864e5);
export const addDays = (s: string, n: number) => { const d = toDate(s); d.setDate(d.getDate() + n); return dayOf(d); };

/** Working days counted from a start date, leaving out the weekly day off (-1 = none). */
export function workCalendar(start: string, off: number) {
  const days: string[] = [];
  const next = (from: string, step: number) => { let d = addDays(from, step); while (toDate(d).getDay() === off) d = addDays(d, 1); return d; };
  const date = (i: number) => { if (!days.length) days.push(next(start, 0)); while (days.length <= i) days.push(next(days[days.length - 1], 1)); return days[i]; };
  const index = (day: string) => { if (day <= date(0)) return 0; let i = 0; while (date(i) < day) i++; return i; };
  return { date, index };
}

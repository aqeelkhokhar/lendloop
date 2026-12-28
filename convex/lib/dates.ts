import { ConvexError } from "convex/values";

export const MAX_LOAN_DAYS = 60;
const DAY_MS = 86_400_000;

export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** True only for real calendar days, so 2027-02-30 is rejected. */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && todayUtc(ms) === value;
}

export function assertLoanRange(start: string, end: string, today: string) {
  if (!isDay(start) || !isDay(end)) throw new ConvexError("Pick valid dates.");
  if (start < today) throw new ConvexError("The start date is in the past.");
  if (end < start) throw new ConvexError("The end date is before the start.");
  const days = (Date.parse(end) - Date.parse(start)) / DAY_MS + 1;
  if (days > MAX_LOAN_DAYS)
    throw new ConvexError(`Loans are limited to ${MAX_LOAN_DAYS} days.`);
}

/** Both ranges include their first and last day. */
export function overlaps(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

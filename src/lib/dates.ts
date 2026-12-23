import { format, formatDistanceToNowStrict, differenceInCalendarDays } from "date-fns";

export const IST_TIMEZONE = "Asia/Kolkata";

export function formatDate(value: Date | string, pattern = "dd MMM yyyy"): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return format(date, pattern);
}

export function formatDateTime(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return `${format(date, "dd MMM yyyy, HH:mm")} IST`;
}

export function formatRelative(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return `${formatDistanceToNowStrict(date)} ago`;
}

export function toDateInputValue(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return format(date, "yyyy-MM-dd");
}

/** Parse a yyyy-MM-dd date input as an IST calendar day (midnight UTC+5:30). */
export function parseDateInput(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Invalid date value.");
  }
  return new Date(`${value}T00:00:00.000+05:30`);
}

export function dayCount(start: Date, end: Date): number {
  return Math.max(0, differenceInCalendarDays(end, start));
}

export function todayStart(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

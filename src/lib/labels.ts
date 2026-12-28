import type { Doc } from "../../convex/_generated/dataModel";

export type Category = Doc<"tools">["category"];
export type Condition = Doc<"tools">["condition"];
type LoanStatus = Doc<"loans">["status"];
type Event = Pick<Doc<"automationEvents">, "kind" | "status">;

export const categories: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};

export const conditions: Record<Condition, string> = {
  like_new: "Like new",
  good: "Good",
  worn: "Worn",
};

export const loanStatuses: Record<LoanStatus, string> = {
  pending: "Waiting for an answer",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
};

export const eventKinds: Record<Event["kind"], string> = {
  request_created: "Request notification",
  request_approved: "Approval notification",
  request_declined: "Decline notification",
  request_cancelled: "Cancellation notification",
  loan_returned: "Return notification",
  overdue_reminder: "Reminder",
};

export const eventStatuses: Record<Event["status"], string> = {
  pending: "sending",
  sent: "sent",
  failed: "failed",
};

/** Keys of a label map, typed. */
export function keysOf<K extends string>(labels: Record<K, string>): K[] {
  return Object.keys(labels) as K[];
}

const day = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDay(value: string) {
  return day.format(new Date(`${value}T00:00:00Z`));
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "2 days ago", as in "Reminder sent 2 days ago". */
export function timeAgo(at: number, now: number) {
  const minutes = Math.round((at - now) / 60_000);
  if (minutes > -1) return "just now";
  if (minutes > -60) return relative.format(minutes, "minute");
  if (minutes > -1440) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}

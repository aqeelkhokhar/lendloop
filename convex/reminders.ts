import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type QueryCtx,
} from "./_generated/server";
import { todayUtc } from "./lib/dates";

const BATCH = 100;
/** After this long without an answer, a claim may be taken by another run. */
export const CLAIM_LEASE_MS = 30 * 60 * 1000;

const reminderKey = (loanId: Id<"loans">, day: string) =>
  `${loanId}:overdue_reminder:${day}`;

async function findReminder(ctx: QueryCtx, key: string) {
  return await ctx.db
    .query("automationEvents")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}

/** Overdue loans whose borrower has not been reminded today. */
export const due = internalQuery({
  args: {},
  handler: async (ctx) => {
    const day = todayUtc();
    const items = [];
    const overdue = ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "approved").lt("endDate", day),
      );
    for await (const loan of overdue) {
      const reminder = await findReminder(ctx, reminderKey(loan._id, day));
      if (reminder?.status === "sent") continue;
      const [borrower, tool] = await Promise.all([
        ctx.db.get(loan.borrowerId),
        ctx.db.get(loan.toolId),
      ]);
      items.push({
        loanId: loan._id,
        day,
        to: borrower?.email ?? null,
        name: borrower?.name ?? "Neighbor",
        tool: tool?.name ?? "a tool",
        endDate: loan.endDate,
      });
      if (items.length === BATCH) break;
    }
    return items;
  },
});

/**
 * Reserves today's reminder for one n8n run, before anything is sent.
 * Retrying with the same runId gives the same answer. A second run gets false.
 */
export const claim = internalMutation({
  args: { loanId: v.string(), day: v.string(), runId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { loanId: rawId, day, runId }) => {
    const loanId = ctx.db.normalizeId("loans", rawId);
    const loan = loanId && (await ctx.db.get(loanId));
    // The tool may have come back since the list was fetched.
    if (!loanId || !loan || loan.status !== "approved" || loan.endDate >= day)
      return false;
    if (day !== todayUtc()) return false;

    const key = reminderKey(loanId, day);
    const now = Date.now();
    const existing = await findReminder(ctx, key);
    if (!existing) {
      await ctx.db.insert("automationEvents", {
        key,
        loanId,
        kind: "overdue_reminder",
        status: "pending",
        attempts: 1,
        runId,
        updatedAt: now,
      });
      return true;
    }
    if (existing.status === "sent") return false;
    if (existing.status === "pending") {
      if (existing.runId === runId) return true;
      if (now - existing.updatedAt < CLAIM_LEASE_MS) return false;
    }
    await ctx.db.patch(existing._id, {
      status: "pending",
      attempts: existing.attempts + 1,
      runId,
      error: undefined,
      updatedAt: now,
    });
    return true;
  },
});

/** Writes the result back. Repeating it changes nothing, and "sent" is final. */
export const report = internalMutation({
  args: {
    loanId: v.string(),
    day: v.string(),
    runId: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  returns: v.boolean(),
  handler: async (ctx, { loanId: rawId, day, runId, status }) => {
    const loanId = ctx.db.normalizeId("loans", rawId);
    if (!loanId) return false;
    const event = await findReminder(ctx, reminderKey(loanId, day));
    if (!event || event.runId !== runId) return false;
    if (event.status !== "pending") return event.status === status;
    await ctx.db.patch(event._id, {
      status,
      error: status === "failed" ? "The reminder could not be sent" : undefined,
      updatedAt: Date.now(),
    });
    return true;
  },
});

import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { sign } from "./lib/hmac";

export const MAX_ATTEMPTS = 5;
const TIMEOUT_MS = 15_000;

/** 10s, 40s, 160s, 640s between attempts. */
export function backoffMs(attempt: number) {
  return 10_000 * 4 ** (attempt - 1);
}

/** Only what the message needs: one recipient, the tool and the dates. */
export const payload = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return null;
    if (event.kind === "overdue_reminder") return null; // sent by n8n's schedule
    const loan = await ctx.db.get(event.loanId);
    if (!loan) return null;
    const toOwner =
      event.kind === "request_created" || event.kind === "request_cancelled";
    const [recipient, tool] = await Promise.all([
      ctx.db.get(toOwner ? loan.ownerId : loan.borrowerId),
      ctx.db.get(loan.toolId),
    ]);
    return {
      eventKey: event.key,
      kind: event.kind,
      to: recipient?.email ?? null,
      name: recipient?.name ?? "Neighbor",
      tool: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("automationEvents") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const data = await ctx.runQuery(internal.notifications.payload, {
      eventId,
    });
    if (!data) return null; // already handled
    const outcome = await post(data);
    await ctx.runMutation(internal.notifications.recordAttempt, {
      eventId,
      ...outcome,
    });
    return null;
  },
});

async function post(data: { to: string | null }): Promise<{
  ok: boolean;
  retryable: boolean;
  error?: string;
}> {
  const url = process.env.N8N_WEBHOOK_URL;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!url || !secret)
    return { ok: false, retryable: false, error: "n8n is not configured" };
  if (!data.to)
    return { ok: false, retryable: false, error: "Recipient has no email" };

  const body = JSON.stringify(data);
  const timestamp = String(Date.now());
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LendLoop-Timestamp": timestamp,
        "X-LendLoop-Signature": await sign(
          secret,
          timestamp,
          "POST",
          new URL(url).pathname,
          body,
        ),
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return { ok: true, retryable: false };
    return {
      ok: false,
      // A bad signature or payload will not fix itself. A missing workflow
      // (404), rate limit or server error might.
      retryable: ![400, 401, 403].includes(response.status),
      error: `n8n answered ${response.status}`,
    };
  } catch {
    // The original message could contain the URL, so it is not stored.
    return { ok: false, retryable: true, error: "n8n could not be reached" };
  }
}

export const recordAttempt = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    ok: v.boolean(),
    retryable: v.boolean(),
    error: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, ok, retryable, error }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return null;
    const attempts = event.attempts + 1;
    const retry = !ok && retryable && attempts < MAX_ATTEMPTS;
    await ctx.db.patch(eventId, {
      status: ok ? "sent" : retry ? "pending" : "failed",
      attempts,
      error: ok ? undefined : error,
      updatedAt: Date.now(),
    });
    if (retry)
      await ctx.scheduler.runAfter(
        backoffMs(attempts),
        internal.notifications.deliver,
        { eventId },
      );
    if (!ok && !retry)
      console.error("Notification failed", { key: event.key, error });
    return null;
  },
});

/** Failed automation for the admin page. */
export const failed = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(50);
    return events.map((e) => ({
      _id: e._id,
      kind: e.kind,
      attempts: e.attempts,
      error: e.error ?? null,
      at: e.updatedAt,
      // Failed reminders are picked up again by the next scheduled run.
      canRetry: e.kind !== "overdue_reminder",
    }));
  },
});

export const retry = mutation({
  args: { eventId: v.id("automationEvents") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    await requireAdmin(ctx);
    const event = await ctx.db.get(eventId);
    if (
      !event ||
      event.status !== "failed" ||
      event.kind === "overdue_reminder"
    )
      throw new ConvexError("Nothing to retry.");
    await ctx.db.patch(eventId, {
      status: "pending",
      attempts: 0,
      error: undefined,
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
      eventId,
    });
    return null;
  },
});

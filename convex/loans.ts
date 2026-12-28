import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { assertLoanRange, overlaps, todayUtc } from "./lib/dates";

const LIST_LIMIT = 200;

type NotificationKind = Exclude<
  Doc<"automationEvents">["kind"],
  "overdue_reminder"
>;

/**
 * Records the event in the same transaction as the status change, then schedules
 * delivery. If the change rolls back, nothing is recorded and nothing is sent.
 */
async function notify(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  kind: NotificationKind,
) {
  const eventId = await ctx.db.insert("automationEvents", {
    key: `${loanId}:${kind}`,
    loanId,
    kind,
    status: "pending",
    attempts: 0,
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
}

/**
 * True when an approved loan covers any of the days. A loan that is overdue
 * keeps the tool booked until today, because it is not back yet.
 */
async function isBooked(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  range: { startDate: string; endDate: string },
) {
  const today = todayUtc();
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .collect();
  return approved.some(({ startDate, endDate }) =>
    overlaps({ startDate, endDate: endDate < today ? today : endDate }, range),
  );
}

async function getLoan(ctx: QueryCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get(loanId);
  if (!loan) throw new ConvexError("Request not found.");
  return loan;
}

/** Declines every pending request on a tool that is being taken down. */
export async function closePendingRequests(
  ctx: MutationCtx,
  toolId: Id<"tools">,
) {
  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", "pending"),
    )
    .collect();
  for (const loan of pending) {
    await ctx.db.patch(loan._id, { status: "declined" });
    await notify(ctx, loan._id, "request_declined");
  }
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.removed) throw new ConvexError("Listing not found.");
    if (tool.ownerId === me._id)
      throw new ConvexError("You cannot borrow your own tool.");
    assertLoanRange(args.startDate, args.endDate, todayUtc());

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "pending"),
      )
      .collect();
    if (pending.some((l) => l.borrowerId === me._id))
      throw new ConvexError(
        "You already have a pending request for this tool.",
      );
    if (await isBooked(ctx, tool._id, args))
      throw new ConvexError("The tool is already booked on those dates.");

    const loanId = await ctx.db.insert("loans", {
      ...args,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      status: "pending",
    });
    await notify(ctx, loanId, "request_created");
    return loanId;
  },
});

export const respond = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { loanId, approve }) => {
    const me = await requireUser(ctx);
    const loan = await getLoan(ctx, loanId);
    if (loan.ownerId !== me._id)
      throw new ConvexError("Only the tool's owner can answer this request.");
    if (loan.status !== "pending")
      throw new ConvexError("This request was already answered.");
    if (approve) {
      if (loan.endDate < todayUtc())
        throw new ConvexError("These dates have already passed.");
      // Checked again here: another request may have been approved since.
      if (await isBooked(ctx, loan.toolId, loan))
        throw new ConvexError("The tool is already booked on those dates.");
    }
    await ctx.db.patch(loanId, { status: approve ? "approved" : "declined" });
    await notify(
      ctx,
      loanId,
      approve ? "request_approved" : "request_declined",
    );
    return null;
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await getLoan(ctx, loanId);
    if (loan.borrowerId !== me._id)
      throw new ConvexError("Only the borrower can cancel this request.");
    if (loan.status !== "pending")
      throw new ConvexError("Only pending requests can be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled" });
    await notify(ctx, loanId, "request_cancelled");
    return null;
  },
});

/** The owner confirms the return, because the owner is the one who has the tool back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await getLoan(ctx, loanId);
    if (loan.ownerId !== me._id)
      throw new ConvexError("Only the tool's owner can confirm the return.");
    if (loan.status !== "approved")
      throw new ConvexError("Only an approved loan can be returned.");
    await ctx.db.patch(loanId, { status: "returned" });
    await notify(ctx, loanId, "loan_returned");
    return null;
  },
});

async function present(ctx: QueryCtx, loans: Doc<"loans">[]) {
  const today = todayUtc();
  return await Promise.all(
    loans.map(async (loan) => {
      const [tool, owner, borrower, events] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.ownerId),
        ctx.db.get(loan.borrowerId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
          .order("desc")
          .take(5),
      ]);
      return {
        _id: loan._id,
        toolName: tool?.name ?? "Removed tool",
        ownerName: owner?.name ?? "Neighbor",
        borrowerName: borrower?.name ?? "Neighbor",
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        overdue: loan.status === "approved" && loan.endDate < today,
        activity: events.map((e) => ({
          kind: e.kind,
          status: e.status,
          at: e.updatedAt,
        })),
      };
    }),
  );
}

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(LIST_LIMIT);
    return await present(ctx, loans);
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(LIST_LIMIT);
    return await present(ctx, loans);
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await present(
      ctx,
      await ctx.db.query("loans").order("desc").take(LIST_LIMIT),
    );
  },
});

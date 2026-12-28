import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { todayUtc } from "./lib/dates";
import { category, condition } from "./lib/validators";
import { closePendingRequests } from "./loans";

const LIST_LIMIT = 200;

const fields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function clean<T extends { name: string; description: string }>(input: T): T {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80)
    throw new ConvexError("The name must be 2 to 80 characters.");
  if (description.length > 500)
    throw new ConvexError("The description is limited to 500 characters.");
  return { ...input, name, description };
}

/** A tool is out when an approved loan has started and is not back yet. */
export async function isOut(ctx: QueryCtx, toolId: Id<"tools">) {
  const today = todayUtc();
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .collect();
  return approved.some((loan) => loan.startDate <= today);
}

async function activeTools(ctx: QueryCtx, filter?: Doc<"tools">["category"]) {
  return filter
    ? await ctx.db
        .query("tools")
        .withIndex("by_removed_category", (q) =>
          q.eq("removed", false).eq("category", filter),
        )
        .order("desc")
        .take(LIST_LIMIT)
    : await ctx.db
        .query("tools")
        .withIndex("by_removed", (q) => q.eq("removed", false))
        .order("desc")
        .take(LIST_LIMIT);
}

/** Public. Returns name and category only: no ids, owners or descriptions. */
export const listPublic = query({
  args: {},
  returns: v.array(v.object({ name: v.string(), category })),
  handler: async (ctx) => {
    const tools = await activeTools(ctx);
    const out = await Promise.all(tools.map((t) => isOut(ctx, t._id)));
    return tools
      .filter((_, i) => !out[i])
      .map((t) => ({ name: t.name, category: t.category }));
  },
});

export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tools = await activeTools(ctx, args.category);
    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          available: !(await isOut(ctx, tool._id)),
          mine: tool.ownerId === me._id,
          owner: {
            name: owner?.name ?? "Neighbor",
            trusted: owner?.trustedLender ?? false,
            // Only admins need the id, for the Trusted Lender switch.
            id: me.role === "admin" ? tool.ownerId : null,
          },
        };
      }),
    );
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) =>
        q.eq("ownerId", me._id).eq("removed", false),
      )
      .order("desc")
      .take(LIST_LIMIT);
    return await Promise.all(
      tools.map(async (t) => ({
        _id: t._id,
        name: t.name,
        category: t.category,
        condition: t.condition,
        description: t.description,
        available: !(await isOut(ctx, t._id)),
      })),
    );
  },
});

export const create = mutation({
  args: fields,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ...clean(args),
      ownerId: me._id,
      removed: false,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...fields },
  returns: v.null(),
  handler: async (ctx, { toolId, ...input }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Listing not found.");
    // Admins can remove listings but not rewrite someone else's words.
    if (tool.ownerId !== me._id)
      throw new ConvexError("You can only edit your own listings.");
    await ctx.db.patch(toolId, clean(input));
    return null;
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Listing not found.");
    const isOwner = tool.ownerId === me._id;
    if (!isOwner && me.role !== "admin")
      throw new ConvexError("You can only delete your own listings.");
    const approved = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", toolId).eq("status", "approved"),
      )
      .first();
    // Admins can always take a listing down. Its open loan stays trackable.
    if (approved && me.role !== "admin")
      throw new ConvexError("This tool has an open loan. Close it first.");
    await ctx.db.patch(toolId, { removed: true });
    await closePendingRequests(ctx, toolId);
    return null;
  },
});

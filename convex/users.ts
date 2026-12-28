import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getUser, requireAdmin } from "./lib/auth";
import { role } from "./lib/validators";

/** Creates or refreshes the caller's row. The role is never taken from the client. */
export const sync = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Please sign in first.");
    const existing = await getUser(ctx);
    const profile = {
      name: identity.givenName ?? identity.name ?? "Neighbor",
      email: identity.email,
    };
    if (!existing) {
      await ctx.db.insert("users", {
        tokenIdentifier: identity.tokenIdentifier,
        ...profile,
        role: "user",
        trustedLender: false,
      });
    } else if (
      existing.name !== profile.name ||
      existing.email !== profile.email
    ) {
      await ctx.db.patch(existing._id, profile);
    }
    return null;
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(userId))) throw new ConvexError("User not found.");
    await ctx.db.patch(userId, { trustedLender: trusted });
    return null;
  },
});

/**
 * Roles can only be changed from the Convex CLI or dashboard:
 * npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role },
  returns: v.null(),
  handler: async (ctx, args) => {
    const matches = (await ctx.db.query("users").collect()).filter(
      (u) => u.email === args.email,
    );
    if (matches.length !== 1)
      throw new ConvexError(`Expected one user, found ${matches.length}.`);
    await ctx.db.patch(matches[0]._id, { role: args.role });
    return null;
  },
});

import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  automationKind,
  automationStatus,
  category,
  condition,
  loanStatus,
  role,
} from "./lib/validators";

export default defineSchema({
  users: defineTable({
    // Clerk's stable identifier (issuer + subject). Never sent to other users.
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role,
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    // Listings are soft deleted so that past loans keep a readable tool name.
    removed: v.boolean(),
  })
    .index("by_owner", ["ownerId", "removed"])
    .index("by_removed", ["removed"])
    .index("by_removed_category", ["removed", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // Calendar days as YYYY-MM-DD (UTC). They sort correctly as strings.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // One row per notification or reminder. `key` makes every write idempotent.
  automationEvents: defineTable({
    key: v.string(),
    loanId: v.id("loans"),
    kind: automationKind,
    status: automationStatus,
    attempts: v.number(),
    // The n8n execution that holds this reminder.
    runId: v.optional(v.string()),
    updatedAt: v.number(),
    error: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"])
    .index("by_status", ["status"]),
});

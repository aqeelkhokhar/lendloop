import { httpRouter } from "convex/server";
import { z } from "zod";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { isDay } from "./lib/dates";
import { verify } from "./lib/hmac";

const MAX_BODY_BYTES = 4096;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });

/** Runs the handler only when n8n's signature matches this method, path and body. */
function signed(handler: (ctx: ActionCtx, body: string) => Promise<Response>) {
  return httpAction(async (ctx, request) => {
    const secret = process.env.N8N_CALLBACK_SECRET;
    if (!secret) return json({ error: "Not configured" }, 503);
    const body = await request.text();
    if (body.length > MAX_BODY_BYTES) return json({ error: "Too large" }, 413);
    const valid = await verify(
      secret,
      {
        timestamp: request.headers.get("X-LendLoop-Timestamp"),
        signature: request.headers.get("X-LendLoop-Signature"),
      },
      request.method,
      new URL(request.url).pathname,
      body,
    );
    if (!valid) return json({ error: "Invalid signature" }, 401);
    return await handler(ctx, body);
  });
}

const reference = {
  loanId: z.string().min(1).max(64),
  day: z.string().refine(isDay),
  runId: z.string().min(1).max(64),
};
const claimBody = z.strictObject(reference);
const reportBody = z.strictObject({
  ...reference,
  status: z.enum(["sent", "failed"]),
});

function parse<T>(schema: z.ZodType<T>, body: string): T | null {
  try {
    return schema.parse(JSON.parse(body));
  } catch {
    return null;
  }
}

const http = httpRouter();

http.route({
  path: "/n8n/overdue",
  method: "GET",
  handler: signed(async (ctx) =>
    json({ loans: await ctx.runQuery(internal.reminders.due, {}) }),
  ),
});

http.route({
  path: "/n8n/reminders/claim",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const input = parse(claimBody, body);
    if (!input) return json({ error: "Invalid body" }, 400);
    const claimed = await ctx.runMutation(internal.reminders.claim, input);
    return json({ claimed });
  }),
});

http.route({
  path: "/n8n/reminders/report",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const input = parse(reportBody, body);
    if (!input) return json({ error: "Invalid body" }, 400);
    const recorded = await ctx.runMutation(internal.reminders.report, input);
    return recorded
      ? json({ recorded })
      : json({ error: "No matching claim" }, 409);
  }),
});

export default http;

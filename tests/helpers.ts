/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");

export const NOW = Date.parse("2027-01-10T12:00:00Z");
export const WEBHOOK_SECRET = "test-webhook-secret";
export const CALLBACK_SECRET = "test-callback-secret";

export async function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv(
    "N8N_WEBHOOK_URL",
    "http://n8n.test/webhook/lendloop-notification",
  );
  vi.stubEnv("N8N_WEBHOOK_SECRET", WEBHOOK_SECRET);
  vi.stubEnv("N8N_CALLBACK_SECRET", CALLBACK_SECRET);
  const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);

  const t = convexTest(schema, modules);
  const person = async (name: string) => {
    const session = t.withIdentity({
      name,
      email: `${name.toLowerCase()}@example.com`,
    });
    await session.mutation(api.users.sync, {});
    const me = await session.query(api.users.me, {});
    return Object.assign(session, { id: me!._id });
  };
  const owner = await person("Olive");
  const borrower = await person("Ben");
  const stranger = await person("Sam");
  const admin = await person("Ada");
  await t.mutation(internal.users.setRole, {
    email: "ada@example.com",
    role: "admin",
  });
  const toolId = await owner.mutation(api.tools.create, drill);
  /** Runs scheduled deliveries, including their retries. */
  const flush = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  return { t, owner, borrower, stranger, admin, toolId, fetchMock, flush };
}

export const drill = {
  name: "Cordless drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "18V with two batteries",
};

export const dates = { startDate: "2027-01-12", endDate: "2027-01-14" };

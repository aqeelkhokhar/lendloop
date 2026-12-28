import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { sign, verify } from "../convex/lib/hmac";
import { MAX_ATTEMPTS } from "../convex/notifications";
import { CLAIM_LEASE_MS } from "../convex/reminders";
import { CALLBACK_SECRET, dates, NOW, setup, WEBHOOK_SECRET } from "./helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("notifications to n8n", () => {
  test("are signed and carry only the needed fields", async () => {
    const { borrower, toolId, fetchMock, flush } = await setup();
    await borrower.mutation(api.loans.request, { toolId, ...dates });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { body: string; headers: Record<string, string> },
    ];
    const body = JSON.parse(init.body);
    expect(Object.keys(body).sort()).toEqual(
      ["endDate", "eventKey", "kind", "name", "startDate", "to", "tool"].sort(),
    );
    expect(body.to).toBe("olive@example.com");
    expect(init.body).not.toContain("ben@example.com");
    expect(
      await verify(
        WEBHOOK_SECRET,
        {
          timestamp: init.headers["X-LendLoop-Timestamp"],
          signature: init.headers["X-LendLoop-Signature"],
        },
        "POST",
        new URL(url).pathname,
        init.body,
      ),
    ).toBe(true);
    const [loan] = await borrower.query(api.loans.myRequests, {});
    expect(loan.activity[0]).toMatchObject({
      kind: "request_created",
      status: "sent",
    });
  });

  test("retry on server errors, then show up as failed and can be resent", async () => {
    const { borrower, admin, toolId, fetchMock, flush } = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async () => new Response("", { status: 500 }));
    await borrower.mutation(api.loans.request, { toolId, ...dates });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    const [event] = await admin.query(api.notifications.failed, {});
    expect(event).toMatchObject({ attempts: MAX_ATTEMPTS, canRetry: true });

    fetchMock.mockImplementation(async () => new Response("{}"));
    await admin.mutation(api.notifications.retry, { eventId: event._id });
    await flush();
    expect(await admin.query(api.notifications.failed, {})).toEqual([]);
  });

  test("do not retry a rejected signature", async () => {
    const { borrower, toolId, fetchMock, flush } = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async () => new Response("", { status: 401 }));
    await borrower.mutation(api.loans.request, { toolId, ...dates });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

async function overdueSetup() {
  const s = await setup();
  const loanId = await s.borrower.mutation(api.loans.request, {
    toolId: s.toolId,
    ...dates,
  });
  await s.owner.mutation(api.loans.respond, { loanId, approve: true });
  await s.flush();
  vi.setSystemTime(NOW + 6 * 86_400_000);
  const call = async (method: string, path: string, body = "") => {
    const timestamp = String(Date.now());
    return await s.t.fetch(path, {
      method,
      headers: {
        "X-LendLoop-Timestamp": timestamp,
        "X-LendLoop-Signature": await sign(
          CALLBACK_SECRET,
          timestamp,
          method,
          path,
          body,
        ),
      },
      ...(body ? { body } : {}),
    });
  };
  const post = (path: string, body: object) =>
    call("POST", path, JSON.stringify(body));
  const ref = { loanId, day: "2027-01-16" };
  return { ...s, loanId, call, post, ref };
}

describe("callbacks from n8n", () => {
  test("are refused without a valid, recent signature", async () => {
    const { t, call } = await overdueSetup();
    expect((await t.fetch("/n8n/overdue")).status).toBe(401);
    expect((await call("GET", "/n8n/overdue")).status).toBe(200);

    const old = String(Date.now() - 6 * 60 * 1000);
    const headers = async (ts: string, method: string, path: string) => ({
      "X-LendLoop-Timestamp": ts,
      "X-LendLoop-Signature": await sign(CALLBACK_SECRET, ts, method, path, ""),
    });
    const stale = await headers(old, "GET", "/n8n/overdue");
    expect((await t.fetch("/n8n/overdue", { headers: stale })).status).toBe(
      401,
    );
    // A signature for one endpoint does not work on another.
    const other = await headers(
      String(Date.now()),
      "POST",
      "/n8n/reminders/claim",
    );
    expect((await t.fetch("/n8n/overdue", { headers: other })).status).toBe(
      401,
    );
  });

  test("reject malformed bodies", async () => {
    const { post, ref } = await overdueSetup();
    const claim = "/n8n/reminders/claim";
    expect((await post(claim, { ...ref })).status).toBe(400);
    expect((await post(claim, { ...ref, runId: "1", extra: 1 })).status).toBe(
      400,
    );
    const res = await post(claim, { ...ref, loanId: "nope", runId: "1" });
    expect(await res.json()).toEqual({ claimed: false });
  });

  test("retries never create a second reminder", async () => {
    const { post, call, ref, borrower } = await overdueSetup();
    const claim = async (runId: string) =>
      (await (await post("/n8n/reminders/claim", { ...ref, runId })).json())
        .claimed;
    const report = async (runId: string, status: string) =>
      (await post("/n8n/reminders/report", { ...ref, runId, status })).status;
    const due = async () =>
      (await (await call("GET", "/n8n/overdue")).json()).loans;

    const [item] = await due();
    expect(Object.keys(item).sort()).toEqual(
      ["day", "endDate", "loanId", "name", "to", "tool"].sort(),
    );
    expect(await claim("run-1")).toBe(true);
    expect(await claim("run-1")).toBe(true); // same run, retried
    expect(await claim("run-2")).toBe(false); // another run
    expect(await report("run-2", "sent")).toBe(409);
    expect(await report("run-1", "sent")).toBe(200);
    expect(await report("run-1", "sent")).toBe(200); // retried write-back
    expect(await report("run-1", "failed")).toBe(409); // "sent" is final
    expect(await due()).toEqual([]);
    expect(await claim("run-3")).toBe(false);

    const [loan] = await borrower.query(api.loans.myRequests, {});
    const reminders = loan.activity.filter(
      (a) => a.kind === "overdue_reminder",
    );
    expect(reminders).toHaveLength(1);
    expect(reminders[0].status).toBe("sent");
  });

  test("a failed or abandoned reminder can be taken over", async () => {
    const { post, ref } = await overdueSetup();
    const claim = async (runId: string) =>
      (await (await post("/n8n/reminders/claim", { ...ref, runId })).json())
        .claimed;
    await claim("run-1");
    await post("/n8n/reminders/report", {
      ...ref,
      runId: "run-1",
      status: "failed",
    });
    expect(await claim("run-2")).toBe(true);
    vi.setSystemTime(Date.now() + CLAIM_LEASE_MS + 1);
    expect(await claim("run-3")).toBe(true);
  });

  test("a tool returned after the fetch is not chased", async () => {
    const { post, ref, owner, loanId } = await overdueSetup();
    await owner.mutation(api.loans.markReturned, { loanId });
    const res = await post("/n8n/reminders/claim", { ...ref, runId: "run-1" });
    expect(await res.json()).toEqual({ claimed: false });
  });
});

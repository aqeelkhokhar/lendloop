import { afterEach, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { isDay, overlaps } from "../convex/lib/dates";
import { dates, NOW, setup } from "./helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("a loan goes from request to return and frees the tool", async () => {
  const { owner, borrower, t, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, {
    toolId,
    startDate: "2027-01-10",
    endDate: "2027-01-12",
  });
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  expect((await borrower.query(api.tools.list, {}))[0].available).toBe(false);
  await owner.mutation(api.loans.markReturned, { loanId });
  expect(await t.query(api.tools.listPublic, {})).toHaveLength(1);
});

test("a booking in the future leaves the tool available today", async () => {
  const { owner, borrower, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, {
    toolId,
    ...dates,
  });
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  expect((await borrower.query(api.tools.list, {}))[0].available).toBe(true);
});

test("overlapping dates cannot be approved twice", async () => {
  const { owner, borrower, stranger, toolId } = await setup();
  const first = await borrower.mutation(api.loans.request, {
    toolId,
    ...dates,
  });
  const second = await stranger.mutation(api.loans.request, {
    toolId,
    startDate: "2027-01-14",
    endDate: "2027-01-16",
  });
  await owner.mutation(api.loans.respond, { loanId: first, approve: true });
  await expect(
    owner.mutation(api.loans.respond, { loanId: second, approve: true }),
  ).rejects.toThrow("already booked");
});

test("bad requests are refused", async () => {
  const { owner, borrower, toolId } = await setup();
  const ask = (startDate: string, endDate: string) =>
    borrower.mutation(api.loans.request, { toolId, startDate, endDate });
  await expect(ask("2027-01-09", "2027-01-12")).rejects.toThrow("past");
  await expect(ask("2027-01-14", "2027-01-12")).rejects.toThrow("before");
  await expect(ask("2027-02-30", "2027-03-02")).rejects.toThrow("valid");
  await expect(ask("2027-01-12", "2027-06-12")).rejects.toThrow("limited");
  await expect(
    owner.mutation(api.loans.request, { toolId, ...dates }),
  ).rejects.toThrow("your own");
  await ask(dates.startDate, dates.endDate);
  await expect(ask("2027-01-20", "2027-01-21")).rejects.toThrow("already have");
});

test("an answered request cannot be answered again", async () => {
  const { owner, borrower, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, {
    toolId,
    ...dates,
  });
  await owner.mutation(api.loans.respond, { loanId, approve: false });
  await expect(
    owner.mutation(api.loans.respond, { loanId, approve: true }),
  ).rejects.toThrow("already answered");
});

test("an owner cannot delete a tool that is on loan", async () => {
  const { owner, borrower, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, {
    toolId,
    ...dates,
  });
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  await expect(owner.mutation(api.tools.remove, { toolId })).rejects.toThrow(
    "open loan",
  );
});

test("overdue is derived from the end date", async () => {
  const { owner, borrower, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, {
    toolId,
    ...dates,
  });
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  vi.setSystemTime(NOW + 4 * 86_400_000); // the 14th, the last day
  expect((await borrower.query(api.loans.myRequests, {}))[0].overdue).toBe(
    false,
  );
  vi.setSystemTime(NOW + 5 * 86_400_000);
  expect((await borrower.query(api.loans.myRequests, {}))[0].overdue).toBe(
    true,
  );
});

test("an overdue tool cannot be booked for today", async () => {
  const { owner, borrower, stranger, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, {
    toolId,
    ...dates,
  });
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  vi.setSystemTime(NOW + 6 * 86_400_000);
  const ask = (startDate: string) =>
    stranger.mutation(api.loans.request, {
      toolId,
      startDate,
      endDate: "2027-01-20",
    });
  await expect(ask("2027-01-16")).rejects.toThrow("already booked");
  await ask("2027-01-17");
});

test("date helpers", () => {
  expect(isDay("2028-02-29")).toBe(true);
  expect(isDay("2027-02-29")).toBe(false);
  expect(isDay("2027-1-2")).toBe(false);
  const range = (startDate: string, endDate: string) => ({
    startDate,
    endDate,
  });
  expect(
    overlaps(
      range("2027-01-01", "2027-01-03"),
      range("2027-01-03", "2027-01-05"),
    ),
  ).toBe(true);
  expect(
    overlaps(
      range("2027-01-01", "2027-01-03"),
      range("2027-01-04", "2027-01-05"),
    ),
  ).toBe(false);
});

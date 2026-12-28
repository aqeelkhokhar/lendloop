import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { dates, drill, setup } from "./helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("signed out", () => {
  test("sees only names and categories", async () => {
    const { t } = await setup();
    expect(await t.query(api.tools.listPublic, {})).toEqual([
      { name: "Cordless drill", category: "power_tools" },
    ]);
  });

  test("cannot read or write anything else", async () => {
    const { t, toolId } = await setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow("sign in");
    await expect(t.query(api.loans.myRequests, {})).rejects.toThrow("sign in");
    await expect(t.mutation(api.tools.create, drill)).rejects.toThrow(
      "sign in",
    );
    await expect(
      t.mutation(api.loans.request, { toolId, ...dates }),
    ).rejects.toThrow("sign in");
  });
});

describe("users", () => {
  test("cannot edit or delete someone else's listing", async () => {
    const { stranger, toolId } = await setup();
    await expect(
      stranger.mutation(api.tools.update, { toolId, ...drill, name: "Mine" }),
    ).rejects.toThrow("your own");
    await expect(
      stranger.mutation(api.tools.remove, { toolId }),
    ).rejects.toThrow("your own");
  });

  test("cannot use admin functions", async () => {
    const { owner, borrower } = await setup();
    await expect(owner.query(api.loans.all, {})).rejects.toThrow("Admins");
    await expect(owner.query(api.notifications.failed, {})).rejects.toThrow(
      "Admins",
    );
    await expect(
      owner.mutation(api.users.setTrustedLender, {
        userId: borrower.id,
        trusted: true,
      }),
    ).rejects.toThrow("Admins");
  });

  test("only see requests they are part of, without emails or ids", async () => {
    const { borrower, stranger, owner, toolId } = await setup();
    await borrower.mutation(api.loans.request, { toolId, ...dates });
    expect(await stranger.query(api.loans.myRequests, {})).toEqual([]);
    expect(await stranger.query(api.loans.incoming, {})).toEqual([]);
    const incoming = await owner.query(api.loans.incoming, {});
    expect(incoming).toHaveLength(1);
    expect(JSON.stringify(incoming)).not.toContain("@example.com");
    const list = await stranger.query(api.tools.list, {});
    expect(list[0].owner).toEqual({ name: "Olive", trusted: false, id: null });
  });

  test("only the owner answers and only the borrower cancels", async () => {
    const { borrower, stranger, owner, toolId } = await setup();
    const loanId = await borrower.mutation(api.loans.request, {
      toolId,
      ...dates,
    });
    for (const other of [borrower, stranger])
      await expect(
        other.mutation(api.loans.respond, { loanId, approve: true }),
      ).rejects.toThrow("owner");
    for (const other of [owner, stranger])
      await expect(
        other.mutation(api.loans.cancel, { loanId }),
      ).rejects.toThrow("borrower");
    await owner.mutation(api.loans.respond, { loanId, approve: true });
    await expect(
      borrower.mutation(api.loans.markReturned, { loanId }),
    ).rejects.toThrow("owner");
  });
});

describe("admins", () => {
  test("remove any listing, see all loans and mark trusted lenders", async () => {
    const { admin, borrower, owner, toolId } = await setup();
    await borrower.mutation(api.loans.request, { toolId, ...dates });
    expect(await admin.query(api.loans.all, {})).toHaveLength(1);
    await admin.mutation(api.users.setTrustedLender, {
      userId: owner.id,
      trusted: true,
    });
    const [tool] = await borrower.query(api.tools.list, {});
    expect(tool.owner.trusted).toBe(true);

    await admin.mutation(api.tools.remove, { toolId });
    expect(await borrower.query(api.tools.list, {})).toEqual([]);
    const [mine] = await borrower.query(api.loans.myRequests, {});
    expect(mine.status).toBe("declined");
  });

  test("cannot rewrite a listing or answer for an owner", async () => {
    const { admin, borrower, toolId } = await setup();
    const loanId = await borrower.mutation(api.loans.request, {
      toolId,
      ...dates,
    });
    await expect(
      admin.mutation(api.tools.update, { toolId, ...drill }),
    ).rejects.toThrow("your own");
    await expect(
      admin.mutation(api.loans.respond, { loanId, approve: true }),
    ).rejects.toThrow("owner");
  });
});

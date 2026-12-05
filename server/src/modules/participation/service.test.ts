import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  transaction: vi.fn(),
  emit: vi.fn(),
}));

vi.mock("../../db", async () => ({
  ...(await import("../../db/schema")),
  db: { select: mocks.select, transaction: mocks.transaction },
}));
vi.mock("../../events", () => ({ events: { emit: mocks.emit } }));
vi.mock("../parties/attendancePolicy", () => ({
  ensureNotSuspended: vi.fn(),
}));

import { bookmarks } from "../../db";
import type { AuthUser } from "../../middleware/auth";
import { joinParty, listParties } from "./service";

// Query results are supplied independently of the join's writes, without a live database.
function selection(rows: unknown[]) {
  const result = Promise.resolve(rows);
  return Object.assign(result, {
    from: () => result,
    where: () => result,
    for: () => result,
  });
}

const user: AuthUser = {
  id: "joining-user",
  email: "join@test.local",
  nickname: "Player",
  role: "USER",
  emailVerified: true,
};

function setup({ state, full = false }: { state?: "ACTIVE" | "LEFT"; full?: boolean } = {}) {
  const party = {
    status: full ? "FULL" : "RECRUITING",
    memberCount: full ? 4 : 1,
    capacity: 4,
    startAt: new Date(Date.now() + 86_400_000),
  };
  const deleteWhere = vi.fn().mockResolvedValue(undefined);
  const tx = {
    select: vi.fn()
      .mockReturnValueOnce(selection([party]))
      .mockReturnValueOnce(selection([{ id: user.id }]))
      .mockReturnValueOnce(selection(state ? [{ state }] : [])),
    insert: vi.fn().mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    }),
    delete: vi.fn().mockReturnValue({ where: deleteWhere }),
  };
  mocks.select
    .mockReturnValueOnce(selection([{ passwordHash: null }]))
    .mockReturnValueOnce(selection([]));
  mocks.transaction.mockImplementation(async (callback) => callback(tx));
  return { tx, deleteWhere };
}

beforeEach(() => vi.resetAllMocks());

describe("joining a bookmarked party", () => {
  it.each([undefined, "LEFT", "ACTIVE"] as const)(
    "clears the bookmark within the join transaction (previous membership: %s)",
    async (state) => {
      const { tx, deleteWhere } = setup({ state });
      const result = await joinParty("saved-party", user);
      expect(result.alreadyMember).toBe(state === "ACTIVE");
      expect(tx.delete).toHaveBeenCalledExactlyOnceWith(bookmarks);
      expect(deleteWhere).toHaveBeenCalledOnce();
      const filter = new PgDialect().sqlToQuery(deleteWhere.mock.calls[0][0]);
      expect(filter.params).toEqual(["saved-party", user.id]);
    },
  );

  it("keeps the bookmark when the party is full", async () => {
    const { tx } = setup({ full: true });
    await expect(joinParty("saved-party", user)).rejects.toMatchObject({ code: "PARTY_FULL" });
    expect(tx.delete).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});

describe("main party list", () => {
  it.each([false, true])("includes only future parties (available only: %s)", async (availableOnly) => {
    const where = vi.fn().mockReturnValue({
      orderBy: () => ({ limit: () => ({ offset: async () => [] }) }),
    });
    mocks.select.mockReturnValueOnce({ from: () => ({ where }) })
      .mockReturnValueOnce({ from: () => ({ where: async () => [{ total: 0 }] }) });
    await listParties({ availableOnly });
    const sql = new PgDialect({ casing: "snake_case" }).sqlToQuery(where.mock.calls[0][0]);
    expect(sql.sql).toContain('"parties"."start_at" >');
    expect(sql.params.some((p) => p instanceof Date || (typeof p === "string" && /^\d{4}-/.test(p)))).toBe(true);
    expect(sql.params).toContain("RECRUITING");
    expect(sql.params.includes("FULL")).toBe(!availableOnly);
    expect(sql.params.includes("CLOSED")).toBe(!availableOnly);
    expect(sql.params).not.toContain("CANCELLED");
    if (availableOnly) expect(sql.sql).toContain('"parties"."member_count" < "parties"."capacity"');
  });
});

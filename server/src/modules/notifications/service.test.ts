import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  emit: vi.fn(),
}));
vi.mock("../../db", async () => ({
  ...(await import("../../db/schema")),
  db: { select: mocks.select, insert: mocks.insert, update: mocks.update },
}));
vi.mock("../chat/socket", () => ({ emitToUser: mocks.emit }));
import { markRead, notifyUsers, unreadCount } from "./service";

beforeEach(() => vi.resetAllMocks());
const query = (sql: SQL) => new PgDialect({ casing: "snake_case" }).sqlToQuery(sql);

describe("persistent notification inbox", () => {
  it("deduplicates recipients and emits updates only after saving", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    mocks.insert.mockReturnValue({ values });
    const notice = { kind: "PARTY_UPDATED", title: "Game", body: "Changed", href: "/parties/1" };
    await notifyUsers(["one", "one", "two"], notice);
    expect(values).toHaveBeenCalledWith([
      { userId: "one", ...notice },
      { userId: "two", ...notice },
    ]);
    expect(mocks.emit.mock.calls).toEqual([
      ["one", "notifications:updated", {}],
      ["two", "notifications:updated", {}],
    ]);
    expect(values.mock.invocationCallOrder[0]).toBeLessThan(mocks.emit.mock.invocationCallOrder[0]);
  });
  it("does not announce notifications that failed to save", async () => {
    mocks.insert.mockReturnValue({
      values: vi.fn().mockRejectedValue(new Error("DB unavailable")),
    });
    await expect(
      notifyUsers(["one"], { kind: "x", title: "x", body: "x", href: "/" }),
    ).rejects.toThrow();
    expect(mocks.emit).not.toHaveBeenCalled();
  });
  it("counts only the current user's unread notifications", async () => {
    const where = vi.fn().mockResolvedValue([{ count: 3 }]);
    mocks.select.mockReturnValue({ from: () => ({ where }) });
    expect(await unreadCount("me")).toBe(3);
    const sql = query(where.mock.calls[0][0]);
    expect(sql.params).toEqual(["me"]);
    expect(sql.sql).toContain('"notifications"."read_at" is null');
  });
  it.each([undefined, "notice-id"])(
    "scopes read updates to the current user (id: %s)",
    async (id) => {
      const where = vi.fn().mockReturnValue({ returning: async () => [{ id: "notice-id" }] });
      mocks.update.mockReturnValue({ set: () => ({ where }) });
      await markRead("me", id);
      const sql = query(where.mock.calls[0][0]);
      expect(sql.params).toEqual(id ? ["me", id] : ["me"]);
      expect(sql.sql).toContain('"notifications"."read_at" is null');
    },
  );
  it("rejects attempts to read someone else's notification", async () => {
    mocks.update.mockReturnValue({ set: () => ({ where: () => ({ returning: async () => [] }) }) });
    const where = vi.fn().mockResolvedValue([]);
    mocks.select.mockReturnValue({ from: () => ({ where }) });
    await expect(markRead("me", "theirs")).rejects.toMatchObject({ status: 404 });
    expect(query(where.mock.calls[0][0]).params).toEqual(["theirs", "me"]);
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});

// Example unit test. Run all tests with `npm test` from the project root.
// Vitest docs: https://vitest.dev/guide/
import { describe, expect, it } from "vitest";
import { splitEvenly } from "./split";

const sum = (shares: { amountKrw: number }[]) => shares.reduce((s, x) => s + x.amountKrw, 0);

describe("splitEvenly", () => {
  it("gives the leftover won to the requester", () => {
    const shares = splitEvenly(10_000, ["a", "b", "c"], "c");
    expect(shares).toEqual([
      { userId: "a", amountKrw: 3333 },
      { userId: "b", amountKrw: 3333 },
      { userId: "c", amountKrw: 3334 },
    ]);
  });

  it("always adds up to the total", () => {
    for (const total of [1, 7, 999, 10_001, 123_457]) {
      expect(sum(splitEvenly(total, ["a", "b", "c", "d"], "b"))).toBe(total);
    }
  });

  it("works when the requester is not one of the payers", () => {
    expect(sum(splitEvenly(1000, ["a", "b", "c"], "z"))).toBe(1000);
  });

  it("rejects bad totals", () => {
    expect(() => splitEvenly(0, ["a"], "a")).toThrow();
    expect(() => splitEvenly(10.5, ["a"], "a")).toThrow();
  });
});

import {
  canEditOrCancel,
  checkCustomAmounts,
  checkStatusChange,
  initialStatus,
  isComplete,
} from "./split";

describe("checkCustomAmounts (FR-118)", () => {
  it("accepts amounts that add up to the total", () => {
    expect(
      checkCustomAmounts(10_000, [
        { userId: "a", amountKrw: 6000 },
        { userId: "b", amountKrw: 4000 },
      ]),
    ).toBeNull();
  });
  it("rejects amounts that don't add up", () => {
    expect(
      checkCustomAmounts(10_000, [
        { userId: "a", amountKrw: 6000 },
        { userId: "b", amountKrw: 3000 },
      ]),
    ).toMatch(/add up/);
  });
  it("rejects duplicates, negatives and decimals", () => {
    expect(
      checkCustomAmounts(10, [
        { userId: "a", amountKrw: 5 },
        { userId: "a", amountKrw: 5 },
      ]),
    ).toMatch(/twice/);
    expect(
      checkCustomAmounts(10, [
        { userId: "a", amountKrw: 15 },
        { userId: "b", amountKrw: -5 },
      ]),
    ).toMatch(/whole/);
    expect(
      checkCustomAmounts(10, [
        { userId: "a", amountKrw: 9.5 },
        { userId: "b", amountKrw: 0.5 },
      ]),
    ).toMatch(/whole/);
  });
});

describe("share statuses (FR-113, FR-114)", () => {
  const open = { status: "OPEN" as const, requesterId: "req" };
  const member = { id: "m", isAdmin: false };
  const requester = { id: "req", isAdmin: false };
  const admin = { id: "adm", isAdmin: true };
  const unpaid = { userId: "m", status: "UNPAID" as const };
  const paid = { userId: "m", status: "PAID" as const };

  it("requester's own share starts confirmed, others unpaid", () => {
    expect(initialStatus("req", "req", 3334)).toBe("CONFIRMED");
    expect(initialStatus("m", "req", 3333)).toBe("UNPAID");
    expect(initialStatus("m", "req", 0)).toBe("CONFIRMED");
  });

  it("a member can mark only their own share as paid", () => {
    expect(checkStatusChange(member, open, unpaid, "PAID")).toBeNull();
    expect(checkStatusChange({ id: "other", isAdmin: false }, open, unpaid, "PAID")).not.toBeNull();
    expect(checkStatusChange(member, open, unpaid, "CONFIRMED")).not.toBeNull();
  });

  it("the requester confirms or sends back to unpaid", () => {
    expect(checkStatusChange(requester, open, paid, "CONFIRMED")).toBeNull();
    expect(checkStatusChange(requester, open, paid, "UNPAID")).toBeNull();
    expect(
      checkStatusChange(requester, open, { userId: "req", status: "CONFIRMED" }, "UNPAID"),
    ).not.toBeNull();
  });

  it("a member can't undo a confirmed share; an admin can change anything", () => {
    const confirmed = { userId: "m", status: "CONFIRMED" as const };
    expect(checkStatusChange(member, open, confirmed, "UNPAID")).not.toBeNull();
    expect(checkStatusChange(admin, open, confirmed, "UNPAID")).toBeNull();
    expect(
      checkStatusChange(admin, { ...open, status: "COMPLETED" }, confirmed, "UNPAID"),
    ).toBeNull();
  });

  it("nothing changes on cancelled settlements", () => {
    expect(
      checkStatusChange(admin, { ...open, status: "CANCELLED" }, unpaid, "PAID"),
    ).not.toBeNull();
  });

  it("is complete only when everyone is confirmed", () => {
    expect(isComplete([{ status: "CONFIRMED" }, { status: "CONFIRMED" }])).toBe(true);
    expect(isComplete([{ status: "CONFIRMED" }, { status: "PAID" }])).toBe(false);
  });
});

describe("edit / cancel rule (FR-116)", () => {
  const s = { status: "OPEN" as const, requesterId: "req" };
  it("allowed while nobody else has paid", () => {
    expect(
      canEditOrCancel(
        s,
        [
          { userId: "req", status: "CONFIRMED" },
          { userId: "m", status: "UNPAID" },
        ],
        "req",
      ),
    ).toBeNull();
  });
  it("blocked once someone paid, or for other people", () => {
    expect(canEditOrCancel(s, [{ userId: "m", status: "PAID" }], "req")).toMatch(/paid/);
    expect(canEditOrCancel(s, [], "m")).toMatch(/requested/);
  });
});

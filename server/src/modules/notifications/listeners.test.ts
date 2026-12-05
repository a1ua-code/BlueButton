import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Events } from "../../events";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  notify: vi.fn(),
  handlers: {} as Record<string, (payload: Events[keyof Events]) => Promise<unknown>>,
}));
vi.mock("../../db", async () => ({
  ...(await import("../../db/schema")),
  db: { select: mocks.select },
}));
vi.mock("./service", () => ({ notifyUsers: mocks.notify }));
vi.mock("../../events", () => ({
  events: {
    on: (name: string, fn: (payload: Events[keyof Events]) => Promise<unknown>) => {
      mocks.handlers[name] = fn;
    },
  },
}));
import { registerInAppNotifications } from "./listeners";

function rows(value: unknown[]) {
  mocks.select.mockReturnValueOnce({ from: () => ({ where: async () => value }) });
}
const fire = <K extends keyof Events>(name: K, event: Events[K]) => mocks.handlers[name](event);
beforeEach(() => {
  vi.resetAllMocks();
  registerInAppNotifications();
});

describe("notification recipients", () => {
  it("notifies members and bookmarkers once about party info changes", async () => {
    rows([{ title: "Game night" }]);
    rows([{ userId: "member" }]);
    rows([{ userId: "saved" }, { userId: "member" }]);
    await fire("party.updated", { partyId: "party", changes: ["Description changed"] });
    expect(mocks.notify).toHaveBeenCalledExactlyOnceWith(["member", "saved"], {
      kind: "PARTY_UPDATED",
      title: "Game night",
      body: "Party details changed: Description changed.",
      href: "/parties/party",
    });
  });
  it("sends cancellation to members and bookmarkers, excluding the cancelling user", async () => {
    rows([{ title: "Game night" }]);
    rows([{ userId: "host" }, { userId: "member" }]);
    rows([{ userId: "saved" }]);
    await fire("party.cancelled", { partyId: "party", byUserId: "host" });
    expect(mocks.notify).toHaveBeenCalledWith(
      ["member", "saved"],
      expect.objectContaining({ kind: "PARTY_CANCELLED" }),
    );
  });
  it("notifies a removed participant even after their active membership ends", async () => {
    rows([{ title: "Game night" }]);
    rows([{ userId: "host" }]);
    await fire("member.left", {
      partyId: "party",
      userId: "removed",
      nickname: "Player",
      removed: true,
    });
    expect(mocks.notify).toHaveBeenCalledWith(
      ["host", "removed"],
      expect.objectContaining({ kind: "PARTY_UPDATED" }),
    );
  });
  it("alerts eligible bookmarkers when a full party gets a seat", async () => {
    rows([{ title: "Game night" }]);
    rows([{ userId: "host" }]);
    rows([
      {
        title: "Game night",
        status: "RECRUITING",
        capacity: 4,
        memberCount: 3,
        startAt: new Date(Date.now() + 3600000),
      },
    ]);
    rows(["saved", "active", "removed", "left"].map((userId) => ({ userId })));
    rows([
      { userId: "active", state: "ACTIVE" },
      { userId: "removed", state: "REMOVED" },
      { userId: "left", state: "LEFT" },
    ]);
    await fire("party.status_changed", { partyId: "party", from: "FULL", to: "RECRUITING" });
    expect(mocks.notify).toHaveBeenLastCalledWith(
      ["saved", "left"],
      expect.objectContaining({ kind: "SEAT_AVAILABLE" }),
    );
  });
  it.each([
    { startAt: new Date(0) },
    { status: "FULL" },
    { memberCount: 4 },
    { hiddenByAdminAt: new Date() },
  ])("does not advertise an unavailable party: %j", async (override) => {
    rows([{ title: "Game night" }]);
    rows([]);
    rows([
      {
        status: "RECRUITING",
        capacity: 4,
        memberCount: 3,
        startAt: new Date(Date.now() + 3600000),
        ...override,
      },
    ]);
    await fire("party.status_changed", { partyId: "party", from: "FULL", to: "RECRUITING" });
    expect(mocks.notify.mock.calls.some(([, notice]) => notice.kind === "SEAT_AVAILABLE")).toBe(
      false,
    );
  });
  it("keeps a cancellation notice when the sole host removes a bookmarked party", async () => {
    await fire("party.deleted", { title: "Gone", bookmarkerIds: ["saved"] });
    expect(mocks.notify).toHaveBeenCalledWith(
      ["saved"],
      expect.objectContaining({ kind: "PARTY_CANCELLED", href: "/bookmarks" }),
    );
  });
  it("delivers payment reminders to unpaid shares, including former members", async () => {
    rows([{ id: "settlement", status: "OPEN", item: "Snacks" }]);
    rows([{ userId: "former-member", amount: 5000 }]);
    await fire("settlement.reminded", { settlementId: "settlement" });
    expect(mocks.notify).toHaveBeenCalledExactlyOnceWith(["former-member"], {
      kind: "SETTLEMENT_REMINDER",
      title: "Unpaid settlement reminder",
      body: "Please pay your share of “Snacks”: 5,000 KRW.",
      href: "/settlements",
    });
  });
  it("ignores payment reminders for closed settlements", async () => {
    rows([{ id: "settlement", status: "COMPLETED" }]);
    await fire("settlement.reminded", { settlementId: "settlement" });
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";
import { canDeleteMessage, cleanBody, findMentions } from "./rules";

const members = [
  { id: "1", nickname: "Alice" },
  { id: "2", nickname: "Alice2" },
  { id: "3", nickname: "Bob" },
];

describe("findMentions (FR-102)", () => {
  it("finds members by nickname, case-insensitive", () => {
    expect(findMentions("hi @bob, are you coming?", members)).toEqual(["3"]);
  });
  it("doesn't confuse similar nicknames", () => {
    expect(findMentions("@Alice2 see you", members)).toEqual(["2"]);
    expect(findMentions("@Alice and @Alice2", members).sort()).toEqual(["1", "2"]);
  });
  it("ignores emails and unknown names", () => {
    expect(findMentions("mail bob@bob.com or @Carol", members)).toEqual([]);
  });
  it("@all mentions everyone", () => {
    expect(findMentions("@all dinner after?", members).sort()).toEqual(["1", "2", "3"]);
  });
});

describe("cleanBody (FR-99)", () => {
  it("trims and rejects empty text", () => {
    expect(cleanBody("  hi ")).toEqual({ body: "hi" });
    expect(cleanBody("   ")).toHaveProperty("error");
    expect(cleanBody(undefined)).toHaveProperty("error");
    expect(cleanBody("", { allowEmpty: true })).toEqual({ body: "" });
    expect(cleanBody("x".repeat(2001))).toHaveProperty("error");
  });
});

describe("canDeleteMessage (FR-101)", () => {
  const now = new Date("2026-11-27T10:00:00Z");
  const msg = (minutesAgo: number, extra = {}) => ({
    senderId: "u",
    type: "USER",
    createdAt: new Date(now.getTime() - minutesAgo * 60_000),
    deletedAt: null,
    ...extra,
  });
  it("own message within 5 minutes", () => {
    expect(canDeleteMessage(msg(4), "u", now).ok).toBe(true);
    expect(canDeleteMessage(msg(6), "u", now).ok).toBe(false);
  });
  it("not someone else's, not system messages", () => {
    expect(canDeleteMessage(msg(1), "other", now).ok).toBe(false);
    expect(canDeleteMessage(msg(1, { type: "SYSTEM", senderId: null }), "u", now).ok).toBe(false);
  });
});

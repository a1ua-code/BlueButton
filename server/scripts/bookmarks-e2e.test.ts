import { describe, expect, it } from "vitest";
import { checkBookmarks } from "./bookmarks-e2e";

// Verify the smoke check's cleanup without connecting to any database or server.
function fakeApi({ loseSaveResponse = false, wrongDetail = false } = {}) {
  const original = { id: "existing", bookmarkedAt: "2026-01-01T00:00:00Z" };
  let saved = [original];
  let loggedOut = false;
  let deletes = 0;
  const fetchImpl: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname.replace(/^\/api/, "");
    const method = init?.method ?? "GET";
    const authenticated = !!new Headers(init?.headers).get("cookie");
    const json = (data: unknown, status = 200, headers = {}) =>
      new Response(JSON.stringify(data), { status, headers });

    if (path === "/health") return json({ ok: true });
    if (path === "/auth/login")
      return json({ user: { id: "alice" } }, 200, { "set-cookie": "session=test; HttpOnly" });
    if (path === "/auth/logout") {
      loggedOut = true;
      return new Response(null, { status: 204 });
    }
    if (!authenticated) return json({ error: "UNAUTHORIZED" }, 401);
    if (path === "/me/bookmarks") return json({ parties: saved });
    if (path === "/parties") return json({ parties: [{ id: "test-party" }] });
    if (path === "/parties/test-party") {
      return json({
        party: {
          isBookmarked: !wrongDetail && saved.some((p) => p.id === "test-party"),
          memberCount: 2,
        },
      });
    }
    if (path === "/parties/test-party/bookmark" && method === "PUT") {
      if (!saved.some((p) => p.id === "test-party")) {
        saved.unshift({ id: "test-party", bookmarkedAt: "2026-11-30T00:00:00Z" });
      }
      if (loseSaveResponse) throw new Error("Connection lost after insert");
      return json({ bookmarked: true });
    }
    if (path === "/parties/test-party/bookmark" && method === "DELETE") {
      deletes++;
      saved = saved.filter((p) => p.id !== "test-party");
      return json({ bookmarked: false });
    }
    throw new Error(`Unexpected request: ${method} ${path}`);
  };
  return { fetchImpl, original, state: () => ({ saved, loggedOut, deletes }) };
}

describe("bookmark smoke check cleanup (no database)", () => {
  it("checks the API flow and preserves existing bookmarks", async () => {
    const api = fakeApi();
    await checkBookmarks({ fetchImpl: api.fetchImpl, log: () => {} });
    expect(api.state()).toEqual({ saved: [api.original], loggedOut: true, deletes: 3 });
  });

  it("cleans up a save even when its response is lost", async () => {
    const api = fakeApi({ loseSaveResponse: true });
    await expect(checkBookmarks({ fetchImpl: api.fetchImpl, log: () => {} })).rejects.toThrow(
      "Bookmark check failed",
    );
    expect(api.state()).toEqual({ saved: [api.original], loggedOut: true, deletes: 1 });
  });

  it("cleans up after an assertion fails", async () => {
    const api = fakeApi({ wrongDetail: true });
    await expect(checkBookmarks({ fetchImpl: api.fetchImpl, log: () => {} })).rejects.toThrow(
      "Bookmark check failed",
    );
    expect(api.state()).toEqual({ saved: [api.original], loggedOut: true, deletes: 1 });
  });

  it("refuses to modify an existing bookmark and still logs out", async () => {
    const api = fakeApi();
    await expect(
      checkBookmarks({ partyId: "existing", fetchImpl: api.fetchImpl, log: () => {} }),
    ).rejects.toThrow("Bookmark check failed");
    expect(api.state()).toEqual({ saved: [api.original], loggedOut: true, deletes: 0 });
  });
});

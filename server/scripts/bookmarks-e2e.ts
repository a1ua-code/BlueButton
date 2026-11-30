// Real API smoke check. Run against your local dev server: npm run test:bookmarks
// Adds one initially absent bookmark, tests it, then removes it and logs out in finally.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

type SavedParty = { id: string; bookmarkedAt: string };
type BookmarkList = { parties: SavedParty[] };
type Options = {
  base?: string;
  email?: string;
  password?: string;
  partyId?: string;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
};

export async function checkBookmarks({
  base = "http://localhost:4000",
  email = "alice@kaist.ac.kr",
  password = "password123",
  partyId,
  fetchImpl = fetch,
  log = console.log,
}: Options = {}) {
  let cookie = "";
  let cleanupPartyId: string | undefined;
  const failures: unknown[] = [];

  async function request<T>(path: string, method = "GET", body?: unknown, guest = false) {
    const response = await fetchImpl(`${base.replace(/\/$/, "")}/api${path}`, {
      method,
      headers: {
        ...(!guest && cookie ? { cookie } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    return {
      status: response.status,
      cookie: (response.headers.get("set-cookie") ?? "").split(";")[0],
      data: (response.status === 204 ? undefined : await response.json()) as T,
    };
  }

  function status(actual: number, expected: number, label: string) {
    assert.equal(actual, expected, `${label}: expected HTTP ${expected}, received ${actual}`);
  }

  async function list() {
    const response = await request<BookmarkList>("/me/bookmarks");
    status(response.status, 200, "List bookmarks");
    return response.data.parties;
  }

  // Include timestamps so existing bookmarks must retain their original save order.
  const snapshot = (rows: SavedParty[]) =>
    rows.map(({ id, bookmarkedAt }) => ({ id, bookmarkedAt }));

  try {
    const health = await request("/health", "GET", undefined, true);
    status(health.status, 200, "API health (start npm run dev first)");
    const login = await request("/auth/login", "POST", { email, password }, true);
    cookie = login.cookie;
    status(login.status, 200, "Login (check BOOKMARK_EMAIL and BOOKMARK_PASSWORD)");
    assert.ok(cookie, "Login did not return a session cookie");
    const before = await list();

    if (!partyId) {
      const response = await request<{
        parties: { id: string }[];
        page: number;
        pageSize: number;
        total: number;
      }>("/parties?includeFull=true");
      status(response.status, 200, "Find an unsaved party");
      partyId = response.data.parties.find((p) => !before.some((b) => b.id === p.id))?.id;
    }
    assert.ok(
      partyId,
      "No unsaved party found. Set BOOKMARK_PARTY_ID to an existing unsaved party ID.",
    );
    assert.ok(
      !before.some((p) => p.id === partyId),
      "That party is already bookmarked. Choose an unsaved party; existing bookmarks are preserved.",
    );
    const path = `/parties/${encodeURIComponent(partyId)}`;
    const original = await request<{ party: { isBookmarked: boolean; memberCount: number } }>(path);
    status(original.status, 200, "Read party");
    assert.equal(original.data.party.isBookmarked, false);

    for (const [route, method] of [
      ["/me/bookmarks", "GET"],
      [`${path}/bookmark`, "PUT"],
      [`${path}/bookmark`, "DELETE"],
    ]) {
      status(
        (await request(route, method, undefined, true)).status,
        401,
        `Guest ${method} ${route}`,
      );
    }
    log("PASS: guests cannot list, add, or remove bookmarks");

    // Set before the request: even if the response is lost after a successful insert, cleanup runs.
    cleanupPartyId = partyId;
    for (let attempt = 0; attempt < 2; attempt++) {
      const added = await request<{ bookmarked: boolean }>(`${path}/bookmark`, "PUT");
      status(added.status, 200, "Add bookmark");
      assert.equal(added.data.bookmarked, true);
    }
    const saved = await list();
    assert.equal(
      saved.filter((p) => p.id === partyId).length,
      1,
      "Repeated saves must not create duplicates",
    );
    assert.equal(saved[0]?.id, partyId, "Newest bookmark should appear first");
    assert.deepEqual(snapshot(saved.filter((p) => p.id !== partyId)), snapshot(before));
    const detail = await request<{ party: { isBookmarked: boolean; memberCount: number } }>(path);
    status(detail.status, 200, "Read saved party");
    assert.equal(detail.data.party.isBookmarked, true);
    assert.equal(
      detail.data.party.memberCount,
      original.data.party.memberCount,
      "Bookmarking must not join the party",
    );
    log("PASS: save, duplicate prevention, newest-first order, and party detail state");

    for (let attempt = 0; attempt < 2; attempt++) {
      const removed = await request<{ bookmarked: boolean }>(`${path}/bookmark`, "DELETE");
      status(removed.status, 200, "Remove bookmark");
      assert.equal(removed.data.bookmarked, false);
    }
    const after = await request<{ party: { isBookmarked: boolean } }>(path);
    status(after.status, 200, "Read unsaved party");
    assert.equal(after.data.party.isBookmarked, false);
    assert.deepEqual(
      snapshot(await list()),
      snapshot(before),
      "Original bookmarks must be preserved",
    );
    log("PASS: removal, repeated removal, and original bookmarks preserved");
  } catch (error) {
    failures.push(error);
  } finally {
    if (cookie && cleanupPartyId) {
      try {
        const response = await request(
          `/parties/${encodeURIComponent(cleanupPartyId)}/bookmark`,
          "DELETE",
        );
        status(response.status, 200, "Clean up test bookmark");
        assert.ok(!(await list()).some((p) => p.id === cleanupPartyId));
        log("CLEANUP: test bookmark removed");
      } catch (error) {
        failures.push(
          new Error(
            `Cleanup failed. Remove the test bookmark for party ${cleanupPartyId} in the app.`,
            { cause: error },
          ),
        );
      }
    }
    if (cookie) {
      try {
        status((await request("/auth/logout", "POST")).status, 204, "Log out test session");
      } catch (error) {
        failures.push(error);
      }
    }
  }
  if (failures.length) throw new AggregateError(failures, "Bookmark check failed");
  log("PASS: all bookmark API checks passed; test session logged out");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--help")) {
    console.log(`Run npm run dev first, then npm run test:bookmarks in another terminal.
Defaults: API_URL=http://localhost:4000, seeded Alice account (password123).
Optional: BOOKMARK_EMAIL, BOOKMARK_PASSWORD, BOOKMARK_PARTY_ID.
This temporarily writes a bookmark and a login session, then removes both.
Login also updates the account's failed-login/lock fields. Existing bookmarks are preserved.
Use your local development database. Do not run db:seed or db:reset to test this feature.`);
  } else {
    checkBookmarks({
      base: process.env.API_URL,
      email: process.env.BOOKMARK_EMAIL,
      password: process.env.BOOKMARK_PASSWORD,
      partyId: process.env.BOOKMARK_PARTY_ID,
    }).catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  }
}

import { and, eq } from "drizzle-orm";
import { bookmarks, db, parties, partyMembers, settlements, settlementShares } from "../../db";
import { events } from "../../events";
import { notifyUsers, type Notice } from "./service";

async function audience(partyId: string, includeBookmarks: boolean) {
  const members = await db
    .select({ userId: partyMembers.userId })
    .from(partyMembers)
    .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.state, "ACTIVE")));
  const saved = includeBookmarks
    ? await db
        .select({ userId: bookmarks.userId })
        .from(bookmarks)
        .where(eq(bookmarks.partyId, partyId))
    : [];
  return [...new Set([...members, ...saved].map((m) => m.userId))];
}

async function partyNotice(
  partyId: string,
  notice: Omit<Notice, "title" | "href">,
  includeBookmarks = false,
  exceptUserId?: string,
  extraUserId?: string,
) {
  const [p] = await db
    .select({ title: parties.title })
    .from(parties)
    .where(eq(parties.id, partyId));
  if (!p) return;
  const ids = await audience(partyId, includeBookmarks);
  if (extraUserId) ids.push(extraUserId);
  await notifyUsers(
    ids.filter((id) => id !== exceptUserId),
    {
      ...notice,
      title: p.title,
      href: `/parties/${partyId}`,
    },
  );
}

export function registerInAppNotifications() {
  events.on("party.updated", (e) =>
    partyNotice(
      e.partyId,
      {
        kind: "PARTY_UPDATED",
        body: `Party details changed: ${e.changes.join("; ")}.`,
      },
      true,
    ),
  );
  events.on("party.cancelled", (e) =>
    partyNotice(
      e.partyId,
      {
        kind: "PARTY_CANCELLED",
        body: "This party has been cancelled.",
      },
      true,
      e.byUserId,
    ),
  );
  events.on("party.deleted", (e) =>
    notifyUsers(e.bookmarkerIds, {
      kind: "PARTY_CANCELLED",
      title: e.title,
      body: "The host cancelled and removed this bookmarked party.",
      href: "/bookmarks",
    }),
  );
  events.on("host.transferred", (e) =>
    partyNotice(
      e.partyId,
      {
        kind: "PARTY_UPDATED",
        body: `${e.newHostNickname} is now the host.`,
      },
      true,
      e.previousHostId,
    ),
  );
  events.on("member.joined", (e) =>
    partyNotice(
      e.partyId,
      {
        kind: "PARTY_UPDATED",
        body: `${e.nickname} joined the party.`,
      },
      false,
      e.userId,
    ),
  );
  events.on("member.left", (e) =>
    partyNotice(
      e.partyId,
      {
        kind: "PARTY_UPDATED",
        body: e.removed
          ? `${e.nickname} was removed from the party.`
          : `${e.nickname} left the party.`,
      },
      false,
      e.removed ? undefined : e.userId,
      e.removed ? e.userId : undefined,
    ),
  );
  events.on("party.status_changed", async (e) => {
    if (e.to === "CANCELLED") return;
    await partyNotice(
      e.partyId,
      {
        kind: "PARTY_UPDATED",
        body: `Party status changed to ${e.to.toLowerCase()}.`,
      },
      e.to !== "RECRUITING",
    );
    if (e.to !== "RECRUITING") return;
    const [p] = await db.select().from(parties).where(eq(parties.id, e.partyId));
    if (
      !p ||
      p.status !== "RECRUITING" ||
      p.startAt <= new Date() ||
      p.memberCount >= p.capacity ||
      p.hiddenByAdminAt
    )
      return;
    const saved = await db
      .select({ userId: bookmarks.userId })
      .from(bookmarks)
      .where(eq(bookmarks.partyId, e.partyId));
    const memberships = await db
      .select({ userId: partyMembers.userId, state: partyMembers.state })
      .from(partyMembers)
      .where(eq(partyMembers.partyId, e.partyId));
    const excluded = new Set(memberships.filter((m) => m.state !== "LEFT").map((m) => m.userId));
    await notifyUsers(
      saved.map((b) => b.userId).filter((id) => !excluded.has(id)),
      {
        kind: "SEAT_AVAILABLE",
        title: p.title,
        body: "A seat is available in your bookmarked party!",
        href: `/parties/${e.partyId}`,
      },
    );
  });
  events.on("settlement.reminded", async (e) => {
    const [s] = await db.select().from(settlements).where(eq(settlements.id, e.settlementId));
    if (!s || s.status !== "OPEN") return;
    const unpaid = await db
      .select({ userId: settlementShares.userId, amount: settlementShares.amountKrw })
      .from(settlementShares)
      .where(and(eq(settlementShares.settlementId, s.id), eq(settlementShares.status, "UNPAID")));
    for (const share of unpaid)
      await notifyUsers([share.userId], {
        kind: "SETTLEMENT_REMINDER",
        title: "Unpaid settlement reminder",
        body: `Please pay your share of “${s.item}”: ${share.amount.toLocaleString("en-US")} KRW.`,
        href: "/settlements",
      });
  });
}

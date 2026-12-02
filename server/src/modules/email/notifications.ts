// Party emails to members (SRS FR-23). OWNER: A
// Listens to B's party events; nothing in B's code had to change. Members can switch these
// emails off in their profile (FR-25), and they only go to verified, active accounts.
import { and, eq, ne } from "drizzle-orm";
import { db, parties, partyMembers } from "../../db";
import { events } from "../../events";
import { appUrl, notifyByEmail } from "./service";

async function party(partyId: string) {
  const [p] = await db
    .select({ title: parties.title, startAt: parties.startAt, hostId: parties.hostId })
    .from(parties)
    .where(eq(parties.id, partyId));
  return p;
}

/** Active members of a party, except `exceptUserId` (usually whoever made the change). */
async function members(partyId: string, exceptUserId?: string) {
  const rows = await db
    .select({ userId: partyMembers.userId })
    .from(partyMembers)
    .where(
      and(
        eq(partyMembers.partyId, partyId),
        eq(partyMembers.state, "ACTIVE"),
        exceptUserId ? ne(partyMembers.userId, exceptUserId) : undefined,
      ),
    );
  return rows.map((r) => r.userId);
}

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d) + " KST";

export function registerEmailNotifications() {
  events.on("party.updated", async (e) => {
    const p = await party(e.partyId);
    if (!p) return;
    for (const userId of await members(e.partyId, p.hostId)) {
      await notifyByEmail(userId, "partyUpdated", { title: p.title, changes: e.changes, url: appUrl(`/parties/${e.partyId}`) });
    }
  });

  events.on("party.cancelled", async (e) => {
    const p = await party(e.partyId);
    if (!p) return;
    for (const userId of await members(e.partyId, e.byUserId)) {
      await notifyByEmail(userId, "partyCancelled", { title: p.title, when: when(p.startAt), url: appUrl("/") });
    }
  });

  events.on("host.transferred", async (e) => {
    const p = await party(e.partyId);
    if (!p) return;
    for (const userId of await members(e.partyId, e.previousHostId)) {
      await notifyByEmail(userId, "hostChanged", {
        title: p.title,
        newHost: userId === e.newHostId ? "You" : e.newHostNickname,
        url: appUrl(`/parties/${e.partyId}`),
      });
    }
  });
}

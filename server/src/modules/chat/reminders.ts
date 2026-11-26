// FR-108: a chat reminder about 2 hours before a party starts. OWNER: D
//
// Every minute we look for parties that start within the next 2 hours and haven't had a
// reminder for their current start time yet. The party_reminders table remembers which
// start time was reminded, so a restart never sends it twice, and moving the start time
// (host edit) gives a fresh reminder for the new time. Cancelled parties get none.
import { and, eq, gt, isNull, lte, ne, or } from "drizzle-orm";
import { config } from "../../config";
import { db, parties, partyReminders } from "../../db";

export const REMINDER_HOURS = 2;
const CHECK_EVERY_MS = 60_000;

type Post = (partyId: string, text: string) => Promise<unknown>;

function formatStart(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: config.timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** Posts all reminders that are due now. Exported so tests and scripts can call it directly. */
export async function sendDueReminders(post: Post, now = new Date()) {
  const due = await db
    .select({
      id: parties.id,
      startAt: parties.startAt,
      locationName: parties.locationName,
    })
    .from(parties)
    .leftJoin(partyReminders, eq(partyReminders.partyId, parties.id))
    .where(
      and(
        ne(parties.status, "CANCELLED"),
        gt(parties.startAt, now),
        lte(parties.startAt, new Date(now.getTime() + REMINDER_HOURS * 3600_000)),
        or(isNull(partyReminders.partyId), ne(partyReminders.startAt, parties.startAt)),
      ),
    );

  for (const p of due) {
    // Claim it first, so two server instances can't both post the same reminder.
    const claimed = await db
      .insert(partyReminders)
      .values({ partyId: p.id, startAt: p.startAt })
      .onConflictDoUpdate({
        target: partyReminders.partyId,
        set: { startAt: p.startAt, sentAt: new Date() },
        setWhere: ne(partyReminders.startAt, p.startAt),
      })
      .returning({ partyId: partyReminders.partyId });
    if (claimed.length === 0) continue;
    await post(
      p.id,
      `⏰ Reminder: the party starts at ${formatStart(p.startAt)} at ${p.locationName}. See you soon!`,
    );
  }
  return due.length;
}

let timer: NodeJS.Timeout | undefined;

export function startReminderJob(post: Post) {
  if (timer) return;
  const run = () =>
    sendDueReminders(post).catch((err) => console.error("[chat] reminder job failed:", err));
  void run();
  timer = setInterval(run, CHECK_EVERY_MS);
  timer.unref(); // don't keep the process alive just for this
}

export function stopReminderJob() {
  if (timer) clearInterval(timer);
  timer = undefined;
}

// Profiles and account deactivation/deletion. OWNER: A  (SRS FR-07, FR-08, FR-10, FR-83)
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, count, eq, gt, inArray, isNull, lte, ne } from "drizzle-orm";
import {
  attendanceIncidents,
  bookmarks,
  db,
  hiddenParties,
  parties,
  partyMembers,
  sessions,
  users,
  type EmailPrefs,
} from "../../db";
import { AppError, conflict, notFound } from "../../lib/errors";
import type { AuthUser } from "../../middleware/auth";
import { leaveParty } from "../participation/service";
import { track } from "../analytics/track";

/**
 * Reliability numbers shown on profiles (FR-10).
 * - hosted: parties this user hosted that were not cancelled
 * - joined: parties this user took part in (as a participant) whose start time has passed
 * - noShows: no-shows recorded by B's attendance feature (attendance_incidents, type NO_SHOW,
 *   not revoked by an admin). Read-only here; B owns that table.
 */
export async function reliabilityStats(userId: string) {
  const now = new Date();
  const [[hosted], [joined], [noShows]] = await Promise.all([
    db
      .select({ n: count() })
      .from(parties)
      .where(and(eq(parties.hostId, userId), ne(parties.status, "CANCELLED"))),
    db
      .select({ n: count() })
      .from(partyMembers)
      .innerJoin(parties, eq(parties.id, partyMembers.partyId))
      .where(
        and(
          eq(partyMembers.userId, userId),
          eq(partyMembers.role, "PARTICIPANT"),
          eq(partyMembers.state, "ACTIVE"),
          ne(parties.status, "CANCELLED"),
          lte(parties.startAt, now),
        ),
      ),
    db
      .select({ n: count() })
      .from(attendanceIncidents)
      .where(
        and(
          eq(attendanceIncidents.userId, userId),
          eq(attendanceIncidents.type, "NO_SHOW"),
          isNull(attendanceIncidents.revokedAt),
        ),
      ),
  ]);
  return { hosted: hosted.n, joined: joined.n, noShows: noShows.n };
}

export async function getMyProfile(user: AuthUser) {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      nickname: users.nickname,
      bio: users.bio,
      role: users.role,
      createdAt: users.createdAt,
      emailVerifiedAt: users.emailVerifiedAt,
      emailPrefs: users.emailPrefs,
    })
    .from(users)
    .where(eq(users.id, user.id));
  if (!row) throw notFound("User");
  const { emailVerifiedAt, ...rest } = row;
  return { ...rest, emailVerified: emailVerifiedAt !== null, stats: await reliabilityStats(user.id) };
}

/** What other users see (FR-83). Deleted accounts are not shown. */
export async function getPublicProfile(userId: string) {
  const [row] = await db
    .select({
      id: users.id,
      nickname: users.nickname,
      bio: users.bio,
      status: users.status,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!row || row.status === "DELETED") throw notFound("User");
  const { status, ...rest } = row;
  return { ...rest, active: status === "ACTIVE", stats: await reliabilityStats(userId) };
}

export async function updateProfile(
  user: AuthUser,
  input: { nickname?: string; bio?: string | null },
) {
  if (input.nickname && input.nickname !== user.nickname) {
    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.nickname, input.nickname), ne(users.id, user.id)));
    if (taken) {
      throw new AppError(409, "NICKNAME_TAKEN", "This nickname is taken.", {
        nickname: "This nickname is taken.",
      });
    }
  }
  await db
    .update(users)
    .set({
      ...(input.nickname !== undefined && { nickname: input.nickname }),
      ...(input.bio !== undefined && { bio: input.bio || null }),
    })
    .where(eq(users.id, user.id));
  track("user.profile_updated", { userId: user.id });
  return getMyProfile(user);
}

async function checkPassword(userId: string, password: string) {
  const [row] = await db
    .select({ hash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  if (!row || !(await bcrypt.compare(password, row.hash))) {
    throw new AppError(403, "WRONG_PASSWORD", "Incorrect password.", {
      password: "Incorrect password.",
    });
  }
}

/** Parties this user hosts that have not happened yet and are not cancelled. */
async function upcomingHostedParties(userId: string) {
  return db
    .select({ id: parties.id, title: parties.title })
    .from(parties)
    .where(
      and(
        eq(parties.hostId, userId),
        inArray(parties.status, ["RECRUITING", "FULL", "CLOSED"]),
        gt(parties.startAt, new Date()),
      ),
    );
}

/**
 * Deactivate (FR-08): the account is switched off and logged out everywhere. Data stays,
 * so an admin can reactivate it later. Upcoming parties the user hosts must be handled first.
 */
export async function deactivateAccount(user: AuthUser, password: string) {
  await checkPassword(user.id, password);
  const hosting = await upcomingHostedParties(user.id);
  if (hosting.length) {
    throw conflict(
      "HOSTING_UPCOMING",
      `You host upcoming parties (${hosting.map((p) => p.title).join(", ")}). Cancel them or hand them over first.`,
    );
  }
  await db.update(users).set({ status: "DEACTIVATED" }).where(eq(users.id, user.id));
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  track("user.deactivated", { userId: user.id });
}

/**
 * Delete (FR-08, SR-12): leaves upcoming parties, erases personal data (email, nickname,
 * bio, password) and logs out everywhere. The row itself stays so past parties and chat
 * history keep making sense ("Deleted user").
 */
export async function deleteAccount(user: AuthUser, password: string) {
  await checkPassword(user.id, password);
  const hosting = await upcomingHostedParties(user.id);
  if (hosting.length) {
    throw conflict(
      "HOSTING_UPCOMING",
      `You host upcoming parties (${hosting.map((p) => p.title).join(", ")}). Cancel them or hand them over first.`,
    );
  }

  // Leave upcoming parties through C's normal leave flow (frees the seat, posts in chat).
  const upcoming = await db
    .select({ partyId: partyMembers.partyId })
    .from(partyMembers)
    .innerJoin(parties, eq(parties.id, partyMembers.partyId))
    .where(
      and(
        eq(partyMembers.userId, user.id),
        eq(partyMembers.state, "ACTIVE"),
        eq(partyMembers.role, "PARTICIPANT"),
        gt(parties.startAt, new Date()),
        ne(parties.status, "CANCELLED"),
      ),
    );
  for (const { partyId } of upcoming) await leaveParty(partyId, user);

  const tag = user.id.slice(0, 8);
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        status: "DELETED",
        deletedAt: new Date(),
        email: `deleted-${user.id}@deleted.invalid`,
        nickname: `deleted-${tag}`,
        bio: null,
        profileImageUrl: null,
        passwordHash: await bcrypt.hash(randomBytes(32).toString("hex"), 10), // nobody can log in
      })
      .where(eq(users.id, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx.delete(bookmarks).where(eq(bookmarks.userId, user.id));
    await tx.delete(hiddenParties).where(eq(hiddenParties.userId, user.id));
  });
  track("user.deleted", { userId: user.id });
}

/** Turn optional emails on or off (FR-25). Security emails cannot be switched off. */
export async function updateEmailPrefs(user: AuthUser, prefs: Partial<EmailPrefs>) {
  const [row] = await db.select({ prefs: users.emailPrefs }).from(users).where(eq(users.id, user.id));
  const next: EmailPrefs = { ...{ partyUpdates: true }, ...row?.prefs, ...prefs };
  await db.update(users).set({ emailPrefs: next }).where(eq(users.id, user.id));
  return next;
}

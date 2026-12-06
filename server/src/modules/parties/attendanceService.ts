// Workstream B: host-reported absences, admin attendance review, private user summary,
// and penalty appeals (a participant says they did show up).
import { and, asc, count, desc, eq, gte, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  attendanceIncidents, attendanceSuspensions, db, partyMembers, parties, penaltyAppeals, users,
  type Tx,
} from "../../db";
import { conflict, forbidden, notFound } from "../../lib/errors";
import type { AuthUser } from "../../middleware/auth";
import { notifyUsers } from "../notifications/service";
import { DAY_MS, registerAttendanceIncident } from "./attendancePolicy";

/** Penalty points count for 30 days (see attendancePolicy WINDOW_MS). */
const POINT_WINDOW_MS = 30 * DAY_MS;

/** Host may file a no-show for a participant during the 7 days following start.
 * This 7-day report window is an IMPLEMENTATION PROPOSAL, not an SRS requirement.
 */
export async function reportNoShow(partyId: string, host: AuthUser, userId: string) {
  return db.transaction(async (tx) => {
    const [party] = await tx.select({ hostId: parties.hostId, startAt: parties.startAt,
      status: parties.status }).from(parties).where(eq(parties.id, partyId)).for("update");
    if (!party) throw notFound("Party");
    if (party.hostId !== host.id) throw forbidden("Only the current host may report a no-show.");
    const now = new Date();
    if (party.status === "CANCELLED") throw conflict("PARTY_CANCELLED", "No-show reports are disabled for cancelled parties.");
    if (now < party.startAt) throw conflict("PARTY_NOT_STARTED", "No-show reports require the game to start.");
    if (now.getTime() > party.startAt.getTime() + 7 * DAY_MS)
      throw conflict("REPORT_WINDOW_CLOSED", "No-show reports must be submitted within 7 days of the game.");
    if (userId === host.id) throw conflict("CANNOT_REPORT_HOST", "Host cannot report themselves.");
    const [member] = await tx.select({
      role: partyMembers.role, state: partyMembers.state, leftAt: partyMembers.leftAt,
      noShow: partyMembers.noShow,
    }).from(partyMembers).where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)));
    if (!member || member.role === "HOST" ||
        (member.state !== "ACTIVE" && !(member.state === "LEFT" && member.leftAt && member.leftAt > party.startAt)))
      throw conflict("NOT_ELIGIBLE", "Only someone who was still participating at the game start can be marked absent.");
    if (member.noShow) throw conflict("NO_SHOW_ALREADY_RECORDED", "No-show was already recorded.");
    // Serialize across reports from different hosts, and across cancellations for this user.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    await tx.update(partyMembers).set({ noShow: true }).where(and(
      eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)));
    const scored = await registerAttendanceIncident(tx, userId, partyId, "NO_SHOW", party.startAt, party.startAt);
    return { userId, ...scored };
  });
}

/**
 * Private self-service summary for "My profile" -> Penalties / Restriction tabs.
 * Only the user themself can call this (it always uses the logged-in user's id);
 * penalties are never shown on public profiles.
 */
export async function myAttendance(userId: string) {
  const now = new Date();
  const [incidents, suspensions, appeals] = await Promise.all([
    db.select({ id: attendanceIncidents.id, partyId: attendanceIncidents.partyId,
      partyTitle: attendanceIncidents.partyTitle, partyStartAt: attendanceIncidents.partyStartAt,
      type: attendanceIncidents.type, pointsHalfUnits: attendanceIncidents.pointsHalfUnits,
      occurredAt: attendanceIncidents.occurredAt, appliedSuspensionId: attendanceIncidents.appliedSuspensionId,
      revokedAt: attendanceIncidents.revokedAt, reviewReason: attendanceIncidents.reviewReason })
      .from(attendanceIncidents).where(eq(attendanceIncidents.userId, userId))
      .orderBy(desc(attendanceIncidents.occurredAt)).limit(100),
    db.select({ id: attendanceSuspensions.id, level: attendanceSuspensions.level,
      durationDays: attendanceSuspensions.durationDays, startsAt: attendanceSuspensions.startsAt,
      endsAt: attendanceSuspensions.endsAt, revokedAt: attendanceSuspensions.revokedAt })
      .from(attendanceSuspensions).where(eq(attendanceSuspensions.userId, userId))
      .orderBy(desc(attendanceSuspensions.startsAt)).limit(50),
    db.select({ id: penaltyAppeals.id, incidentId: penaltyAppeals.incidentId,
      message: penaltyAppeals.message, status: penaltyAppeals.status,
      adminNote: penaltyAppeals.adminNote, createdAt: penaltyAppeals.createdAt,
      resolvedAt: penaltyAppeals.resolvedAt })
      .from(penaltyAppeals).where(eq(penaltyAppeals.userId, userId)),
  ]);
  const windowStart = new Date(now.getTime() - POINT_WINDOW_MS);
  const appealByIncident = new Map(appeals.map((a) => [a.incidentId, a]));
  const history = incidents.map((x) => ({
    ...x,
    points: x.pointsHalfUnits / 2,
    // COUNTING: adds to your current points. USED: already turned into a restriction.
    // EXPIRED: older than 30 days. REMOVED: an admin removed it (e.g. accepted appeal).
    state: x.revokedAt ? "REMOVED" as const
      : x.appliedSuspensionId ? "USED" as const
      : x.occurredAt < windowStart ? "EXPIRED" as const
      : "COUNTING" as const,
    appeal: appealByIncident.get(x.id) ?? null,
    canAppeal: x.type === "NO_SHOW" && !x.revokedAt && !appealByIncident.has(x.id),
  }));
  const activePoints = history.filter((x) => x.state === "COUNTING")
    .reduce((sum, x) => sum + x.pointsHalfUnits, 0) / 2;
  const live = suspensions.filter((x) => !x.revokedAt && x.endsAt > now);
  const currentBan = live.find((x) => x.startsAt <= now) ?? null;
  // Restrictions can be queued back to back; the user is blocked until the last one ends.
  const restrictedUntil = live.reduce<Date | null>(
    (max, x) => (!max || x.endsAt > max ? x.endsAt : max), null);
  return {
    activePoints,
    threshold: 3,
    /** Every penalty ever received that an admin did not remove. */
    totalPenalties: history.filter((x) => x.state !== "REMOVED").length,
    incidents: history,
    suspensions,
    suspendedUntil: currentBan?.endsAt ?? null,
    restriction: currentBan ? {
      startsAt: currentBan.startsAt,
      endsAt: restrictedUntil!,
      daysLeft: Math.ceil((restrictedUntil!.getTime() - now.getTime()) / DAY_MS),
    } : null,
    upcomingRestriction: !currentBan && live.length ? {
      startsAt: live.reduce((min, x) => (x.startsAt < min ? x.startsAt : min), live[0].startsAt),
      endsAt: restrictedUntil!,
    } : null,
  };
}

/** A participant disputes a no-show: "I was there". An admin reviews it. */
export async function appealPenalty(user: AuthUser, incidentId: string, message: string) {
  return db.transaction(async (tx) => {
    const [incident] = await tx.select({ id: attendanceIncidents.id, userId: attendanceIncidents.userId,
      type: attendanceIncidents.type, revokedAt: attendanceIncidents.revokedAt,
      partyTitle: attendanceIncidents.partyTitle })
      .from(attendanceIncidents).where(eq(attendanceIncidents.id, incidentId)).for("update");
    if (!incident || incident.userId !== user.id) throw notFound("Penalty");
    if (incident.type !== "NO_SHOW")
      throw conflict("NOT_APPEALABLE", "Only no-show penalties can be appealed. Late cancellations are recorded when you leave.");
    if (incident.revokedAt) throw conflict("ALREADY_REMOVED", "This penalty was already removed.");
    const [existing] = await tx.select({ id: penaltyAppeals.id }).from(penaltyAppeals)
      .where(eq(penaltyAppeals.incidentId, incidentId));
    if (existing) throw conflict("ALREADY_APPEALED", "You already sent an appeal for this penalty.");
    const [appeal] = await tx.insert(penaltyAppeals).values({
      incidentId, userId: user.id, message,
    }).returning();
    return { appeal, partyTitle: incident.partyTitle };
  }).then(async ({ appeal, partyTitle }) => {
    const admins = await db.select({ id: users.id }).from(users)
      .where(and(eq(users.role, "ADMIN"), eq(users.status, "ACTIVE")));
    await notifyUsers(admins.map((a) => a.id), {
      kind: "penalty.appeal",
      title: "New penalty appeal",
      body: `${user.nickname} says they attended "${partyTitle}".`,
      href: "/admin?tab=penalties",
    });
    return { appeal };
  });
}

/** Admin-only list; workstream A connects it to its dashboard. */
export async function adminAttendanceReports() {
  const incidents = await db.select({ id: attendanceIncidents.id, userId: attendanceIncidents.userId,
    nickname: users.nickname, partyId: attendanceIncidents.partyId,
    partyTitle: attendanceIncidents.partyTitle, partyStartAt: attendanceIncidents.partyStartAt,
    kind: attendanceIncidents.type, pointsHalfUnits: attendanceIncidents.pointsHalfUnits,
    occurredAt: attendanceIncidents.occurredAt, createdAt: attendanceIncidents.createdAt,
    appliedSuspensionId: attendanceIncidents.appliedSuspensionId,
    revokedAt: attendanceIncidents.revokedAt, reviewReason: attendanceIncidents.reviewReason })
    .from(attendanceIncidents).innerJoin(users, eq(users.id, attendanceIncidents.userId))
    .orderBy(desc(attendanceIncidents.createdAt)).limit(100);
  return { incidents };
}

/** Reversing a disputed incident also removes an unsupported suspension. */
export async function reverseIncident(admin: AuthUser, incidentId: string, reason: string) {
  if (admin.role !== "ADMIN") throw forbidden("Admins only.");
  return db.transaction((tx) => reverseIncidentTx(tx, admin, incidentId, reason));
}

async function reverseIncidentTx(tx: Tx, admin: AuthUser, incidentId: string, reason: string) {
  {
    const [pre] = await tx.select({ userId: attendanceIncidents.userId })
      .from(attendanceIncidents).where(eq(attendanceIncidents.id, incidentId));
    if (!pre) throw notFound("Attendance report");
    await tx.select({ id: users.id }).from(users).where(eq(users.id, pre.userId)).for("update");
    const [incident] = await tx.select().from(attendanceIncidents)
      .where(eq(attendanceIncidents.id, incidentId)).for("update");
    if (incident.revokedAt) throw conflict("ALREADY_REVERSED", "Report already reversed.");
    await tx.update(attendanceIncidents).set({ revokedAt: new Date(), revokedById: admin.id,
      reviewReason: reason }).where(eq(attendanceIncidents.id, incidentId));
    if (incident.type === "NO_SHOW" && incident.partyId) {
      await tx.update(partyMembers).set({ noShow: false }).where(and(
        eq(partyMembers.partyId, incident.partyId), eq(partyMembers.userId, incident.userId)));
      // If this no-show superseded a late cancellation, restore the still-valid
      // 0.5-point late cancellation when the admin reverses the no-show.
      await tx.update(attendanceIncidents).set({
        revokedAt: null, revokedById: null, reviewReason: null,
      }).where(and(eq(attendanceIncidents.userId, incident.userId),
        eq(attendanceIncidents.partyId, incident.partyId),
        eq(attendanceIncidents.type, "LATE_CANCEL"),
        eq(attendanceIncidents.reviewReason, "Automatically superseded by confirmed no-show")));
    }
    let suspensionRevoked = false;
    if (incident.appliedSuspensionId) {
      const remaining = await tx.select({ points: attendanceIncidents.pointsHalfUnits })
        .from(attendanceIncidents)
        .where(and(eq(attendanceIncidents.appliedSuspensionId, incident.appliedSuspensionId),
          isNull(attendanceIncidents.revokedAt)));
      if (remaining.reduce((n,x)=>n+x.points,0) < 6) {
        await tx.update(attendanceSuspensions).set({ revokedAt: new Date(), revokedById: admin.id })
          .where(eq(attendanceSuspensions.id, incident.appliedSuspensionId));
        // Remaining points become eligible again; no penalty is issued until the next incident.
        await tx.update(attendanceIncidents).set({ appliedSuspensionId: null })
          .where(and(eq(attendanceIncidents.appliedSuspensionId, incident.appliedSuspensionId),
            isNull(attendanceIncidents.revokedAt)));
        suspensionRevoked = true;
      }
    }
    return { reversed: true, suspensionRevoked };
  }
}

/** Admin list of appeals, open ones first. */
export async function adminPenaltyAppeals(status?: "OPEN" | "ACCEPTED" | "REJECTED") {
  const host = alias(users, "host");
  const rows = await db.select({
    id: penaltyAppeals.id, status: penaltyAppeals.status, message: penaltyAppeals.message,
    adminNote: penaltyAppeals.adminNote, createdAt: penaltyAppeals.createdAt,
    resolvedAt: penaltyAppeals.resolvedAt,
    userId: penaltyAppeals.userId, nickname: users.nickname,
    incidentId: attendanceIncidents.id, partyId: attendanceIncidents.partyId,
    partyTitle: attendanceIncidents.partyTitle, partyStartAt: attendanceIncidents.partyStartAt,
    pointsHalfUnits: attendanceIncidents.pointsHalfUnits,
    incidentRevokedAt: attendanceIncidents.revokedAt,
    hostId: host.id, hostNickname: host.nickname,
  }).from(penaltyAppeals)
    .innerJoin(attendanceIncidents, eq(attendanceIncidents.id, penaltyAppeals.incidentId))
    .innerJoin(users, eq(users.id, penaltyAppeals.userId))
    .leftJoin(parties, eq(parties.id, attendanceIncidents.partyId))
    .leftJoin(host, eq(host.id, parties.hostId))
    .where(status ? eq(penaltyAppeals.status, status) : undefined)
    .orderBy(asc(penaltyAppeals.status), desc(penaltyAppeals.createdAt))
    .limit(200);
  return { appeals: rows };
}

/** Accept = the penalty is removed (and any restriction it caused); reject = it stays. */
export async function resolvePenaltyAppeal(
  admin: AuthUser, appealId: string, decision: "ACCEPT" | "REJECT", note: string,
) {
  if (admin.role !== "ADMIN") throw forbidden("Admins only.");
  const result = await db.transaction(async (tx) => {
    const [appeal] = await tx.select().from(penaltyAppeals)
      .where(eq(penaltyAppeals.id, appealId)).for("update");
    if (!appeal) throw notFound("Appeal");
    if (appeal.status !== "OPEN") throw conflict("ALREADY_RESOLVED", "This appeal was already decided.");
    let suspensionRevoked = false;
    if (decision === "ACCEPT") {
      const [incident] = await tx.select({ revokedAt: attendanceIncidents.revokedAt })
        .from(attendanceIncidents).where(eq(attendanceIncidents.id, appeal.incidentId));
      // An admin may already have reversed it by hand; then just close the appeal.
      if (incident && !incident.revokedAt) {
        const r = await reverseIncidentTx(tx, admin, appeal.incidentId, `Appeal accepted: ${note}`);
        suspensionRevoked = r.suspensionRevoked;
      }
    }
    await tx.update(penaltyAppeals).set({
      status: decision === "ACCEPT" ? "ACCEPTED" : "REJECTED",
      adminNote: note, resolvedAt: new Date(), resolvedById: admin.id,
    }).where(eq(penaltyAppeals.id, appealId));
    return { userId: appeal.userId, suspensionRevoked };
  });
  await notifyUsers([result.userId], {
    kind: "penalty.appeal_resolved",
    title: decision === "ACCEPT" ? "Your penalty was removed" : "Your penalty appeal was rejected",
    body: decision === "ACCEPT"
      ? "An admin accepted your appeal." + (result.suspensionRevoked ? " Your participation restriction was lifted." : "")
      : `An admin reviewed your appeal: ${note}`,
    href: "/profile?tab=penalties",
  });
  return { status: decision === "ACCEPT" ? "ACCEPTED" : "REJECTED", suspensionRevoked: result.suspensionRevoked };
}

/** Open appeals count for the admin tab badge. */
export async function openAppealCount() {
  const [row] = await db.select({ n: count() }).from(penaltyAppeals)
    .where(eq(penaltyAppeals.status, "OPEN"));
  return row.n;
}

export async function liftSuspensions(admin: AuthUser, userId: string) {
  if (admin.role !== "ADMIN") throw forbidden("Admins only.");
  const lifted = await db.update(attendanceSuspensions).set({
    revokedAt: new Date(), revokedById: admin.id,
  }).where(and(eq(attendanceSuspensions.userId, userId),
    gte(attendanceSuspensions.endsAt, new Date()), isNull(attendanceSuspensions.revokedAt)))
    .returning({ id: attendanceSuspensions.id });
  return { lifted: lifted.length };
}

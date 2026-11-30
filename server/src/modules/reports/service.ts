// Reports of parties, users, chat messages and videos (SRS FR-15, FR-80, FR-103, FR-135). OWNER: A
//
// Other modules only need the "Report" button on the client (components/report/ReportButton);
// it calls POST /api/reports. Admins review reports in the admin console.
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, messages, parties, reports, users } from "../../db";
import { badRequest, conflict, notFound } from "../../lib/errors";
import type { AuthUser } from "../../middleware/auth";
import { track } from "../analytics/track";
import { isMember } from "../participation/service";

export const REPORT_TARGETS = ["PARTY", "USER", "MESSAGE", "VIDEO"] as const;
export const REPORT_REASONS = [
  "SPAM",
  "HARASSMENT",
  "INAPPROPRIATE",
  "FAKE",
  "SAFETY",
  "OTHER",
] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checks the reported thing exists. Videos are B's feature and have no table yet. */
async function assertTargetExists(type: ReportTarget, id: string, reporterId: string) {
  if (type === "VIDEO") return;
  if (type === "MESSAGE") {
    if (!/^\d+$/.test(id)) throw notFound("Message");
    const [m] = await db
      .select({ partyId: messages.partyId, type: messages.type })
      .from(messages)
      .where(eq(messages.id, Number(id)));
    if (!m) throw notFound("Message");
    if (m.type !== "USER") throw badRequest("Only messages written by users can be reported.");
    // You can only report messages you could actually see (chat is members-only).
    if (!(await isMember(m.partyId, reporterId))) throw notFound("Message");
    return;
  }
  if (!UUID.test(id)) throw notFound(type === "PARTY" ? "Party" : "User");
  const table = type === "PARTY" ? parties : users;
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.id, id));
  if (!row) throw notFound(type === "PARTY" ? "Party" : "User");
}

export async function createReport(
  reporter: AuthUser,
  input: { targetType: ReportTarget; targetId: string; reason: string; detail?: string },
) {
  if (input.targetType === "USER" && input.targetId === reporter.id) {
    throw badRequest("You cannot report yourself.");
  }
  await assertTargetExists(input.targetType, input.targetId, reporter.id);

  // One open report per person per target (avoids spamming the admin queue).
  const [existing] = await db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.reporterId, reporter.id),
        eq(reports.targetType, input.targetType),
        eq(reports.targetId, input.targetId),
        eq(reports.status, "OPEN"),
      ),
    );
  if (existing)
    throw conflict("ALREADY_REPORTED", "You already reported this. An admin will review it.");

  const [report] = await db
    .insert(reports)
    .values({
      reporterId: reporter.id,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      detail: input.detail || null,
    })
    .returning({ id: reports.id });
  track("report.created", {
    userId: reporter.id,
    meta: { targetType: input.targetType, targetId: input.targetId },
  });
  return report;
}

/** Admin queue (FR-15): newest first, with a short description of each reported thing. */
export async function listReports(status: "OPEN" | "RESOLVED" | "DISMISSED" | "ALL") {
  const rows = await db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      targetId: reports.targetId,
      reason: reports.reason,
      detail: reports.detail,
      status: reports.status,
      resolution: reports.resolution,
      createdAt: reports.createdAt,
      reporterId: users.id,
      reporterNickname: users.nickname,
    })
    .from(reports)
    .innerJoin(users, eq(users.id, reports.reporterId))
    .where(status === "ALL" ? undefined : eq(reports.status, status))
    .orderBy(desc(reports.createdAt))
    .limit(100);

  // Look up what each report points at, one query per type.
  const ids = (t: ReportTarget) => rows.filter((r) => r.targetType === t).map((r) => r.targetId);
  const partyIds = ids("PARTY").filter((id) => UUID.test(id));
  const userIds = ids("USER").filter((id) => UUID.test(id));
  const messageIds = ids("MESSAGE")
    .filter((id) => /^\d+$/.test(id))
    .map(Number);

  const [ps, us, ms] = await Promise.all([
    partyIds.length
      ? db
          .select({ id: parties.id, title: parties.title, hidden: parties.hiddenByAdminAt })
          .from(parties)
          .where(inArray(parties.id, partyIds))
      : [],
    userIds.length
      ? db
          .select({ id: users.id, nickname: users.nickname, status: users.status })
          .from(users)
          .where(inArray(users.id, userIds))
      : [],
    messageIds.length
      ? db
          .select({
            id: messages.id,
            body: messages.body,
            partyId: messages.partyId,
            senderId: messages.senderId,
          })
          .from(messages)
          .where(inArray(messages.id, messageIds))
      : [],
  ]);

  return rows.map(({ reporterId, reporterNickname, ...r }) => {
    let target: Record<string, unknown> | null = null;
    if (r.targetType === "PARTY") {
      const p = ps.find((x) => x.id === r.targetId);
      if (p) target = { label: p.title, link: `/parties/${p.id}`, hidden: !!p.hidden };
    } else if (r.targetType === "USER") {
      const u = us.find((x) => x.id === r.targetId);
      if (u)
        target = { label: u.nickname, link: `/users/${u.id}`, userStatus: u.status, userId: u.id };
    } else if (r.targetType === "MESSAGE") {
      const m = ms.find((x) => String(x.id) === r.targetId);
      if (m)
        target = {
          label: m.body.slice(0, 120),
          link: `/parties/${m.partyId}/chat`,
          userId: m.senderId,
        };
    } else {
      target = { label: `Video ${r.targetId}` };
    }
    return { ...r, reporter: { id: reporterId, nickname: reporterNickname }, target };
  });
}

export async function resolveReport(
  id: string,
  admin: AuthUser,
  input: { status: "RESOLVED" | "DISMISSED"; resolution: string },
) {
  if (!UUID.test(id)) throw notFound("Report");
  const [updated] = await db
    .update(reports)
    .set({ status: input.status, resolution: input.resolution })
    .where(eq(reports.id, id))
    .returning({ id: reports.id });
  if (!updated) throw notFound("Report");
  track("admin.report_resolved", {
    userId: admin.id,
    meta: { reportId: id, status: input.status },
  });
  return updated;
}

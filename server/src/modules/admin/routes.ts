// /api/admin/*  OWNER: A  (SRS FR-11 to FR-16, FR-136 to FR-146)
//
// Every route here is admin-only because the whole router is mounted behind requireAdmin
// in app.ts.
import { and, desc, eq, ilike, isNotNull, or, type SQL } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db, parties, sessions, users } from "../../db";
import { badRequest, notFound } from "../../lib/errors";
import { param } from "../../lib/params";
import { parse } from "../../lib/validate";
import { currentUser } from "../../middleware/auth";
import { track } from "../analytics/track";
import * as stats from "../analytics/stats";
import { listReports, resolveReport } from "../reports/service";
import { getSettings, settingsSchema, updateSettings } from "../settings/service";
import { emailMode, recentEmails } from "../email/service";

export const adminRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idParam = (req: Parameters<typeof param>[0], what: string) => {
  const id = param(req, "id");
  if (!UUID.test(id)) throw notFound(what);
  return id;
};

// ---------------------------------------------------------------- users (FR-12, FR-13)

const USER_STATUSES = ["ACTIVE", "SUSPENDED", "BANNED", "DEACTIVATED", "DELETED"] as const;

adminRouter.get("/users", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = USER_STATUSES.find((s) => s === req.query.status);
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      nickname: users.nickname,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(
      and(
        q ? or(ilike(users.email, `%${q}%`), ilike(users.nickname, `%${q}%`)) : undefined,
        status ? eq(users.status, status) : undefined,
      ),
    )
    .orderBy(desc(users.createdAt))
    .limit(100);
  res.json({ users: rows });
});

const userStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "BANNED", "DEACTIVATED"]),
});

/** Suspend, ban, deactivate or reactivate an account. Blocked users are logged out at once. */
adminRouter.patch("/users/:id/status", async (req, res) => {
  const id = idParam(req, "User");
  const { status } = parse(userStatusSchema, req.body);
  const admin = currentUser(req);
  if (id === admin.id) throw badRequest("You cannot change your own account status.");

  const [target] = await db
    .select({ status: users.status, role: users.role })
    .from(users)
    .where(eq(users.id, id));
  if (!target) throw notFound("User");
  if (target.status === "DELETED") throw badRequest("Deleted accounts cannot be changed.");

  await db
    .update(users)
    .set({ status, ...(status === "ACTIVE" && { lockedUntil: null, failedLoginCount: 0 }) })
    .where(eq(users.id, id));
  if (status !== "ACTIVE") await db.delete(sessions).where(eq(sessions.userId, id));
  track("admin.user_status", {
    userId: admin.id,
    meta: { targetUserId: id, from: target.status, to: status },
  });
  res.json({ status });
});

adminRouter.get("/users/:id/activity", async (req, res) => {
  res.json({ activity: await stats.userActivity(idParam(req, "User")) });
});

adminRouter.get("/flags", async (_req, res) => {
  res.json({ users: await stats.flaggedUsers() });
});

// ---------------------------------------------------------------- parties (FR-14)

adminRouter.get("/parties", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const hidden = req.query.hidden === "true";
  const conditions: (SQL | undefined)[] = [
    q ? or(ilike(parties.title, `%${q}%`), ilike(parties.gameName, `%${q}%`)) : undefined,
    hidden ? isNotNull(parties.hiddenByAdminAt) : undefined,
  ];
  const rows = await db
    .select({
      id: parties.id,
      title: parties.title,
      gameName: parties.gameName,
      status: parties.status,
      startAt: parties.startAt,
      memberCount: parties.memberCount,
      capacity: parties.capacity,
      hiddenByAdminAt: parties.hiddenByAdminAt,
      hostId: users.id,
      hostNickname: users.nickname,
    })
    .from(parties)
    .innerJoin(users, eq(users.id, parties.hostId))
    .where(and(...conditions))
    .orderBy(desc(parties.createdAt))
    .limit(100);
  res.json({ parties: rows });
});

/** Hide from everyone (moderation) or show again. Hidden parties disappear from the list. */
adminRouter.post("/parties/:id/hide", async (req, res) => {
  const id = idParam(req, "Party");
  const { hidden } = parse(z.object({ hidden: z.boolean() }), req.body);
  const [updated] = await db
    .update(parties)
    .set({ hiddenByAdminAt: hidden ? new Date() : null })
    .where(eq(parties.id, id))
    .returning({ id: parties.id });
  if (!updated) throw notFound("Party");
  track(hidden ? "admin.party_hidden" : "admin.party_unhidden", {
    userId: currentUser(req).id,
    partyId: id,
  });
  res.json({ hidden });
});

/** Permanently delete a party with its members and chat (for spam / abuse). */
adminRouter.delete("/parties/:id", async (req, res) => {
  const id = idParam(req, "Party");
  const [deleted] = await db
    .delete(parties)
    .where(eq(parties.id, id))
    .returning({ title: parties.title });
  if (!deleted) throw notFound("Party");
  track("admin.party_deleted", {
    userId: currentUser(req).id,
    partyId: id,
    meta: { title: deleted.title },
  });
  res.status(204).end();
});

// ---------------------------------------------------------------- reports (FR-15)

adminRouter.get("/reports", async (req, res) => {
  const status =
    (["OPEN", "RESOLVED", "DISMISSED", "ALL"] as const).find((s) => s === req.query.status) ??
    "OPEN";
  res.json({ reports: await listReports(status) });
});

const resolveSchema = z.object({
  status: z.enum(["RESOLVED", "DISMISSED"]),
  resolution: z
    .string()
    .trim()
    .min(1, "Write what you did (e.g. 'Party hidden', 'No problem found').")
    .max(500),
});

adminRouter.post("/reports/:id/resolve", async (req, res) => {
  const input = parse(resolveSchema, req.body);
  res.json({ report: await resolveReport(param(req, "id"), currentUser(req), input) });
});

// ---------------------------------------------------------------- email log (FR-26)

adminRouter.get("/emails", async (_req, res) => {
  res.json({ mode: emailMode(), emails: await recentEmails() });
});

// ---------------------------------------------------------------- settings (FR-16)

adminRouter.get("/settings", async (_req, res) => {
  res.json({ settings: await getSettings() });
});

adminRouter.put("/settings", async (req, res) => {
  const changes = parse(settingsSchema.partial(), req.body);
  const updated = await updateSettings(changes);
  track("admin.settings_changed", {
    userId: currentUser(req).id,
    meta: { keys: Object.keys(changes) },
  });
  res.json({ settings: updated });
});

// ---------------------------------------------------------------- statistics (FR-137, FR-142 to FR-146)

adminRouter.get("/stats/overview", async (_req, res) => {
  res.json(await stats.overview());
});

adminRouter.get("/stats/matching", async (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  res.json(await stats.matching(days));
});

import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db, notifications } from "../../db";
import { notFound } from "../../lib/errors";
import { emitToUser } from "../chat/socket";

export type Notice = { kind: string; title: string; body: string; href: string };

export async function notifyUsers(userIds: string[], notice: Notice) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  await db.insert(notifications).values(ids.map((userId) => ({ userId, ...notice })));
  for (const userId of ids) emitToUser(userId, "notifications:updated", {});
}

export async function listNotifications(userId: string, page: number, unreadOnly: boolean) {
  const owner = eq(notifications.userId, userId);
  const unread = and(owner, isNull(notifications.readAt));
  const where = unreadOnly ? unread : owner;
  const pageSize = 30;
  const [rows, [totals], [unreadTotals]] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(where)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(notifications).where(where),
    db.select({ total: count() }).from(notifications).where(unread),
  ]);
  return {
    notifications: rows,
    total: totals.total,
    unreadCount: unreadTotals.total,
    page,
    pageSize,
  };
}

export async function unreadCount(userId: string) {
  const [row] = await db
    .select({ count: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row.count;
}

export async function markRead(userId: string, id?: string) {
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        id ? eq(notifications.id, id) : undefined,
      ),
    )
    .returning({ id: notifications.id });
  // Already-read notifications are idempotent, but another user's inbox is private.
  if (id && !rows.length) {
    const [own] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
    if (!own) throw notFound("Notification");
  }
  emitToUser(userId, "notifications:updated", {});
}

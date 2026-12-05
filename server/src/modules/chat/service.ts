// Chat messages. OWNER: D  (SRS FR-87 to FR-108)
//
// Client decision (meeting 2026-11): chats are never closed automatically. Like a KakaoTalk
// group chat, members can leave but the room stays open - also after the party has started
// and after it was cancelled. (This replaces the "read-only after X hours" rule of FR-93.)
// Settlements keep working at any time.
import { and, asc, desc, eq, gt, ilike, inArray, isNull, lt, sql } from "drizzle-orm";
import {
  chatPrefs,
  db,
  messageMentions,
  messageReads,
  messages,
  partyMembers,
  parties,
  users,
} from "../../db";
import { badRequest, forbidden, notFound } from "../../lib/errors";
import { isMember } from "../participation/service";
import { activeMembers } from "./members";
import { canDeleteMessage, cleanBody, findMentions } from "./rules";

export type MessageType = "USER" | "SYSTEM" | "SETTLEMENT";

export type ChatMessage = {
  id: number;
  partyId: string;
  type: MessageType;
  body: string;
  imageUrl: string | null;
  createdAt: Date;
  deleted: boolean;
  sender: { id: string; nickname: string } | null;
  replyTo: { id: number; body: string; senderNickname: string | null; deleted: boolean } | null;
  mentionIds: string[];
  settlementId: string | null;
};

export async function assertMember(partyId: string, userId: string) {
  if (!(await isMember(partyId, userId))) throw forbidden("Only party members can see this chat.");
}

// ---------------------------------------------------------------- reading

type Row = {
  id: number;
  partyId: string;
  type: MessageType;
  body: string;
  imageUrl: string | null;
  replyToId: number | null;
  settlementId: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  senderId: string | null;
  senderNickname: string | null;
};

const rowColumns = {
  id: messages.id,
  partyId: messages.partyId,
  type: messages.type,
  body: messages.body,
  imageUrl: messages.imageUrl,
  replyToId: messages.replyToId,
  settlementId: messages.settlementId,
  deletedAt: messages.deletedAt,
  createdAt: messages.createdAt,
  senderId: users.id,
  senderNickname: users.nickname,
};

/** Adds reply previews and mention lists to raw rows, and hides deleted content. */
async function hydrate(rows: Row[]): Promise<ChatMessage[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const replyIds = [
    ...new Set(rows.map((r) => r.replyToId).filter((x): x is number => x !== null)),
  ];

  const [mentionRows, replyRows] = await Promise.all([
    db.select().from(messageMentions).where(inArray(messageMentions.messageId, ids)),
    replyIds.length
      ? db
          .select(rowColumns)
          .from(messages)
          .leftJoin(users, eq(users.id, messages.senderId))
          .where(inArray(messages.id, replyIds))
      : Promise.resolve([] as Row[]),
  ]);

  return rows.map((r) => {
    const reply = r.replyToId ? replyRows.find((x) => x.id === r.replyToId) : undefined;
    return {
      id: r.id,
      partyId: r.partyId,
      type: r.type,
      body: r.deletedAt ? "" : r.body,
      imageUrl: r.deletedAt ? null : r.imageUrl,
      createdAt: r.createdAt,
      deleted: !!r.deletedAt,
      sender: r.senderId ? { id: r.senderId, nickname: r.senderNickname ?? "Unknown" } : null,
      replyTo: reply
        ? {
            id: reply.id,
            body: reply.deletedAt
              ? ""
              : reply.body.slice(0, 120) || (reply.imageUrl ? "📷 Photo" : ""),
            senderNickname: reply.senderNickname,
            deleted: !!reply.deletedAt,
          }
        : null,
      mentionIds: mentionRows.filter((m) => m.messageId === r.id).map((m) => m.userId),
      settlementId: r.settlementId,
    };
  });
}

export async function getMessage(id: number) {
  const [row] = await db
    .select(rowColumns)
    .from(messages)
    .leftJoin(users, eq(users.id, messages.senderId))
    .where(eq(messages.id, id));
  if (!row) return undefined;
  return (await hydrate([row]))[0];
}

/**
 * Message history, oldest first. New members also see what was said before they joined (FR-91).
 *  - before: load older messages when scrolling up (FR-90)
 *  - after:  load what was missed during a dropped connection
 *  - q:      search message text (FR-105)
 */
export async function listMessages(
  partyId: string,
  opts: { before?: number; after?: number; q?: string; limit?: number } = {},
) {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const where = and(
    eq(messages.partyId, partyId),
    opts.before ? lt(messages.id, opts.before) : undefined,
    opts.after ? gt(messages.id, opts.after) : undefined,
    opts.q ? and(ilike(messages.body, `%${opts.q}%`), isNull(messages.deletedAt)) : undefined,
  );
  const rows = await db
    .select(rowColumns)
    .from(messages)
    .leftJoin(users, eq(users.id, messages.senderId))
    .where(where)
    // "after" walks forward; everything else takes the newest `limit` messages
    .orderBy(opts.after ? asc(messages.id) : desc(messages.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (!opts.after) page.reverse();
  return { messages: await hydrate(page), hasMore };
}

// ---------------------------------------------------------------- writing

export async function sendMessage(
  partyId: string,
  sender: { id: string; nickname: string },
  input: { body: unknown; replyToId?: unknown; imageUrl?: string },
): Promise<ChatMessage> {
  const cleaned = cleanBody(input.body, { allowEmpty: !!input.imageUrl });
  if ("error" in cleaned) throw badRequest(cleaned.error!);

  // Membership is checked on every message, not only when opening the chat (SR-06, FR-92).
  await assertMember(partyId, sender.id);
  await assertPartyExists(partyId);

  let replyToId: number | null = null;
  if (input.replyToId !== undefined && input.replyToId !== null) {
    const id = Number(input.replyToId);
    const [target] = Number.isInteger(id)
      ? await db.select({ partyId: messages.partyId }).from(messages).where(eq(messages.id, id))
      : [];
    if (!target || target.partyId !== partyId)
      throw badRequest("The message you reply to was not found.");
    replyToId = id;
  }

  const members = await activeMembers(partyId);
  const mentionIds = findMentions(cleaned.body, members).filter((id) => id !== sender.id);

  const id = await db.transaction(async (tx) => {
    const [m] = await tx
      .insert(messages)
      .values({
        partyId,
        senderId: sender.id,
        type: "USER",
        body: cleaned.body,
        imageUrl: input.imageUrl ?? null,
        replyToId,
      })
      .returning({ id: messages.id });
    if (mentionIds.length) {
      await tx
        .insert(messageMentions)
        .values(mentionIds.map((userId) => ({ messageId: m.id, userId })));
    }
    return m.id;
  });
  await markRead(partyId, sender.id, id); // your own message is read by you
  return (await getMessage(id))!;
}

async function assertPartyExists(partyId: string) {
  const [party] = await db.select({ id: parties.id }).from(parties).where(eq(parties.id, partyId));
  if (!party) throw notFound("Party");
}

/** FR-101: soft-delete your own message within 5 minutes. Everyone sees "deleted". */
export async function deleteMessage(messageId: number, userId: string) {
  const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!m) throw notFound("Message");
  await assertMember(m.partyId, userId);
  const check = canDeleteMessage(m, userId);
  if (!check.ok) throw forbidden(check.reason);
  await db.update(messages).set({ deletedAt: new Date() }).where(eq(messages.id, messageId));
  return { partyId: m.partyId, id: messageId };
}

/** System messages like "Mina joined the party" (FR-106). Users can't edit or delete these (FR-107). */
export async function createSystemMessage(
  partyId: string,
  body: string,
  opts: { type?: "SYSTEM" | "SETTLEMENT"; settlementId?: string; mentionIds?: string[] } = {},
): Promise<ChatMessage> {
  const [m] = await db
    .insert(messages)
    .values({ partyId, type: opts.type ?? "SYSTEM", body, settlementId: opts.settlementId })
    .returning({ id: messages.id });
  if (opts.mentionIds?.length) {
    await db
      .insert(messageMentions)
      .values(opts.mentionIds.map((userId) => ({ messageId: m.id, userId })))
      .onConflictDoNothing();
  }
  return (await getMessage(m.id))!;
}

// ---------------------------------------------------------------- read state (FR-100)

/** Inbox includes every room the user can still access, even after the party ends. */
export async function listChats(userId: string) {
  const result = await db.execute<{
    partyId: string;
    title: string;
    gameName: string;
    memberCount: number;
    startAt: string;
    past: boolean;
    cancelled: boolean;
    muted: boolean;
    lastMessage: {
      body: string;
      imageUrl: string | null;
      deleted: boolean;
      senderNickname: string | null;
      createdAt: string;
    } | null;
  }>(sql`
    SELECT p.id AS "partyId", p.title, p.game_name AS "gameName",
           p.member_count AS "memberCount", p.start_at AS "startAt",
           (p.start_at <= now() OR p.status = 'CANCELLED') AS past,
           (p.status = 'CANCELLED') AS cancelled,
           coalesce(cp.muted, false) AS muted,
           CASE WHEN latest.id IS NULL THEN NULL ELSE json_build_object(
             'body', CASE WHEN latest.deleted_at IS NULL THEN left(latest.body, 200) ELSE '' END,
             'imageUrl', CASE WHEN latest.deleted_at IS NULL THEN latest.image_url ELSE NULL END,
             'deleted', latest.deleted_at IS NOT NULL,
             'senderNickname', u.nickname,
             'createdAt', latest.created_at
           ) END AS "lastMessage"
    FROM ${partyMembers} pm
    JOIN ${parties} p ON p.id = pm.party_id
    LEFT JOIN ${chatPrefs} cp ON cp.party_id = p.id AND cp.user_id = pm.user_id
    LEFT JOIN LATERAL (
      SELECT m.* FROM ${messages} m WHERE m.party_id = p.id ORDER BY m.id DESC LIMIT 1
    ) latest ON true
    LEFT JOIN ${users} u ON u.id = latest.sender_id
    WHERE pm.user_id = ${userId} AND pm.state = 'ACTIVE'
    ORDER BY coalesce(latest.created_at, p.created_at) DESC, p.id
  `);
  return { chats: result.rows };
}

/** Moves the read pointer forward (never backward). Returns the new pointer. */
export async function markRead(partyId: string, userId: string, lastId: number) {
  if (!Number.isInteger(lastId) || lastId < 0) throw badRequest("Invalid message id.");
  const [row] = await db
    .insert(messageReads)
    .values({ partyId, userId, lastReadId: lastId })
    .onConflictDoUpdate({
      target: [messageReads.partyId, messageReads.userId],
      set: { lastReadId: sql`greatest(${messageReads.lastReadId}, excluded.last_read_id)` },
    })
    .returning({ lastReadId: messageReads.lastReadId });
  return row.lastReadId;
}

/** Read pointers of the current members, so the client can show "not read by N" per message. */
export async function readPointers(partyId: string) {
  const members = await activeMembers(partyId);
  const rows = await db
    .select({ userId: messageReads.userId, lastReadId: messageReads.lastReadId })
    .from(messageReads)
    .where(eq(messageReads.partyId, partyId));
  return members.map((m) => ({
    userId: m.id,
    lastReadId: rows.find((r) => r.userId === m.id)?.lastReadId ?? 0,
  }));
}

/** Unread messages per party for the My Parties page and the nav badge (FR-100). */
export async function unreadCounts(userId: string) {
  const result = await db.execute<{ party_id: string; unread: number; mentions: number }>(sql`
    SELECT pm.party_id,
           count(m.id)::int AS unread,
           count(mm.message_id)::int AS mentions
    FROM ${partyMembers} pm
    LEFT JOIN ${messageReads} r ON r.party_id = pm.party_id AND r.user_id = pm.user_id
    LEFT JOIN ${messages} m ON m.party_id = pm.party_id
         AND m.id > coalesce(r.last_read_id, 0)
         AND (m.sender_id IS NULL OR m.sender_id <> ${userId})
         AND m.deleted_at IS NULL
    LEFT JOIN ${messageMentions} mm ON mm.message_id = m.id AND mm.user_id = ${userId}
    WHERE pm.user_id = ${userId} AND pm.state = 'ACTIVE'
    GROUP BY pm.party_id`);
  const parties = result.rows.map((r) => ({
    partyId: r.party_id,
    unread: r.unread,
    mentions: r.mentions,
  }));
  return { parties, total: parties.reduce((s, p) => s + p.unread, 0) };
}

// ---------------------------------------------------------------- mute (FR-94)

export async function getMuted(partyId: string, userId: string) {
  const [row] = await db
    .select({ muted: chatPrefs.muted })
    .from(chatPrefs)
    .where(and(eq(chatPrefs.partyId, partyId), eq(chatPrefs.userId, userId)));
  return row?.muted ?? false;
}

export async function setMuted(partyId: string, userId: string, muted: boolean) {
  await db
    .insert(chatPrefs)
    .values({ partyId, userId, muted })
    .onConflictDoUpdate({ target: [chatPrefs.partyId, chatPrefs.userId], set: { muted } });
  return { muted };
}

/** Members who should get a "new message" notification: everyone except the sender,
 *  minus those who muted the chat - but a mention always notifies (FR-102). */
export async function notificationTargets(partyId: string, message: ChatMessage) {
  const members = await activeMembers(partyId);
  const muted = await db
    .select({ userId: chatPrefs.userId })
    .from(chatPrefs)
    .where(and(eq(chatPrefs.partyId, partyId), eq(chatPrefs.muted, true)));
  const mutedIds = new Set(muted.map((m) => m.userId));
  return members
    .filter((m) => m.id !== message.sender?.id)
    .map((m) => ({ userId: m.id, mentioned: message.mentionIds.includes(m.id) }))
    .filter((t) => t.mentioned || !mutedIds.has(t.userId));
}

/** The party title for notifications ("New message in Catan Night"). */
export async function partyTitle(partyId: string) {
  const [p] = await db
    .select({ title: parties.title })
    .from(parties)
    .where(eq(parties.id, partyId));
  return p?.title ?? "your party";
}

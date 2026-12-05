// Settlements: recording who owes what for shared costs. OWNER: D  (SRS FR-109 to FR-122)
//
// The service never moves money (FR-115). Client decision: no payment-app links - the
// requester just writes their bank account ("receivingInfo") and members transfer themselves.
//
// Client decision on members who leave without paying: the settlement and their share stay
// visible; the requester can ask an admin for help ("escalate"), and the admin settles it.
// The member who left can still see the settlement and mark their share as paid
// (GET /api/me/settlements), even though they can no longer open the chat.
import { and, desc, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import { db, parties, settlements, settlementShares, users, type Tx } from "../../db";
import { events } from "../../events";
import { badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import type { AuthUser } from "../../middleware/auth";
import { postSystemMessage } from "../chat/socket";
import { emailAdminsAboutEscalation } from "../email/notifications";
import { isMember } from "../participation/service";
import { activeMembers } from "../chat/members";
import {
  canEditOrCancel,
  checkCustomAmounts,
  checkStatusChange,
  initialStatus,
  isComplete,
  splitEvenly,
  type Share,
  type ShareStatus,
} from "./split";

/** FR-119: the requester can send a payment reminder at most this often. */
export const REMIND_COOLDOWN_MINUTES = 10;

export type SettlementInput = {
  item: string;
  totalKrw: number;
  receivingInfo: string;
  memberIds: string[];
  /** FR-118: optional custom amounts; must add up to totalKrw. */
  customAmounts?: Share[];
};

const krw = (n: number) => `${n.toLocaleString("en-US")} KRW`;

// ---------------------------------------------------------------- loading

async function loadRaw(id: string) {
  const [s] = await db.select().from(settlements).where(eq(settlements.id, id));
  if (!s) throw notFound("Settlement");
  const shares = await db
    .select({
      userId: settlementShares.userId,
      nickname: users.nickname,
      amountKrw: settlementShares.amountKrw,
      status: settlementShares.status,
      paidAt: settlementShares.paidAt,
      confirmedAt: settlementShares.confirmedAt,
      escalatedAt: settlementShares.escalatedAt,
      escalationNote: settlementShares.escalationNote,
      adminNote: settlementShares.adminNote,
    })
    .from(settlementShares)
    .innerJoin(users, eq(users.id, settlementShares.userId))
    .where(eq(settlementShares.settlementId, id));
  return { settlement: s, shares };
}

/** The shape the client gets. `stillMember` marks members who left the party (FR-120). */
async function toView(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      s: settlements,
      requesterNickname: users.nickname,
      partyTitle: parties.title,
    })
    .from(settlements)
    .innerJoin(users, eq(users.id, settlements.requesterId))
    .innerJoin(parties, eq(parties.id, settlements.partyId))
    .where(inArray(settlements.id, ids))
    .orderBy(desc(settlements.createdAt));

  const shareRows = await db
    .select({
      settlementId: settlementShares.settlementId,
      userId: settlementShares.userId,
      nickname: users.nickname,
      amountKrw: settlementShares.amountKrw,
      status: settlementShares.status,
      paidAt: settlementShares.paidAt,
      confirmedAt: settlementShares.confirmedAt,
      escalatedAt: settlementShares.escalatedAt,
      escalationNote: settlementShares.escalationNote,
      adminNote: settlementShares.adminNote,
    })
    .from(settlementShares)
    .innerJoin(users, eq(users.id, settlementShares.userId))
    .where(inArray(settlementShares.settlementId, ids));

  const memberCache = new Map<string, Set<string>>();
  const membersOf = async (partyId: string) => {
    if (!memberCache.has(partyId)) {
      memberCache.set(partyId, new Set((await activeMembers(partyId)).map((m) => m.id)));
    }
    return memberCache.get(partyId)!;
  };

  const views = [];
  for (const { s, requesterNickname, partyTitle } of rows) {
    const members = await membersOf(s.partyId);
    const shares = shareRows
      .filter((x) => x.settlementId === s.id)
      .map(({ settlementId: _, ...x }) => ({ ...x, stillMember: members.has(x.userId) }))
      // requester first, then by nickname
      .sort((a, b) =>
        a.userId === s.requesterId
          ? -1
          : b.userId === s.requesterId
            ? 1
            : a.nickname.localeCompare(b.nickname),
      );
    views.push({
      id: s.id,
      partyId: s.partyId,
      partyTitle,
      requester: { id: s.requesterId, nickname: requesterNickname },
      item: s.item,
      totalKrw: s.totalKrw,
      receivingInfo: s.receivingInfo,
      receiptImageUrl: s.receiptImageUrl,
      status: s.status,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      completedAt: s.completedAt,
      cancelledAt: s.cancelledAt,
      lastRemindedAt: s.lastRemindedAt,
      shares,
      summary: {
        members: shares.length,
        confirmed: shares.filter((x) => x.status === "CONFIRMED").length,
        outstandingKrw: shares
          .filter((x) => x.status !== "CONFIRMED")
          .reduce((a, x) => a + x.amountKrw, 0),
      },
    });
  }
  return views;
}
export type SettlementView = Awaited<ReturnType<typeof toView>>[number];

async function viewOne(id: string) {
  const [v] = await toView([id]);
  if (!v) throw notFound("Settlement");
  return v;
}

/** Who may look at a settlement: current members, anyone with a share in it, the requester, admins. */
async function assertCanView(
  s: { partyId: string; requesterId: string; id: string },
  user: AuthUser,
) {
  if (user.role === "ADMIN" || s.requesterId === user.id) return;
  if (await isMember(s.partyId, user.id)) return;
  const [share] = await db
    .select({ userId: settlementShares.userId })
    .from(settlementShares)
    .where(and(eq(settlementShares.settlementId, s.id), eq(settlementShares.userId, user.id)));
  if (!share) throw forbidden("Only party members can see this settlement.");
}

// ---------------------------------------------------------------- queries

/** FR-117: every settlement of a party, newest first. Members only. */
export async function listForParty(partyId: string, user: AuthUser) {
  if (user.role !== "ADMIN" && !(await isMember(partyId, user.id)))
    throw forbidden("Only party members can see settlements.");
  const ids = await db
    .select({ id: settlements.id })
    .from(settlements)
    .where(eq(settlements.partyId, partyId));
  return toView(ids.map((r) => r.id));
}

export async function getOne(id: string, user: AuthUser) {
  const { settlement } = await loadRaw(id);
  await assertCanView(settlement, user);
  return viewOne(id);
}

/**
 * My open settlements across all parties - including parties I already left - so I can
 * still pay. Also used for the "you still owe money" warning before leaving (FR-120).
 */
export async function mySettlements(user: AuthUser, partyId?: string) {
  const mine = await db
    .selectDistinct({ id: settlements.id })
    .from(settlements)
    .leftJoin(settlementShares, eq(settlementShares.settlementId, settlements.id))
    .where(
      and(
        eq(settlements.status, "OPEN"),
        partyId ? eq(settlements.partyId, partyId) : undefined,
        or(eq(settlements.requesterId, user.id), eq(settlementShares.userId, user.id)),
      ),
    );
  const views = await toView(mine.map((r) => r.id));
  return views.map((v) => {
    const myShare = v.shares.find((s) => s.userId === user.id);
    return { ...v, myShare: myShare ?? null, iAmRequester: v.requester.id === user.id };
  });
}

// ---------------------------------------------------------------- creating and editing

async function buildShares(partyId: string, requesterId: string, input: SettlementInput) {
  const members = await activeMembers(partyId);
  const memberIds = new Set(members.map((m) => m.id));

  let shares: Share[];
  if (input.customAmounts?.length) {
    const error = checkCustomAmounts(input.totalKrw, input.customAmounts);
    if (error) throw badRequest(error, { customAmounts: error });
    shares = input.customAmounts;
  } else {
    const ids = [...new Set(input.memberIds)];
    if (ids.length === 0)
      throw badRequest("Choose at least one member.", { memberIds: "Choose at least one member." });
    shares = splitEvenly(input.totalKrw, ids, requesterId);
  }
  const outsider = shares.find((s) => !memberIds.has(s.userId));
  if (outsider) throw badRequest("Everyone in a settlement must be a current party member.");
  return shares;
}

async function writeShares(tx: Tx, settlementId: string, requesterId: string, shares: Share[]) {
  const now = new Date();
  await tx.insert(settlementShares).values(
    shares.map((s) => {
      const status = initialStatus(s.userId, requesterId, s.amountKrw);
      return { settlementId, ...s, status, confirmedAt: status === "CONFIRMED" ? now : null };
    }),
  );
}

/** FR-109, FR-110: create a settlement and post it as a card in the chat. */
export async function createSettlement(
  partyId: string,
  requester: AuthUser,
  input: SettlementInput,
) {
  if (!(await isMember(partyId, requester.id)))
    throw forbidden("Only party members can request a settlement.");
  const shares = await buildShares(partyId, requester.id, input);

  const id = await db.transaction(async (tx) => {
    const [s] = await tx
      .insert(settlements)
      .values({
        partyId,
        requesterId: requester.id,
        item: input.item,
        totalKrw: input.totalKrw,
        receivingInfo: input.receivingInfo,
      })
      .returning({ id: settlements.id });
    await writeShares(tx, s.id, requester.id, shares);
    return s.id;
  });

  const payers = shares
    .filter((s) => s.userId !== requester.id && s.amountKrw > 0)
    .map((s) => s.userId);
  await postSystemMessage(
    partyId,
    `${requester.nickname} requested a settlement: ${input.item}, ${krw(input.totalKrw)}.`,
    { type: "SETTLEMENT", settlementId: id, mentionIds: payers },
  );
  await completeIfDone(id);
  events.emit("settlement.updated", { partyId, settlementId: id });
  return viewOne(id);
}

/** FR-116: the requester edits the settlement while nobody else has paid yet. */
export async function updateSettlement(id: string, actor: AuthUser, input: SettlementInput) {
  const { settlement, shares: current } = await loadRaw(id);
  const error = canEditOrCancel(settlement, current, actor.id);
  if (error) throw conflict("SETTLEMENT_LOCKED", error);
  const shares = await buildShares(settlement.partyId, actor.id, input);

  await db.transaction(async (tx) => {
    await tx
      .update(settlements)
      .set({ item: input.item, totalKrw: input.totalKrw, receivingInfo: input.receivingInfo })
      .where(eq(settlements.id, id));
    await tx.delete(settlementShares).where(eq(settlementShares.settlementId, id));
    await writeShares(tx, id, actor.id, shares);
  });

  await postSystemMessage(
    settlement.partyId,
    `${actor.nickname} updated the settlement "${input.item}" (now ${krw(input.totalKrw)}).`,
    { type: "SETTLEMENT", settlementId: id },
  );
  await completeIfDone(id);
  events.emit("settlement.updated", { partyId: settlement.partyId, settlementId: id });
  return viewOne(id);
}

/** FR-116: the requester cancels the settlement while nobody else has paid yet. */
export async function cancelSettlement(id: string, actor: AuthUser) {
  const { settlement, shares } = await loadRaw(id);
  const error = canEditOrCancel(settlement, shares, actor.id);
  if (error) throw conflict("SETTLEMENT_LOCKED", error);
  await db
    .update(settlements)
    .set({ status: "CANCELLED", cancelledAt: new Date() })
    .where(eq(settlements.id, id));
  await postSystemMessage(
    settlement.partyId,
    `${actor.nickname} cancelled the settlement "${settlement.item}".`,
    { type: "SETTLEMENT", settlementId: id },
  );
  events.emit("settlement.updated", { partyId: settlement.partyId, settlementId: id });
  return viewOne(id);
}

/** FR-122: attach a receipt photo (requester only). */
export async function setReceipt(id: string, actor: AuthUser, imageUrl: string) {
  const { settlement } = await loadRaw(id);
  if (settlement.requesterId !== actor.id) throw forbidden("Only the requester can add a receipt.");
  if (settlement.status === "CANCELLED")
    throw conflict("SETTLEMENT_CANCELLED", "This settlement was cancelled.");
  await db.update(settlements).set({ receiptImageUrl: imageUrl }).where(eq(settlements.id, id));
  events.emit("settlement.updated", { partyId: settlement.partyId, settlementId: id });
  return viewOne(id);
}

// ---------------------------------------------------------------- statuses

/** FR-112 to FR-114: change one member's share status. */
export async function setShareStatus(
  id: string,
  shareUserId: string,
  actor: AuthUser,
  to: ShareStatus,
) {
  const { settlement, shares } = await loadRaw(id);
  const share = shares.find((s) => s.userId === shareUserId);
  if (!share) throw notFound("Share");
  const error = checkStatusChange(
    { id: actor.id, isAdmin: actor.role === "ADMIN" },
    settlement,
    share,
    to,
  );
  if (error) throw forbidden(error);
  if (share.status === to) return viewOne(id);

  const now = new Date();
  await db
    .update(settlementShares)
    .set({
      status: to,
      paidAt: to === "UNPAID" ? null : (share.paidAt ?? now),
      confirmedAt: to === "CONFIRMED" ? now : null,
    })
    .where(and(eq(settlementShares.settlementId, id), eq(settlementShares.userId, shareUserId)));

  if (to === "PAID") {
    await postSystemMessage(
      settlement.partyId,
      `${share.nickname} marked their share of "${settlement.item}" as paid (${krw(share.amountKrw)}).`,
      { type: "SETTLEMENT", settlementId: id },
    );
  }
  await completeIfDone(id);
  events.emit("settlement.updated", { partyId: settlement.partyId, settlementId: id });
  return viewOne(id);
}

/** FR-114: when every share is Confirmed the settlement is Completed, with a chat message. */
async function completeIfDone(id: string) {
  const { settlement, shares } = await loadRaw(id);
  if (settlement.status !== "OPEN" || !isComplete(shares)) return;
  const [updated] = await db
    .update(settlements)
    .set({ status: "COMPLETED", completedAt: new Date() })
    .where(and(eq(settlements.id, id), eq(settlements.status, "OPEN")))
    .returning({ id: settlements.id });
  if (updated) {
    await postSystemMessage(
      settlement.partyId,
      `✅ Settlement "${settlement.item}" is complete. Everyone has paid.`,
      {
        type: "SETTLEMENT",
        settlementId: id,
      },
    );
  }
}

/** FR-119: the requester reminds everyone who hasn't paid yet (mentions them in the chat). */
export async function remindUnpaid(id: string, actor: AuthUser) {
  const { settlement, shares } = await loadRaw(id);
  if (settlement.requesterId !== actor.id)
    throw forbidden("Only the requester can send reminders.");
  if (settlement.status !== "OPEN")
    throw conflict("SETTLEMENT_CLOSED", "This settlement is already closed.");
  const last = settlement.lastRemindedAt?.getTime() ?? 0;
  if (Date.now() - last < REMIND_COOLDOWN_MINUTES * 60_000)
    throw conflict("TOO_SOON", `You can send a reminder every ${REMIND_COOLDOWN_MINUTES} minutes.`);

  const unpaid = shares.filter((s) => s.status === "UNPAID");
  if (unpaid.length === 0) throw conflict("NOTHING_TO_REMIND", "Nobody has an unpaid share.");
  await db.update(settlements).set({ lastRemindedAt: new Date() }).where(eq(settlements.id, id));
  events.emit("settlement.reminded", { settlementId: id });
  await postSystemMessage(
    settlement.partyId,
    `🔔 Reminder from ${actor.nickname}: ${unpaid.map((s) => `@${s.nickname}`).join(" ")} please pay your share of "${settlement.item}".\nSend to: ${settlement.receivingInfo}`,
    { type: "SETTLEMENT", settlementId: id, mentionIds: unpaid.map((s) => s.userId) },
  );
  events.emit("settlement.updated", { partyId: settlement.partyId, settlementId: id });
  return { reminded: unpaid.length };
}

// ---------------------------------------------------------------- admin help (client decision)

/** The requester asks an admin to handle a share that wasn't paid (e.g. the member left). */
export async function escalateShare(
  id: string,
  shareUserId: string,
  actor: AuthUser,
  note: string,
) {
  const { settlement, shares } = await loadRaw(id);
  if (settlement.requesterId !== actor.id)
    throw forbidden("Only the requester can ask an admin for help.");
  if (settlement.status !== "OPEN")
    throw conflict("SETTLEMENT_CLOSED", "This settlement is already closed.");
  const share = shares.find((s) => s.userId === shareUserId);
  if (!share) throw notFound("Share");
  if (share.status === "CONFIRMED")
    throw conflict("ALREADY_PAID", "This share is already confirmed.");
  if (share.escalatedAt)
    throw conflict("ALREADY_ESCALATED", "An admin was already asked about this share.");
  await db
    .update(settlementShares)
    .set({ escalatedAt: new Date(), escalationNote: note })
    .where(and(eq(settlementShares.settlementId, id), eq(settlementShares.userId, shareUserId)));
  events.emit("settlement.updated", { partyId: settlement.partyId, settlementId: id });
  void emailAdminsAboutEscalation(settlement.partyId, note).catch(() => {});
  return viewOne(id);
}

/** Admin queue: shares that a requester asked for help with and that are not settled yet. */
export async function listEscalated(includeResolved = false) {
  const rows = await db
    .selectDistinct({ id: settlementShares.settlementId })
    .from(settlementShares)
    .where(
      and(
        isNotNull(settlementShares.escalatedAt),
        includeResolved ? undefined : ne(settlementShares.status, "CONFIRMED"),
      ),
    );
  const views = await toView(rows.map((r) => r.id));
  return views.map((v) => ({
    ...v,
    shares: v.shares,
    escalatedShares: v.shares.filter(
      (s) => s.escalatedAt && (includeResolved || s.status !== "CONFIRMED"),
    ),
  }));
}

/** An admin settles an escalated share: marks it Confirmed (handled) or Unpaid, with a note. */
export async function adminResolveShare(
  id: string,
  shareUserId: string,
  admin: AuthUser,
  input: { status: ShareStatus; note: string },
) {
  const { settlement, shares } = await loadRaw(id);
  const share = shares.find((s) => s.userId === shareUserId);
  if (!share) throw notFound("Share");
  const now = new Date();
  await db
    .update(settlementShares)
    .set({
      status: input.status,
      adminNote: input.note,
      resolvedByAdminId: admin.id,
      paidAt: input.status === "UNPAID" ? null : (share.paidAt ?? now),
      confirmedAt: input.status === "CONFIRMED" ? now : null,
    })
    .where(and(eq(settlementShares.settlementId, id), eq(settlementShares.userId, shareUserId)));
  if (input.status === "CONFIRMED") {
    await postSystemMessage(
      settlement.partyId,
      `An admin settled ${share.nickname}'s share of "${settlement.item}".`,
      { type: "SETTLEMENT", settlementId: id },
    );
  }
  await completeIfDone(id);
  events.emit("settlement.updated", { partyId: settlement.partyId, settlementId: id });
  return viewOne(id);
}

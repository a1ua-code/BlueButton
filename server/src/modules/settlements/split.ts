// Splitting a shared cost (SRS FR-111, FR-118) and the status rules (FR-113, FR-114, FR-116).
// OWNER: D. Pure functions only (no database), so everything here is unit-tested.
//
// Equal split: everyone pays floor(total / n). The requester pays the leftover won, so the
// shares always add up exactly to the total. Example: 10,000 KRW among 3 -> 3,333 + 3,333 + 3,334.

export type Share = { userId: string; amountKrw: number };
export type ShareStatus = "UNPAID" | "PAID" | "CONFIRMED";
export type SettlementStatus = "OPEN" | "COMPLETED" | "CANCELLED";

export const MAX_TOTAL_KRW = 10_000_000;

export function splitEvenly(totalKrw: number, memberIds: string[], requesterId: string): Share[] {
  if (!Number.isInteger(totalKrw) || totalKrw <= 0)
    throw new Error("Total must be a positive whole number.");
  if (memberIds.length === 0) throw new Error("Choose at least one member.");

  const base = Math.floor(totalKrw / memberIds.length);
  const remainder = totalKrw - base * memberIds.length;
  const requesterIncluded = memberIds.includes(requesterId);

  return memberIds.map((userId, i) => {
    // The requester takes the remainder; if they are not included, the first member does.
    const takesRemainder = requesterIncluded ? userId === requesterId : i === 0;
    return { userId, amountKrw: base + (takesRemainder ? remainder : 0) };
  });
}

/** FR-118: custom amounts per member. Returns an error text, or null when they are valid. */
export function checkCustomAmounts(totalKrw: number, shares: Share[]): string | null {
  if (shares.length === 0) return "Choose at least one member.";
  if (new Set(shares.map((s) => s.userId)).size !== shares.length)
    return "A member is listed twice.";
  if (shares.some((s) => !Number.isInteger(s.amountKrw) || s.amountKrw < 0))
    return "Amounts must be whole numbers of 0 KRW or more.";
  const sum = shares.reduce((acc, s) => acc + s.amountKrw, 0);
  if (sum !== totalKrw)
    return `The amounts add up to ${sum.toLocaleString("en-US")} KRW, but the total is ${totalKrw.toLocaleString("en-US")} KRW.`;
  return null;
}

/** Starting status of each share: the requester's own share counts as already received (FR-113). */
export function initialStatus(userId: string, requesterId: string, amountKrw: number): ShareStatus {
  return userId === requesterId || amountKrw === 0 ? "CONFIRMED" : "UNPAID";
}

/** FR-114: a settlement is complete when every share is Confirmed. */
export const isComplete = (shares: { status: ShareStatus }[]) =>
  shares.length > 0 && shares.every((s) => s.status === "CONFIRMED");

/** FR-116: the requester may edit or cancel only while nobody else has paid yet. */
export function canEditOrCancel(
  settlement: { status: SettlementStatus; requesterId: string },
  shares: { userId: string; status: ShareStatus }[],
  actorId: string,
): string | null {
  if (settlement.requesterId !== actorId) return "Only the person who requested it can change it.";
  if (settlement.status !== "OPEN") return "This settlement is already closed.";
  const othersStarted = shares.some(
    (s) => s.userId !== settlement.requesterId && s.status !== "UNPAID",
  );
  if (othersStarted) return "Someone already marked their share as paid, so it can't be changed.";
  return null;
}

/**
 * FR-113: who may move a share to which status.
 *  - the member who owes it: Unpaid -> Paid (and back to Unpaid if it was a mistake)
 *  - the requester: -> Confirmed (money received) or -> Unpaid (money not received)
 *  - an admin: anything (client decision: admins handle members who left without paying)
 * Returns an error text, or null when the change is allowed.
 */
export function checkStatusChange(
  actor: { id: string; isAdmin: boolean },
  settlement: { status: SettlementStatus; requesterId: string },
  share: { userId: string; status: ShareStatus },
  to: ShareStatus,
): string | null {
  if (settlement.status === "CANCELLED") return "This settlement was cancelled.";
  if (settlement.status === "COMPLETED" && !actor.isAdmin)
    return "This settlement is already complete.";
  if (share.status === to) return null; // nothing to do
  if (actor.isAdmin) return null;

  const isOwner = actor.id === share.userId;
  const isRequester = actor.id === settlement.requesterId;
  if (isRequester && share.userId === settlement.requesterId)
    return "Your own share is always confirmed.";
  if (isRequester && (to === "CONFIRMED" || to === "UNPAID")) return null;
  if (isOwner && share.status !== "CONFIRMED" && (to === "PAID" || to === "UNPAID")) return null;
  if (isOwner && share.status === "CONFIRMED")
    return "The requester already confirmed this payment.";
  return "You can't change this status.";
}

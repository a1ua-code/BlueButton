// Creating and managing parties (the host side). OWNER: B
// SRS FR-27 to FR-39, FR-61 to FR-70.
//
// TODO (B):
//  - transfer host (FR-64, FR-65), kick participant (FR-69), no-show + penalties (FR-70)
//  - rule videos integration (FR-130 to FR-134)
//  - recurring parties (FR-39, MAY)
import bcrypt from "bcryptjs";
import { and, asc, eq } from "drizzle-orm";
import { db, games, parties, partyMembers, users, type PartyStatus } from "../../db";
import { ensureNotSuspended } from "./attendancePolicy";
import { events } from "../../events";
import { conflict, forbidden, notFound } from "../../lib/errors";
import type { AuthUser } from "../../middleware/auth";
import type { CreatePartyInput, EditPartyInput } from "./schemas";
import { statusAfterCountChange, statusOnReopen } from "./status";

export async function listGames() {
  return db.select().from(games).orderBy(asc(games.name));
}

export async function createParty(host: AuthUser, input: CreatePartyInput) {
  let gameName = input.gameName ?? "";
  if (input.gameId) {
    const [game] = await db.select().from(games).where(eq(games.id, input.gameId));
    if (!game) throw notFound("Game");
    gameName = game.name;
  }
  const passwordHash = input.password ? await bcrypt.hash(input.password, 10) : null; // FR-34

  // One transaction: the party and its first member (the host) are created together (FR-35).
  const party = await db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, host.id)).for("update");
    await ensureNotSuspended(tx, host.id);
    const [created] = await tx
      .insert(parties)
      .values({
        hostId: host.id,
        title: input.title,
        gameId: input.gameId ?? null,
        gameName,
        capacity: input.capacity,
        startAt: input.startAt,
        locationName: input.locationName,
        address: input.address || null,
        region: input.region,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        availability: input.availability,
        availabilityNote: input.availabilityNote,
        description: input.description,
        beginnerFriendly: input.beginnerFriendly,
        passwordHash,
        status: "RECRUITING",
        memberCount: 1,
      })
      .returning();
    await tx.insert(partyMembers).values({ partyId: created.id, userId: host.id, role: "HOST" });
    return created;
  });

  events.emit("party.created", { partyId: party.id, hostId: host.id });
  return party;
}

/** Throws unless the user is the party's host or an admin (FR-18, SR-05). */
export async function getPartyAsHost(partyId: string, user: AuthUser) {
  const [party] = await db.select().from(parties).where(eq(parties.id, partyId));
  if (!party) throw notFound("Party");
  if (party.hostId !== user.id && user.role !== "ADMIN") {
    throw forbidden("Only the host can manage this party.");
  }
  return party;
}

/** The edit form may only receive ordinary settings, not private password hashes. */
export async function getPartyForEdit(partyId: string, user: AuthUser) {
  const p = await getPartyAsHost(partyId, user);
  return {
    id: p.id,
    title: p.title,
    gameId: p.gameId,
    gameName: p.gameName,
    capacity: p.capacity,
    memberCount: p.memberCount,
    startAt: p.startAt,
    locationName: p.locationName,
    address: p.address,
    region: p.region,
    availability: p.availability,
    availabilityNote: p.availabilityNote,
    description: p.description,
    beginnerFriendly: p.beginnerFriendly,
    status: p.status,
    locked: !!p.passwordHash,
  };
}

/** FR-61 to FR-63: one locked transaction protects capacity and join/edit races. */
export async function editParty(partyId: string, user: AuthUser, input: EditPartyInput) {
  let gameName = input.gameName ?? "";
  if (input.gameId) {
    const [game] = await db.select().from(games).where(eq(games.id, input.gameId));
    if (!game) throw notFound("Game");
    gameName = game.name;
  }
  // Hash outside the row lock so concurrent joins are not blocked by bcrypt work.
  const newPasswordHash = input.password ? await bcrypt.hash(input.password, 10) : undefined;
  const result = await db.transaction(async (tx) => {
    const [old] = await tx.select().from(parties).where(eq(parties.id, partyId)).for("update");
    if (!old) throw notFound("Party");
    if (old.hostId !== user.id && user.role !== "ADMIN") {
      throw forbidden("Only the host or admin may edit this party.");
    }
    if (old.status === "CANCELLED") throw conflict("PARTY_CANCELLED", "Cancelled parties cannot be edited.");
    if (input.capacity < old.memberCount) {
      throw conflict("CAPACITY_TOO_SMALL", `There are already ${old.memberCount} members.`);
    }

    // No sensitive information (password or account data) is placed in notifications.
    const changes: string[] = [];
    if (old.title !== input.title) changes.push("Title changed");
    if (old.capacity !== input.capacity) changes.push(`Capacity: ${old.capacity} → ${input.capacity}`);
    if ((old.description ?? "") !== (input.description ?? "")) changes.push("Description changed");
    if (old.beginnerFriendly !== input.beginnerFriendly) changes.push("Beginner-friendly setting changed");
    if (newPasswordHash || (input.removePassword && old.passwordHash)) changes.push("Party password changed");
    const note = (label: string, before: string, after: string) => {
      if (before !== after) changes.push(`${label}: ${before} → ${after}`);
    };
    const kst = (date: Date) =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short", hour12: false,
      }).format(date) + " KST";
    note("Board game", old.gameName, gameName);
    note("Date/time", kst(old.startAt), kst(input.startAt));
    note("Meeting place", old.locationName, input.locationName);
    note("Address", old.address ?? "", input.address ?? "");
    // The Edit Party form is still manual: keep mapped coordinates only if
    // the venue name and address were not changed. Avoid stale map pins.
    const sameVenue = old.locationName === input.locationName &&
      (old.address ?? "") === (input.address ?? "");
    const nextLat = input.lat ?? (sameVenue ? old.lat : null);
    const nextLng = input.lng ?? (sameVenue ? old.lng : null);
    if (old.lat !== nextLat || old.lng !== nextLng) changes.push("Map location changed");
    note("Region", old.region ?? "", input.region ?? "");
    note("Game availability", old.availability, input.availability);
    note("Availability details", old.availabilityNote ?? "", input.availabilityNote ?? "");

    const nextStatus = statusAfterCountChange(old.status, old.memberCount, input.capacity);
    await tx.update(parties).set({
      title: input.title,
      gameId: input.gameId ?? null,
      gameName,
      capacity: input.capacity,
      startAt: input.startAt,
      locationName: input.locationName,
      address: input.address || null,
      region: input.region || null,
      lat: nextLat,
      lng: nextLng,
      availability: input.availability,
      availabilityNote: input.availabilityNote || null,
      description: input.description || null,
      beginnerFriendly: input.beginnerFriendly,
      passwordHash: input.removePassword ? null : (newPasswordHash ?? old.passwordHash),
      status: nextStatus,
    }).where(eq(parties.id, partyId));
    return { previousStatus: old.status, nextStatus, changes };
  });

  // Notify after commit, never before. The chat subscriber records the change for all members.
  if (result.changes.length) {
    events.emit("party.updated", { partyId, changes: result.changes });
  }
  if (result.previousStatus !== result.nextStatus) {
    events.emit("party.status_changed", {
      partyId, from: result.previousStatus, to: result.nextStatus,
    });
  }
  return { id: partyId, status: result.nextStatus, changes: result.changes };
}

/** FR-64: transfer ownership and both member roles in one locked transaction. */
export async function transferHost(partyId: string, user: AuthUser, newHostUserId: string) {
  const result = await db.transaction(async (tx) => {
    // All join/leave/edit operations lock this same party row first (NFR-17).
    const [party] = await tx.select({ hostId: parties.hostId, status: parties.status })
      .from(parties).where(eq(parties.id, partyId)).for("update");
    if (!party) throw notFound("Party");
    // FR-64 is host-only (not admin impersonation).
    if (party.hostId !== user.id) throw forbidden("Only the current host can transfer the host role.");
    if (party.status === "CANCELLED") throw conflict("PARTY_CANCELLED", "Cannot transfer a cancelled party.");
    if (newHostUserId === user.id) throw conflict("ALREADY_HOST", "Choose another member.");

    const [target] = await tx.select({
      id: partyMembers.userId, state: partyMembers.state, nickname: users.nickname,
    }).from(partyMembers).innerJoin(users, eq(users.id, partyMembers.userId))
      .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, newHostUserId)));
    if (!target || target.state !== "ACTIVE") {
      throw conflict("NEW_HOST_NOT_ACTIVE_MEMBER", "Select an active participant of this party.");
    }

    const [oldMember] = await tx.select({ role: partyMembers.role, state: partyMembers.state })
      .from(partyMembers).where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, user.id)));
    if (!oldMember || oldMember.state !== "ACTIVE" || oldMember.role !== "HOST") {
      throw conflict("HOST_MEMBERSHIP_INVALID", "The current host membership is inconsistent.");
    }

    await tx.update(partyMembers).set({ role: "PARTICIPANT" })
      .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, user.id)));
    await tx.update(partyMembers).set({ role: "HOST" })
      .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, newHostUserId)));
    await tx.update(parties).set({ hostId: newHostUserId }).where(eq(parties.id, partyId));
    return { newHostId: newHostUserId, newHostNickname: target.nickname };
  });

  // Chat subscribers are notified only after the transaction commits (FR-106).
  events.emit("host.transferred", {
    partyId, previousHostId: user.id, previousHostNickname: user.nickname,
    newHostId: result.newHostId, newHostNickname: result.newHostNickname,
  });
  return result;
}

/** FR-69: remove an active non-host member; keep their membership row as REMOVED.
 * Serializing on the party row also protects join/leave/capacity update races.
 */
export async function kickParticipant(partyId: string, host: AuthUser, memberUserId: string) {
  const result = await db.transaction(async (tx) => {
    const [party] = await tx.select({
      hostId: parties.hostId, status: parties.status,
      memberCount: parties.memberCount, capacity: parties.capacity,
    }).from(parties).where(eq(parties.id, partyId)).for("update");
    if (!party) throw notFound("Party");
    if (party.hostId !== host.id) throw forbidden("Only the current host can remove members.");
    if (party.status === "CANCELLED") throw conflict("PARTY_CANCELLED", "Cannot remove members from a cancelled party.");
    if (memberUserId === party.hostId) throw conflict("CANNOT_KICK_HOST", "The host cannot remove themselves.");

    const [member] = await tx.select({
      role: partyMembers.role, state: partyMembers.state, nickname: users.nickname,
    }).from(partyMembers).innerJoin(users, eq(users.id, partyMembers.userId))
      .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, memberUserId)));
    if (!member || member.state !== "ACTIVE") {
      throw conflict("MEMBER_NOT_ACTIVE", "Select an active party participant.");
    }
    if (member.role === "HOST") throw conflict("CANNOT_KICK_HOST", "You cannot remove the host.");

    await tx.update(partyMembers).set({ state: "REMOVED", leftAt: new Date() })
      .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, memberUserId)));
    const memberCount = party.memberCount - 1;
    const status = statusAfterCountChange(party.status, memberCount, party.capacity);
    await tx.update(parties).set({ memberCount, status }).where(eq(parties.id, partyId));
    return { nickname: member.nickname, status, previousStatus: party.status };
  });

  // C's joinParty already rejects REMOVED memberships; D removes the socket
  // and posts a chat system message on member.left with removed=true.
  events.emit("member.left", {
    partyId, userId: memberUserId, nickname: result.nickname, removed: true,
  });
  if (result.previousStatus !== result.status) {
    events.emit("party.status_changed", { partyId, from: result.previousStatus, to: result.status });
  }
  return { status: result.status, removedUserId: memberUserId };
}

/** Host switches between Recruiting and Closed (FR-67). */
export async function setStatusByHost(
  partyId: string,
  user: AuthUser,
  wanted: "RECRUITING" | "CLOSED",
) {
  const party = await getPartyAsHost(partyId, user);
  if (party.status === "CANCELLED") throw conflict("PARTY_CANCELLED", "This party was cancelled.");

  const next: PartyStatus =
    wanted === "CLOSED" ? "CLOSED" : statusOnReopen(party.memberCount, party.capacity);
  if (next === party.status) return next;

  await db.update(parties).set({ status: next }).where(eq(parties.id, partyId));
  events.emit("party.status_changed", { partyId, from: party.status, to: next });
  return next;
}

/** Host cancels the party (FR-68). Participants are told through events (chat + email). */
export async function cancelParty(partyId: string, user: AuthUser) {
  const party = await getPartyAsHost(partyId, user);
  if (party.status === "CANCELLED") return party.status;

  await db
    .update(parties)
    .set({ status: "CANCELLED", cancelledAt: new Date() })
    .where(eq(parties.id, partyId));
  events.emit("party.cancelled", { partyId, byUserId: user.id });
  return "CANCELLED" as const;
}

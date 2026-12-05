// Uses isolated fixtures in the local development database and removes them afterward.
// Run from server/: npx tsx scripts/chat-inbox-e2e.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, messages, parties, partyMembers, pool, users } from "../src/db";
import { listChats, markRead, setMuted, unreadCounts } from "../src/modules/chat/service";

const userId = randomUUID();
const otherId = randomUUID();
const partyIds: string[] = [];
const now = new Date();

try {
  await db.insert(users).values(
    [userId, otherId].map((id) => ({
      id,
      email: `${id}@inbox.test`,
      nickname: `inbox-${id.slice(0, 8)}`,
      passwordHash: "unused-test-fixture",
      ageConfirmedAt: now,
      termsAcceptedAt: now,
    })),
  );

  for (const [index, state] of ["ACTIVE", "ACTIVE", "ACTIVE", "LEFT", "REMOVED", null].entries()) {
    const [party] = await db
      .insert(parties)
      .values({
        hostId: otherId,
        title: `Inbox ${index}`,
        gameName: "Test game",
        capacity: 4,
        memberCount: 2,
        startAt: new Date(now.getTime() + (index === 1 ? -1 : 1) * 86_400_000),
        status: index === 2 ? "CANCELLED" : "RECRUITING",
        locationName: "Test location",
        availability: "OWNED",
      })
      .returning();
    partyIds.push(party.id);
    if (state)
      await db.insert(partyMembers).values({
        partyId: party.id,
        userId,
        state: state as "ACTIVE" | "LEFT" | "REMOVED",
      });
  }

  // A room with no messages still appears; inaccessible rooms never appear.
  let inbox = await listChats(userId);
  assert.equal(inbox.chats.length, 3);
  assert.ok(inbox.chats.every((chat) => chat.lastMessage === null));
  assert.equal(inbox.chats.find((chat) => chat.partyId === partyIds[0])?.past, false);
  assert.equal(inbox.chats.find((chat) => chat.partyId === partyIds[1])?.past, true);
  assert.equal(inbox.chats.find((chat) => chat.partyId === partyIds[2])?.cancelled, true);
  assert.equal(inbox.chats.find((chat) => chat.partyId === partyIds[2])?.past, true);

  const [message] = await db
    .insert(messages)
    .values({
      partyId: partyIds[1],
      senderId: otherId,
      body: "The newest conversation",
    })
    .returning();
  await setMuted(partyIds[1], userId, true);
  inbox = await listChats(userId);
  assert.equal(inbox.chats[0].partyId, partyIds[1]);
  assert.equal(inbox.chats[0].lastMessage?.body, message.body);
  assert.ok(inbox.chats[0].lastMessage?.senderNickname);
  assert.equal(inbox.chats[0].muted, true);
  assert.equal((await unreadCounts(userId)).total, 1);
  await markRead(partyIds[1], userId, message.id);
  assert.equal((await unreadCounts(userId)).total, 0);

  // Deleted text and image URLs must not leak into the preview.
  await db
    .update(messages)
    .set({ deletedAt: new Date(), imageUrl: "/private-image.jpg" })
    .where(eq(messages.id, message.id));
  inbox = await listChats(userId);
  assert.equal(inbox.chats[0].lastMessage?.deleted, true);
  assert.equal(inbox.chats[0].lastMessage?.body, "");
  assert.equal(inbox.chats[0].lastMessage?.imageUrl, null);
  console.log(
    "Chat inbox checks passed: membership, past/cancelled rooms, empty rooms, ordering, previews, mute, unread/read, deleted content.",
  );
} finally {
  if (partyIds.length) await db.delete(parties).where(inArray(parties.id, partyIds));
  await db.delete(users).where(inArray(users.id, [userId, otherId]));
  await pool.end();
}

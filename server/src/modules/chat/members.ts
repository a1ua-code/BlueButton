// Current members of a party, for @mentions, notifications and settlements. OWNER: D
//
// Read-only. C owns party_members; D never writes to it. If C later adds a function like
// listActiveMembers(partyId) to participation/service.ts, switch to it here - this is the
// only place in D's code that reads the table.
import { and, asc, eq } from "drizzle-orm";
import { db, partyMembers, users } from "../../db";

export async function activeMembers(partyId: string) {
  return db
    .select({ id: users.id, nickname: users.nickname, role: partyMembers.role })
    .from(partyMembers)
    .innerJoin(users, eq(users.id, partyMembers.userId))
    .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.state, "ACTIVE")))
    .orderBy(asc(partyMembers.joinedAt));
}

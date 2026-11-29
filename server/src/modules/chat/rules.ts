// Small chat rules with no database access, so they are easy to unit-test. OWNER: D

/** FR-101: you can delete your own message only within this many minutes of sending it. */
export const DELETE_WINDOW_MINUTES = 5;
export const MAX_MESSAGE_LENGTH = 2000;

/** Trims a message body and checks its length. Returns the clean body or an error text. */
export function cleanBody(raw: unknown, { allowEmpty = false } = {}) {
  const body = typeof raw === "string" ? raw.trim() : "";
  if (!body && !allowEmpty) return { error: "Message is empty." } as const; // FR-99
  if (body.length > MAX_MESSAGE_LENGTH)
    return { error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters).` } as const;
  return { body } as const;
}

export function canDeleteMessage(
  message: { senderId: string | null; type: string; createdAt: Date; deletedAt: Date | null },
  userId: string,
  now = new Date(),
): { ok: true } | { ok: false; reason: string } {
  if (message.type !== "USER") return { ok: false, reason: "System messages can't be deleted." }; // FR-107
  if (message.senderId !== userId)
    return { ok: false, reason: "You can only delete your own messages." };
  if (message.deletedAt) return { ok: false, reason: "This message was already deleted." };
  if (now.getTime() - message.createdAt.getTime() > DELETE_WINDOW_MINUTES * 60_000)
    return {
      ok: false,
      reason: `Messages can only be deleted within ${DELETE_WINDOW_MINUTES} minutes.`,
    };
  return { ok: true };
}

/**
 * FR-102: finds which current members are @mentioned in a message.
 * Matches "@nickname" where the nickname is followed by the end of the text, a space or
 * punctuation. Longer nicknames are tried first so "@Alice2" doesn't also mention "Alice".
 * `@all` / `@everyone` mention every member.
 */
export function findMentions(body: string, members: { id: string; nickname: string }[]): string[] {
  const found = new Set<string>();
  if (/(^|\s)@(all|everyone)(?=$|[\s.,!?:;)])/i.test(body)) {
    members.forEach((m) => found.add(m.id));
    return [...found];
  }
  let rest = body;
  const sorted = [...members].sort((a, b) => b.nickname.length - a.nickname.length);
  for (const m of sorted) {
    const pattern = new RegExp(`(^|[\\s(])@${escapeRegExp(m.nickname)}(?=$|[\\s.,!?:;)])`, "i");
    if (pattern.test(rest)) {
      found.add(m.id);
      rest = rest.replace(pattern, "$1"); // so a shorter nickname can't match the same text
    }
  }
  return [...found];
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

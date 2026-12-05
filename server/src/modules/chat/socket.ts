// Real-time chat with Socket.IO. OWNER: D
//
// Browser -> server events (all answer with an ack: { ok: true, ... } or { ok: false, error }):
//   "chat:join"    { partyId }                       join the live room (members only, FR-87)
//   "chat:leave"   { partyId }                       stop receiving live messages of that room
//   "chat:send"    { partyId, body, replyToId? }     ack: { ok, message }
//   "chat:delete"  { messageId }                     own message, within 5 minutes (FR-101)
//   "chat:read"    { partyId, lastId }               move your read pointer (FR-100)
// Server -> browser events:
//   "chat:message"       ChatMessage                 a new message in a room you joined
//   "chat:deleted"       { partyId, id }             a message was deleted
//   "chat:read"          { partyId, userId, lastReadId }
//   "chat:kicked"        { partyId }                 you are no longer a member; leave the chat screen
//   "chat:notify"        { partyId, partyTitle, message, mentioned }   sent to your personal room
//                         for every new message in your parties, unless muted (FR-94, FR-102)
//   "settlement:updated" { partyId, settlementId }   reload settlement cards
//
// Every socket also joins a personal room "user:<id>", so notifications reach all of a
// user's open tabs even when they are not looking at that chat.
//
// Socket.IO docs: https://socket.io/docs/v4/
import type { Server as HttpServer } from "node:http";
import { parse as parseCookie } from "cookie";
import { Server, type Socket } from "socket.io";
import { config } from "../../config";
import { events } from "../../events";
import { AppError } from "../../lib/errors";
import type { AuthUser } from "../../middleware/auth";
import { findUserBySession, SESSION_COOKIE } from "../auth/service";
import { startReminderJob } from "./reminders";
import { activeMembers } from "./members";
import {
  assertMember,
  createSystemMessage,
  deleteMessage,
  markRead,
  notificationTargets,
  partyTitle,
  sendMessage,
  type ChatMessage,
} from "./service";

let io: Server | undefined;
const room = (partyId: string) => `party:${partyId}`;
const userRoom = (userId: string) => `user:${userId}`;

type Ack = (response: { ok: boolean; error?: string; [key: string]: unknown }) => void;

function errorText(err: unknown) {
  if (err instanceof AppError) return err.message;
  console.error("[chat]", err);
  return "Something went wrong.";
}

/** Wraps a handler so it always answers the ack, and never crashes the socket. */
function handle<T>(fn: (payload: T) => Promise<Record<string, unknown> | void>) {
  return async (payload: T, ack?: Ack) => {
    const reply = typeof ack === "function" ? ack : () => {};
    try {
      reply({ ok: true, ...((await fn(payload ?? ({} as T))) ?? {}) });
    } catch (err) {
      reply({ ok: false, error: errorText(err) });
    }
  };
}

export function initChatSocket(httpServer: HttpServer) {
  io = new Server(httpServer, { cors: { origin: config.clientOrigin, credentials: true } });

  // Log the socket in with the same session cookie the REST API uses.
  io.use(async (socket, next) => {
    const cookies = parseCookie(socket.handshake.headers.cookie ?? "");
    const sessionId = cookies[SESSION_COOKIE];
    const user = sessionId ? await findUserBySession(sessionId) : null;
    if (!user) return next(new Error("UNAUTHORIZED"));
    socket.data.user = user;
    next();
  });

  io.on("connection", (socket: Socket) => {
    const user = socket.data.user as AuthUser;
    void socket.join(userRoom(user.id));

    socket.on(
      "chat:join",
      handle<{ partyId: string }>(async ({ partyId }) => {
        await assertMember(String(partyId), user.id); // FR-87: members only
        await socket.join(room(partyId));
      }),
    );

    socket.on("chat:leave", ({ partyId }: { partyId: string } = { partyId: "" }) => {
      void socket.leave(room(partyId));
    });

    socket.on(
      "chat:send",
      handle<{ partyId: string; body: string; replyToId?: number }>(async (p) => {
        const message = await sendMessage(String(p.partyId), user, {
          body: p.body,
          replyToId: p.replyToId,
        });
        await broadcastMessage(message);
        return { message };
      }),
    );

    socket.on(
      "chat:delete",
      handle<{ messageId: number }>(async ({ messageId }) => {
        const deleted = await deleteMessage(Number(messageId), user.id);
        io!.to(room(deleted.partyId)).emit("chat:deleted", deleted);
        await refreshInboxes(deleted.partyId);
      }),
    );

    socket.on(
      "chat:read",
      handle<{ partyId: string; lastId: number }>(async ({ partyId, lastId }) => {
        await assertMember(String(partyId), user.id);
        const lastReadId = await markRead(String(partyId), user.id, Number(lastId));
        io!.to(room(partyId)).emit("chat:read", { partyId, userId: user.id, lastReadId });
        io!.to(userRoom(user.id)).emit("chat:inbox-updated");
        return { lastReadId };
      }),
    );
  });

  registerSystemMessages();
  startReminderJob(postSystemMessage);
  return io;
}

/** Pushes a saved message to the room and notifies members who are elsewhere in the app. */
export async function broadcastMessage(message: ChatMessage) {
  if (!io) return;
  io.to(room(message.partyId)).emit("chat:message", message);
  await refreshInboxes(message.partyId);
  const targets = await notificationTargets(message.partyId, message);
  if (targets.length === 0) return;
  const title = await partyTitle(message.partyId);
  for (const t of targets) {
    io.to(userRoom(t.userId)).emit("chat:notify", {
      partyId: message.partyId,
      partyTitle: title,
      message,
      mentioned: t.mentioned,
    });
  }
}

// Inbox updates also reach senders and muted members, without showing a notification.
async function refreshInboxes(partyId: string) {
  for (const member of await activeMembers(partyId)) {
    io?.to(userRoom(member.id)).emit("chat:inbox-updated");
  }
}

/** Saves a system message and pushes it to everyone (FR-106). Other modules may call this. */
export async function postSystemMessage(
  partyId: string,
  text: string,
  opts?: Parameters<typeof createSystemMessage>[2],
) {
  const message = await createSystemMessage(partyId, text, opts);
  await broadcastMessage(message);
  return message;
}

export function emitToParty(partyId: string, event: string, payload: unknown) {
  io?.to(room(partyId)).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(userRoom(userId)).emit(event, payload);
}

const STATUS_TEXT = {
  RECRUITING: "Recruiting",
  FULL: "Full",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

/** React to other modules' events with chat messages (FR-106). */
function registerSystemMessages() {
  events.on("party.created", (e) => postSystemMessage(e.partyId, "Party created. Say hi!"));
  // Owner B FR-63: persisted system notification to all current party members.
  // Owner D should review this cross-module listener before merging.
  events.on("party.updated", (e) =>
    postSystemMessage(e.partyId, `Party settings changed: ${e.changes.join("; ")}.`),
  );

  events.on("host.transferred", (e) =>
    postSystemMessage(
      e.partyId,
      `${e.previousHostNickname} transferred the host role to ${e.newHostNickname}.`,
    ),
  );

  events.on("member.joined", (e) =>
    postSystemMessage(e.partyId, `${e.nickname} joined the party.`),
  );

  events.on("member.left", async (e) => {
    await postSystemMessage(
      e.partyId,
      e.removed ? `${e.nickname} was removed from the party.` : `${e.nickname} left the party.`,
    );
    // FR-92: cut off their live connection to this chat immediately.
    const sockets = await io?.in(room(e.partyId)).fetchSockets();
    for (const s of sockets ?? []) {
      if ((s.data.user as AuthUser).id === e.userId) s.leave(room(e.partyId));
    }
    emitToUser(e.userId, "chat:kicked", { partyId: e.partyId });
  });

  events.on("party.status_changed", (e) => {
    if (e.to === "CANCELLED") return; // party.cancelled posts its own message
    return postSystemMessage(
      e.partyId,
      `Party status changed: ${STATUS_TEXT[e.from]} → ${STATUS_TEXT[e.to]}.`,
    );
  });

  events.on("party.updated", (e) =>
    postSystemMessage(e.partyId, `The host changed the party details: ${e.changes.join(", ")}.`),
  );

  // Client decision: the chat stays open after cancelling, so members can still talk and settle up.
  events.on("party.cancelled", (e) =>
    postSystemMessage(
      e.partyId,
      "The host cancelled this party. The chat stays open so you can still talk and settle costs.",
    ),
  );

  events.on("settlement.updated", (e) => emitToParty(e.partyId, "settlement:updated", e));
}

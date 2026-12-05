// Chat API + the live socket connection. OWNER: D
import { io, type Socket } from "socket.io-client";
import { api, ApiError } from "./client";
import type { ChatMessage, ReadPointer } from "./types";

export type MessagePage = { messages: ChatMessage[]; hasMore: boolean };

export function fetchMessages(
  partyId: string,
  opts: { before?: number; after?: number; q?: string; limit?: number } = {},
) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(opts))
    if (v !== undefined && v !== "") params.set(k, String(v));
  const qs = params.toString();
  return api<MessagePage>(`/parties/${partyId}/messages${qs ? `?${qs}` : ""}`);
}

export const fetchChatState = (partyId: string) =>
  api<{ muted: boolean; reads: ReadPointer[] }>(`/parties/${partyId}/chat/state`);

export const setChatMuted = (partyId: string, muted: boolean) =>
  api<{ muted: boolean }>(`/parties/${partyId}/chat/mute`, { method: "POST", body: { muted } });

export type UnreadCounts = {
  parties: { partyId: string; unread: number; mentions: number }[];
  total: number;
};
export const fetchUnreadCounts = () => api<UnreadCounts>("/me/chat/unread");

export const CHATS_KEY = ["chats"];
export type ChatSummary = {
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
};
export const fetchChats = () => api<{ chats: ChatSummary[] }>("/me/chat");

/** Uploads a file as multipart form data (api() only sends JSON). */
export async function uploadForm<T>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: "POST", credentials: "include", body: form });
  } catch {
    throw new ApiError(0, "NETWORK", "Cannot reach the server. Is it running?");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.code ?? "UNKNOWN", e.message ?? "Upload failed.", e.fields);
  }
  return data as T;
}

/** FR-97: send a photo (JPG/PNG, max 5 MB) with an optional caption. */
export function sendImage(partyId: string, file: File, caption = "", replyToId?: number) {
  const form = new FormData();
  form.append("image", file);
  form.append("body", caption);
  if (replyToId) form.append("replyToId", String(replyToId));
  return uploadForm<{ message: ChatMessage }>(`/parties/${partyId}/messages/images`, form);
}

// One shared socket for the whole app. It logs in with the same cookie as the API.
let socket: Socket | undefined;

export function getSocket(): Socket {
  if (!socket) socket = io({ withCredentials: true, autoConnect: false });
  if (!socket.connected) socket.connect();
  return socket;
}

/** Call after logout so the next user gets a fresh connection. */
export function disconnectSocket() {
  socket?.disconnect();
  socket = undefined;
}

type Ack<T = object> = { ok: boolean; error?: string } & Partial<T>;

function emit<T = object>(event: string, payload: unknown) {
  return new Promise<Ack<T>>((resolve) => {
    // If the server doesn't answer in 10 s, report it instead of waiting forever.
    getSocket()
      .timeout(10_000)
      .emit(event, payload, (err: Error | null, res: Ack<T>) =>
        resolve(
          err
            ? ({ ok: false, error: "No answer from the server. Check your connection." } as Ack<T>)
            : res,
        ),
      );
  });
}

export const joinRoom = (partyId: string) => emit("chat:join", { partyId });

export const sendChatMessage = (partyId: string, body: string, replyToId?: number) =>
  emit<{ message: ChatMessage }>("chat:send", { partyId, body, replyToId });

export const deleteChatMessage = (messageId: number) => emit("chat:delete", { messageId });

export const markRead = (partyId: string, lastId: number) =>
  emit<{ lastReadId: number }>("chat:read", { partyId, lastId });

/** Payload of the "chat:notify" event (a new message in one of your parties). */
export type ChatNotification = {
  partyId: string;
  partyTitle: string;
  message: ChatMessage;
  mentioned: boolean;
};

// App-wide chat notifications and unread counts. OWNER: D  (SRS FR-94, FR-100, FR-102)
//
// <ChatNotifier /> is mounted once in App.tsx. When a message arrives in one of your parties
// and you are not looking at that chat, it shows a toast (muted chats only for @mentions -
// the server decides) and refreshes the unread counts.
//
// Teammates can show unread counts anywhere with:
//   const unread = useUnreadCounts();   unread.byParty[partyId]   unread.total
//   <UnreadBadge partyId={p.id} />
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useLocation } from "react-router";
import { CHATS_KEY, fetchUnreadCounts, getSocket, type ChatNotification } from "../../api/chat";
import { useAuth } from "../../auth/AuthContext";
import { Badge, useToast } from "../ui";

export const UNREAD_KEY = ["chat-unread"];

export function useUnreadCounts() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: UNREAD_KEY,
    queryFn: fetchUnreadCounts,
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
  const byParty: Record<string, { unread: number; mentions: number }> = {};
  for (const p of q.data?.parties ?? [])
    byParty[p.partyId] = { unread: p.unread, mentions: p.mentions };
  return { byParty, total: q.data?.total ?? 0 };
}

export function UnreadBadge({ partyId }: { partyId: string }) {
  const { byParty } = useUnreadCounts();
  const n = byParty[partyId]?.unread ?? 0;
  if (n === 0) return null;
  return (
    <Badge tone={byParty[partyId].mentions ? "amber" : "blue"}>
      <span aria-hidden="true">💬</span> {n > 99 ? "99+" : n} new
      {byParty[partyId].mentions > 0 && " · @you"}
    </Badge>
  );
}

export function ChatNotifier() {
  const { user } = useAuth();
  const toast = useToast();
  const location = useLocation();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!user) return;
    const socket = getSocket();
    const refreshInbox = () => {
      queryClient.invalidateQueries({ queryKey: CHATS_KEY });
      queryClient.invalidateQueries({ queryKey: UNREAD_KEY });
    };
    const onNotify = (n: ChatNotification) => {
      queryClient.invalidateQueries({ queryKey: UNREAD_KEY });
      if (window.location.pathname === `/parties/${n.partyId}/chat`) return; // already looking at it
      const who = n.message.sender?.nickname;
      const what = n.message.deleted
        ? ""
        : n.message.body || (n.message.imageUrl ? "📷 Photo" : "");
      const text = n.mentioned
        ? `@ ${who ?? "Someone"} mentioned you in ${n.partyTitle}: ${what}`
        : `💬 ${n.partyTitle} · ${who ? `${who}: ` : ""}${what}`;
      toast.info(text.length > 90 ? `${text.slice(0, 87)}...` : text);
    };
    socket.on("chat:notify", onNotify);
    socket.on("chat:inbox-updated", refreshInbox);
    socket.on("chat:kicked", refreshInbox);
    socket.on("connect", refreshInbox);
    return () => {
      socket.off("chat:notify", onNotify);
      socket.off("chat:inbox-updated", refreshInbox);
      socket.off("chat:kicked", refreshInbox);
      socket.off("connect", refreshInbox);
    };
  }, [user, toast, queryClient]);

  // Opening or leaving a chat changes what's unread.
  useEffect(() => {
    if (user) queryClient.invalidateQueries({ queryKey: UNREAD_KEY });
  }, [location.pathname, user, queryClient]);

  return null;
}

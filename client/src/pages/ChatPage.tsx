// Party chat room. OWNER: D  (SRS FR-87 to FR-122, IR-27 to IR-30)
//
// Client decision: the chat never closes by itself (not after the start time, not after a
// cancellation). Members can leave the party; the room stays.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  deleteChatMessage,
  fetchChatState,
  fetchMessages,
  getSocket,
  joinRoom,
  markRead,
  sendChatMessage,
  sendImage,
  setChatMuted,
} from "../api/chat";
import { errorMessage } from "../api/client";
import { fetchParty } from "../api/parties";
import { fetchPartySettlements } from "../api/settlements";
import type { ChatMessage, PartyMember, Settlement } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { UNREAD_KEY } from "../components/chat/ChatNotifier";
import { IconButton, MessageItem, SystemLine } from "../components/chat/MessageItem";
import { Modal } from "../components/chat/Modal";
import { SettlementCard } from "../components/chat/SettlementCard";
import { SettlementForm } from "../components/chat/SettlementForm";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBox,
  Input,
  LoadingBlock,
  StatusBadge,
  useToast,
} from "../components/ui";
import { formatDateTime } from "../lib/format";

const EMOJI = [
  "😀",
  "😂",
  "😍",
  "🥳",
  "👍",
  "🙏",
  "🎲",
  "🃏",
  "♟️",
  "🍕",
  "☕",
  "🍺",
  "⏰",
  "📍",
  "❤️",
  "🔥",
];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

export function ChatPage() {
  const { id: partyId = "" } = useParams();
  const { user } = useAuth();
  const me = user!; // the route is wrapped in <RequireAuth>
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();

  const party = useQuery({ queryKey: ["party", partyId], queryFn: () => fetchParty(partyId) });
  const settlementsQ = useQuery({
    queryKey: ["settlements", partyId],
    queryFn: () => fetchPartySettlements(partyId),
  });

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reads, setReads] = useState<Record<string, number>>({});
  const [muted, setMuted] = useState(false);

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [toDelete, setToDelete] = useState<ChatMessage | null>(null);

  const [panel, setPanel] = useState<null | "members" | "settlements" | "search">(null);
  const [form, setForm] = useState<{ open: boolean; editing?: Settlement }>({ open: false });
  const [focusSettlement, setFocusSettlement] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [now, setNow] = useState(Date.now());

  const listRef = useRef<HTMLOListElement>(null);
  const inputBox = useRef<HTMLSpanElement>(null);
  // The shared <Input> doesn't take a ref, so we find the input inside a wrapper to focus it.
  const inputRef = {
    get current() {
      return inputBox.current?.querySelector("input") ?? null;
    },
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const atBottom = useRef(true);
  const lastIdRef = useRef(0);
  const prependAnchor = useRef<{ height: number; top: number } | null>(null);

  const members: PartyMember[] = useMemo(() => party.data?.members ?? [], [party.data?.members]);
  const settlementsById = useMemo(
    () => new Map((settlementsQ.data ?? []).map((s) => [s.id, s])),
    [settlementsQ.data],
  );
  const lastId = messages.length ? messages[messages.length - 1].id : 0;
  lastIdRef.current = lastId;

  // ------------------------------------------------------------ loading
  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    setLoaded(false);
    setLoadError(null);
    setReplyTo(null);
    Promise.all([fetchMessages(partyId, { limit: 50 }), fetchChatState(partyId)])
      .then(([page, state]) => {
        if (cancelled) return;
        setMessages(page.messages);
        setHasMore(page.hasMore);
        setMuted(state.muted);
        setReads(Object.fromEntries(state.reads.map((r) => [r.userId, r.lastReadId])));
        setLoaded(true);
      })
      .catch((err) => !cancelled && setLoadError(err));
    return () => {
      cancelled = true;
    };
  }, [partyId]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000); // for the 5-minute delete window
    return () => clearInterval(t);
  }, []);

  // ------------------------------------------------------------ live connection
  useEffect(() => {
    const socket = getSocket();

    const onMessage = (m: ChatMessage) => {
      if (m.partyId !== partyId) return;
      setMessages((prev) => mergeMessages(prev, [m]));
      if (!atBottom.current && m.sender?.id !== me.id) setNewBelow((n) => n + 1);
      if (m.type === "SETTLEMENT")
        queryClient.invalidateQueries({ queryKey: ["settlements", partyId] });
      if (m.type === "SYSTEM") queryClient.invalidateQueries({ queryKey: ["party", partyId] }); // members, status
    };
    const onDeleted = (e: { partyId: string; id: number }) => {
      if (e.partyId !== partyId) return;
      setMessages((prev) =>
        prev.map((m) => (m.id === e.id ? { ...m, deleted: true, body: "", imageUrl: null } : m)),
      );
    };
    const onRead = (e: { partyId: string; userId: string; lastReadId: number }) => {
      if (e.partyId === partyId)
        setReads((r) => ({ ...r, [e.userId]: Math.max(r[e.userId] ?? 0, e.lastReadId) }));
    };
    const onKicked = (e: { partyId: string }) => {
      if (e.partyId !== partyId) return;
      toast.info("You are no longer a member of this party.");
      navigate(`/parties/${partyId}`);
    };
    const onSettlement = (e: { partyId: string }) => {
      if (e.partyId === partyId)
        queryClient.invalidateQueries({ queryKey: ["settlements", partyId] });
    };
    // Join the live room, then fetch anything sent while we were disconnected.
    const onConnect = async () => {
      const res = await joinRoom(partyId);
      if (!res.ok) return; // the history request shows the error (e.g. not a member)
      if (lastIdRef.current) {
        const missed = await fetchMessages(partyId, { after: lastIdRef.current, limit: 100 }).catch(
          () => null,
        );
        if (missed?.messages.length) setMessages((prev) => mergeMessages(prev, missed.messages));
      }
    };

    socket.on("chat:message", onMessage);
    socket.on("chat:deleted", onDeleted);
    socket.on("chat:read", onRead);
    socket.on("chat:kicked", onKicked);
    socket.on("settlement:updated", onSettlement);
    socket.on("connect", onConnect);
    if (socket.connected) void onConnect();

    return () => {
      socket.emit("chat:leave", { partyId });
      socket.off("chat:message", onMessage);
      socket.off("chat:deleted", onDeleted);
      socket.off("chat:read", onRead);
      socket.off("chat:kicked", onKicked);
      socket.off("settlement:updated", onSettlement);
      socket.off("connect", onConnect);
    };
  }, [partyId, me.id, navigate, queryClient, toast]);

  // ------------------------------------------------------------ read pointer (FR-100)
  const sendRead = useCallback(() => {
    const id = lastIdRef.current;
    if (!id || document.visibilityState !== "visible" || !atBottom.current) return;
    if ((reads[me.id] ?? 0) >= id) return;
    setReads((r) => ({ ...r, [me.id]: id }));
    void markRead(partyId, id).then(() => queryClient.invalidateQueries({ queryKey: UNREAD_KEY }));
  }, [partyId, reads, me.id, queryClient]);

  useEffect(() => {
    if (loaded) sendRead();
  }, [loaded, lastId, sendRead]);

  useEffect(() => {
    document.addEventListener("visibilitychange", sendRead);
    return () => document.removeEventListener("visibilitychange", sendRead);
  }, [sendRead]);

  // ------------------------------------------------------------ scrolling
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (prependAnchor.current) {
      // Older messages were added on top: keep the view where it was.
      el.scrollTop = el.scrollHeight - prependAnchor.current.height + prependAnchor.current.top;
      prependAnchor.current = null;
    } else if (atBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, settlementsQ.data]);

  const loadOlder = useCallback(async () => {
    if (loadingOlder || !hasMore || messages.length === 0) return [] as ChatMessage[];
    setLoadingOlder(true);
    try {
      const page = await fetchMessages(partyId, { before: messages[0].id, limit: 50 });
      const el = listRef.current;
      if (el) prependAnchor.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages((prev) => mergeMessages(prev, page.messages));
      setHasMore(page.hasMore);
      return page.messages;
    } catch (err) {
      toast.error(errorMessage(err));
      return [];
    } finally {
      setLoadingOlder(false);
    }
  }, [partyId, messages, hasMore, loadingOlder, toast]);

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) {
      setNewBelow(0);
      sendRead();
    }
    if (el.scrollTop < 60) void loadOlder(); // FR-90: scroll up for older messages
  }

  function scrollToBottom() {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    atBottom.current = true;
    setNewBelow(0);
  }

  /** Scrolls to a message, loading older pages if needed (reply previews, search results). */
  async function jumpTo(id: number) {
    setPanel(null);
    let oldest = messages[0]?.id ?? 0;
    let more = hasMore;
    let guard = 0;
    while (oldest > id && more && guard++ < 30) {
      const page = await fetchMessages(partyId, { before: oldest, limit: 100 });
      setMessages((prev) => mergeMessages(prev, page.messages));
      more = page.hasMore;
      setHasMore(more);
      oldest = page.messages[0]?.id ?? oldest;
      if (page.messages.length === 0) break;
    }
    requestAnimationFrame(() => {
      document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlight(id);
      setTimeout(() => setHighlight(null), 2000);
    });
  }

  // ------------------------------------------------------------ sending
  async function onSend(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body) return; // FR-99
    setSending(true);
    const res = await sendChatMessage(partyId, body, replyTo?.id);
    setSending(false);
    if (res.ok && res.message) {
      setText("");
      setReplyTo(null);
      atBottom.current = true;
      setMessages((prev) => mergeMessages(prev, [res.message!]));
    } else {
      toast.error(res.error ?? "Could not send the message.");
    }
    inputRef.current?.focus();
  }

  async function onPickImage(file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type))
      return toast.error("Only JPG and PNG images are allowed.");
    if (file.size > MAX_IMAGE_BYTES) return toast.error("The image is too large (max 5 MB).");
    setSending(true);
    try {
      const { message } = await sendImage(partyId, file, text.trim(), replyTo?.id);
      setText("");
      setReplyTo(null);
      atBottom.current = true;
      setMessages((prev) => mergeMessages(prev, [message]));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    const res = await deleteChatMessage(toDelete.id);
    if (!res.ok) toast.error(res.error ?? "Could not delete the message.");
    setToDelete(null);
  }

  async function toggleMute() {
    try {
      const res = await setChatMuted(partyId, !muted);
      setMuted(res.muted);
      toast.info(
        res.muted ? "Notifications muted. You'll still hear about @mentions." : "Notifications on.",
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  // @mention suggestions while typing (FR-102)
  const mentionQuery = /(^|\s)@([^\s@]*)$/.exec(text)?.[2];
  const suggestions =
    mentionQuery !== undefined
      ? members
          .filter(
            (m) =>
              m.id !== me.id && m.nickname.toLowerCase().startsWith(mentionQuery.toLowerCase()),
          )
          .slice(0, 5)
      : [];
  function pickMention(nickname: string) {
    setText((t) => t.replace(/@([^\s@]*)$/, `@${nickname} `));
    inputRef.current?.focus();
  }
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Tab" && suggestions.length) {
      e.preventDefault();
      pickMention(suggestions[0].nickname);
    }
    if (e.key === "Escape" && replyTo) setReplyTo(null);
  }

  // ------------------------------------------------------------ rendering
  if (party.isPending || (!loaded && !loadError)) return <LoadingBlock />;
  if (party.error) return <ErrorBox error={party.error} />;
  if (loadError)
    return (
      <EmptyState
        title="You can't open this chat"
        action={
          <Button onClick={() => navigate(`/parties/${partyId}`)}>Go to the party page</Button>
        }
      >
        {errorMessage(loadError)}
      </EmptyState>
    );
  const p = party.data;
  const openSettlements = (settlementsQ.data ?? []).filter((s) => s.status === "OPEN");
  const myOpenShares = openSettlements.filter((s) =>
    s.shares.some((x) => x.userId === me.id && x.status === "UNPAID" && s.requester.id !== me.id),
  ).length;
  const shownCards = new Set<string>();

  const unreadBy = (m: ChatMessage) =>
    members.filter((x) => x.id !== m.sender?.id && (reads[x.id] ?? 0) < m.id).length;

  return (
    <div className="mx-auto flex h-[calc(100dvh-10rem)] max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-sm sm:h-[calc(100dvh-9rem)]">
      {/* Header always shows the key party info (IR-28) */}
      <header className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 sm:px-4">
        <Link
          to="/chats"
          aria-label="Back to chats"
          title="Back to chats"
          className="shrink-0 rounded-lg p-2 text-slate-600 hover:bg-slate-100"
        >
          ←
        </Link>
        <Link
          to={`/parties/${partyId}`}
          className="min-w-0 flex-1 rounded-lg px-1 py-1 hover:bg-slate-50"
        >
          <h1 className="flex items-center gap-2 font-semibold">
            <span className="truncate">
              {p.title} · {p.gameName}
            </span>
            <StatusBadge status={p.status} />
          </h1>
          <p className="truncate text-xs text-slate-500">
            {formatDateTime(p.startAt)} · {p.locationName}
          </p>
        </Link>
        <div className="flex shrink-0 items-center">
          <IconButton label="Search messages" onClick={() => setPanel("search")}>
            🔍
          </IconButton>
          <button
            type="button"
            onClick={() => setPanel("settlements")}
            className="relative rounded-md p-1 text-sm text-slate-600 hover:bg-slate-100"
            aria-label={`Settlements${myOpenShares ? `, you have ${myOpenShares} to pay` : ""}`}
            title="Settlements"
          >
            💸
            {myOpenShares > 0 && (
              <span className="absolute -top-1 -right-1 rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                {myOpenShares}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setPanel("members")}
            className="rounded-md px-1.5 py-1 text-sm text-slate-600 hover:bg-slate-100"
            aria-label={`Members: ${p.memberCount} of ${p.capacity}`}
            title="Members"
          >
            👥 {p.memberCount}/{p.capacity}
          </button>
          <IconButton
            label={muted ? "Unmute notifications" : "Mute notifications"}
            pressed={muted}
            onClick={toggleMute}
          >
            {muted ? "🔕" : "🔔"}
          </IconButton>
        </div>
      </header>

      {openSettlements.length > 0 && (
        <button
          type="button"
          onClick={() => setPanel("settlements")}
          className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-left text-xs text-amber-900 hover:bg-amber-100"
        >
          <span>
            <span aria-hidden="true">💸</span> {openSettlements.length} open settlement
            {openSettlements.length > 1 ? "s" : ""}
            {myOpenShares > 0 && <strong> · you have {myOpenShares} to pay</strong>}
          </span>
          <span className="font-medium">View</span>
        </button>
      )}

      <div className="relative min-h-0 flex-1">
        <ol
          ref={listRef}
          onScroll={onScroll}
          className="h-full space-y-2 overflow-y-auto px-3 py-4 sm:px-4"
          aria-label="Messages"
          aria-live="polite"
          aria-relevant="additions"
        >
          {hasMore ? (
            <li className="text-center">
              <Button
                size="sm"
                variant="ghost"
                loading={loadingOlder}
                onClick={() => void loadOlder()}
              >
                Load older messages
              </Button>
            </li>
          ) : (
            <li className="pb-2 text-center text-xs text-slate-400">
              This is the start of the chat.
            </li>
          )}
          {messages.map((m, i) => {
            if (m.type !== "USER") {
              const s = m.settlementId ? settlementsById.get(m.settlementId) : undefined;
              const showCard = s && !shownCards.has(s.id);
              if (s) shownCards.add(s.id);
              return (
                <SystemLine key={m.id} message={m}>
                  {showCard && (
                    <SettlementCard
                      compact
                      settlement={s}
                      me={me}
                      onChanged={() =>
                        queryClient.invalidateQueries({ queryKey: ["settlements", partyId] })
                      }
                      onOpenDetails={(x) => {
                        setFocusSettlement(x.id);
                        setPanel("settlements");
                      }}
                    />
                  )}
                </SystemLine>
              );
            }
            const prev = messages[i - 1];
            const showSender =
              !prev ||
              prev.type !== "USER" ||
              prev.sender?.id !== m.sender?.id ||
              new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() > 5 * 60_000;
            return (
              <MessageItem
                key={m.id}
                message={m}
                mine={m.sender?.id === me.id}
                members={members}
                meId={me.id}
                unreadBy={unreadBy(m)}
                showSender={showSender}
                highlighted={highlight === m.id}
                now={now}
                onReply={(x) => {
                  setReplyTo(x);
                  inputRef.current?.focus();
                }}
                onDelete={setToDelete}
                onJumpTo={(id) => void jumpTo(id)}
              />
            );
          })}
        </ol>
        {newBelow > 0 && (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-brand-600 px-3 py-1 text-xs font-medium text-white shadow-lg"
          >
            ↓ {newBelow} new message{newBelow > 1 ? "s" : ""}
          </button>
        )}
      </div>

      {/* Composer */}
      <div className="relative border-t border-slate-200">
        {replyTo && (
          <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
            <span className="truncate">
              ↩ Replying to <strong>{replyTo.sender?.nickname}</strong>:{" "}
              {replyTo.body || "📷 Photo"}
            </span>
            <IconButton label="Cancel reply" onClick={() => setReplyTo(null)}>
              ✕
            </IconButton>
          </div>
        )}
        {suggestions.length > 0 && (
          <ul
            className="absolute bottom-full left-3 z-10 mb-1 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white text-sm shadow-lg"
            role="listbox"
            aria-label="Mention a member"
          >
            {suggestions.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  className="w-full px-3 py-2 text-left hover:bg-slate-50"
                  onClick={() => pickMention(m.nickname)}
                >
                  @{m.nickname}
                  {m.role === "HOST" && <span className="ml-1 text-xs text-slate-500">Host</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {emojiOpen && (
          <div className="absolute bottom-full left-3 z-10 mb-1 grid grid-cols-8 gap-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
            {EMOJI.map((e) => (
              <button
                key={e}
                type="button"
                className="rounded p-1 text-lg hover:bg-slate-100"
                onClick={() => {
                  setText((t) => t + e);
                  setEmojiOpen(false);
                  inputRef.current?.focus();
                }}
                aria-label={`Insert ${e}`}
              >
                {e}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={onSend} className="flex items-center gap-1 p-2 sm:gap-2 sm:p-3">
          <IconButton label="Send a photo" onClick={() => fileRef.current?.click()}>
            📷
          </IconButton>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            onChange={(e) => {
              void onPickImage(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <IconButton
            label="Insert emoji"
            onClick={() => setEmojiOpen((o) => !o)}
            pressed={emojiOpen}
          >
            🙂
          </IconButton>
          <IconButton label="Split a cost" onClick={() => setForm({ open: true })}>
            💸
          </IconButton>
          <span ref={inputBox} className="min-w-0 flex-1">
            <Input
              placeholder="Write a message... (@ to mention)"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              maxLength={2000}
              aria-label="Message"
            />
          </span>
          <Button type="submit" loading={sending} disabled={!text.trim()}>
            Send
          </Button>
        </form>
      </div>

      {/* Members (FR-88): host is marked with text, not only an icon */}
      <Modal
        open={panel === "members"}
        onClose={() => setPanel(null)}
        title={`Members (${p.memberCount}/${p.capacity})`}
      >
        <ul className="divide-y divide-slate-100">
          {members.map((m) => (
            <li key={m.id} className="flex items-center justify-between py-2 text-sm">
              <span>
                <Link to={`/users/${m.id}`} className="text-brand-700 hover:underline">
                  {m.nickname}
                </Link>
                {m.id === me.id && <span className="text-slate-500"> (you)</span>}
              </span>
              {m.role === "HOST" && (
                <Badge tone="amber">
                  <span aria-hidden="true">👑</span> Host
                </Badge>
              )}
            </li>
          ))}
        </ul>
      </Modal>

      {/* Settlements (FR-117) */}
      <Modal
        open={panel === "settlements"}
        onClose={() => {
          setPanel(null);
          setFocusSettlement(null);
        }}
        title="Settlements"
        size="lg"
      >
        <div className="space-y-4">
          <Button className="w-full" onClick={() => setForm({ open: true })}>
            💸 Split a new cost
          </Button>
          {settlementsQ.isPending && <LoadingBlock />}
          {settlementsQ.data?.length === 0 && (
            <p className="text-center text-sm text-slate-500">
              No settlements yet. Paid for the cafe or snacks? Split it here.
            </p>
          )}
          {[...(settlementsQ.data ?? [])]
            .sort((a, b) => (a.id === focusSettlement ? -1 : b.id === focusSettlement ? 1 : 0))
            .map((s) => (
              <SettlementCard
                key={s.id}
                settlement={s}
                me={me}
                onChanged={() =>
                  queryClient.invalidateQueries({ queryKey: ["settlements", partyId] })
                }
                onEdit={(x) => setForm({ open: true, editing: x })}
              />
            ))}
        </div>
      </Modal>

      {/* Search (FR-105) */}
      <SearchPanel
        open={panel === "search"}
        partyId={partyId}
        onClose={() => setPanel(null)}
        onPick={(id) => void jumpTo(id)}
      />

      {form.open && (
        <SettlementForm
          open
          partyId={partyId}
          members={members}
          me={me}
          editing={form.editing}
          onClose={() => setForm({ open: false })}
          onSaved={() => {
            setForm({ open: false });
            queryClient.invalidateQueries({ queryKey: ["settlements", partyId] });
          }}
        />
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete this message?"
        confirmLabel="Delete"
        danger
        onConfirm={() => void confirmDelete()}
        onClose={() => setToDelete(null)}
      >
        Everyone will see “This message was deleted”.
      </ConfirmDialog>
    </div>
  );
}

function SearchPanel({
  open,
  partyId,
  onClose,
  onPick,
}: {
  open: boolean;
  partyId: string;
  onClose: () => void;
  onPick: (id: number) => void;
}) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const results = useQuery({
    queryKey: ["chat-search", partyId, term],
    queryFn: () => fetchMessages(partyId, { q: term, limit: 50 }),
    enabled: term.length > 0,
  });
  return (
    <Modal open={open} onClose={onClose} title="Search messages">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(q.trim());
        }}
        className="flex gap-2"
      >
        <Input
          autoFocus
          placeholder="Search..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search text"
        />
        <Button type="submit" disabled={!q.trim()}>
          Search
        </Button>
      </form>
      <div className="mt-4">
        {results.isFetching && <LoadingBlock />}
        {results.error && <ErrorBox error={results.error} />}
        {results.data && results.data.messages.length === 0 && (
          <p className="text-center text-sm text-slate-500">No messages found for “{term}”.</p>
        )}
        <ul className="divide-y divide-slate-100">
          {[...(results.data?.messages ?? [])].reverse().map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="w-full px-1 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => onPick(m.id)}
              >
                <span className="text-xs text-slate-500">
                  {m.sender?.nickname ?? "System"} · {formatDateTime(m.createdAt)}
                </span>
                <span className="block truncate">{m.body}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

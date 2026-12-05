import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { CHATS_KEY, fetchChats, type ChatSummary } from "../api/chat";
import { useUnreadCounts } from "../components/chat/ChatNotifier";
import {
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  ErrorBox,
  Input,
  LoadingBlock,
  PageHeader,
} from "../components/ui";
import { formatDate, formatDateTime, formatTime } from "../lib/format";

function preview(chat: ChatSummary) {
  const message = chat.lastMessage;
  if (!message) return "No messages yet. Say hello!";
  if (message.deleted) return "Message deleted";
  const content = message.body || (message.imageUrl ? "📷 Photo" : "New message");
  return message.senderNickname ? `${message.senderNickname}: ${content}` : content;
}

export function ChatsPage() {
  const [search, setSearch] = useState("");
  const { byParty, total } = useUnreadCounts();
  const { data, isPending, error, refetch, isFetching } = useQuery({
    queryKey: CHATS_KEY,
    queryFn: fetchChats,
    refetchInterval: 30_000,
  });

  if (isPending) return <LoadingBlock />;

  const chats =
    data?.chats.filter((chat) =>
      `${chat.title} ${chat.gameName}`.toLowerCase().includes(search.trim().toLowerCase()),
    ) ?? [];

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Chats"
        subtitle="All your party conversations, together."
        actions={total > 0 ? <Badge tone="blue">{total} unread</Badge> : undefined}
      />
      {error && (
        <div className="mb-4 space-y-3">
          <ErrorBox error={error} />
          <Button variant="secondary" onClick={() => void refetch()} loading={isFetching}>
            Try again
          </Button>
        </div>
      )}
      {data &&
        (data.chats.length === 0 ? (
          <EmptyState title="No chats yet" action={<ButtonLink to="/">Find a party</ButtonLink>}>
            Join or host a party to start chatting with the group.
          </EmptyState>
        ) : (
          <>
            <Input
              aria-label="Search chats"
              placeholder="Search by party or game…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <p className="mb-3 mt-3 text-sm text-slate-500">
              Newest messages first · Past party chats stay open
            </p>
            {chats.length === 0 ? (
              <EmptyState title="No matching chats">Try another party or game name.</EmptyState>
            ) : (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {chats.map((chat) => {
                  const unread = byParty[chat.partyId]?.unread ?? 0;
                  const mentioned = (byParty[chat.partyId]?.mentions ?? 0) > 0;
                  const timestamp = chat.lastMessage?.createdAt;
                  return (
                    <li key={chat.partyId}>
                      <Link
                        to={`/parties/${chat.partyId}/chat`}
                        className="flex items-center gap-3 p-4 transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600 sm:gap-4 sm:p-5"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-2xl"
                        >
                          🎲
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`truncate text-slate-900 ${unread ? "font-extrabold" : "font-semibold"}`}
                            >
                              {chat.title}
                            </span>
                            <span className="text-xs text-slate-400">
                              {chat.memberCount} members
                            </span>
                            {chat.past && <Badge>Past</Badge>}
                            {chat.cancelled && <Badge>Cancelled</Badge>}
                            {chat.muted && <span className="text-xs text-slate-500">Muted</span>}
                          </div>
                          <p
                            className={`mt-1 truncate text-sm ${unread ? "font-semibold text-slate-800" : "text-slate-500"}`}
                          >
                            {preview(chat)}
                          </p>
                          <p className="mt-1 truncate text-xs text-slate-400">
                            {chat.gameName} · {formatDateTime(chat.startAt)}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-2">
                          {timestamp && (
                            <time
                              dateTime={timestamp}
                              title={formatDateTime(timestamp)}
                              className="text-xs text-slate-400"
                            >
                              {formatDate(timestamp) === formatDate(new Date().toISOString())
                                ? formatTime(timestamp)
                                : formatDate(timestamp)}
                            </time>
                          )}
                          {unread > 0 && (
                            <Badge tone={mentioned ? "amber" : "blue"}>
                              <span aria-label={`${unread} unread messages`}>
                                {unread > 99 ? "99+" : unread}
                              </span>
                              {mentioned && " · @you"}
                            </Badge>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ))}
    </div>
  );
}

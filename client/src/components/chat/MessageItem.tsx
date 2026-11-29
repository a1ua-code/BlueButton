// One message in the chat list. OWNER: D  (SRS FR-95 to FR-105, IR-29)
import type { ReactNode } from "react";
import type { ChatMessage, PartyMember } from "../../api/types";
import { formatTime } from "../../lib/format";

/** FR-101: own messages can be deleted for 5 minutes. */
export const DELETE_WINDOW_MS = 5 * 60_000;

/** Highlights @nicknames of party members (FR-102). */
export function renderBody(body: string, members: PartyMember[], meId?: string): ReactNode {
  if (!body.includes("@") || members.length === 0) return body;
  const names = [...members].sort((a, b) => b.nickname.length - a.nickname.length);
  const escaped = names.map((m) => m.nickname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(
    `@(${[...escaped, "all", "everyone"].join("|")})(?=$|[\\s.,!?:;)])`,
    "gi",
  );
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of body.matchAll(pattern)) {
    const start = m.index ?? 0;
    if (start > last) parts.push(body.slice(last, start));
    const member = names.find((n) => n.nickname.toLowerCase() === m[1].toLowerCase());
    const isMe = member?.id === meId || /^(all|everyone)$/i.test(m[1]);
    parts.push(
      <span
        key={start}
        className={`rounded px-0.5 font-semibold ${isMe ? "bg-amber-200 text-amber-950" : "underline decoration-dotted underline-offset-2"}`}
      >
        {m[0]}
      </span>,
    );
    last = start + m[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return parts;
}

type Props = {
  message: ChatMessage;
  mine: boolean;
  members: PartyMember[];
  meId: string;
  /** "not read by N" - how many members haven't read it yet (FR-100). */
  unreadBy: number;
  showSender: boolean;
  highlighted: boolean;
  now: number;
  onReply: (m: ChatMessage) => void;
  onDelete: (m: ChatMessage) => void;
  onJumpTo: (id: number) => void;
};

export function MessageItem({
  message: m,
  mine,
  members,
  meId,
  unreadBy,
  showSender,
  highlighted,
  now,
  onReply,
  onDelete,
  onJumpTo,
}: Props) {
  const canDelete = mine && !m.deleted && now - new Date(m.createdAt).getTime() < DELETE_WINDOW_MS;
  const mentionsMe = m.mentionIds.includes(meId);
  const host = members.find((x) => x.role === "HOST");

  const meta = (
    <span
      className={`flex shrink-0 flex-col justify-end gap-0.5 text-[10px] leading-none text-slate-400 ${mine ? "items-end" : "items-start"}`}
    >
      {unreadBy > 0 && (
        <span
          className="font-semibold text-amber-600"
          title={`Not read by ${unreadBy}`}
          aria-label={`Not read by ${unreadBy}`}
        >
          {unreadBy}
        </span>
      )}
      <time dateTime={m.createdAt}>{formatTime(m.createdAt)}</time>
    </span>
  );

  return (
    <li
      id={`msg-${m.id}`}
      className={`group flex flex-col ${mine ? "items-end" : "items-start"} ${highlighted ? "animate-pulse" : ""}`}
    >
      {!mine && showSender && (
        <span className="mb-0.5 text-xs font-medium text-slate-600">
          {m.sender?.nickname ?? "Former member"}
          {host && m.sender?.id === host.id && <span className="ml-1 text-amber-700">👑 Host</span>}
        </span>
      )}
      <div
        className={`flex max-w-[85%] items-end gap-1.5 sm:max-w-[75%] ${mine ? "flex-row-reverse" : ""}`}
      >
        <div
          className={`min-w-0 overflow-hidden rounded-2xl text-sm ${
            m.deleted
              ? "border border-dashed border-slate-300 bg-white text-slate-400 italic"
              : mine
                ? "bg-brand-600 text-white"
                : "bg-slate-100 text-slate-900"
          } ${mentionsMe && !mine ? "ring-2 ring-amber-400" : ""} ${highlighted ? "ring-2 ring-brand-400" : ""}`}
        >
          {m.replyTo && !m.deleted && (
            <button
              type="button"
              onClick={() => onJumpTo(m.replyTo!.id)}
              className={`block w-full border-l-4 px-3 pt-2 pb-1 text-left text-xs ${mine ? "border-white/60 text-brand-100" : "border-slate-400 text-slate-500"}`}
            >
              <span className="font-semibold">↩ {m.replyTo.senderNickname ?? "System"}</span>
              <span className="block truncate">
                {m.replyTo.deleted ? "Deleted message" : m.replyTo.body || "📷 Photo"}
              </span>
            </button>
          )}
          {m.deleted ? (
            <p className="px-3 py-2">This message was deleted.</p>
          ) : (
            <>
              {m.imageUrl && (
                <a href={m.imageUrl} target="_blank" rel="noreferrer">
                  <img
                    src={m.imageUrl}
                    alt={
                      m.body ? `Photo: ${m.body}` : `Photo from ${m.sender?.nickname ?? "a member"}`
                    }
                    className="max-h-72 w-full object-cover"
                    loading="lazy"
                  />
                </a>
              )}
              {m.body && (
                <p className="whitespace-pre-wrap break-words px-3 py-2">
                  {renderBody(m.body, members, meId)}
                </p>
              )}
            </>
          )}
        </div>
        {meta}
        {!m.deleted && (
          <span className="flex shrink-0 gap-0.5 self-center opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
            <IconButton label="Reply" onClick={() => onReply(m)}>
              ↩
            </IconButton>
            {canDelete && (
              <IconButton label="Delete message" onClick={() => onDelete(m)}>
                🗑
              </IconButton>
            )}
          </span>
        )}
      </div>
    </li>
  );
}

export function IconButton({
  label,
  onClick,
  children,
  pressed,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className="rounded-md p-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800"
    >
      {children}
    </button>
  );
}

/** System and settlement lines in the middle of the chat (IR-29, FR-107). */
export function SystemLine({ message, children }: { message: ChatMessage; children?: ReactNode }) {
  return (
    <li
      id={`msg-${message.id}`}
      className="flex flex-col items-center gap-2 text-center text-xs text-slate-500"
    >
      <span className="max-w-[90%] whitespace-pre-wrap rounded-2xl bg-slate-100 px-3 py-1">
        {message.body}
        <time dateTime={message.createdAt} className="ml-2 text-[10px] text-slate-400">
          {formatTime(message.createdAt)}
        </time>
      </span>
      {children}
    </li>
  );
}

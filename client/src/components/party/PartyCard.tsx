// The party card used in the list, My Parties and Bookmarks (SRS IR-07, IR-10, IR-11, IR-12).
// OWNER: C (everyone reuses it - change it here, not in your page).
import { Link } from "react-router";
import { useAuth } from "../../auth/AuthContext";
import type { PartySummary } from "../../api/types";
import { AVAILABILITY_LABEL } from "../../lib/constants";
import { formatDateTime, startsSoon } from "../../lib/format";
import { Badge, StatusBadge } from "../ui";
import { BookmarkButton } from "./BookmarkButton";

export function PartyCard({ party, extra }: { party: PartySummary; extra?: React.ReactNode }) {
  const { user } = useAuth();
  const seatsLeft = party.capacity - party.memberCount;
  const joinable = party.status === "RECRUITING";

  return (
    <div
      className={`party-invitation group flex flex-col border bg-white transition hover:border-brand-500 ${
        joinable ? "border-slate-200" : "border-slate-200 opacity-75" // not joinable = visually muted (IR-09)
      }`}
    >
      <Link to={`/parties/${party.id}`} className="block flex-1 p-5">
        <div className="invitation-banner" aria-hidden="true">
          <span>GAME NIGHT</span>
          <span className="invitation-dice">⚄</span>
        </div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="break-words text-xl font-extrabold text-slate-900 group-hover:text-brand-700">
              {party.locked && (
                <span title="Password protected" aria-label="Password protected">
                  🔒{" "}
                </span>
              )}
              {party.title}
            </h3>
            <p className="mt-1 break-words text-sm font-semibold text-brand-700">
              {party.gameName}
            </p>
          </div>
          <StatusBadge status={party.status} />
        </div>

        <dl className="mt-3 space-y-1 text-sm text-slate-600">
          <div className="flex gap-2">
            <dt className="sr-only">When</dt>
            <span aria-hidden="true">🕒</span>
            <dd>
              {formatDateTime(party.startAt)}
              {startsSoon(party.startAt) && joinable && (
                <span className="ml-2 text-xs font-medium text-amber-700">Starting soon</span>
              )}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="sr-only">Where</dt>
            <span aria-hidden="true">📍</span>
            <dd className="min-w-0 break-words">
              {party.locationName}
              {party.region && <span className="text-slate-400"> · {party.region}</span>}
            </dd>
          </div>
        </dl>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Badge tone={joinable && seatsLeft === 1 ? "amber" : "blue"}>
            👥 {party.memberCount}/{party.capacity}
            {joinable && seatsLeft === 1 && " · 1 seat left"}
          </Badge>
          <Badge>{AVAILABILITY_LABEL[party.availability]}</Badge>
          {party.beginnerFriendly && <Badge tone="green">Beginner friendly</Badge>}
          {extra}
        </div>
        <div className="invitation-footer">
          <span>
            {joinable
              ? `${Math.max(0, seatsLeft)} ${seatsLeft === 1 ? "seat" : "seats"} open · You in?`
              : "View game night"}
          </span>
          <span aria-hidden="true">✦</span>
        </div>
      </Link>
      {user?.role !== "ADMIN" && (
        <div className="-mt-2 flex justify-end px-5 pb-5">
          <BookmarkButton party={party} />
        </div>
      )}
    </div>
  );
}

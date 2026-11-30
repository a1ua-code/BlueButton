// Live numbers and matching statistics (SRS FR-137, FR-141 to FR-146). OWNER: A
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { fetchFlaggedUsers, fetchMatching, fetchOverview } from "../../api/admin";
import { Badge, Card, ErrorBox, LoadingBlock } from "../../components/ui";

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const hours = (v: number | null) =>
  v === null
    ? "–"
    : v < 1
      ? `${Math.round(v * 60)} min`
      : v < 48
        ? `${v.toFixed(1)} h`
        : `${(v / 24).toFixed(1)} days`;

export function DashboardTab() {
  const [days, setDays] = useState(30);
  const overview = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: fetchOverview,
    refetchInterval: 30_000,
  });
  const matching = useQuery({
    queryKey: ["admin", "matching", days],
    queryFn: () => fetchMatching(days),
  });
  const flags = useQuery({ queryKey: ["admin", "flags"], queryFn: fetchFlaggedUsers });

  return (
    <div className="space-y-8">
      {/* Live (FR-137) - refreshes every 30 seconds */}
      <section aria-labelledby="live">
        <h2 id="live" className="mb-3 flex items-center gap-2 font-semibold text-slate-700">
          Right now <span className="text-xs font-normal text-slate-400">updates every 30 s</span>
        </h2>
        {overview.isPending ? (
          <LoadingBlock />
        ) : overview.error ? (
          <ErrorBox error={overview.error} />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Recruiting parties" value={overview.data.recruitingParties} />
            <Stat label="Full (upcoming)" value={overview.data.fullUpcomingParties} />
            <Stat label="Starting in 24 h" value={overview.data.startingIn24h} />
            <Stat label="Joins (24 h)" value={overview.data.joins24h} />
            <Stat label="Messages (24 h)" value={overview.data.messages24h} />
            <Stat label="Active users" value={overview.data.activeUsers} />
            <Stat label="Active in 24 h" value={overview.data.activeUsers24h} />
            <Stat label="New users (7 days)" value={overview.data.newUsers7d} />
            <Stat
              label="Open reports"
              value={overview.data.openReports}
              warn={overview.data.openReports > 0}
              link="/admin?tab=reports"
            />
          </div>
        )}
      </section>

      {/* Matching quality (FR-142 to FR-146) */}
      <section aria-labelledby="matching">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="matching" className="font-semibold text-slate-700">
            Matching
          </h2>
          <div className="flex gap-1 text-sm" role="group" aria-label="Time window">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                aria-pressed={days === d}
                onClick={() => setDays(d)}
                className={`rounded-full px-3 py-1 ${days === d ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
              >
                {d} days
              </button>
            ))}
          </div>
        </div>
        {matching.isPending ? (
          <LoadingBlock />
        ) : matching.error ? (
          <ErrorBox error={matching.error} />
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-500">
              Based on {matching.data.partiesCreated} parties created in the last {days} days (
              {matching.data.partiesStarted} have started).
            </p>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Stat
                label="Match rate"
                value={pct(matching.data.matchRate)}
                help="Started parties that were not cancelled and had 2+ members"
              />
              <Stat
                label="Fill rate"
                value={pct(matching.data.fillRate)}
                help="Parties that reached full capacity"
              />
              <Stat
                label="Avg. time to closing"
                value={hours(matching.data.avgHoursToClosing)}
                help="From creation until first Full or Closed"
              />
              <Stat
                label="Cancelled"
                value={pct(matching.data.cancellationShare)}
                help="Share of parties cancelled by the host"
              />
              <Stat
                label="No-show rate"
                value={pct(matching.data.noShowRate)}
                help="No-show marks per participant of started parties"
              />
            </div>

            <Card className="mt-4">
              <h3 className="mb-3 text-sm font-semibold text-slate-700">Popular games</h3>
              {matching.data.popularGames.length === 0 ? (
                <p className="text-sm text-slate-500">No parties in this period.</p>
              ) : (
                <ol className="space-y-2">
                  {matching.data.popularGames.map((g, i) => {
                    const max = matching.data.popularGames[0].parties;
                    return (
                      <li key={g.game} className="flex items-center gap-3 text-sm">
                        <span className="w-5 text-right text-slate-400">{i + 1}</span>
                        <span className="w-36 truncate font-medium">{g.game}</span>
                        <div className="h-2 flex-1 rounded-full bg-slate-100">
                          <div
                            className="h-2 rounded-full bg-brand-500"
                            style={{ width: `${(g.parties / max) * 100}%` }}
                          />
                        </div>
                        <span className="w-32 text-right text-slate-500">
                          {g.parties} {g.parties === 1 ? "party" : "parties"} · {g.players}{" "}
                          {g.players === 1 ? "player" : "players"}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          </>
        )}
      </section>

      {/* Abnormal behaviour (FR-141) */}
      <section aria-labelledby="flags">
        <h2 id="flags" className="mb-3 font-semibold text-slate-700">
          Accounts to check
        </h2>
        <Card>
          {flags.isPending ? (
            <LoadingBlock />
          ) : flags.error ? (
            <ErrorBox error={flags.error} />
          ) : flags.data.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nothing unusual. Accounts appear here with 3+ open reports, 3+ no-shows in 30 days, or
              5+ parties created within an hour.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {flags.data.map((u) => (
                <li
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <Link
                    to={`/users/${u.id}`}
                    className="font-medium text-brand-700 hover:underline"
                  >
                    {u.nickname}
                  </Link>
                  <div className="flex flex-wrap gap-1">
                    {u.reasons.map((r) => (
                      <Badge key={r} tone="amber">
                        {r}
                      </Badge>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  help,
  warn,
  link,
}: {
  label: string;
  value: number | string;
  help?: string;
  warn?: boolean;
  link?: string;
}) {
  const body = (
    <Card className={`p-4 ${warn ? "border-red-200 bg-red-50" : ""}`}>
      <p className="text-xs font-medium text-slate-500" title={help}>
        {label}
        {help && <span aria-hidden="true"> ⓘ</span>}
      </p>
      <p className={`mt-1 text-2xl font-bold ${warn ? "text-red-700" : "text-slate-900"}`}>
        {value}
      </p>
    </Card>
  );
  return link ? <Link to={link}>{body}</Link> : body;
}

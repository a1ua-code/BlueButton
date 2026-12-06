// My profile -> Restriction: how many days are left until I can join parties again.
// A restriction starts when penalty points reach 3 (see PenaltiesTab).
import type { MyAttendance } from "../../api/attendance";
import { Badge, Card } from "../ui";
import { formatDate, formatDateTime } from "../../lib/format";

export function RestrictionTab({ data }: { data: MyAttendance }) {
  const past = data.suspensions.filter((s) => s.revokedAt || new Date(s.endsAt) <= new Date());
  const pointsLeft = Math.max(0, data.threshold - data.activePoints);

  return (
    <div className="space-y-6">
      {data.restriction ? (
        <Card className="border-red-200 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-red-700">
            You can't join new parties right now
          </p>
          <p className="mt-3 text-6xl font-extrabold text-red-700">{data.restriction.daysLeft}</p>
          <p className="text-lg font-semibold text-slate-800">
            {data.restriction.daysLeft === 1 ? "day left" : "days left"}
          </p>
          <p className="mt-3 text-sm text-slate-600">
            The restriction ends on <strong>{formatDateTime(data.restriction.endsAt)}</strong>.
            Parties you already joined are not affected.
          </p>
        </Card>
      ) : data.upcomingRestriction ? (
        <Card className="border-amber-200 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-800">
            A restriction is scheduled
          </p>
          <p className="mt-2 text-slate-700">
            From <strong>{formatDateTime(data.upcomingRestriction.startsAt)}</strong> to{" "}
            <strong>{formatDateTime(data.upcomingRestriction.endsAt)}</strong>.
          </p>
        </Card>
      ) : (
        <Card className="text-center">
          <p className="text-4xl" aria-hidden="true">
            ✅
          </p>
          <p className="mt-2 text-lg font-semibold">No restriction — you can join parties.</p>
          <p className="mt-1 text-sm text-slate-600">
            {data.activePoints === 0
              ? "You have no penalty points."
              : `You have ${data.activePoints} penalty ${data.activePoints === 1 ? "point" : "points"}. ${pointsLeft} more within 30 days would start a restriction.`}
          </p>
        </Card>
      )}

      <Card>
        <h2 className="mb-1 font-semibold">How restrictions work</h2>
        <p className="text-sm text-slate-600">
          When your penalty points reach {data.threshold} within 30 days, you can't join new
          parties for 7 days. Each further restriction lasts 3 days longer (at most 30 days). After
          180 days without penalties, this goes back to 7 days.
        </p>
      </Card>

      {past.length > 0 && (
        <Card>
          <h2 className="mb-3 font-semibold">Past restrictions</h2>
          <ul className="divide-y divide-slate-100">
            {past.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm text-slate-700">
                  {formatDate(s.startsAt)} – {formatDate(s.endsAt)} · {s.durationDays} days
                </span>
                {s.revokedAt ? (
                  <Badge tone="green">✓ Lifted by admin</Badge>
                ) : (
                  <Badge tone="gray">Ended</Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

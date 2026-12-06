// My profile -> Penalties: private penalty count, full history, and appeals to an admin.
// Only the logged-in user sees this; penalties are never shown on public profiles.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  appealPenalty,
  type MyAttendance,
  type PenaltyIncident,
  type IncidentState,
} from "../../api/attendance";
import { errorMessage, fieldErrors } from "../../api/client";
import { Badge, Button, Card, EmptyState, TextAreaField, useToast } from "../ui";
import { formatDate, formatDateTime } from "../../lib/format";

const TYPE_LABEL = { NO_SHOW: "No-show", LATE_CANCEL: "Late cancellation" } as const;

const STATE_BADGE: Record<IncidentState, { tone: "amber" | "red" | "gray" | "green"; label: string }> =
  {
    COUNTING: { tone: "amber", label: "● Counting" },
    USED: { tone: "red", label: "■ Led to a restriction" },
    EXPIRED: { tone: "gray", label: "○ Expired" },
    REMOVED: { tone: "green", label: "✓ Removed by admin" },
  };

const APPEAL_BADGE = {
  OPEN: { tone: "blue", label: "Appeal under review" },
  ACCEPTED: { tone: "green", label: "Appeal accepted" },
  REJECTED: { tone: "red", label: "Appeal rejected" },
} as const;

export function PenaltiesTab({ data }: { data: MyAttendance }) {
  const [appealing, setAppealing] = useState<PenaltyIncident | null>(null);
  const pct = Math.min(100, (data.activePoints / data.threshold) * 100);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-semibold">My penalties</h2>
          <Badge tone="gray">🔒 Only you can see this</Badge>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-center">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Current points
            </dt>
            <dd
              className={`mt-1 text-3xl font-bold ${data.activePoints > 0 ? "text-amber-700" : "text-slate-900"}`}
            >
              {data.activePoints} <span className="text-base text-slate-500">/ {data.threshold}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Penalties received
            </dt>
            <dd className="mt-1 text-3xl font-bold text-slate-900">{data.totalPenalties}</dd>
          </div>
        </dl>
        <div
          className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={data.threshold}
          aria-valuenow={data.activePoints}
          aria-label="Penalty points"
        >
          <div className="h-full rounded-full bg-amber-500" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-3 text-sm text-slate-600">
          A no-show adds 1 point and a late cancellation (leaving less than 12 hours before the
          game) adds 0.5. Points count for 30 days. At {data.threshold} points you can't join new
          parties for a while — see the{" "}
          <Link to="/profile?tab=restriction" className="text-brand-700 hover:underline">
            Restriction
          </Link>{" "}
          tab.
        </p>
      </Card>

      <Card>
        <h2 className="mb-1 font-semibold">Penalty history</h2>
        <p className="mb-4 text-sm text-slate-500">
          Were you marked as a no-show even though you came? Send an appeal and an admin will
          check it. If it is accepted, the penalty is removed.
        </p>
        {data.incidents.length === 0 ? (
          <EmptyState title="No penalties">Thanks for showing up to your games!</EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.incidents.map((x) => (
              <li key={x.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {TYPE_LABEL[x.type]} · +{x.points} {x.points === 1 ? "point" : "points"}
                    </p>
                    <p className="text-sm text-slate-500">
                      {x.partyId ? (
                        <Link to={`/parties/${x.partyId}`} className="hover:underline">
                          {x.partyTitle}
                        </Link>
                      ) : (
                        x.partyTitle
                      )}{" "}
                      · {formatDateTime(x.partyStartAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={STATE_BADGE[x.state].tone}>{STATE_BADGE[x.state].label}</Badge>
                    {x.appeal && (
                      <Badge tone={APPEAL_BADGE[x.appeal.status].tone}>
                        {APPEAL_BADGE[x.appeal.status].label}
                      </Badge>
                    )}
                  </div>
                </div>
                {x.appeal?.adminNote && (
                  <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-600">
                    Admin: {x.appeal.adminNote}
                  </p>
                )}
                {!x.appeal && x.state === "REMOVED" && x.reviewReason && (
                  <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-600">
                    {x.reviewReason}
                  </p>
                )}
                {x.canAppeal && (
                  <Button variant="secondary" size="sm" onClick={() => setAppealing(x)}>
                    I was there — appeal
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {appealing && <AppealDialog incident={appealing} onClose={() => setAppealing(null)} />}
    </div>
  );
}

function AppealDialog({ incident, onClose }: { incident: PenaltyIncident; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: () => appealPenalty(incident.id, message.trim()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-attendance"] });
      toast.success("Appeal sent. An admin will review it.");
      onClose();
    },
    onError: (err) => setError(fieldErrors(err).message ?? errorMessage(err)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (message.trim().length < 10) {
      setError("Tell the admin a bit more (at least 10 characters).");
      return;
    }
    send.mutate();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center"
      onClick={onClose}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="appeal-title"
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <h2 id="appeal-title" className="text-lg font-semibold">
          Appeal this no-show
        </h2>
        <p className="text-sm text-slate-600">
          <strong>{incident.partyTitle}</strong> · {formatDate(incident.partyStartAt)}. Explain
          that you attended — for example who you played with or a photo in the party chat. You
          can appeal each penalty once.
        </p>
        <TextAreaField
          label="Your message to the admin"
          required
          rows={4}
          maxLength={1000}
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            setError("");
          }}
          error={error}
          hint={`${message.length}/1000`}
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={send.isPending}>
            Send appeal
          </Button>
        </div>
      </form>
    </div>
  );
}

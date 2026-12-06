// Penalty appeals: a participant says they attended but the host marked a no-show.
// Accept = the penalty is removed (and a restriction it caused is lifted). Reject = it stays.
// Server: B's attendanceService (adminPenaltyAppeals / resolvePenaltyAppeal).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  fetchPenaltyAppeals,
  resolvePenaltyAppeal,
  type AdminPenaltyAppeal,
  type AppealStatus,
} from "../../api/attendance";
import { errorMessage } from "../../api/client";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  LoadingBlock,
  SelectField,
  TextAreaField,
  useToast,
} from "../../components/ui";
import { formatDateTime } from "../../lib/format";

const STATUS = {
  OPEN: { tone: "amber", label: "● Open" },
  ACCEPTED: { tone: "green", label: "✓ Accepted" },
  REJECTED: { tone: "red", label: "✕ Rejected" },
} as const;

export function PenaltyAppealsTab() {
  const [status, setStatus] = useState<AppealStatus | "">("OPEN");
  const appeals = useQuery({
    queryKey: ["admin", "penalty-appeals", status],
    queryFn: () => fetchPenaltyAppeals(status || undefined),
  });

  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <SelectField
          label="Show"
          required
          value={status}
          onChange={(e) => setStatus(e.target.value as AppealStatus | "")}
        >
          <option value="OPEN">Open appeals</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="REJECTED">Rejected</option>
          <option value="">All</option>
        </SelectField>
      </div>
      {appeals.isPending ? (
        <LoadingBlock />
      ) : appeals.error ? (
        <ErrorBox error={appeals.error} />
      ) : appeals.data.length === 0 ? (
        <EmptyState title="No appeals here">
          When a participant says a no-show penalty is wrong, their appeal shows up here.
        </EmptyState>
      ) : (
        appeals.data.map((a) => <AppealCard key={a.id} appeal={a} />)
      )}
    </div>
  );
}

function AppealCard({ appeal: a }: { appeal: AdminPenaltyAppeal }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const resolve = useMutation({
    mutationFn: (decision: "ACCEPT" | "REJECT") => resolvePenaltyAppeal(a.id, decision, note.trim()),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "penalty-appeals"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "appeal-count"] });
      toast.success(
        r.status === "ACCEPTED"
          ? `Penalty removed${r.suspensionRevoked ? " and restriction lifted" : ""}.`
          : "Appeal rejected.",
      );
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  function decide(decision: "ACCEPT" | "REJECT") {
    if (note.trim().length < 3) {
      setError("Write a short reason; the user will see it.");
      return;
    }
    resolve.mutate(decision);
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">
            <Link to={`/users/${a.userId}`} className="text-brand-700 hover:underline">
              {a.nickname}
            </Link>{" "}
            appeals a no-show (+{a.pointsHalfUnits / 2} point)
          </p>
          <p className="text-sm text-slate-500">
            Party:{" "}
            {a.partyId ? (
              <Link to={`/parties/${a.partyId}`} className="hover:underline">
                {a.partyTitle}
              </Link>
            ) : (
              a.partyTitle
            )}{" "}
            · {formatDateTime(a.partyStartAt)}
            {a.hostNickname && (
              <>
                {" "}
                · reported by host{" "}
                <Link to={`/users/${a.hostId}`} className="hover:underline">
                  {a.hostNickname}
                </Link>
              </>
            )}
          </p>
          <p className="text-xs text-slate-400">Sent {formatDateTime(a.createdAt)}</p>
        </div>
        <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>
      </div>
      <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
        {a.message}
      </p>
      {a.status === "OPEN" ? (
        <>
          <TextAreaField
            label="Reason (sent to the user)"
            required
            rows={2}
            maxLength={1000}
            value={note}
            error={error}
            onChange={(e) => {
              setNote(e.target.value);
              setError("");
            }}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              loading={resolve.isPending && resolve.variables === "REJECT"}
              disabled={resolve.isPending}
              onClick={() => decide("REJECT")}
            >
              Reject — keep penalty
            </Button>
            <Button
              loading={resolve.isPending && resolve.variables === "ACCEPT"}
              disabled={resolve.isPending}
              onClick={() => decide("ACCEPT")}
            >
              Accept — remove penalty
            </Button>
          </div>
        </>
      ) : (
        a.adminNote && (
          <p className="text-sm text-slate-600">
            <span className="font-medium">Decision note:</span> {a.adminNote}
          </p>
        )
      )}
    </Card>
  );
}

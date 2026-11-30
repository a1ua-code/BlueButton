// Review reports and act on them (SRS FR-15). OWNER: A
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  fetchReports,
  resolveReport,
  setPartyHidden,
  setUserStatus,
  type AdminReport,
} from "../../api/admin";
import { errorMessage } from "../../api/client";
import { REPORT_REASON_LABEL } from "../../api/users";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  LoadingBlock,
  TextAreaField,
  useToast,
} from "../../components/ui";
import { formatDateTime } from "../../lib/format";

type Filter = "OPEN" | "RESOLVED" | "DISMISSED" | "ALL";
const TYPE_LABEL = { PARTY: "Party", USER: "User", MESSAGE: "Message", VIDEO: "Video" } as const;

export function ReportsTab() {
  const [filter, setFilter] = useState<Filter>("OPEN");
  const reports = useQuery({
    queryKey: ["admin", "reports", filter],
    queryFn: () => fetchReports(filter),
  });

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1 text-sm" role="group" aria-label="Filter reports">
        {(["OPEN", "RESOLVED", "DISMISSED", "ALL"] as Filter[]).map((f) => (
          <button
            key={f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 ${filter === f ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
          >
            {f === "ALL" ? "All" : f.charAt(0) + f.slice(1).toLowerCase()}
          </button>
        ))}
      </div>

      {reports.isPending ? (
        <LoadingBlock />
      ) : reports.error ? (
        <ErrorBox error={reports.error} />
      ) : reports.data.length === 0 ? (
        <EmptyState title={filter === "OPEN" ? "No open reports" : "No reports"}>
          {filter === "OPEN" ? "All caught up." : "Nothing matches this filter."}
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {reports.data.map((r) => (
            <ReportCard key={r.id} report={r} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReportCard({ report: r }: { report: AdminReport }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [resolving, setResolving] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin"] });

  const close = useMutation({
    mutationFn: (status: "RESOLVED" | "DISMISSED") => resolveReport(r.id, status, note.trim()),
    onSuccess: (_d, status) => {
      toast.success(status === "RESOLVED" ? "Report resolved" : "Report dismissed");
      refresh();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  // Quick actions so the admin can act without leaving the report.
  const hide = useMutation({
    mutationFn: () => setPartyHidden(r.targetId, true),
    onSuccess: () => {
      toast.success("Party hidden");
      setNote((n) => n || "Party hidden");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const suspend = useMutation({
    mutationFn: (userId: string) => setUserStatus(userId, "SUSPENDED"),
    onSuccess: () => {
      toast.success("User suspended");
      setNote((n) => n || "User suspended");
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const suspendTarget = r.target?.userId ?? null;

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="blue">{TYPE_LABEL[r.targetType]}</Badge>
            <Badge tone="amber">{REPORT_REASON_LABEL[r.reason] ?? r.reason}</Badge>
            {r.status !== "OPEN" && (
              <Badge tone={r.status === "RESOLVED" ? "green" : "gray"}>
                {r.status.toLowerCase()}
              </Badge>
            )}
            {r.target?.hidden && <Badge tone="gray">hidden</Badge>}
            {r.target?.userStatus && r.target.userStatus !== "ACTIVE" && (
              <Badge tone="red">{r.target.userStatus.toLowerCase()}</Badge>
            )}
          </div>
          <p className="mt-2 font-medium">
            {r.target ? (
              r.target.link ? (
                <Link to={r.target.link} className="text-brand-700 hover:underline">
                  {r.target.label}
                </Link>
              ) : (
                r.target.label
              )
            ) : (
              <span className="text-slate-400">(no longer exists)</span>
            )}
          </p>
          {r.detail && <p className="mt-1 text-sm text-slate-600">“{r.detail}”</p>}
          <p className="mt-1 text-xs text-slate-400">
            Reported by {r.reporter.nickname} · {formatDateTime(r.createdAt)}
          </p>
          {r.resolution && <p className="mt-1 text-sm text-slate-600">Outcome: {r.resolution}</p>}
        </div>

        {r.status === "OPEN" && !resolving && (
          <div className="flex flex-wrap gap-2">
            {r.targetType === "PARTY" && r.target && !r.target.hidden && (
              <Button
                size="sm"
                variant="secondary"
                loading={hide.isPending}
                onClick={() => hide.mutate()}
              >
                Hide party
              </Button>
            )}
            {suspendTarget && (
              <Button
                size="sm"
                variant="secondary"
                loading={suspend.isPending}
                onClick={() => suspend.mutate(suspendTarget)}
              >
                Suspend {r.targetType === "MESSAGE" ? "sender" : "user"}
              </Button>
            )}
            <Button size="sm" onClick={() => setResolving(true)}>
              Close report
            </Button>
          </div>
        )}
      </div>

      {r.status === "OPEN" && resolving && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <TextAreaField
            label="What did you do?"
            required
            rows={2}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setError("");
            }}
            error={error}
            placeholder="e.g. Party hidden / Warned the user / No problem found"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setResolving(false)}>
              Back
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={close.isPending}
              onClick={() => close.mutate("DISMISSED")}
            >
              Dismiss (no action needed)
            </Button>
            <Button size="sm" loading={close.isPending} onClick={() => close.mutate("RESOLVED")}>
              Mark resolved
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

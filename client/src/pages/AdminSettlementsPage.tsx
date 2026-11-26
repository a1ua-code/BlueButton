// Admin: unpaid shares that requesters asked for help with, and help-center feedback. OWNER: D
// Client decision: "no payment -> contact the admin so that he can handle it".
// (Suspending or banning the member is done in A's user admin.)
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { errorMessage } from "../api/client";
import { adminResolveShare, fetchEscalated, fetchFeedback } from "../api/settlements";
import type { EscalatedSettlement, SettlementShare, ShareStatus } from "../api/types";
import { ShareBadge } from "../components/chat/SettlementCard";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorBox,
  LoadingBlock,
  PageHeader,
  SelectField,
  TextField,
  useToast,
} from "../components/ui";
import { formatDateTime, formatKrw } from "../lib/format";

export function AdminSettlementsPage() {
  const [all, setAll] = useState(false);
  const cases = useQuery({
    queryKey: ["admin", "settlements", all],
    queryFn: () => fetchEscalated(all),
  });
  const feedback = useQuery({ queryKey: ["admin", "feedback"], queryFn: fetchFeedback });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Settlement help requests"
        subtitle="Members who didn't pay their share. Contact them, then record what happened."
        actions={
          <Link to="/admin" className="text-sm text-brand-700 hover:underline">
            ← Admin home
          </Link>
        }
      />
      <div className="flex justify-end">
        <Checkbox
          label="Show handled cases too"
          checked={all}
          onChange={(e) => setAll(e.target.checked)}
        />
      </div>
      {cases.isPending && <LoadingBlock />}
      {cases.error && <ErrorBox error={cases.error} />}
      {cases.data?.length === 0 && (
        <EmptyState title="Nothing to handle">No open help requests.</EmptyState>
      )}
      <div className="space-y-4">
        {cases.data?.map((s) => (
          <CaseCard key={s.id} s={s} />
        ))}
      </div>

      <section aria-labelledby="fb">
        <h2 id="fb" className="mb-3 text-lg font-semibold">
          Feedback from the help center
        </h2>
        {feedback.isPending && <LoadingBlock />}
        {feedback.error && <ErrorBox error={feedback.error} />}
        {feedback.data?.length === 0 && <p className="text-sm text-slate-500">No feedback yet.</p>}
        <ul className="space-y-2">
          {feedback.data?.map((f) => (
            <li key={f.id}>
              <Card className="space-y-1 p-4 text-sm">
                <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <Badge>{f.category}</Badge>
                  {f.nickname ?? "Guest"}
                  {f.contactEmail && <> · {f.contactEmail}</>} · {formatDateTime(f.createdAt)}
                </p>
                <p className="whitespace-pre-wrap">{f.message}</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function CaseCard({ s }: { s: EscalatedSettlement }) {
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">
            {s.item} · {formatKrw(s.totalKrw)}
          </h3>
          <p className="text-sm text-slate-600">
            Party{" "}
            <Link className="text-brand-700 hover:underline" to={`/parties/${s.partyId}`}>
              {s.partyTitle}
            </Link>{" "}
            · requested by {s.requester.nickname} · send to {s.receivingInfo}
          </p>
        </div>
        <Badge tone={s.status === "COMPLETED" ? "green" : "gray"}>
          {s.status === "COMPLETED" ? "Complete" : "Open"}
        </Badge>
      </div>
      {s.escalatedShares.map((share) => (
        <ShareCase key={share.userId} settlementId={s.id} share={share} />
      ))}
    </Card>
  );
}

function ShareCase({ settlementId, share }: { settlementId: string; share: SettlementShare }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ShareStatus>("CONFIRMED");
  const [note, setNote] = useState(share.adminNote ?? "");
  const [error, setError] = useState("");
  const resolve = useMutation({
    mutationFn: () => adminResolveShare(settlementId, share.userId, status, note),
    onSuccess: () => {
      toast.success("Saved.");
      queryClient.invalidateQueries({ queryKey: ["admin", "settlements"] });
    },
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <strong>{share.nickname}</strong> owes {formatKrw(share.amountKrw)}{" "}
        <ShareBadge status={share.status} />
        {!share.stillMember && <Badge tone="red">Left the party</Badge>}
      </p>
      <p className="rounded bg-slate-50 px-3 py-2 text-sm text-slate-700">
        “{share.escalationNote}”
        <span className="block text-xs text-slate-500">
          Asked {share.escalatedAt && formatDateTime(share.escalatedAt)}
        </span>
      </p>
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
        <SelectField
          label="Set share to"
          required
          value={status}
          onChange={(e) => setStatus(e.target.value as ShareStatus)}
        >
          <option value="CONFIRMED">Confirmed (settled)</option>
          <option value="PAID">Paid (waiting)</option>
          <option value="UNPAID">Unpaid</option>
        </SelectField>
        <TextField
          label="Note"
          required
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Contacted by email, paid on 11/28"
          error={error}
          maxLength={500}
        />
        <Button
          loading={resolve.isPending}
          disabled={!note.trim()}
          onClick={() => resolve.mutate()}
        >
          Save
        </Button>
      </div>
    </div>
  );
}

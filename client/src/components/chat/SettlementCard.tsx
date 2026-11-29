// One settlement: who owes what, and the buttons each person may use. OWNER: D
// (SRS FR-110 to FR-122, IR-30). Statuses are always written out, never shown by color alone.
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { errorMessage } from "../../api/client";
import {
  cancelSettlement,
  escalateShare,
  remindUnpaid,
  setShareStatus,
  uploadReceipt,
} from "../../api/settlements";
import type { Settlement, SettlementShare, ShareStatus } from "../../api/types";
import { formatDateTime, formatKrw } from "../../lib/format";
import { Badge, Button, ConfirmDialog, TextAreaField, useToast } from "../ui";
import { Modal } from "./Modal";

export const SHARE_LABEL: Record<ShareStatus, string> = {
  UNPAID: "Unpaid",
  PAID: "Paid - waiting for confirmation",
  CONFIRMED: "Confirmed",
};

export function ShareBadge({ status }: { status: ShareStatus }) {
  if (status === "CONFIRMED")
    return (
      <Badge tone="green">
        <span aria-hidden="true">✓</span> Confirmed
      </Badge>
    );
  if (status === "PAID")
    return (
      <Badge tone="blue">
        <span aria-hidden="true">⏳</span> Paid
      </Badge>
    );
  return (
    <Badge tone="amber">
      <span aria-hidden="true">○</span> Unpaid
    </Badge>
  );
}

function SettlementStatusBadge({ s }: { s: Settlement }) {
  if (s.status === "COMPLETED")
    return (
      <Badge tone="green">
        <span aria-hidden="true">✓</span> Complete
      </Badge>
    );
  if (s.status === "CANCELLED")
    return (
      <Badge tone="red">
        <span aria-hidden="true">✕</span> Cancelled
      </Badge>
    );
  return (
    <Badge tone="gray">
      {s.summary.confirmed}/{s.summary.members} confirmed
    </Badge>
  );
}

type Props = {
  settlement: Settlement;
  me: { id: string };
  /** Compact version for inside the chat: summary + your own action. */
  compact?: boolean;
  onChanged?: (s: Settlement) => void;
  onEdit?: (s: Settlement) => void;
  onOpenDetails?: (s: Settlement) => void;
};

export function SettlementCard({
  settlement: s,
  me,
  compact,
  onChanged,
  onEdit,
  onOpenDetails,
}: Props) {
  const toast = useToast();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [escalating, setEscalating] = useState<SettlementShare | null>(null);
  const receiptInput = useRef<HTMLInputElement>(null);

  const isRequester = s.requester.id === me.id;
  const myShare = s.shares.find((x) => x.userId === me.id);
  const open = s.status === "OPEN";
  // FR-116: edit/cancel only while nobody else has paid
  const editable =
    isRequester && open && s.shares.every((x) => x.userId === me.id || x.status === "UNPAID");
  const unpaidOthers = s.shares.filter((x) => x.status === "UNPAID" && x.userId !== s.requester.id);

  const run = useMutation({
    mutationFn: (fn: () => Promise<Settlement>) => fn(),
    onSuccess: (updated) => onChanged?.(updated),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remind = useMutation({
    mutationFn: () => remindUnpaid(s.id),
    onSuccess: (r) =>
      toast.success(`Reminder sent to ${r.reminded} ${r.reminded === 1 ? "person" : "people"}.`),
    onError: (err) => toast.error(errorMessage(err)),
  });

  const status = (userId: string, to: ShareStatus) =>
    run.mutate(() => setShareStatus(s.id, userId, to));

  async function copyAccount() {
    try {
      await navigator.clipboard.writeText(s.receivingInfo);
      toast.success("Account copied.");
    } catch {
      toast.info(s.receivingInfo);
    }
  }

  const header = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          <span aria-hidden="true">💸</span> Settlement · by{" "}
          {isRequester ? "you" : s.requester.nickname}
        </p>
        <h3 className="truncate font-semibold text-slate-900">{s.item}</h3>
        <p className="text-sm tabular-nums text-slate-700">
          Total {formatKrw(s.totalKrw)}
          {open && s.summary.outstandingKrw > 0 && (
            <span className="text-slate-500">
              {" "}
              · {formatKrw(s.summary.outstandingKrw)} still open
            </span>
          )}
        </p>
      </div>
      <span className="shrink-0 whitespace-nowrap">
        <SettlementStatusBadge s={s} />
      </span>
    </div>
  );

  const accountRow = open && (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="block text-xs text-slate-500">Send to</span>
        <span className="break-words font-medium">{s.receivingInfo}</span>
      </span>
      <Button size="sm" variant="ghost" onClick={copyAccount} aria-label="Copy account number">
        Copy
      </Button>
    </div>
  );

  const myAction = myShare && !isRequester && open && (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm">
        Your share: <strong className="tabular-nums">{formatKrw(myShare.amountKrw)}</strong>{" "}
        <ShareBadge status={myShare.status} />
      </span>
      {myShare.status === "UNPAID" && (
        <Button size="sm" loading={run.isPending} onClick={() => status(me.id, "PAID")}>
          I paid
        </Button>
      )}
      {myShare.status === "PAID" && (
        <Button
          size="sm"
          variant="ghost"
          loading={run.isPending}
          onClick={() => status(me.id, "UNPAID")}
        >
          Undo
        </Button>
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="w-full max-w-sm space-y-3 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm">
        {header}
        {accountRow}
        {myAction}
        <Button size="sm" variant="secondary" className="w-full" onClick={() => onOpenDetails?.(s)}>
          {isRequester && open ? "Manage" : "Details"}
        </Button>
      </div>
    );
  }

  return (
    <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {header}
      {accountRow}
      {myAction}

      <ul
        className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm"
        aria-label="Shares"
      >
        {s.shares.map((x) => {
          const isReq = x.userId === s.requester.id;
          return (
            <li key={x.userId} className="space-y-1.5 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="font-medium">{x.userId === me.id ? "You" : x.nickname}</span>
                  {isReq && <span className="text-slate-500"> (requester)</span>}
                  {!x.stillMember && (
                    <span className="ml-1">
                      <Badge tone="red">Left the party</Badge>
                    </span>
                  )}
                  <span className="block tabular-nums text-slate-600">
                    {formatKrw(x.amountKrw)}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <ShareBadge status={x.status} />
                  {isRequester && open && !isReq && x.status !== "CONFIRMED" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => status(x.userId, "CONFIRMED")}
                      disabled={run.isPending}
                    >
                      Received
                    </Button>
                  )}
                  {isRequester && open && !isReq && x.status === "PAID" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => status(x.userId, "UNPAID")}
                      disabled={run.isPending}
                    >
                      Not received
                    </Button>
                  )}
                </span>
              </div>
              {x.escalatedAt ? (
                <p className="text-xs text-slate-500">
                  <span aria-hidden="true">🛟</span> Admin asked for help on{" "}
                  {formatDateTime(x.escalatedAt)}
                  {x.adminNote && <> · Admin: {x.adminNote}</>}
                </p>
              ) : (
                isRequester &&
                open &&
                !isReq &&
                x.status !== "CONFIRMED" && (
                  <button
                    type="button"
                    onClick={() => setEscalating(x)}
                    className={`text-xs underline-offset-2 hover:underline ${x.stillMember ? "text-slate-500" : "font-medium text-red-700"}`}
                  >
                    {x.stillMember
                      ? "Not paying? Ask an admin for help"
                      : "Left without paying - ask an admin for help"}
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>

      {s.receiptImageUrl && (
        <a href={s.receiptImageUrl} target="_blank" rel="noreferrer" className="block">
          <img
            src={s.receiptImageUrl}
            alt={`Receipt for ${s.item}`}
            className="max-h-48 rounded-lg border border-slate-200"
          />
        </a>
      )}

      <p className="text-xs text-slate-500">
        Created {formatDateTime(s.createdAt)}
        {s.completedAt && <> · completed {formatDateTime(s.completedAt)}</>}
        {s.cancelledAt && <> · cancelled {formatDateTime(s.cancelledAt)}</>}
      </p>

      {isRequester && open && (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {unpaidOthers.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              loading={remind.isPending}
              onClick={() => remind.mutate()}
            >
              🔔 Remind unpaid ({unpaidOthers.length})
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => receiptInput.current?.click()}
            disabled={run.isPending}
          >
            📎 {s.receiptImageUrl ? "Change receipt" : "Add receipt"}
          </Button>
          <input
            ref={receiptInput}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) run.mutate(() => uploadReceipt(s.id, file));
            }}
          />
          {editable && (
            <>
              <Button size="sm" variant="ghost" onClick={() => onEdit?.(s)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setCancelOpen(true)}>
                Cancel settlement
              </Button>
            </>
          )}
        </div>
      )}

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this settlement?"
        confirmLabel="Cancel settlement"
        cancelLabel="Keep it"
        danger
        loading={run.isPending}
        onConfirm={() =>
          run.mutate(() => cancelSettlement(s.id), { onSettled: () => setCancelOpen(false) })
        }
        onClose={() => setCancelOpen(false)}
      >
        Everyone will see that it was cancelled. This can't be undone.
      </ConfirmDialog>

      {escalating && (
        <EscalateDialog
          share={escalating}
          settlement={s}
          onClose={() => setEscalating(null)}
          onDone={(updated) => {
            setEscalating(null);
            onChanged?.(updated);
            toast.success("An admin will look into it.");
          }}
        />
      )}
    </article>
  );
}

/** Client decision: a member who doesn't pay (e.g. left the party) is handled by an admin. */
function EscalateDialog({
  share,
  settlement,
  onClose,
  onDone,
}: {
  share: SettlementShare;
  settlement: Settlement;
  onClose: () => void;
  onDone: (s: Settlement) => void;
}) {
  const [note, setNote] = useState(
    `${share.nickname} has not paid ${formatKrw(share.amountKrw)} for "${settlement.item}"${share.stillMember ? "" : " and left the party"}.`,
  );
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: () => escalateShare(settlement.id, share.userId, note),
    onSuccess: onDone,
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <Modal open onClose={onClose} title="Ask an admin for help">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          An admin will contact {share.nickname} and settle this share. Only admins see this note.
        </p>
        <TextAreaField
          label="What happened?"
          required
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          error={error}
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={send.isPending} disabled={!note.trim()} onClick={() => send.mutate()}>
            Send to admin
          </Button>
        </div>
      </div>
    </Modal>
  );
}

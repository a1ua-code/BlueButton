// "Report" button + dialog. OWNER: A — any page can use it (SRS FR-80, FR-103, FR-135):
//
//   <ReportButton targetType="PARTY" targetId={party.id} />
//   <ReportButton targetType="MESSAGE" targetId={String(message.id)} label="Report message" />
//
// Guests are sent to the login page. Admins review reports in Admin → Reports.
import { useState } from "react";
import { useNavigate } from "react-router";
import { errorMessage } from "../../api/client";
import {
  createReport,
  REPORT_REASON_LABEL,
  type ReportReason,
  type ReportTarget,
} from "../../api/users";
import { useAuth } from "../../auth/AuthContext";
import { Button, TextAreaField, useToast } from "../ui";

const WHAT: Record<ReportTarget, string> = {
  PARTY: "party",
  USER: "user",
  MESSAGE: "message",
  VIDEO: "video",
};

type Props = {
  targetType: ReportTarget;
  targetId: string;
  label?: string;
  size?: "sm" | "md";
  className?: string;
};

export function ReportButton({ targetType, targetId, label, size = "sm", className = "" }: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [detail, setDetail] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  function start() {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    setReason("");
    setDetail("");
    setError("");
    setOpen(true);
  }

  async function send() {
    if (!reason) {
      setError("Choose a reason.");
      return;
    }
    setSending(true);
    try {
      await createReport({ targetType, targetId, reason, detail: detail.trim() || undefined });
      setOpen(false);
      toast.success("Thanks. An admin will review your report.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Button variant="ghost" size={size} onClick={start} className={`text-slate-500 ${className}`}>
        <span aria-hidden="true">⚑</span> {label ?? "Report"}
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="report-title" className="text-lg font-semibold">
              Report this {WHAT[targetType]}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Reports are anonymous to the person you report.
            </p>

            <fieldset className="mt-4 space-y-2">
              <legend className="sr-only">Reason</legend>
              {(Object.keys(REPORT_REASON_LABEL) as ReportReason[]).map((r) => (
                <label
                  key={r}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                    reason === r
                      ? "border-brand-600 bg-brand-50"
                      : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => {
                      setReason(r);
                      setError("");
                    }}
                    className="accent-brand-600"
                  />
                  {REPORT_REASON_LABEL[r]}
                </label>
              ))}
            </fieldset>

            <div className="mt-4">
              <TextAreaField
                label="Details"
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder="What happened? (helps the admin decide)"
              />
            </div>

            {error && (
              <p className="mt-2 text-sm text-red-600" role="alert">
                {error}
              </p>
            )}

            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={send} loading={sending}>
                Send report
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

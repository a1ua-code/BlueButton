// Outgoing email log (SRS FR-26). OWNER: A
// In development (no SMTP configured) emails are not really sent; their text is shown here
// so you can click verification / reset links without a real inbox.
import { useQuery } from "@tanstack/react-query";
import { fetchEmails } from "../../api/admin";
import { Badge, Card, EmptyState, ErrorBox, LoadingBlock } from "../../components/ui";
import { formatDate } from "../../lib/format";

const tone = { SENT: "green", QUEUED: "gray", FAILED: "red" } as const;

export function EmailsTab() {
  const q = useQuery({
    queryKey: ["admin", "emails"],
    queryFn: fetchEmails,
    refetchInterval: 10_000,
  });
  if (q.isPending) return <LoadingBlock />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const { mode, emails } = q.data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {mode === "console"
          ? "Development mode: no SMTP server is configured, so emails are printed to the server console and shown below instead of being sent."
          : mode === "brevo"
            ? "Emails are sent through the Brevo API."
            : "Emails are sent through the configured SMTP server."}
      </p>
      {emails.length === 0 && <EmptyState title="No emails yet" />}
      {emails.map((m) => (
        <Card key={m.id}>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={tone[m.status]}>{m.status}</Badge>
            <span className="font-semibold">{m.subject}</span>
            <span className="text-slate-500">→ {m.toAddress}</span>
            <span className="ml-auto text-xs text-slate-400">
              {formatDate(m.createdAt)} · {m.template}
              {m.attempts > 1 && ` · ${m.attempts} attempts`}
            </span>
          </div>
          {m.error && <p className="mt-2 text-xs text-red-600">{m.error}</p>}
          {m.devBody && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-brand-700">Show email text</summary>
              <pre className="mt-2 whitespace-pre-wrap break-all rounded bg-slate-50 p-3 text-xs">
                {m.devBody}
              </pre>
            </details>
          )}
        </Card>
      ))}
    </div>
  );
}

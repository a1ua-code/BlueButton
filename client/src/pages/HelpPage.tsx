// Help center: guided tour, FAQ, rules and feedback. OWNER: D  (SRS FR-147 to FR-149)
// The text comes from the server (server/src/modules/help/content.ts) so it is edited in one place.
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { errorMessage, fieldErrors } from "../api/client";
import { fetchHelp, sendFeedback } from "../api/settlements";
import { useAuth } from "../auth/AuthContext";
import {
  Button,
  ButtonLink,
  Card,
  ErrorBox,
  Input,
  LoadingBlock,
  PageHeader,
  SelectField,
  TextAreaField,
  TextField,
  useToast,
} from "../components/ui";

export function HelpPage() {
  const { data, isPending, error } = useQuery({
    queryKey: ["help"],
    queryFn: fetchHelp,
    staleTime: Infinity,
  });
  const { user } = useAuth();

  if (isPending) return <LoadingBlock />;
  if (error) return <ErrorBox error={error} />;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        title="Help center"
        subtitle="How B&B works, answers to common questions, and a way to reach us."
        actions={
          user && (
            <ButtonLink to="/settlements" variant="secondary">
              💸 My settlements
            </ButtonLink>
          )
        }
      />
      <Tour steps={data.tour} />
      <Faq faq={data.faq} />
      <section aria-labelledby="rules">
        <h2 id="rules" className="mb-3 text-lg font-semibold">
          Community rules
        </h2>
        <Card>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {data.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Card>
      </section>
      <FeedbackForm categories={data.feedbackCategories} />
    </div>
  );
}

/** FR-148: a short step-by-step tour of the 4-step flow. */
function Tour({ steps }: { steps: { title: string; body: string }[] }) {
  const [i, setI] = useState(0);
  const step = steps[i];
  return (
    <section aria-labelledby="tour">
      <h2 id="tour" className="mb-3 text-lg font-semibold">
        Quick tour
      </h2>
      <Card className="space-y-4">
        <ol className="flex gap-1" aria-label="Tour progress">
          {steps.map((s, n) => (
            <li key={s.title} className="flex-1">
              <button
                type="button"
                onClick={() => setI(n)}
                aria-label={`Step ${n + 1}: ${s.title}`}
                aria-current={n === i ? "step" : undefined}
                className={`h-1.5 w-full rounded-full ${n <= i ? "bg-brand-600" : "bg-slate-200"}`}
              />
            </li>
          ))}
        </ol>
        <div aria-live="polite">
          <p className="text-xs font-medium text-slate-500">
            Step {i + 1} of {steps.length}
          </p>
          <h3 className="mt-1 font-semibold">{step.title}</h3>
          <p className="mt-1 text-sm text-slate-600">{step.body}</p>
        </div>
        <div className="flex justify-between">
          <Button variant="secondary" size="sm" onClick={() => setI(i - 1)} disabled={i === 0}>
            Back
          </Button>
          {i < steps.length - 1 ? (
            <Button size="sm" onClick={() => setI(i + 1)}>
              Next
            </Button>
          ) : (
            <ButtonLink size="sm" to="/">
              Find a party
            </ButtonLink>
          )}
        </div>
      </Card>
    </section>
  );
}

/** FR-147: questions grouped by topic, with a filter box. */
function Faq({ faq }: { faq: { category: string; items: { q: string; a: string }[] }[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const groups = faq
    .map((g) => ({
      ...g,
      items: g.items.filter((it) => !needle || `${it.q} ${it.a}`.toLowerCase().includes(needle)),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <section aria-labelledby="faq">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="faq" className="text-lg font-semibold">
          Frequently asked questions
        </h2>
        <div className="w-full sm:w-64">
          <Input
            placeholder="Search the FAQ..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search the FAQ"
          />
        </div>
      </div>
      {groups.length === 0 && (
        <p className="text-sm text-slate-500">No answers match “{q}”. Ask us below!</p>
      )}
      <div className="space-y-5">
        {groups.map((g) => (
          <div key={g.category}>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
              {g.category}
            </h3>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {g.items.map((it) => (
                <details key={it.q} className="group px-4 py-3" open={!!needle}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium">
                    {it.q}
                    <span
                      aria-hidden="true"
                      className="text-slate-400 transition-transform group-open:rotate-180"
                    >
                      ⌄
                    </span>
                  </summary>
                  <p className="mt-2 text-sm text-slate-600">{it.a}</p>
                </details>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** FR-149: send feedback (guests too). */
function FeedbackForm({ categories }: { categories: string[] }) {
  const { user } = useAuth();
  const toast = useToast();
  const [category, setCategory] = useState(categories[0] ?? "Other");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const send = useMutation({
    mutationFn: () => sendFeedback({ category, message, contactEmail: user ? undefined : email }),
    onSuccess: () => {
      setMessage("");
      setErrors({});
      toast.success("Thanks! We read every message.");
    },
    onError: (err) => {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (message.trim().length < 5) return setErrors({ message: "Write at least a few words." });
    send.mutate();
  }

  return (
    <section aria-labelledby="feedback">
      <h2 id="feedback" className="mb-3 text-lg font-semibold">
        Send feedback
      </h2>
      <Card>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <SelectField
            label="Topic"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            error={errors.category}
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          <TextAreaField
            label="Your message"
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={2000}
            error={errors.message}
            placeholder="Found a bug or have an idea? Tell us."
          />
          {!user && (
            <TextField
              label="Your email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={errors.contactEmail}
              hint="Only if you'd like an answer."
            />
          )}
          <div className="flex justify-end">
            <Button type="submit" loading={send.isPending}>
              Send feedback
            </Button>
          </div>
        </form>
      </Card>
    </section>
  );
}

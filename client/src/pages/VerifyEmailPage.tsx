// OWNER: A  (SRS FR-20, FR-21) — the link in the verification email lands here.
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";
import { verifyEmail } from "../api/auth";
import { errorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { Card, Spinner } from "../components/ui";

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { refreshUser } = useAuth();
  const mutation = useMutation({ mutationFn: verifyEmail, onSuccess: () => refreshUser() });
  const started = useRef(false);

  useEffect(() => {
    // Run once, even in React StrictMode (tokens are single-use).
    if (token && !started.current) {
      started.current = true;
      mutation.mutate(token);
    }
  }, [token, mutation]);

  return (
    <div className="mx-auto max-w-sm py-8">
      <h1 className="mb-6 text-center text-2xl font-bold">Email verification</h1>
      <Card className="text-center">
        {!token && <p className="text-red-600">This link is missing its token.</p>}
        {token && mutation.isPending && (
          <p className="flex items-center justify-center gap-2 text-slate-600">
            <Spinner /> Verifying…
          </p>
        )}
        {mutation.isSuccess && (
          <>
            <p className="mb-4 text-green-700">✅ Your email is verified. Welcome to B&amp;B!</p>
            <Link to="/" className="font-medium text-brand-700 hover:underline">
              Find a party
            </Link>
          </>
        )}
        {mutation.isError && (
          <>
            <p className="mb-4 text-red-600" role="alert">
              {errorMessage(mutation.error)}
            </p>
            <p className="text-sm text-slate-500">
              Log in and use the &ldquo;Resend email&rdquo; button at the top of the page to get a
              new link.
            </p>
          </>
        )}
      </Card>
    </div>
  );
}

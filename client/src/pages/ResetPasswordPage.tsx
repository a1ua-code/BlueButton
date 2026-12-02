// OWNER: A  (SRS FR-06) — step 2 of password reset: the link in the email lands here.
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { confirmPasswordReset } from "../api/auth";
import { errorMessage, fieldErrors } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { Button, Card, TextField, useToast } from "../components/ui";

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const toast = useToast();
  const { clearSession } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError("The two passwords don't match.");
    setLoading(true);
    setError("");
    try {
      await confirmPasswordReset(token, password);
      clearSession(); // the server logged out every session
      toast.success("Password changed. Log in with your new password.");
      navigate("/login", { replace: true });
    } catch (err) {
      setError(fieldErrors(err).password ?? errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (!token)
    return (
      <div className="mx-auto max-w-sm py-8 text-center text-red-600">
        This link is missing its token. <Link to="/forgot-password">Request a new one</Link>.
      </div>
    );

  return (
    <div className="mx-auto max-w-sm py-8">
      <h1 className="mb-6 text-center text-2xl font-bold">Choose a new password</h1>
      <Card>
        <form onSubmit={onSubmit} className="space-y-4">
          <TextField
            label="New password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <TextField
            label="Repeat new password"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}{" "}
              {/expired|used|invalid/i.test(error) && (
                <Link to="/forgot-password" className="underline">
                  Request a new link
                </Link>
              )}
            </p>
          )}
          <Button type="submit" className="w-full" loading={loading}>
            Change password
          </Button>
        </form>
      </Card>
    </div>
  );
}

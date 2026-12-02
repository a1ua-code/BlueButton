// My profile: edit nickname/bio, see my reliability numbers, deactivate or delete my account.
// OWNER: A  (SRS FR-07, FR-08, FR-10)
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { errorMessage, fieldErrors } from "../api/client";
import {
  deactivateAccount,
  deleteAccount,
  fetchMyProfile,
  updateEmailPrefs,
  updateMyProfile,
  type EmailPrefs,
} from "../api/users";
import { useAuth } from "../auth/AuthContext";
import { ReliabilityStatsCard } from "../components/profile/ReliabilityStatsCard";
import {
  Button,
  Checkbox,
  Card,
  ErrorBox,
  LoadingBlock,
  PageHeader,
  TextAreaField,
  TextField,
  useToast,
} from "../components/ui";
import { formatDate } from "../lib/format";

export function ProfilePage() {
  const {
    data: profile,
    isPending,
    error,
  } = useQuery({ queryKey: ["my-profile"], queryFn: fetchMyProfile });

  if (isPending) return <LoadingBlock />;
  if (error) return <ErrorBox error={error} />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="My profile"
        subtitle={
          <>
            {profile.email} · member since {formatDate(profile.createdAt)} ·{" "}
            <Link to={`/users/${profile.id}`} className="text-brand-700 hover:underline">
              see how others see you
            </Link>
          </>
        }
      />
      <ReliabilityStatsCard stats={profile.stats} />
      <EditProfileCard nickname={profile.nickname} bio={profile.bio ?? ""} />
      <EmailPrefsCard prefs={profile.emailPrefs} verified={profile.emailVerified} />
      <DangerZone />
    </div>
  );
}

function EditProfileCard({
  nickname: initialNickname,
  bio: initialBio,
}: {
  nickname: string;
  bio: string;
}) {
  const { refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [nickname, setNickname] = useState(initialNickname);
  const [bio, setBio] = useState(initialBio);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNickname(initialNickname);
    setBio(initialBio);
  }, [initialNickname, initialBio]);

  const changed = nickname.trim() !== initialNickname || bio.trim() !== initialBio;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const profile = await updateMyProfile({ nickname: nickname.trim(), bio: bio.trim() || null });
      queryClient.setQueryData(["my-profile"], profile);
      await refreshUser(); // the nickname in the top bar
      toast.success("Profile saved");
    } catch (err) {
      setErrors(fieldErrors(err));
      if (!Object.keys(fieldErrors(err)).length) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <h2 className="mb-4 font-semibold">Edit profile</h2>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <TextField
          label="Nickname"
          required
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          error={errors.nickname}
          maxLength={20}
          hint="Shown to other players. 2-20 characters."
        />
        <TextAreaField
          label="About me"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          error={errors.bio}
          maxLength={300}
          rows={3}
          placeholder="Favourite games, how often you play, ..."
          hint={`${bio.length}/300`}
        />
        <div className="flex justify-end">
          <Button type="submit" loading={saving} disabled={!changed}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}

type DangerAction = "deactivate" | "delete";

/** Deactivate or delete the account. Both ask for the password again (FR-08, IR-34). */
function DangerZone() {
  const { clearSession } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [action, setAction] = useState<DangerAction | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function open(a: DangerAction) {
    setAction(a);
    setPassword("");
    setError("");
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (!action) return;
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setBusy(true);
    try {
      if (action === "deactivate") await deactivateAccount(password);
      else await deleteAccount(password);
      clearSession();
      toast.info(
        action === "deactivate" ? "Your account is deactivated." : "Your account was deleted.",
      );
      navigate("/", { replace: true });
    } catch (err) {
      setError(fieldErrors(err).password ?? errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const copy = {
    deactivate: {
      title: "Deactivate your account?",
      body: "You will be logged out and nobody can see or contact you. Your data is kept, and the B&B team can reactivate the account later.",
      button: "Deactivate account",
    },
    delete: {
      title: "Delete your account permanently?",
      body: "You will leave your upcoming parties, and your email, nickname and profile are erased. Past chat messages stay as 'Deleted user'. This cannot be undone.",
      button: "Delete account",
    },
  };

  return (
    <Card className="border-red-200">
      <h2 className="font-semibold text-red-700">Account</h2>
      <p className="mt-1 text-sm text-slate-600">
        If you host upcoming parties, cancel them or hand them over to someone else first.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => open("deactivate")}>
          Deactivate account
        </Button>
        <Button variant="danger" onClick={() => open("delete")}>
          Delete account
        </Button>
      </div>

      {action && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center"
          onClick={() => setAction(null)}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="danger-title"
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            onSubmit={confirm}
          >
            <h2 id="danger-title" className="text-lg font-semibold">
              {copy[action].title}
            </h2>
            <p className="text-sm text-slate-600">{copy[action].body}</p>
            <TextField
              label="Confirm with your password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError("");
              }}
              error={error}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAction(null)}>
                Keep my account
              </Button>
              <Button type="submit" variant="danger" loading={busy}>
                {copy[action].button}
              </Button>
            </div>
          </form>
        </div>
      )}
    </Card>
  );
}

/** Optional emails on/off (FR-25). Security emails (verify, reset) are always sent. */
function EmailPrefsCard({ prefs, verified }: { prefs: EmailPrefs; verified: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [partyUpdates, setPartyUpdates] = useState(prefs.partyUpdates);
  const mutation = useMutation({
    mutationFn: updateEmailPrefs,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-profile"] });
      toast.success("Email preferences saved");
    },
    onError: (err) => {
      setPartyUpdates(prefs.partyUpdates); // undo the optimistic change
      toast.error(errorMessage(err));
    },
  });
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Email notifications</h2>
      <p className="mb-4 text-sm text-slate-500">
        {verified
          ? "Account and security emails are always sent."
          : "Your email isn't verified yet, so we only send account emails."}
      </p>
      <Checkbox
        label="Party updates — when a party I joined is changed, cancelled or gets a new host"
        checked={partyUpdates}
        disabled={mutation.isPending}
        onChange={(e) => {
          setPartyUpdates(e.target.checked);
          mutation.mutate({ partyUpdates: e.target.checked });
        }}
      />
    </Card>
  );
}

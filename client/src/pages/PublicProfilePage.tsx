// Another user's profile, e.g. when you click a host's name (SRS FR-10, FR-83). OWNER: A
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { fetchPublicProfile } from "../api/users";
import { useAuth } from "../auth/AuthContext";
import { ReliabilityStatsCard } from "../components/profile/ReliabilityStatsCard";
import { ReportButton } from "../components/report/ReportButton";
import { Badge, ButtonLink, Card, ErrorBox, LoadingBlock } from "../components/ui";
import { formatDate } from "../lib/format";

export function PublicProfilePage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const {
    data: profile,
    isPending,
    error,
  } = useQuery({
    queryKey: ["user", id],
    queryFn: () => fetchPublicProfile(id),
  });

  if (isPending) return <LoadingBlock />;
  if (error) return <ErrorBox error={error} />;
  const isMe = user?.id === profile.id;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              aria-hidden="true"
              className="flex size-14 items-center justify-center rounded-full bg-brand-100 text-2xl font-bold text-brand-700"
            >
              {profile.nickname.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <h1 className="text-xl font-bold">{profile.nickname}</h1>
              <p className="text-sm text-slate-500">Member since {formatDate(profile.createdAt)}</p>
              {!profile.active && (
                <div className="mt-1">
                  <Badge tone="gray">Account not active</Badge>
                </div>
              )}
            </div>
          </div>
          {isMe ? (
            <ButtonLink to="/profile" variant="secondary" size="sm">
              Edit my profile
            </ButtonLink>
          ) : (
            <ReportButton targetType="USER" targetId={profile.id} label="Report user" />
          )}
        </div>
        {profile.bio && <p className="mt-4 whitespace-pre-line text-slate-700">{profile.bio}</p>}
      </Card>
      <ReliabilityStatsCard stats={profile.stats} />
    </div>
  );
}

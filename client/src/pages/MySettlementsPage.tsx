// My open settlements across all parties - also parties I already left. OWNER: D  (FR-117, FR-120)
// Client decision: after leaving, a member can still see what they owe and mark it as paid.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { fetchMySettlements } from "../api/settlements";
import { useAuth } from "../auth/AuthContext";
import { SettlementCard } from "../components/chat/SettlementCard";
import { EmptyState, ErrorBox, LoadingBlock, PageHeader } from "../components/ui";
import { formatKrw } from "../lib/format";

export function MySettlementsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data, isPending, error } = useQuery({
    queryKey: ["my-settlements"],
    queryFn: () => fetchMySettlements(),
  });

  if (isPending) return <LoadingBlock />;
  if (error) return <ErrorBox error={error} />;

  const owe = data.filter((s) => s.myShare && !s.iAmRequester && s.myShare.status !== "CONFIRMED");
  const oweTotal = owe.reduce((sum, s) => sum + (s.myShare?.amountKrw ?? 0), 0);
  const owedTotal = data
    .filter((s) => s.iAmRequester)
    .reduce((sum, s) => sum + s.summary.outstandingKrw, 0);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="My settlements"
        subtitle={
          data.length > 0 && (
            <>
              You owe <strong>{formatKrw(oweTotal)}</strong> · others owe you{" "}
              <strong>{formatKrw(owedTotal)}</strong>
            </>
          )
        }
      />
      {data.length === 0 ? (
        <EmptyState
          title="All settled"
          action={
            <Link to="/my-parties" className="text-brand-700 hover:underline">
              Go to my parties
            </Link>
          }
        >
          You have no open settlements.
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {data.map((s) => (
            <div key={s.id} className="space-y-1">
              <p className="text-sm text-slate-600">
                <Link
                  to={`/parties/${s.partyId}`}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {s.partyTitle}
                </Link>
                {s.myShare && !s.myShare.stillMember && (
                  <span className="text-slate-500"> · you left this party</span>
                )}
              </p>
              <SettlementCard
                settlement={s}
                me={user!}
                onChanged={() => queryClient.invalidateQueries({ queryKey: ["my-settlements"] })}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

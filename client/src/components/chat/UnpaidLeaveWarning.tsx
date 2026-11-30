// FR-120: warn before leaving a party while you still owe (or are owed) money. OWNER: D
// Put it inside the "Leave this party?" dialog:  <UnpaidLeaveWarning partyId={party.id} />
import { useQuery } from "@tanstack/react-query";
import { fetchMySettlements } from "../../api/settlements";
import { formatKrw } from "../../lib/format";

export function UnpaidLeaveWarning({ partyId }: { partyId: string }) {
  const { data } = useQuery({
    queryKey: ["my-settlements", partyId],
    queryFn: () => fetchMySettlements(partyId),
  });
  if (!data) return null;
  const owe = data.filter((s) => s.myShare && !s.iAmRequester && s.myShare.status !== "CONFIRMED");
  const owed = data.filter((s) => s.iAmRequester && s.summary.outstandingKrw > 0);
  if (owe.length === 0 && owed.length === 0) return null;
  const oweTotal = owe.reduce((sum, s) => sum + (s.myShare?.amountKrw ?? 0), 0);
  return (
    <div
      className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900"
      role="alert"
    >
      <p className="font-semibold">
        <span aria-hidden="true">⚠️</span> Open settlements
      </p>
      {owe.length > 0 && (
        <p>
          You still owe {formatKrw(oweTotal)} ({owe.map((s) => s.item).join(", ")}). Please pay
          first - after leaving you can still find it under Help → My settlements.
        </p>
      )}
      {owed.length > 0 && (
        <p>
          Others still owe you money ({owed.map((s) => s.item).join(", ")}). You can keep managing
          it under Help → My settlements.
        </p>
      )}
    </div>
  );
}

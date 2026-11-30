// The three reliability numbers shown on profiles (SRS FR-10). OWNER: A
import type { ReliabilityStats } from "../../api/users";
import { Card } from "../ui";

export function ReliabilityStatsCard({ stats }: { stats: ReliabilityStats }) {
  const items = [
    { label: "Games joined", value: stats.joined, help: "Parties played as a participant" },
    { label: "Parties hosted", value: stats.hosted, help: "Not counting cancelled ones" },
    { label: "No-shows", value: stats.noShows, help: "Marked by a host after the party" },
  ];
  return (
    <Card>
      <dl className="grid grid-cols-3 gap-4 text-center">
        {items.map((i) => (
          <div key={i.label} title={i.help}>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {i.label}
            </dt>
            <dd
              className={`mt-1 text-3xl font-bold ${
                i.label === "No-shows" && i.value > 0 ? "text-amber-700" : "text-slate-900"
              }`}
            >
              {i.value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

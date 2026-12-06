// Admin console. OWNER: A  (SRS FR-11 to FR-16, FR-136 to FR-146)
// One page with tabs; the open tab is kept in the URL (?tab=reports) so links and the
// back button work. Each tab lives in its own file in this folder.
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { fetchOverview } from "../../api/admin";
import { fetchOpenAppealCount } from "../../api/attendance";
import { PageHeader } from "../../components/ui";
import { DashboardTab } from "./DashboardTab";
import { EmailsTab } from "./EmailsTab";
import { PartiesTab } from "./PartiesTab";
import { PenaltyAppealsTab } from "./PenaltyAppealsTab";
import { ReportsTab } from "./ReportsTab";
import { SettingsTab } from "./SettingsTab";
import { UsersTab } from "./UsersTab";
import { VideosTab } from "./VideosTab";
import { AdminSettlementsPage } from "../AdminSettlementsPage";

const TABS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "reports", label: "Reports" },
  { id: "users", label: "Users" },
  { id: "parties", label: "Parties" },
  { id: "penalties", label: "Penalty appeals" }, // B's no-show appeals
  { id: "videos", label: "Videos" }, //         B's moderation API (FR-133)
  { id: "settlements", label: "Settlements" }, // D's escalated settlements page
  { id: "emails", label: "Emails" },
  { id: "settings", label: "Settings" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "dashboard") as TabId;
  // Shared with the dashboard; used here for the open-reports count on the tab.
  const overview = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: fetchOverview,
    refetchInterval: 30_000,
  });
  const openAppeals = useQuery({
    queryKey: ["admin", "appeal-count"],
    queryFn: fetchOpenAppealCount,
    refetchInterval: 30_000,
  });

  return (
    <div>
      <PageHeader title="Admin console" subtitle="Only visible to admins." />

      <div
        role="tablist"
        aria-label="Admin sections"
        className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-200"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
            className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.id
                ? "border-brand-600 text-brand-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.label}
            {t.id === "reports" && !!overview.data?.openReports && (
              <span className="ml-1.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {overview.data.openReports}
              </span>
            )}
            {t.id === "penalties" && !!openAppeals.data && (
              <span className="ml-1.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {openAppeals.data}
              </span>
            )}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "dashboard" && <DashboardTab />}
        {tab === "reports" && <ReportsTab />}
        {tab === "users" && <UsersTab />}
        {tab === "parties" && <PartiesTab />}
        {tab === "penalties" && <PenaltyAppealsTab />}
        {tab === "videos" && <VideosTab />}
        {tab === "settlements" && <AdminSettlementsPage />}
        {tab === "emails" && <EmailsTab />}
        {tab === "settings" && <SettingsTab />}
      </div>
    </div>
  );
}

// Admin console API calls. OWNER: A  (SRS FR-11 to FR-16, FR-136 to FR-146)
import { api } from "./client";
import type { PartyStatus } from "./types";
import type { PublicSettings, ReportReason, ReportTarget } from "./users";

export type UserStatus = "ACTIVE" | "SUSPENDED" | "BANNED" | "DEACTIVATED" | "DELETED";

export type AdminUser = {
  id: string;
  email: string;
  nickname: string;
  role: "USER" | "ADMIN";
  status: UserStatus;
  createdAt: string;
};

export type AdminParty = {
  id: string;
  title: string;
  gameName: string;
  status: PartyStatus;
  startAt: string;
  memberCount: number;
  capacity: number;
  hiddenByAdminAt: string | null;
  hostId: string;
  hostNickname: string;
};

export type AdminReport = {
  id: string;
  targetType: ReportTarget;
  targetId: string;
  reason: ReportReason;
  detail: string | null;
  status: "OPEN" | "RESOLVED" | "DISMISSED";
  resolution: string | null;
  createdAt: string;
  reporter: { id: string; nickname: string };
  target: {
    label: string;
    link?: string;
    hidden?: boolean;
    userStatus?: UserStatus;
    userId?: string | null;
  } | null;
};

export type Overview = {
  activeUsers: number;
  newUsers7d: number;
  activeUsers24h: number;
  recruitingParties: number;
  fullUpcomingParties: number;
  startingIn24h: number;
  joins24h: number;
  messages24h: number;
  openReports: number;
};

export type MatchingStats = {
  days: number;
  partiesCreated: number;
  partiesStarted: number;
  matchRate: number | null;
  fillRate: number | null;
  avgHoursToClosing: number | null;
  closedOrFilledCount: number;
  cancellationShare: number | null;
  noShowRate: number | null;
  popularGames: { game: string; parties: number; players: number }[];
};

export type ActivityItem = {
  id: number;
  eventType: string;
  partyId: string | null;
  partyTitle: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
};

export type FlaggedUser = { id: string; nickname: string; status: UserStatus; reasons: string[] };

export type AdminSettings = PublicSettings;

const qs = (params: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  return p.toString();
};

// users
export const fetchUsers = (q: string, status?: UserStatus) =>
  api<{ users: AdminUser[] }>(`/admin/users?${qs({ q, status })}`).then((r) => r.users);
export const setUserStatus = (id: string, status: Exclude<UserStatus, "DELETED">) =>
  api(`/admin/users/${id}/status`, { method: "PATCH", body: { status } });
export const fetchUserActivity = (id: string) =>
  api<{ activity: ActivityItem[] }>(`/admin/users/${id}/activity`).then((r) => r.activity);
export const fetchFlaggedUsers = () =>
  api<{ users: FlaggedUser[] }>("/admin/flags").then((r) => r.users);

// parties
export const fetchAdminParties = (q: string, hiddenOnly: boolean) =>
  api<{ parties: AdminParty[] }>(
    `/admin/parties?${qs({ q, hidden: hiddenOnly ? "true" : undefined })}`,
  ).then((r) => r.parties);
export const setPartyHidden = (id: string, hidden: boolean) =>
  api(`/admin/parties/${id}/hide`, { method: "POST", body: { hidden } });
export const deleteParty = (id: string) => api(`/admin/parties/${id}`, { method: "DELETE" });

// reports
export const fetchReports = (status: "OPEN" | "RESOLVED" | "DISMISSED" | "ALL") =>
  api<{ reports: AdminReport[] }>(`/admin/reports?status=${status}`).then((r) => r.reports);
export const resolveReport = (id: string, status: "RESOLVED" | "DISMISSED", resolution: string) =>
  api(`/admin/reports/${id}/resolve`, { method: "POST", body: { status, resolution } });

// settings
export const fetchAdminSettings = () =>
  api<{ settings: AdminSettings }>("/admin/settings").then((r) => r.settings);
export const saveAdminSettings = (s: Partial<AdminSettings>) =>
  api<{ settings: AdminSettings }>("/admin/settings", { method: "PUT", body: s }).then(
    (r) => r.settings,
  );

// statistics
export const fetchOverview = () => api<Overview>("/admin/stats/overview");
export const fetchMatching = (days: number) =>
  api<MatchingStats>(`/admin/stats/matching?days=${days}`);

// Outgoing email log (FR-26)
export type EmailLogEntry = {
  id: string;
  toAddress: string;
  template: string;
  subject: string;
  status: "QUEUED" | "SENT" | "FAILED";
  attempts: number;
  error: string | null;
  devBody: string | null;
  createdAt: string;
  sentAt: string | null;
};
export const fetchEmails = () =>
  api<{ mode: "brevo" | "smtp" | "console"; emails: EmailLogEntry[] }>("/admin/emails");

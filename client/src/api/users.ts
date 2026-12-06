// Profiles, settings and reports API calls. OWNER: A
import { api } from "./client";

/** Shown on every profile. No-shows/penalties are private (see api/attendance.ts). */
export type ReliabilityStats = { hosted: number; joined: number };

export type MyProfile = {
  id: string;
  email: string;
  nickname: string;
  bio: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  emailVerified: boolean;
  emailPrefs: EmailPrefs;
  stats: ReliabilityStats;
};

export type EmailPrefs = { partyUpdates: boolean };

export type PublicProfile = {
  id: string;
  nickname: string;
  bio: string | null;
  active: boolean;
  createdAt: string;
  stats: ReliabilityStats;
};

export const fetchMyProfile = () =>
  api<{ profile: MyProfile }>("/me/profile").then((r) => r.profile);

export const updateMyProfile = (input: { nickname?: string; bio?: string | null }) =>
  api<{ profile: MyProfile }>("/me/profile", { method: "PATCH", body: input }).then(
    (r) => r.profile,
  );

export const deactivateAccount = (password: string) =>
  api("/me/deactivate", { method: "POST", body: { password } });

export const deleteAccount = (password: string) =>
  api("/me/delete", { method: "POST", body: { password } });

export const fetchPublicProfile = (id: string) =>
  api<{ user: PublicProfile }>(`/users/${id}`).then((r) => r.user);

// ---- public settings (time zone, announcement banner)

export type PublicSettings = { timeZone: string; announcement: string };

export const fetchPublicSettings = () =>
  api<{ settings: PublicSettings }>("/settings").then((r) => r.settings);

// ---- reports (FR-80, FR-103, FR-135)

export type ReportTarget = "PARTY" | "USER" | "MESSAGE" | "VIDEO";
export type ReportReason = "SPAM" | "HARASSMENT" | "INAPPROPRIATE" | "FAKE" | "SAFETY" | "OTHER";

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  SPAM: "Spam or advertising",
  HARASSMENT: "Harassment or hate",
  INAPPROPRIATE: "Inappropriate content",
  FAKE: "Fake or misleading",
  SAFETY: "Safety concern",
  OTHER: "Something else",
};

export const createReport = (input: {
  targetType: ReportTarget;
  targetId: string;
  reason: ReportReason;
  detail?: string;
}) => api<{ report: { id: string } }>("/reports", { method: "POST", body: input });

export const updateEmailPrefs = (prefs: Partial<EmailPrefs>) =>
  api<{ emailPrefs: EmailPrefs }>("/me/email-preferences", { method: "PATCH", body: prefs }).then(
    (r) => r.emailPrefs,
  );

// Penalties (no-shows, late cancellations), participation restrictions and penalty appeals.
// Server: B's modules/parties/attendanceService.ts. Only the user sees their own penalties.
import { api } from "./client";

export type IncidentType = "NO_SHOW" | "LATE_CANCEL";
/** COUNTING = in your current points, USED = turned into a restriction,
 *  EXPIRED = older than 30 days, REMOVED = removed by an admin. */
export type IncidentState = "COUNTING" | "USED" | "EXPIRED" | "REMOVED";
export type AppealStatus = "OPEN" | "ACCEPTED" | "REJECTED";

export type PenaltyAppeal = {
  id: string;
  incidentId: string;
  message: string;
  status: AppealStatus;
  adminNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export type PenaltyIncident = {
  id: string;
  partyId: string | null;
  partyTitle: string;
  partyStartAt: string;
  type: IncidentType;
  points: number;
  occurredAt: string;
  revokedAt: string | null;
  reviewReason: string | null;
  state: IncidentState;
  appeal: PenaltyAppeal | null;
  canAppeal: boolean;
};

export type Suspension = {
  id: string;
  level: number;
  durationDays: number;
  startsAt: string;
  endsAt: string;
  revokedAt: string | null;
};

export type MyAttendance = {
  activePoints: number;
  threshold: number;
  totalPenalties: number;
  incidents: PenaltyIncident[];
  suspensions: Suspension[];
  suspendedUntil: string | null;
  restriction: { startsAt: string; endsAt: string; daysLeft: number } | null;
  upcomingRestriction: { startsAt: string; endsAt: string } | null;
};

export const fetchMyAttendance = () => api<MyAttendance>("/parties/attendance/me");

export const appealPenalty = (incidentId: string, message: string) =>
  api<{ appeal: PenaltyAppeal }>(`/parties/attendance/incidents/${incidentId}/appeal`, {
    method: "POST",
    body: { message },
  });

// ---- admin

export type AdminPenaltyAppeal = {
  id: string;
  status: AppealStatus;
  message: string;
  adminNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  userId: string;
  nickname: string;
  incidentId: string;
  partyId: string | null;
  partyTitle: string;
  partyStartAt: string;
  pointsHalfUnits: number;
  incidentRevokedAt: string | null;
  hostId: string | null;
  hostNickname: string | null;
};

export const fetchPenaltyAppeals = (status?: AppealStatus) =>
  api<{ appeals: AdminPenaltyAppeal[] }>(
    `/parties/attendance/admin/appeals${status ? `?status=${status}` : ""}`,
  ).then((r) => r.appeals);

export const fetchOpenAppealCount = () =>
  api<{ open: number }>("/parties/attendance/admin/appeals/open-count").then((r) => r.open);

export const resolvePenaltyAppeal = (id: string, decision: "ACCEPT" | "REJECT", note: string) =>
  api<{ status: AppealStatus; suspensionRevoked: boolean }>(
    `/parties/attendance/admin/appeals/${id}/resolve`,
    { method: "POST", body: { decision, note } },
  );

// Settlements and help center API. OWNER: D
import { uploadForm } from "./chat";
import { api } from "./client";
import type {
  EscalatedSettlement,
  HelpContent,
  MySettlement,
  Settlement,
  SettlementInput,
  ShareStatus,
} from "./types";

type One = { settlement: Settlement };

export const fetchPartySettlements = (partyId: string) =>
  api<{ settlements: Settlement[] }>(`/parties/${partyId}/settlements`).then((r) => r.settlements);

export const createSettlement = (partyId: string, input: SettlementInput) =>
  api<One>(`/parties/${partyId}/settlements`, { method: "POST", body: input }).then(
    (r) => r.settlement,
  );

export const updateSettlement = (id: string, input: SettlementInput) =>
  api<One>(`/settlements/${id}`, { method: "PATCH", body: input }).then((r) => r.settlement);

export const cancelSettlement = (id: string) =>
  api<One>(`/settlements/${id}/cancel`, { method: "POST" }).then((r) => r.settlement);

export const setShareStatus = (id: string, userId: string, status: ShareStatus) =>
  api<One>(`/settlements/${id}/shares/${userId}/status`, { method: "POST", body: { status } }).then(
    (r) => r.settlement,
  );

export const remindUnpaid = (id: string) =>
  api<{ reminded: number }>(`/settlements/${id}/remind`, { method: "POST" });

export const escalateShare = (id: string, userId: string, note: string) =>
  api<One>(`/settlements/${id}/shares/${userId}/escalate`, { method: "POST", body: { note } }).then(
    (r) => r.settlement,
  );

export function uploadReceipt(id: string, file: File) {
  const form = new FormData();
  form.append("image", file);
  return uploadForm<One>(`/settlements/${id}/receipt`, form).then((r) => r.settlement);
}

export const fetchMySettlements = (partyId?: string) =>
  api<{ settlements: MySettlement[] }>(
    `/me/settlements${partyId ? `?partyId=${partyId}` : ""}`,
  ).then((r) => r.settlements);

// ---------------------------------------------------------------- admin

export const fetchEscalated = (all = false) =>
  api<{ settlements: EscalatedSettlement[] }>(`/admin/settlements${all ? "?all=true" : ""}`).then(
    (r) => r.settlements,
  );

export const adminResolveShare = (id: string, userId: string, status: ShareStatus, note: string) =>
  api<One>(`/admin/settlements/${id}/shares/${userId}`, {
    method: "POST",
    body: { status, note },
  }).then((r) => r.settlement);

export type FeedbackItem = {
  id: string;
  category: string;
  message: string;
  contactEmail: string | null;
  createdAt: string;
  nickname: string | null;
};
export const fetchFeedback = () =>
  api<{ feedback: FeedbackItem[] }>("/admin/feedback").then((r) => r.feedback);

// ---------------------------------------------------------------- help center

export const fetchHelp = () => api<HelpContent>("/help");

export const sendFeedback = (input: { category: string; message: string; contactEmail?: string }) =>
  api("/help/feedback", { method: "POST", body: input });

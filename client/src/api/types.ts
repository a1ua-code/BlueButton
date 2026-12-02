// Shapes of the data the server sends. Keep these in sync with the server responses.
// Dates arrive as ISO strings ("2026-11-20T10:00:00.000Z"); use lib/format.ts to display them.

export type Role = "USER" | "ADMIN";
export type PartyStatus = "RECRUITING" | "FULL" | "CLOSED" | "CANCELLED";
export type Availability = "OWNED" | "CAFE" | "SEEKING" | "OTHER";

export type User = {
  id: string;
  email: string;
  nickname: string;
  role: Role;
  emailVerified: boolean;
};

export type Game = {
  id: string;
  name: string;
  minPlayers: number | null;
  maxPlayers: number | null;
};

/** What a party card shows (list, My Parties, bookmarks). */
export type PartySummary = {
  id: string;
  title: string;
  gameName: string;
  capacity: number;
  memberCount: number;
  startAt: string;
  locationName: string;
  region: string | null;
  availability: Availability;
  status: PartyStatus;
  beginnerFriendly: boolean;
  locked: boolean; // password-protected
};

export type PartyMember = {
  id: string;
  nickname: string;
  role: "HOST" | "PARTICIPANT";
  noShow: boolean;
};

export type PartyDetail = PartySummary & {
  description: string | null;
  address: string | null;
  availabilityNote: string | null;
  host: { id: string; nickname: string };
  isMember: boolean;
  isHost: boolean;
  isBookmarked: boolean;
  members?: PartyMember[]; // only present for members
  hiddenByAdmin?: boolean; // only true when an admin hid it (admins only see it then)
};

// ---------------------------------------------------------------- D: chat and settlements

export type ChatMessage = {
  id: number;
  partyId: string;
  type: "USER" | "SYSTEM" | "SETTLEMENT";
  body: string; // "" when deleted, or for a photo without a caption
  imageUrl: string | null;
  createdAt: string;
  deleted: boolean;
  sender: { id: string; nickname: string } | null;
  replyTo: { id: number; body: string; senderNickname: string | null; deleted: boolean } | null;
  mentionIds: string[];
  settlementId: string | null;
};

export type ReadPointer = { userId: string; lastReadId: number };

export type ShareStatus = "UNPAID" | "PAID" | "CONFIRMED";
export type SettlementStatus = "OPEN" | "COMPLETED" | "CANCELLED";

export type SettlementShare = {
  userId: string;
  nickname: string;
  amountKrw: number;
  status: ShareStatus;
  paidAt: string | null;
  confirmedAt: string | null;
  escalatedAt: string | null;
  escalationNote: string | null;
  adminNote: string | null;
  stillMember: boolean; // false = left the party
};

export type Settlement = {
  id: string;
  partyId: string;
  partyTitle: string;
  requester: { id: string; nickname: string };
  item: string;
  totalKrw: number;
  receivingInfo: string; // bank + account number
  receiptImageUrl: string | null;
  status: SettlementStatus;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  lastRemindedAt: string | null;
  shares: SettlementShare[];
  summary: { members: number; confirmed: number; outstandingKrw: number };
};

export type MySettlement = Settlement & { myShare: SettlementShare | null; iAmRequester: boolean };
export type EscalatedSettlement = Settlement & { escalatedShares: SettlementShare[] };

export type SettlementInput = {
  item: string;
  totalKrw: number;
  receivingInfo: string;
  memberIds: string[];
  customAmounts?: { userId: string; amountKrw: number }[];
};

export type HelpContent = {
  faq: { category: string; items: { q: string; a: string }[] }[];
  tour: { title: string; body: string }[];
  rules: string[];
  feedbackCategories: string[];
};

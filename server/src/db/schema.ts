// Database schema for B&B - the single source of truth for all tables.
//
// To change the database:
//   1. Edit this file.
//   2. npm run db:generate   -> writes a new SQL file in server/drizzle/
//   3. npm run db:migrate    -> applies it to your local database
//   4. Commit schema.ts AND the new file in server/drizzle/ together.
// Teammates then only run `npm run db:migrate` after pulling.
//
// Names: write camelCase here; the database columns become snake_case automatically.
// Ownership: each table lists the workstream that owns it. Only the owner's module
// writes to it; other modules call the owner's service functions.
//
// Drizzle docs: https://orm.drizzle.team/docs/sql-schema-declaration
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  uniqueIndex,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------- enums

export const roleEnum = pgEnum("role", ["USER", "ADMIN"]);
export const userStatusEnum = pgEnum("user_status", [
  "ACTIVE",
  "SUSPENDED",
  "BANNED",
  "DEACTIVATED",
  "DELETED", // account withdrawn (FR-08): personal data erased, row kept for history
]);
export const partyStatusEnum = pgEnum("party_status", [
  "RECRUITING",
  "FULL",
  "CLOSED",
  "CANCELLED",
]);
/** SRS FR-31: OWNED = host/participant brings it, CAFE = played at a cafe,
 *  SEEKING = looking for someone to bring it, OTHER = rental etc. (see availabilityNote) */
export const availabilityEnum = pgEnum("availability", ["OWNED", "CAFE", "SEEKING", "OTHER"]);
export const memberRoleEnum = pgEnum("member_role", ["HOST", "PARTICIPANT"]);
/** REMOVED = kicked by the host, cannot rejoin (FR-69) */
export const memberStateEnum = pgEnum("member_state", ["ACTIVE", "LEFT", "REMOVED"]);
export const attendanceIncidentEnum = pgEnum("attendance_incident", ["NO_SHOW", "LATE_CANCEL"]);
/** A participant's request to remove a no-show penalty (they did attend). */
export const penaltyAppealStatusEnum = pgEnum("penalty_appeal_status", ["OPEN", "ACCEPTED", "REJECTED"]);
export const videoModerationEnum = pgEnum("video_moderation_status", ["AUTO", "APPROVED", "HIDDEN"]);
export const messageTypeEnum = pgEnum("message_type", ["USER", "SYSTEM", "SETTLEMENT"]);
export const settlementStatusEnum = pgEnum("settlement_status", ["OPEN", "COMPLETED", "CANCELLED"]);
export const shareStatusEnum = pgEnum("share_status", ["UNPAID", "PAID", "CONFIRMED"]);
export const reportTargetEnum = pgEnum("report_target", ["PARTY", "USER", "MESSAGE", "VIDEO"]);
export const reportStatusEnum = pgEnum("report_status", ["OPEN", "RESOLVED", "DISMISSED"]);

export type PartyStatus = (typeof partyStatusEnum.enumValues)[number];
export type Availability = (typeof availabilityEnum.enumValues)[number];
export type Role = (typeof roleEnum.enumValues)[number];

// ---------------------------------------------------------------- A: identity

/** Owner: A */
export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull().unique(),
  passwordHash: text().notNull(),
  nickname: varchar({ length: 20 }).notNull().unique(),
  bio: text(),
  profileImageUrl: text(),
  role: roleEnum().notNull().default("USER"),
  status: userStatusEnum().notNull().default("ACTIVE"),
  emailVerifiedAt: timestamp({ withTimezone: true }),
  ageConfirmedAt: timestamp({ withTimezone: true }).notNull(), // FR-03
  termsAcceptedAt: timestamp({ withTimezone: true }).notNull(), // FR-04
  failedLoginCount: integer().notNull().default(0),
  lockedUntil: timestamp({ withTimezone: true }),
  deletedAt: timestamp({ withTimezone: true }),
  /** Optional emails the user agreed to (FR-25). Security emails are always sent. */
  emailPrefs: jsonb()
    .$type<EmailPrefs>()
    .notNull()
    .default({ partyUpdates: true }),
  createdAt: createdAt(),
});

export type EmailPrefs = {
  /** Party changed, cancelled or got a new host (FR-23). */
  partyUpdates: boolean;
};

/** Owner: A. One row per logged-in browser; the id is the random value in the cookie. */
export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

/** Owner: A */
export const reports = pgTable(
  "reports",
  {
    id: uuid().primaryKey().defaultRandom(),
    reporterId: uuid()
      .notNull()
      .references(() => users.id),
    targetType: reportTargetEnum().notNull(),
    targetId: text().notNull(),
    reason: text().notNull(),
    detail: text(),
    status: reportStatusEnum().notNull().default("OPEN"),
    resolution: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.status, t.createdAt)],
);

/** Owner: A. Append-only log of what users do: searches, views, joins, status changes (FR-136).
 *  Statistics (FR-142 to FR-146) are computed from it. */
export const activityLog = pgTable(
  "activity_log",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid().references(() => users.id, { onDelete: "set null" }), // null for guests/system
    eventType: text().notNull(), // e.g. "party.view", "member.joined", "party.status_changed"
    partyId: uuid(), // no foreign key: keep the log even if the party is deleted
    meta: jsonb().$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.eventType, t.createdAt),
    index().on(t.userId, t.createdAt),
    index().on(t.partyId),
  ],
);

/** Owner: A. One-time links for email verification and password reset (FR-06, FR-20).
 *  Only a SHA-256 hash of the token is stored; the token itself exists only in the email. */
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text().$type<"VERIFY" | "RESET">().notNull(),
    tokenHash: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.type)],
);

/** Owner: A. Every email the system tried to send and whether it worked (FR-26). */
export const emailLog = pgTable(
  "email_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid().references(() => users.id, { onDelete: "set null" }),
    toAddress: text().notNull(),
    template: text().notNull(),
    subject: text().notNull(),
    status: text().$type<"QUEUED" | "SENT" | "FAILED">().notNull().default("QUEUED"),
    attempts: integer().notNull().default(0),
    error: text(),
    /** Only filled in development (console mode) so you can open links without a mail server. */
    devBody: text(),
    createdAt: createdAt(),
    sentAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.createdAt), index().on(t.userId)],
);

/** Owner: A. System settings changed by admins without a code change (FR-16). */
export const settings = pgTable("settings", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------- B: parties

/** Owner: B. Predefined game list (FR-30); admins add games without code changes (NFR-22). */
export const games = pgTable("games", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull().unique(),
  minPlayers: integer(),
  maxPlayers: integer(),
});

/** Owner: B. YouTube metadata only; no video content (FR-130-134). */
export const gameVideos = pgTable("game_videos", {
  id: uuid().primaryKey().defaultRandom(),
  gameKey: text().notNull(), // catalog UUID or normalized custom name
  gameId: uuid().references(() => games.id, { onDelete: "set null" }),
  youtubeId: varchar({ length: 11 }).notNull(),
  title: text().notNull(),
  channel: text().notNull(),
  url: text().notNull(),
  thumbnail: text().notNull(),
  duration: text(), // ISO 8601 (PT...)
  language: varchar({ length: 10 }).notNull().default("unknown"),
  moderationStatus: videoModerationEnum().notNull().default("AUTO"),
  pinned: boolean().notNull().default(false),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("game_videos_game_key_youtube_id_uq").on(t.gameKey, t.youtubeId),
  index("game_videos_game_status_idx").on(t.gameKey, t.moderationStatus),
]);

/** Owner: B (create/edit/status/cancel). C updates memberCount/status inside join/leave. */
export const parties = pgTable(
  "parties",
  {
    id: uuid().primaryKey().defaultRandom(),
    hostId: uuid()
      .notNull()
      .references(() => users.id),
    title: varchar({ length: 20 }).notNull(), // FR-32: 1-20 characters
    gameId: uuid().references(() => games.id),
    gameName: text().notNull(), // copy of the game's name, or a custom name not in the list
    capacity: integer().notNull(), // includes the host
    startAt: timestamp({ withTimezone: true }).notNull(),
    locationName: text().notNull(),
    address: text(),
    region: text(),
    lat: doublePrecision(),
    lng: doublePrecision(),
    availability: availabilityEnum().notNull(),
    availabilityNote: text(),
    description: text(),
    beginnerFriendly: boolean().notNull().default(false),
    passwordHash: text(), // null = no password
    status: partyStatusEnum().notNull().default("RECRUITING"),
    memberCount: integer().notNull().default(0), // kept in sync by join/leave transactions
    cancelledAt: timestamp({ withTimezone: true }),
    hiddenByAdminAt: timestamp({ withTimezone: true }), // A: admin hid it from everyone (FR-14)
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index().on(t.status, t.startAt),
    index().on(t.hostId),
    // Safety net: the database itself refuses a party with more members than seats (NFR-05).
    check("parties_capacity_check", sql`${t.capacity} >= 2`),
    check("parties_member_count_check", sql`${t.memberCount} BETWEEN 0 AND ${t.capacity}`),
  ],
);

// ---------------------------------------------------------------- C: participation

/** Owner: C */
export const partyMembers = pgTable(
  "party_members",
  {
    partyId: uuid()
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    role: memberRoleEnum().notNull().default("PARTICIPANT"),
    state: memberStateEnum().notNull().default("ACTIVE"),
    joinedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp({ withTimezone: true }),
    noShow: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.userId] }), index().on(t.userId, t.state)],
);

/** Owner: C */
export const bookmarks = pgTable(
  "bookmarks",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    partyId: uuid()
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.partyId] })],
);

/** Owner: C. A hidden party is excluded from this user's browsing results. */
export const hiddenParties = pgTable(
  "hidden_parties",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    partyId: uuid()
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.partyId] })],
);

/** Owner B. Duration and escalation history are kept even after expiry. */
export const attendanceSuspensions = pgTable("attendance_suspensions", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid().notNull().references(() => users.id),
  level: integer().notNull(),
  durationDays: integer().notNull(),
  startsAt: timestamp({ withTimezone: true }).notNull(),
  endsAt: timestamp({ withTimezone: true }).notNull(),
  createdAt: createdAt(),
  revokedAt: timestamp({ withTimezone: true }),
  revokedById: uuid().references(() => users.id),
}, (t) => [index("attendance_ban_user_start_idx").on(t.userId, t.startsAt)]);

/** Owner B. Points use half-unit integers: late cancellation=1, no-show=2. */
export const attendanceIncidents = pgTable("attendance_incidents", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid().notNull().references(() => users.id),
  // Keep historical penalties even when a pre-start party is deleted.
  partyId: uuid().references(() => parties.id, { onDelete: "set null" }),
  partyTitle: text().notNull(),
  partyStartAt: timestamp({ withTimezone: true }).notNull(),
  type: attendanceIncidentEnum().notNull(),
  pointsHalfUnits: integer().notNull(),
  occurredAt: timestamp({ withTimezone: true }).notNull(),
  createdAt: createdAt(),
  appliedSuspensionId: uuid().references(() => attendanceSuspensions.id, { onDelete: "set null" }),
  revokedAt: timestamp({ withTimezone: true }),
  revokedById: uuid().references(() => users.id),
  reviewReason: text(),
}, (t) => [
  uniqueIndex("attendance_one_incident_type_per_party").on(t.userId, t.partyId, t.type),
  index("attendance_user_occurred_idx").on(t.userId, t.occurredAt),
]);

/** Owner B. A user disputes a no-show penalty; an admin accepts (penalty removed) or rejects it.
 *  At most one appeal per penalty. */
export const penaltyAppeals = pgTable("penalty_appeals", {
  id: uuid().primaryKey().defaultRandom(),
  incidentId: uuid().notNull().references(() => attendanceIncidents.id, { onDelete: "cascade" }),
  userId: uuid().notNull().references(() => users.id),
  message: text().notNull(),
  status: penaltyAppealStatusEnum().notNull().default("OPEN"),
  adminNote: text(),
  createdAt: createdAt(),
  resolvedAt: timestamp({ withTimezone: true }),
  resolvedById: uuid().references(() => users.id),
}, (t) => [
  uniqueIndex("penalty_appeal_one_per_incident").on(t.incidentId),
  index("penalty_appeal_status_idx").on(t.status, t.createdAt),
]);

// ---------------------------------------------------------------- D: chat and settlements

/** Owner: D. senderId is null for system messages. */
export const messages = pgTable(
  "messages",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    partyId: uuid()
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    senderId: uuid().references(() => users.id),
    type: messageTypeEnum().notNull().default("USER"),
    body: text().notNull(), // "" for an image without a caption
    imageUrl: text(), // FR-97
    replyToId: integer(), // FR-105 (reply to an earlier message in the same party)
    settlementId: uuid(), // type SETTLEMENT: the settlement card this message shows (FR-110)
    deletedAt: timestamp({ withTimezone: true }), // FR-101: soft delete
    createdAt: createdAt(),
  },
  (t) => [index().on(t.partyId, t.id)],
);

/** Owner: D. Read pointer per member, for unread counts and "not read by N" (FR-100). */
export const messageReads = pgTable(
  "message_reads",
  {
    partyId: uuid()
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadId: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.userId] })],
);

/** Owner: D. Who was @mentioned in a message (FR-102). */
export const messageMentions = pgTable(
  "message_mentions",
  {
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] }), index().on(t.userId)],
);

/** Owner: D. Per-party chat settings of a member, e.g. muted notifications (FR-94). */
export const chatPrefs = pgTable(
  "chat_prefs",
  {
    partyId: uuid()
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    muted: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.userId] })],
);

/** Owner: D. Which start time the 2-hour reminder was already posted for (FR-108).
 *  If the host moves the start time, the reminder is posted again for the new time. */
export const partyReminders = pgTable("party_reminders", {
  partyId: uuid()
    .primaryKey()
    .references(() => parties.id, { onDelete: "cascade" }),
  startAt: timestamp({ withTimezone: true }).notNull(),
  sentAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Owner: D */
export const settlements = pgTable(
  "settlements",
  {
    id: uuid().primaryKey().defaultRandom(),
    partyId: uuid()
      .notNull()
      .references(() => parties.id, { onDelete: "cascade" }),
    requesterId: uuid()
      .notNull()
      .references(() => users.id),
    item: text().notNull(),
    totalKrw: integer().notNull(),
    /** Where to send the money, e.g. "Kakao Bank 3333-01-1234567 (Alice)". No real payments (FR-115). */
    receivingInfo: text().notNull(),
    receiptImageUrl: text(), // FR-122
    status: settlementStatusEnum().notNull().default("OPEN"),
    lastRemindedAt: timestamp({ withTimezone: true }), // FR-119
    completedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index().on(t.partyId), check("settlements_total_check", sql`${t.totalKrw} > 0`)],
);

/** Owner: D */
export const settlementShares = pgTable(
  "settlement_shares",
  {
    settlementId: uuid()
      .notNull()
      .references(() => settlements.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    amountKrw: integer().notNull(),
    status: shareStatusEnum().notNull().default("UNPAID"),
    paidAt: timestamp({ withTimezone: true }),
    confirmedAt: timestamp({ withTimezone: true }),
    /** Client decision: a member who leaves without paying is handled by an admin.
     *  The requester "asks an admin for help"; the admin then settles the share. */
    escalatedAt: timestamp({ withTimezone: true }),
    escalationNote: text(),
    adminNote: text(),
    resolvedByAdminId: uuid().references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.settlementId, t.userId] }), index().on(t.userId)],
);

/** Owner: D. Feedback sent from the help center (FR-149). userId is null for guests. */
export const feedback = pgTable("feedback", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid().references(() => users.id, { onDelete: "set null" }),
  category: text().notNull(),
  message: text().notNull(),
  contactEmail: text(),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- relations
/** Persistent in-app inbox, independent of email preferences and chat read state. */
export const notifications = pgTable("notifications", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text().notNull(),
  title: text().notNull(),
  body: text().notNull(),
  href: text().notNull(),
  readAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index().on(t.userId, t.createdAt), index().on(t.userId, t.readAt)]);

// These let you load related rows in one call, e.g.
//   db.query.parties.findFirst({ where: eq(parties.id, id), with: { host: true } })

export const usersRelations = relations(users, ({ many }) => ({
  hostedParties: many(parties),
  memberships: many(partyMembers),
}));

export const partiesRelations = relations(parties, ({ one, many }) => ({
  host: one(users, { fields: [parties.hostId], references: [users.id] }),
  game: one(games, { fields: [parties.gameId], references: [games.id] }),
  members: many(partyMembers),
  messages: many(messages),
}));

export const partyMembersRelations = relations(partyMembers, ({ one }) => ({
  party: one(parties, { fields: [partyMembers.partyId], references: [parties.id] }),
  user: one(users, { fields: [partyMembers.userId], references: [users.id] }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  party: one(parties, { fields: [messages.partyId], references: [parties.id] }),
  sender: one(users, { fields: [messages.senderId], references: [users.id] }),
}));

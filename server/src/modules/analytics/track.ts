// Activity tracking (SRS FR-136). OWNER: A
//
//   track("party.view", { userId, partyId });
//
// Writes one row to activity_log. It never throws and never slows down the request:
// a failed log line must not break a user's action.
//
// Most events are recorded automatically:
//  - domain events (party created, member joined/left, status changes, cancellations) - see
//    registerActivityListeners() below
//  - searches and party views - see trackRequests() (Express middleware)
import type { NextFunction, Request, Response } from "express";
import { activityLog, db } from "../../db";
import { events } from "../../events";

export function track(
  eventType: string,
  data: { userId?: string | null; partyId?: string | null; meta?: Record<string, unknown> } = {},
) {
  db.insert(activityLog)
    .values({
      eventType,
      userId: data.userId ?? null,
      partyId: data.partyId ?? null,
      meta: data.meta ?? null,
    })
    .catch((err) => console.error("[track] could not write activity log:", err));
}

/** Logs every domain event emitted by other modules. Called once at startup. */
export function registerActivityListeners() {
  events.on("party.created", (e) =>
    track("party.created", { userId: e.hostId, partyId: e.partyId }),
  );
  events.on("party.updated", (e) =>
    track("party.updated", { partyId: e.partyId, meta: { changes: e.changes } }),
  );
  events.on("party.cancelled", (e) =>
    track("party.cancelled", { userId: e.byUserId, partyId: e.partyId }),
  );
  events.on("party.status_changed", (e) =>
    track("party.status_changed", { partyId: e.partyId, meta: { from: e.from, to: e.to } }),
  );
  events.on("member.joined", (e) =>
    track("member.joined", { userId: e.userId, partyId: e.partyId }),
  );
  events.on("member.left", (e) =>
    track("member.left", { userId: e.userId, partyId: e.partyId, meta: { removed: e.removed } }),
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Express middleware: records party searches (GET /api/parties with filters) and party
 * page views (GET /api/parties/:id) after a successful response.
 */
export function trackRequests(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" && req.path.startsWith("/api/parties")) {
    res.on("finish", () => {
      if (res.statusCode >= 400) return;
      const rest = req.path.slice("/api/parties".length).replace(/^\//, "");
      const userId = req.user?.id ?? null;
      if (rest === "") {
        const filters = Object.fromEntries(Object.entries(req.query).filter(([k]) => k !== "page"));
        if (Object.keys(filters).length > 0) track("party.search", { userId, meta: { filters } });
      } else if (UUID.test(rest)) {
        track("party.view", { userId, partyId: rest });
      }
    });
  }
  next();
}

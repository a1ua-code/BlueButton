// Builds the Express app: middleware first, then each module's routes, then error handling.
// To add a module: create src/modules/<name>/routes.ts and mount its router here.
import { existsSync } from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express from "express";
import { notFound } from "./lib/errors";
import { notificationsRouter } from "./modules/notifications/routes";
import { loadUser, requireAdmin, requireVerifiedForChanges } from "./middleware/auth";
import { errorHandler } from "./middleware/error";
import { adminRouter } from "./modules/admin/routes";
import { trackRequests } from "./modules/analytics/track";
import { authRouter } from "./modules/auth/routes";
import { chatMeRouter, chatRouter } from "./modules/chat/routes";
import { uploadDir } from "./modules/chat/uploads";
import { feedbackAdminRouter, helpRouter } from "./modules/help/routes";
import { gamesRouter, partiesHostRouter } from "./modules/parties/routes";
import { placesRouter } from "./modules/places/routes";
import { adminVideosRouter, gameVideosRouter, partyVideosRouter } from "./modules/videos/routes";
import { meRouter, partiesPublicRouter } from "./modules/participation/routes";
import { reportsRouter } from "./modules/reports/routes";
import { getSettings } from "./modules/settings/service";
import { profileRouter, usersRouter } from "./modules/users/routes";
import {
  partySettlementsRouter,
  settlementsAdminRouter,
  settlementsMeRouter,
  settlementsRouter,
} from "./modules/settlements/routes";

export function createApp() {
  const app = express();

  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(loadUser); // sets req.user when a valid session cookie is present
  app.use(trackRequests); // logs party searches and views for statistics (A)

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Public settings the client needs (time zone, announcement banner). A
  app.get("/api/settings", async (_req, res) => {
    const { timeZone, announcement } = await getSettings();
    res.json({ settings: { timeZone, announcement } });
  });

  // Uploaded chat photos and receipts (random file names, EXIF removed). D
  app.use("/uploads", express.static(uploadDir, { maxAge: "7d", index: false }));

  // Unconfirmed accounts can browse but not create, join, bookmark, chat or settle (FR-20, D8). A
  app.use(["/api/parties", "/api/settlements", "/api/me/bookmarks", "/api/me/settlements"], requireVerifiedForChanges);

  app.use("/api/auth", authRouter); //                A
  app.use("/api/admin/settlements", requireAdmin, settlementsAdminRouter); // D
  app.use("/api/admin/feedback", requireAdmin, feedbackAdminRouter); //       D
  app.use("/api/admin", requireAdmin, adminRouter); // A
  app.use("/api/me", profileRouter); //               A  profile, deactivate, delete
  app.use("/api/me/notifications", notificationsRouter);
  app.use("/api/users", usersRouter); //              A  public profiles
  app.use("/api/reports", reportsRouter); //          A
  app.use("/api/admin/videos", requireAdmin, adminVideosRouter); // B: moderation API for A UI
  app.use("/api/games", gamesRouter); //              B
  app.use("/api/games", gameVideosRouter); //        B: catalog video metadata
  app.use("/api/places", placesRouter); //           B  Kakao cafe search
  app.use("/api/parties", partiesHostRouter); //      B  create / status / cancel
  app.use("/api/parties", partyVideosRouter); //     B  rule videos for party game
  app.use("/api/parties", partiesPublicRouter); //    C  list / detail / join / leave
  app.use("/api/parties", chatRouter); //             D  messages
  app.use("/api/parties", partySettlementsRouter); // D  settlements of a party
  app.use("/api/settlements", settlementsRouter); //  D
  app.use("/api/help", helpRouter); //                D  FAQ, tour, feedback
  app.use("/api/me/chat", chatMeRouter); //           D  unread counts
  app.use("/api/me/settlements", settlementsMeRouter); // D
  app.use("/api/me", meRouter); //                    C  my parties

  app.use("/api", () => {
    throw notFound("API route");
  });

  // In production, the server also serves the built React app (client/dist).
  const clientDist = path.resolve(import.meta.dirname, "../../client/dist");
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api|\/socket\.io|\/uploads).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  app.use(errorHandler);
  return app;
}

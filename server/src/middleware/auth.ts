// Login handling shared by every module. OWNER: A
//
//   router.post("/", requireUser, handler)    -> 401 unless logged in; req.user is set
//   router.get("/", requireAdmin, handler)    -> 403 unless an admin
//
// Inside a handler, `currentUser(req)` returns the logged-in user (never undefined
// after requireUser has run).
import type { NextFunction, Request, Response } from "express";
import type { Role } from "../db/schema";
import { AppError, forbidden, unauthorized } from "../lib/errors";
import { findUserBySession, SESSION_COOKIE } from "../modules/auth/service";

export type AuthUser = {
  id: string;
  email: string;
  nickname: string;
  role: Role;
  /** True once the user clicked the link in the confirmation email (FR-20). */
  emailVerified: boolean;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Runs on every request: if the session cookie is valid, puts the user on req.user. */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const sessionId = req.cookies?.[SESSION_COOKIE];
  if (sessionId) {
    const user = await findUserBySession(sessionId);
    if (user) req.user = user;
  }
  next();
}

export function requireUser(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) throw unauthorized();
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) throw unauthorized();
  if (req.user.role !== "ADMIN") throw forbidden("Admins only.");
  next();
}

/**
 * Admin accounts are for moderation only: they cannot use the app as a player
 * (create, join, bookmark or hide parties, appeal penalties). Put after requireUser.
 */
export function forbidAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role === "ADMIN") {
    throw new AppError(
      403,
      "ADMIN_NOT_PLAYER",
      "Admin accounts are for moderation only and can't create, join or bookmark parties. Use a regular account to play.",
    );
  }
  next();
}

/** The logged-in user. Use only in handlers protected by requireUser. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

/**
 * Blocks changes (create, join, bookmark, chat, settle...) until the email is confirmed
 * (FR-20, SDD decision D8). Reading is always allowed, so new users can look around.
 * Mounted in app.ts in front of the party, chat and settlement routes.
 */
export function requireVerifiedForChanges(req: Request, _res: Response, next: NextFunction) {
  const reading = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
  if (!reading && req.user && !req.user.emailVerified && req.user.role !== "ADMIN") {
    throw new AppError(
      403,
      "EMAIL_NOT_VERIFIED",
      "Please confirm your email first. We sent you a link - you can resend it from the banner at the top.",
    );
  }
  next();
}

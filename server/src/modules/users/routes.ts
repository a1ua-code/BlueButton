// /api/me/profile, /api/me/deactivate, /api/me/delete, /api/users/:id  OWNER: A
import { Router } from "express";
import { z } from "zod";
import { SESSION_COOKIE } from "../auth/service";
import { param } from "../../lib/params";
import { parse } from "../../lib/validate";
import { currentUser, requireUser } from "../../middleware/auth";
import * as users from "./service";

export const profileRouter = Router(); // mounted at /api/me
export const usersRouter = Router(); //   mounted at /api/users

const profileSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(2, "At least 2 characters.")
    .max(20, "At most 20 characters.")
    .optional(),
  bio: z.string().trim().max(300, "At most 300 characters.").nullable().optional(),
});

const passwordSchema = z.object({ password: z.string().min(1, "Enter your password.") });

profileRouter.get("/profile", requireUser, async (req, res) => {
  res.json({ profile: await users.getMyProfile(currentUser(req)) });
});

profileRouter.patch("/profile", requireUser, async (req, res) => {
  const input = parse(profileSchema, req.body);
  res.json({ profile: await users.updateProfile(currentUser(req), input) });
});

profileRouter.patch("/email-preferences", requireUser, async (req, res) => {
  const prefs = parse(z.object({ partyUpdates: z.boolean() }).partial(), req.body);
  res.json({ emailPrefs: await users.updateEmailPrefs(currentUser(req), prefs) });
});

profileRouter.post("/deactivate", requireUser, async (req, res) => {
  const { password } = parse(passwordSchema, req.body);
  await users.deactivateAccount(currentUser(req), password);
  res.clearCookie(SESSION_COOKIE);
  res.status(204).end();
});

profileRouter.post("/delete", requireUser, async (req, res) => {
  const { password } = parse(passwordSchema, req.body);
  await users.deleteAccount(currentUser(req), password);
  res.clearCookie(SESSION_COOKIE);
  res.status(204).end();
});

// Public profile - guests may view it too (host info on party pages, FR-83).
usersRouter.get("/:id", async (req, res) => {
  res.json({ user: await users.getPublicProfile(param(req, "id")) });
});

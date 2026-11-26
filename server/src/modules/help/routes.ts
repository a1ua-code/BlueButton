// Help center. OWNER: D  (SRS FR-147 to FR-149)
//
//   GET  /api/help                 FAQ, guided tour steps and rules (guests allowed)
//   POST /api/help/feedback        { category, message, contactEmail? } (guests allowed)
//   GET  /api/admin/feedback       latest feedback (admins only)
import { desc, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db, feedback, users } from "../../db";
import { parse } from "../../lib/validate";
import { FAQ, RULES, TOUR_STEPS } from "./content";

export const helpRouter = Router();
export const feedbackAdminRouter = Router();

export const FEEDBACK_CATEGORIES = ["Bug", "Idea", "Question", "Other"] as const;

helpRouter.get("/", (_req, res) => {
  res.json({ faq: FAQ, tour: TOUR_STEPS, rules: RULES, feedbackCategories: FEEDBACK_CATEGORIES });
});

const feedbackBody = z.object({
  category: z.enum(FEEDBACK_CATEGORIES, { message: "Choose a category." }),
  message: z
    .string()
    .trim()
    .min(5, "Write at least a few words.")
    .max(2000, "At most 2000 characters."),
  contactEmail: z
    .union([z.literal(""), z.string().trim().email("Enter a valid email address.")])
    .optional(),
});

helpRouter.post("/feedback", async (req, res) => {
  const body = parse(feedbackBody, req.body);
  await db.insert(feedback).values({
    userId: req.user?.id ?? null,
    category: body.category,
    message: body.message,
    contactEmail: body.contactEmail || req.user?.email || null,
  });
  res.status(201).json({ ok: true });
});

feedbackAdminRouter.get("/", async (_req, res) => {
  const rows = await db
    .select({
      id: feedback.id,
      category: feedback.category,
      message: feedback.message,
      contactEmail: feedback.contactEmail,
      createdAt: feedback.createdAt,
      nickname: users.nickname,
    })
    .from(feedback)
    .leftJoin(users, eq(users.id, feedback.userId))
    .orderBy(desc(feedback.createdAt))
    .limit(100);
  res.json({ feedback: rows });
});

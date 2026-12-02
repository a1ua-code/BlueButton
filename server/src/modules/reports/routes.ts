// POST /api/reports  OWNER: A  (the admin side lives in modules/admin/routes.ts)
import { Router } from "express";
import { z } from "zod";
import { parse } from "../../lib/validate";
import { currentUser, requireUser } from "../../middleware/auth";
import { createReport, REPORT_REASONS, REPORT_TARGETS } from "./service";

export const reportsRouter = Router();

const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.string().min(1).max(100),
  reason: z.enum(REPORT_REASONS, "Choose a reason."),
  detail: z.string().trim().max(500, "At most 500 characters.").optional(),
});

reportsRouter.post("/", requireUser, async (req, res) => {
  const input = parse(reportSchema, req.body);
  const report = await createReport(currentUser(req), input);
  res.status(201).json({ report });
});

// Settlement endpoints. OWNER: D  (SRS FR-109 to FR-122)
//
//   GET    /api/parties/:id/settlements                 list (members)            FR-117
//   POST   /api/parties/:id/settlements                 create                    FR-109-111, 118
//   GET    /api/settlements/:sid                        one settlement
//   PATCH  /api/settlements/:sid                        edit (requester)          FR-116
//   POST   /api/settlements/:sid/cancel                 cancel (requester)        FR-116
//   POST   /api/settlements/:sid/receipt                receipt photo (multipart "image")  FR-122
//   POST   /api/settlements/:sid/shares/:uid/status     { status }                FR-112-114
//   POST   /api/settlements/:sid/remind                 remind unpaid members     FR-119
//   POST   /api/settlements/:sid/shares/:uid/escalate   { note } ask an admin for help
//   GET    /api/me/settlements?partyId=                 my open settlements       FR-120
//   GET    /api/admin/settlements?all=true              admin queue
//   POST   /api/admin/settlements/:sid/shares/:uid      { status, note } admin resolves
import { Router } from "express";
import { z } from "zod";
import { param } from "../../lib/params";
import { parse } from "../../lib/validate";
import { currentUser, requireUser } from "../../middleware/auth";
import { readImage, saveImage } from "../chat/uploads";
import * as service from "./service";
import { MAX_TOTAL_KRW } from "./split";

export const partySettlementsRouter = Router(); // mounted at /api/parties
export const settlementsRouter = Router(); //      mounted at /api/settlements
export const settlementsMeRouter = Router(); //    mounted at /api/me/settlements
export const settlementsAdminRouter = Router(); // mounted at /api/admin/settlements (admins only)

const shareStatus = z.enum(["UNPAID", "PAID", "CONFIRMED"]);

const settlementBody = z.object({
  item: z.string().trim().min(1, "Enter what the money was for.").max(50, "At most 50 characters."),
  totalKrw: z.coerce
    .number({ message: "Enter the total amount." })
    .int("Use whole won (no decimals).")
    .min(1, "The total must be at least 1 KRW.")
    .max(MAX_TOTAL_KRW, `At most ${MAX_TOTAL_KRW.toLocaleString("en-US")} KRW.`),
  receivingInfo: z
    .string()
    .trim()
    .min(1, "Enter where to send the money (bank and account number).")
    .max(100, "At most 100 characters."),
  memberIds: z.array(z.string().uuid()).default([]),
  customAmounts: z
    .array(z.object({ userId: z.string().uuid(), amountKrw: z.coerce.number().int().min(0) }))
    .optional(),
});

// ---------------------------------------------------------------- party scoped

partySettlementsRouter.get("/:id/settlements", requireUser, async (req, res) => {
  res.json({ settlements: await service.listForParty(param(req, "id"), currentUser(req)) });
});

partySettlementsRouter.post("/:id/settlements", requireUser, async (req, res) => {
  const body = parse(settlementBody, req.body);
  const settlement = await service.createSettlement(param(req, "id"), currentUser(req), body);
  res.status(201).json({ settlement });
});

// ---------------------------------------------------------------- one settlement

settlementsRouter.get("/:sid", requireUser, async (req, res) => {
  res.json({ settlement: await service.getOne(param(req, "sid"), currentUser(req)) });
});

settlementsRouter.patch("/:sid", requireUser, async (req, res) => {
  const body = parse(settlementBody, req.body);
  res.json({
    settlement: await service.updateSettlement(param(req, "sid"), currentUser(req), body),
  });
});

settlementsRouter.post("/:sid/cancel", requireUser, async (req, res) => {
  res.json({ settlement: await service.cancelSettlement(param(req, "sid"), currentUser(req)) });
});

settlementsRouter.post("/:sid/receipt", requireUser, readImage, async (req, res) => {
  // Check permission before saving the file.
  await service.getOne(param(req, "sid"), currentUser(req));
  const url = await saveImage(req.file);
  res.json({ settlement: await service.setReceipt(param(req, "sid"), currentUser(req), url) });
});

settlementsRouter.post("/:sid/shares/:uid/status", requireUser, async (req, res) => {
  const { status } = parse(z.object({ status: shareStatus }), req.body);
  const settlement = await service.setShareStatus(
    param(req, "sid"),
    param(req, "uid"),
    currentUser(req),
    status,
  );
  res.json({ settlement });
});

settlementsRouter.post("/:sid/remind", requireUser, async (req, res) => {
  res.json(await service.remindUnpaid(param(req, "sid"), currentUser(req)));
});

settlementsRouter.post("/:sid/shares/:uid/escalate", requireUser, async (req, res) => {
  const { note } = parse(
    z.object({ note: z.string().trim().min(1, "Tell the admin what happened.").max(500) }),
    req.body,
  );
  const settlement = await service.escalateShare(
    param(req, "sid"),
    param(req, "uid"),
    currentUser(req),
    note,
  );
  res.json({ settlement });
});

// ---------------------------------------------------------------- me

settlementsMeRouter.get("/", requireUser, async (req, res) => {
  const partyId = typeof req.query.partyId === "string" ? req.query.partyId : undefined;
  res.json({ settlements: await service.mySettlements(currentUser(req), partyId) });
});

// ---------------------------------------------------------------- admin

settlementsAdminRouter.get("/", async (req, res) => {
  res.json({ settlements: await service.listEscalated(req.query.all === "true") });
});

settlementsAdminRouter.post("/:sid/shares/:uid", async (req, res) => {
  const body = parse(
    z.object({ status: shareStatus, note: z.string().trim().min(1, "Add a short note.").max(500) }),
    req.body,
  );
  const settlement = await service.adminResolveShare(
    param(req, "sid"),
    param(req, "uid"),
    currentUser(req),
    body,
  );
  res.json({ settlement });
});

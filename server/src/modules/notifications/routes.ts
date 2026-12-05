import { Router } from "express";
import { z } from "zod";
import { parse } from "../../lib/validate";
import { param } from "../../lib/params";
import { currentUser, requireUser } from "../../middleware/auth";
import * as inbox from "./service";

export const notificationsRouter = Router();
notificationsRouter.use(requireUser);
notificationsRouter.get("/", async (req, res) => {
  const query = parse(
    z.object({
      page: z.coerce.number().int().min(1).default(1),
      unread: z.enum(["true", "false"]).optional(),
    }),
    req.query,
  );
  res.json(await inbox.listNotifications(currentUser(req).id, query.page, query.unread === "true"));
});
notificationsRouter.get("/unread-count", async (req, res) => {
  res.json({ count: await inbox.unreadCount(currentUser(req).id) });
});
notificationsRouter.post("/read-all", async (req, res) => {
  await inbox.markRead(currentUser(req).id);
  res.sendStatus(204);
});
notificationsRouter.post("/:id/read", async (req, res) => {
  const id = parse(z.string().uuid(), param(req, "id"));
  await inbox.markRead(currentUser(req).id, id);
  res.sendStatus(204);
});

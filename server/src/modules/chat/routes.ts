// Chat REST endpoints. OWNER: D
// Sending text happens over the socket (socket.ts); history, images and settings over HTTP.
//
//   GET  /api/parties/:id/messages?before=&after=&q=&limit=   history, paging, search (FR-90, 91, 105)
//   POST /api/parties/:id/messages/images   (multipart "image", optional "body", "replyToId")  FR-97
//   GET  /api/parties/:id/chat/state        my mute setting + everyone's read pointers (FR-94, 100)
//   POST /api/parties/:id/chat/mute         { muted }   (FR-94)
//   GET  /api/me/chat/unread                unread counts per party (FR-100)
import { Router } from "express";
import { z } from "zod";
import { param } from "../../lib/params";
import { parse } from "../../lib/validate";
import { currentUser, requireUser } from "../../middleware/auth";
import {
  assertMember,
  getMuted,
  listMessages,
  listChats,
  readPointers,
  sendMessage,
  setMuted,
  unreadCounts,
} from "./service";
import { broadcastMessage } from "./socket";
import { readImage, saveImage } from "./uploads";

export const chatRouter = Router();
export const chatMeRouter = Router();

chatMeRouter.get("/", requireUser, async (req, res) => {
  res.json(await listChats(currentUser(req).id));
});

const historyQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  after: z.coerce.number().int().min(0).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

chatRouter.get("/:id/messages", requireUser, async (req, res) => {
  const partyId = param(req, "id");
  await assertMember(partyId, currentUser(req).id); // re-checked on every request (FR-92)
  res.json(await listMessages(partyId, parse(historyQuery, req.query)));
});

chatRouter.post("/:id/messages/images", requireUser, readImage, async (req, res) => {
  const partyId = param(req, "id");
  const user = currentUser(req);
  await assertMember(partyId, user.id); // check before saving anything to disk
  const imageUrl = await saveImage(req.file);
  const message = await sendMessage(partyId, user, {
    body: req.body?.body ?? "",
    replyToId: req.body?.replyToId ? Number(req.body.replyToId) : undefined,
    imageUrl,
  });
  await broadcastMessage(message);
  res.status(201).json({ message });
});

chatRouter.get("/:id/chat/state", requireUser, async (req, res) => {
  const partyId = param(req, "id");
  const user = currentUser(req);
  await assertMember(partyId, user.id);
  const [muted, reads] = await Promise.all([getMuted(partyId, user.id), readPointers(partyId)]);
  res.json({ muted, reads });
});

chatRouter.post("/:id/chat/mute", requireUser, async (req, res) => {
  const partyId = param(req, "id");
  const user = currentUser(req);
  await assertMember(partyId, user.id);
  const { muted } = parse(z.object({ muted: z.boolean() }), req.body);
  res.json(await setMuted(partyId, user.id, muted));
});

chatMeRouter.get("/unread", requireUser, async (req, res) => {
  res.json(await unreadCounts(currentUser(req).id));
});

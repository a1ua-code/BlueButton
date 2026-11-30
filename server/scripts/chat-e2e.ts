// End-to-end check of Part D (chat, settlements, help) against a running server.
//
// Run:  npm run db:seed && npm run dev   (in one terminal)
//       npm run test:chat -w server      (in another)
//
// Uses the seed accounts and the seeded "Codenames" party (host Bob, members Alice and Chris).
// Prints one line per check and exits with code 1 if anything fails.
import sharp from "sharp";
import { io, type Socket } from "socket.io-client";
import { eq } from "drizzle-orm";
import { db, parties, pool } from "../src/db";
import { sendDueReminders } from "../src/modules/chat/reminders";

const BASE = process.env.API_URL ?? "http://localhost:4000";
let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(
    `${ok ? "✔" : "✘"} ${name}${!ok && detail !== undefined ? `  -> ${JSON.stringify(detail)}` : ""}`,
  );
  if (!ok) failures++;
}

type Session = { cookie: string; id: string; nickname: string };

async function login(email: string): Promise<Session> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "password123" }),
  });
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  const { user } = await res.json();
  return { cookie, id: user.id, nickname: user.nickname };
}

async function call(s: Session | null, path: string, method = "GET", body?: unknown) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      ...(s ? { cookie: s.cookie } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

function connect(s: Session): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, { extraHeaders: { cookie: s.cookie }, transports: ["websocket"] });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
}

const emit = <T = any>(socket: Socket, event: string, payload: unknown) =>
  new Promise<T>((resolve) => socket.emit(event, payload, resolve));

/** Collects events of one type so we can check what arrived. */
function collect(socket: Socket, event: string) {
  const got: any[] = [];
  socket.on(event, (x) => got.push(x));
  return got;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ setup
const [alice, bob, chris, admin] = await Promise.all(
  ["alice@kaist.ac.kr", "bob@kaist.ac.kr", "chris@kaist.ac.kr", "admin@bluebutton.dev"].map(login),
);
const list = await call(alice, "/parties?includeFull=true");
const party = list.data.parties.find((p: any) => p.title === "Codenames");
const catan = list.data.parties.find((p: any) => p.title === "Friday Catan");
const P = party.id;

const [sa, sb, sc] = await Promise.all([connect(alice), connect(bob), connect(chris)]);
const bMessages = collect(sb, "chat:message");
const bNotify = collect(sb, "chat:notify");
const cNotify = collect(sc, "chat:notify");
const cKicked = collect(sc, "chat:kicked");
const bDeleted = collect(sb, "chat:deleted");
const bSettle = collect(sb, "settlement:updated");

// ------------------------------------------------------------------ access control
check("members can join the room", (await emit(sa, "chat:join", { partyId: P })).ok);
await emit(sb, "chat:join", { partyId: P });
const chrisCatan = await emit(sc, "chat:join", { partyId: catan.id });
check("non-member cannot join another party's room (FR-87)", chrisCatan.ok === false, chrisCatan);
check(
  "non-member cannot read history over REST",
  (await call(chris, `/parties/${catan.id}/messages`)).status === 403,
);
check("guest cannot read history", (await call(null, `/parties/${P}/messages`)).status === 401);

// ------------------------------------------------------------------ sending, mentions, notifications
const sent = await emit(sa, "chat:send", { partyId: P, body: "  @Bob are we still on?  " });
check(
  "message is sent and trimmed",
  sent.ok && sent.message.body === "@Bob are we still on?",
  sent,
);
check(
  "empty message is refused (FR-99)",
  (await emit(sa, "chat:send", { partyId: P, body: "   " })).ok === false,
);
await wait(300);
check(
  "other members receive it live (FR-89)",
  bMessages.some((m) => m.id === sent.message.id),
);
check("mention is recorded (FR-102)", sent.message.mentionIds.includes(bob.id));
check(
  "mentioned member gets a notification",
  bNotify.some((n) => n.message.id === sent.message.id && n.mentioned),
);

await call(bob, `/parties/${P}/chat/mute`, "POST", { muted: true });
const plain = await emit(sa, "chat:send", { partyId: P, body: "Snacks?" });
const mention2 = await emit(sa, "chat:send", { partyId: P, body: "@Bob you bring chips" });
await wait(300);
check(
  "muted member gets no notification for normal messages (FR-94)",
  !bNotify.some((n) => n.message.id === plain.message.id),
);
check(
  "...but still for mentions",
  bNotify.some((n) => n.message.id === mention2.message.id),
);
check(
  "unmuted member is notified",
  cNotify.some((n) => n.message.id === plain.message.id),
);
await call(bob, `/parties/${P}/chat/mute`, "POST", { muted: false });

// ------------------------------------------------------------------ replies, deleting
const reply = await emit(sb, "chat:send", {
  partyId: P,
  body: "Sure!",
  replyToId: mention2.message.id,
});
check(
  "reply keeps a preview of the original (FR-105)",
  reply.message.replyTo?.id === mention2.message.id,
  reply,
);
check(
  "bob cannot delete alice's message",
  (await emit(sb, "chat:delete", { messageId: plain.message.id })).ok === false,
);
check(
  "alice deletes her own message (FR-101)",
  (await emit(sa, "chat:delete", { messageId: plain.message.id })).ok,
);
await wait(200);
check(
  "others see the deletion live",
  bDeleted.some((d) => d.id === plain.message.id),
);
const hist = await call(alice, `/parties/${P}/messages?after=${sent.message.id - 1}`);
const deletedRow = hist.data.messages.find((m: any) => m.id === plain.message.id);
check(
  "deleted message content is hidden in history",
  deletedRow?.deleted === true && deletedRow.body === "",
  deletedRow,
);

// ------------------------------------------------------------------ history, search, reads
const page1 = await call(alice, `/parties/${P}/messages?limit=2`);
const page2 = await call(
  alice,
  `/parties/${P}/messages?limit=2&before=${page1.data.messages[0].id}`,
);
check(
  "history pages backwards (FR-90)",
  page2.data.messages.every((m: any) => m.id < page1.data.messages[0].id) && page1.data.hasMore,
);
const search = await call(alice, `/parties/${P}/messages?q=chips`);
check("search finds messages", search.data.messages.length === 1);
const unreadBefore = await call(chris, "/me/chat/unread");
const chrisUnread = unreadBefore.data.parties.find((p: any) => p.partyId === P)?.unread ?? 0;
check("unread count for chris (FR-100)", chrisUnread >= 4, unreadBefore.data);
await emit(sc, "chat:join", { partyId: P });
await emit(sc, "chat:read", { partyId: P, lastId: reply.message.id });
const unreadAfter = await call(chris, "/me/chat/unread");
check(
  "reading clears unread",
  (unreadAfter.data.parties.find((p: any) => p.partyId === P)?.unread ?? 0) === 0,
);
const state = await call(alice, `/parties/${P}/chat/state`);
check(
  "read pointers are shared",
  state.data.reads.find((r: any) => r.userId === chris.id)?.lastReadId === reply.message.id,
);

// ------------------------------------------------------------------ images
async function uploadImage(s: Session, bytes: Uint8Array, name: string, type: string) {
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(bytes)], { type }), name);
  form.append("body", "board setup");
  const res = await fetch(`${BASE}/api/parties/${P}/messages/images`, {
    method: "POST",
    headers: { cookie: s.cookie },
    body: form,
  });
  return { status: res.status, data: await res.json() };
}
const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#3366ff" } })
  .png()
  .toBuffer();
const img = await uploadImage(alice, png, "setup.png", "image/png");
check(
  "PNG photo is accepted (FR-97)",
  img.status === 201 && img.data.message.imageUrl?.startsWith("/uploads/"),
  img,
);
const served = await fetch(`${BASE}${img.data.message.imageUrl}`);
check("photo is served", served.status === 200);
const fake = await uploadImage(
  alice,
  new TextEncoder().encode("MZ fake exe"),
  "virus.png",
  "image/png",
);
check("renamed non-image is refused", fake.status === 400, fake);
const big = await uploadImage(alice, new Uint8Array(5 * 1024 * 1024 + 10), "big.jpg", "image/jpeg");
check("files over 5 MB are refused", big.status === 400, big);
check(
  "non-member cannot upload",
  (await uploadImage(admin, png, "x.png", "image/png")).status === 403,
);

// ------------------------------------------------------------------ settlements
const created = await call(bob, `/parties/${P}/settlements`, "POST", {
  item: "Cafe table fee",
  totalKrw: 10000,
  receivingInfo: "Kakao Bank 3333-01-1234567 (Bob)",
  memberIds: [bob.id, alice.id, chris.id],
});
const S = created.data.settlement;
check("settlement is created (FR-109)", created.status === 201, created);
const amounts = Object.fromEntries(S.shares.map((x: any) => [x.nickname, x.amountKrw]));
check(
  "10,000 / 3 = 3,333 + 3,333 + 3,334 with the requester covering the extra won (FR-111)",
  amounts.Bob === 3334 && amounts.Alice === 3333 && amounts.Chris === 3333,
  amounts,
);
check(
  "requester's own share starts confirmed",
  S.shares.find((x: any) => x.userId === bob.id).status === "CONFIRMED",
);
await wait(200);
check(
  "settlement card appears in chat",
  bMessages.some((m) => m.type === "SETTLEMENT" && m.settlementId === S.id),
);
check(
  "live update event",
  bSettle.some((e) => e.settlementId === S.id),
);

const bad = await call(bob, `/parties/${P}/settlements`, "POST", {
  item: "x",
  totalKrw: 1000,
  receivingInfo: "acc",
  memberIds: [bob.id],
  customAmounts: [
    { userId: bob.id, amountKrw: 500 },
    { userId: alice.id, amountKrw: 400 },
  ],
});
check("custom amounts must add up (FR-118)", bad.status === 400, bad.data);

check(
  "alice cannot confirm her own share",
  (
    await call(alice, `/settlements/${S.id}/shares/${alice.id}/status`, "POST", {
      status: "CONFIRMED",
    })
  ).status === 403,
);
check(
  "alice cannot mark chris as paid",
  (await call(alice, `/settlements/${S.id}/shares/${chris.id}/status`, "POST", { status: "PAID" }))
    .status === 403,
);
const paid = await call(alice, `/settlements/${S.id}/shares/${alice.id}/status`, "POST", {
  status: "PAID",
});
check(
  "alice marks her share paid",
  paid.data.settlement?.shares.find((x: any) => x.userId === alice.id).status === "PAID",
  paid,
);
const edit = await call(bob, `/settlements/${S.id}`, "PATCH", {
  item: "Cafe",
  totalKrw: 9000,
  receivingInfo: "acc",
  memberIds: [bob.id, alice.id],
});
check("editing is blocked once someone paid (FR-116)", edit.status === 409, edit.data);
const conf = await call(bob, `/settlements/${S.id}/shares/${alice.id}/status`, "POST", {
  status: "CONFIRMED",
});
check(
  "requester confirms alice",
  conf.data.settlement.shares.find((x: any) => x.userId === alice.id).status === "CONFIRMED",
);
const remind = await call(bob, `/settlements/${S.id}/remind`, "POST");
check("reminder goes to the unpaid member (FR-119)", remind.data?.reminded === 1, remind);
check(
  "reminders are rate-limited",
  (await call(bob, `/settlements/${S.id}/remind`, "POST")).status === 409,
);

// Chris leaves without paying (client decision: admin handles it)
const leave = await call(chris, `/parties/${P}/leave`, "POST");
await wait(300);
check("chris leaves the party", leave.status === 200, leave);
check(
  "chris's chat is cut off at once (FR-92)",
  cKicked.some((k) => k.partyId === P),
);
check(
  "chris can no longer send",
  (await emit(sc, "chat:send", { partyId: P, body: "hello?" })).ok === false,
);
const chrisOwes = await call(chris, `/me/settlements`);
const owed = chrisOwes.data.settlements.find((x: any) => x.id === S.id);
check(
  "chris still sees what he owes after leaving",
  owed?.myShare?.status === "UNPAID" && owed.receivingInfo.includes("3333"),
  chrisOwes.data,
);
const bobView = await call(bob, `/parties/${P}/settlements`);
const chrisShare = bobView.data.settlements[0].shares.find((x: any) => x.userId === chris.id);
check(
  "the share stays visible and is marked as 'left'",
  chrisShare && chrisShare.stillMember === false,
  chrisShare,
);
check(
  "alice cannot escalate bob's settlement",
  (await call(alice, `/settlements/${S.id}/shares/${chris.id}/escalate`, "POST", { note: "?" }))
    .status === 403,
);
const esc = await call(bob, `/settlements/${S.id}/shares/${chris.id}/escalate`, "POST", {
  note: "Chris left without paying 3,333 KRW.",
});
check("requester asks an admin for help", esc.status === 200, esc.data);
check(
  "normal users can't open the admin queue",
  (await call(alice, "/admin/settlements")).status === 403,
);
const queue = await call(admin, "/admin/settlements");
check(
  "admin sees the case",
  queue.data.settlements.some((x: any) => x.id === S.id && x.escalatedShares.length === 1),
  queue.data,
);
const resolved = await call(admin, `/admin/settlements/${S.id}/shares/${chris.id}`, "POST", {
  status: "CONFIRMED",
  note: "Contacted Chris, paid by transfer.",
});
check(
  "admin settles the share -> settlement completed (FR-114)",
  resolved.data.settlement?.status === "COMPLETED",
  resolved.data,
);
check(
  "completed case leaves the admin queue",
  !(await call(admin, "/admin/settlements")).data.settlements.some((x: any) => x.id === S.id),
);

// cancel rule
const s2 = (
  await call(alice, `/parties/${P}/settlements`, "POST", {
    item: "Pizza",
    totalKrw: 20000,
    receivingInfo: "Toss 1000-2000 (Alice)",
    memberIds: [alice.id, bob.id],
  })
).data.settlement;
const cancel = await call(alice, `/settlements/${s2.id}/cancel`, "POST");
check(
  "requester cancels while nobody paid (FR-116)",
  cancel.data.settlement?.status === "CANCELLED",
  cancel.data,
);
check(
  "statuses can't change on a cancelled settlement",
  (await call(bob, `/settlements/${s2.id}/shares/${bob.id}/status`, "POST", { status: "PAID" }))
    .status === 403,
);

// ------------------------------------------------------------------ chat never closes
await db
  .update(parties)
  .set({ startAt: new Date(Date.now() - 3 * 24 * 3600_000) })
  .where(eq(parties.id, P));
check(
  "chat stays writable days after the start (client decision)",
  (await emit(sa, "chat:send", { partyId: P, body: "Thanks for the game!" })).ok,
);

// ------------------------------------------------------------------ 2-hour reminder
await db
  .update(parties)
  .set({ startAt: new Date(Date.now() + 90 * 60_000) })
  .where(eq(parties.id, catan.id));
const posted: string[] = [];
await sendDueReminders(async (id) => void posted.push(id));
await sendDueReminders(async (id) => void posted.push(id));
check(
  "reminder is posted once for a party starting within 2 hours (FR-108)",
  posted.filter((x) => x === catan.id).length === 1,
  posted,
);
await db
  .update(parties)
  .set({ startAt: new Date(Date.now() + 100 * 60_000) })
  .where(eq(parties.id, catan.id));
await sendDueReminders(async (id) => void posted.push(id));
check(
  "moving the start time gives a new reminder",
  posted.filter((x) => x === catan.id).length === 2,
  posted,
);

// ------------------------------------------------------------------ help center
const help = await call(null, "/help");
check(
  "guests can read the FAQ and tour (FR-147, 148)",
  help.data.faq.length > 0 && help.data.tour.length === 4,
);
check(
  "feedback is saved (FR-149)",
  (await call(null, "/help/feedback", "POST", { category: "Idea", message: "Dark mode please!" }))
    .status === 201,
);
check(
  "feedback is validated",
  (await call(null, "/help/feedback", "POST", { category: "Idea", message: "" })).status === 400,
);
check("admin reads feedback", (await call(admin, "/admin/feedback")).data.feedback.length >= 1);

[sa, sb, sc].forEach((s) => s.disconnect());
await pool.end();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);

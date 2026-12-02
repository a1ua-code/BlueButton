// Email verification and password reset (SRS FR-06, FR-20 to FR-22, SR-10). OWNER: A
//
// Tokens: 32 random bytes, sent only in the email link. The database keeps a SHA-256 hash,
// so a leaked database cannot be used to verify accounts or reset passwords.
//   verify link:  /verify-email?token=...    valid 24 hours
//   reset link:   /reset-password?token=...  valid 1 hour, works once
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, emailTokens, sessions, users } from "../../db";
import { AppError } from "../../lib/errors";
import { track } from "../analytics/track";
import { appUrl, sendEmail } from "../email/service";

const VERIFY_HOURS = 24;
const RESET_MINUTES = 60;
/** Minimum time between two emails of the same kind to one user (stops email flooding). */
const RESEND_COOLDOWN_MS = 60_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

async function createToken(userId: string, type: "VERIFY" | "RESET", validMs: number) {
  // Rate limit: refuse if a token of this type was created less than a minute ago.
  const [recent] = await db
    .select({ createdAt: emailTokens.createdAt })
    .from(emailTokens)
    .where(
      and(
        eq(emailTokens.userId, userId),
        eq(emailTokens.type, type),
        gt(emailTokens.createdAt, new Date(Date.now() - RESEND_COOLDOWN_MS)),
      ),
    );
  if (recent) return null;

  // Older unused links of the same kind stop working: only the newest email is valid.
  await db
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(emailTokens.userId, userId), eq(emailTokens.type, type), isNull(emailTokens.usedAt)));

  const token = randomBytes(32).toString("hex");
  await db.insert(emailTokens).values({ userId, type, tokenHash: hash(token), expiresAt: new Date(Date.now() + validMs) });
  return token;
}

/** Finds a valid, unused token and marks it used. Returns the user id, or throws a clear error. */
async function consumeToken(token: string, type: "VERIFY" | "RESET") {
  const [row] = await db
    .select()
    .from(emailTokens)
    .where(and(eq(emailTokens.tokenHash, hash(token)), eq(emailTokens.type, type)));
  const what = type === "VERIFY" ? "confirmation" : "reset";
  if (!row) throw new AppError(400, "INVALID_TOKEN", `This ${what} link is not valid. Request a new one.`);
  if (row.usedAt) throw new AppError(400, "TOKEN_USED", `This ${what} link was already used or replaced by a newer one.`);
  if (row.expiresAt < new Date()) throw new AppError(400, "TOKEN_EXPIRED", `This ${what} link has expired. Request a new one.`);
  await db.update(emailTokens).set({ usedAt: new Date() }).where(eq(emailTokens.id, row.id));
  return row.userId;
}

// ---------------------------------------------------------------- verification (FR-20, FR-21)

/** Sends the confirmation email. Returns false when one was sent less than a minute ago. */
export async function sendVerificationEmail(user: { id: string; email: string; nickname: string }) {
  const token = await createToken(user.id, "VERIFY", VERIFY_HOURS * 3600_000);
  if (!token) return false;
  await sendEmail({
    to: user.email,
    userId: user.id,
    template: "verify",
    data: { nickname: user.nickname, url: appUrl(`/verify-email?token=${token}`) },
  });
  return true;
}

export async function verifyEmail(token: string) {
  const userId = await consumeToken(token, "VERIFY");
  const [u] = await db
    .update(users)
    .set({ emailVerifiedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.emailVerifiedAt)))
    .returning({ email: users.email, nickname: users.nickname });
  if (u) {
    await sendEmail({ to: u.email, userId, template: "welcome", data: { nickname: u.nickname, url: appUrl("/") } });
    track("user.email_verified", { userId });
  }
}

// ---------------------------------------------------------------- password reset (FR-06, FR-22)

/**
 * Always "succeeds" from the caller's point of view, whether or not the email exists, so the
 * reset form cannot be used to find out who has an account.
 */
export async function requestPasswordReset(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const [u] = await db
    .select({ id: users.id, email: users.email, nickname: users.nickname, status: users.status })
    .from(users)
    .where(eq(users.email, email));
  if (!u || u.status === "DELETED" || u.status === "BANNED") return;

  const token = await createToken(u.id, "RESET", RESET_MINUTES * 60_000);
  if (!token) return; // one email per minute is enough
  await sendEmail({
    to: u.email,
    userId: u.id,
    template: "reset",
    data: { nickname: u.nickname, url: appUrl(`/reset-password?token=${token}`) },
  });
  track("user.password_reset_requested", { userId: u.id });
}

export async function resetPassword(token: string, newPassword: string) {
  const userId = await consumeToken(token, "RESET");
  const [u] = await db
    .update(users)
    .set({
      passwordHash: await bcrypt.hash(newPassword, 10),
      failedLoginCount: 0,
      lockedUntil: null,
      // Clicking a link sent to the inbox also proves the email address is real.
      emailVerifiedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning({ email: users.email, nickname: users.nickname });
  if (!u) throw new AppError(400, "INVALID_TOKEN", "This reset link is not valid.");
  await db.delete(sessions).where(eq(sessions.userId, userId)); // log out everywhere
  await sendEmail({ to: u.email, userId, template: "passwordChanged", data: { nickname: u.nickname } });
  track("user.password_reset", { userId });
}

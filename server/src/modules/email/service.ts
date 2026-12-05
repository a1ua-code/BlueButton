// Sending emails (SRS FR-20 to FR-26). OWNER: A
//
//   await sendEmail({ to: user.email, userId: user.id, template: "verify", data: { nickname, url } });
//   await notifyByEmail(userId, "partyCancelled", { ... });   // respects the user's preferences
//
// Development: with no SMTP settings in server/.env, emails are NOT sent. They are printed in
// the server terminal and kept in Admin → Emails, so you can open the links while testing.
// Real sending, two ways (set them in server/.env, or in the host's environment variables):
//   - BREVO_API_KEY (+ MAIL_FROM): sends through Brevo's HTTPS API. Use this on hosts that
//     block SMTP ports, like Render's free plan. Takes priority when set.
//   - SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (+ MAIL_FROM): any SMTP server, e.g. Gmail.
//
// Every email is written to email_log first (status QUEUED) and updated to SENT or FAILED,
// with up to 3 attempts. Sending happens in the background, so a slow mail server never
// slows down the user's request.
import { desc, eq } from "drizzle-orm";
import nodemailer, { type Transporter } from "nodemailer";
import { db, emailLog, users, type EmailPrefs } from "../../db";
import { templates, type Template, type TemplateData } from "./templates";

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = [0, 5_000, 30_000];

/** Emails users may switch off, and which preference controls each one (FR-25). */
const OPTIONAL: Partial<Record<Template, keyof EmailPrefs>> = {
  partyUpdated: "partyUpdates",
  partyCancelled: "partyUpdates",
  hostChanged: "partyUpdates",
};

const brevoKey = process.env.BREVO_API_KEY?.trim();
const smtpConfigured = !brevoKey && !!process.env.SMTP_HOST;
const realSending = !!brevoKey || smtpConfigured;
const from = process.env.MAIL_FROM || "B&B <no-reply@bluebutton.local>";

let transporter: Transporter | undefined;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

/** Base address for links in emails, e.g. http://localhost:5173 in development. */
export const appUrl = (path: string) =>
  `${(process.env.APP_URL || process.env.CLIENT_ORIGIN || "http://localhost:5173").replace(/\/$/, "")}${path}`;

export async function sendEmail<T extends Template>(opts: {
  to: string;
  userId?: string | null;
  template: T;
  data: TemplateData<T>;
}) {
  const content = (templates[opts.template] as (d: TemplateData<T>) => ReturnType<(typeof templates)[T]>)(opts.data);
  const [row] = await db
    .insert(emailLog)
    .values({
      userId: opts.userId ?? null,
      toAddress: opts.to,
      template: opts.template,
      subject: content.subject,
      devBody: realSending ? null : content.text, // never store bodies (they contain links) in production
    })
    .returning({ id: emailLog.id });

  void deliver(row.id, opts.to, content, 1);
  return row.id;
}

async function deliver(logId: string, to: string, content: { subject: string; text: string; html: string }, attempt: number) {
  try {
    if (brevoKey) {
      await sendWithBrevo(brevoKey, to, content);
    } else if (smtpConfigured) {
      await getTransporter().sendMail({ from, to, subject: content.subject, text: content.text, html: content.html });
    } else {
      console.log(
        `\n📧 [email - development mode, not really sent]\n   To: ${to}\n   Subject: ${content.subject}\n\n${content.text
          .split("\n")
          .map((l) => "   " + l)
          .join("\n")}\n`,
      );
    }
    await db.update(emailLog).set({ status: "SENT", attempts: attempt, sentAt: new Date(), error: null }).where(eq(emailLog.id, logId));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failed = attempt >= MAX_ATTEMPTS;
    await db
      .update(emailLog)
      .set({ status: failed ? "FAILED" : "QUEUED", attempts: attempt, error: message })
      .where(eq(emailLog.id, logId))
      .catch(() => {});
    if (!failed) setTimeout(() => void deliver(logId, to, content, attempt + 1), RETRY_DELAY_MS[attempt]);
    else console.error(`[email] giving up on ${to} after ${attempt} attempts: ${message}`);
  }
}

/**
 * Email a user, but only if they can receive it: account active, email verified, and (for
 * optional emails) the matching preference switched on. Use this for notifications.
 */
export async function notifyByEmail<T extends Template>(userId: string, template: T, data: Omit<TemplateData<T>, "nickname">) {
  const [u] = await db
    .select({ email: users.email, nickname: users.nickname, status: users.status, verified: users.emailVerifiedAt, prefs: users.emailPrefs })
    .from(users)
    .where(eq(users.id, userId));
  if (!u || u.status !== "ACTIVE" || !u.verified) return;
  const pref = OPTIONAL[template];
  if (pref && u.prefs?.[pref] === false) return;
  await sendEmail({ to: u.email, userId, template, data: { ...data, nickname: u.nickname } as TemplateData<T> });
}

/** Admin → Emails (FR-26). */
export async function recentEmails(limit = 100) {
  return db
    .select({
      id: emailLog.id,
      toAddress: emailLog.toAddress,
      template: emailLog.template,
      subject: emailLog.subject,
      status: emailLog.status,
      attempts: emailLog.attempts,
      error: emailLog.error,
      devBody: emailLog.devBody,
      createdAt: emailLog.createdAt,
      sentAt: emailLog.sentAt,
    })
    .from(emailLog)
    .orderBy(desc(emailLog.createdAt))
    .limit(limit);
}

export const emailMode = (): "brevo" | "smtp" | "console" =>
  brevoKey ? "brevo" : smtpConfigured ? "smtp" : "console";

/** "BlueButton <a@b.com>" → { name: "BlueButton", email: "a@b.com" } */
function parseFrom(value: string) {
  const m = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1] || undefined, email: m[2].trim() } : { email: value.trim() };
}

/** Brevo transactional email API: https://developers.brevo.com/reference/sendtransacemail */
async function sendWithBrevo(apiKey: string, to: string, content: { subject: string; text: string; html: string }) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: parseFrom(from),
      to: [{ email: to }],
      subject: content.subject,
      htmlContent: content.html,
      textContent: content.text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Brevo ${res.status}: ${body.slice(0, 300)}`);
  }
}

// Email templates (SRS FR-24). OWNER: A
// Each template returns a subject plus plain-text and HTML versions of the body.
// To add one: add a function here and its name to the Template type.

export type EmailContent = { subject: string; text: string; html: string };

const BRAND = "B&B (BlueButton)";

/** Simple, readable HTML wrapper that works in every mail app. */
function layout(title: string, paragraphs: string[], button?: { label: string; url: string }) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.5">${esc(p)}</p>`).join("");
  const cta = button
    ? `<p style="margin:22px 0"><a href="${button.url}" style="background:#2563eb;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:600">${esc(button.label)}</a></p>
       <p style="margin:0 0 14px;font-size:13px;color:#64748b">Or copy this link: ${esc(button.url)}</p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#0f172a">
  <div style="max-width:520px;margin:24px auto;background:#fff;border-radius:12px;padding:28px">
    <h1 style="font-size:20px;margin:0 0 18px">${esc(title)}</h1>${body}${cta}
    <p style="margin:24px 0 0;font-size:12px;color:#94a3b8">${BRAND} · KAIST CS350</p>
  </div></body></html>`;
}

function text(paragraphs: string[], link?: string) {
  return [...paragraphs, ...(link ? [link] : []), "", `— ${BRAND}`].join("\n\n");
}

export const templates = {
  /** FR-20: sent right after sign-up. */
  verify: (d: { nickname: string; url: string }): EmailContent => {
    const p = [
      `Hi ${d.nickname},`,
      "Welcome to B&B! Please confirm your email address so you can create and join board-game parties.",
      "The link is valid for 24 hours. If you did not sign up, you can ignore this email.",
    ];
    return { subject: "Confirm your email for B&B", text: text(p, d.url), html: layout("Confirm your email", p, { label: "Confirm email", url: d.url }) };
  },

  /** FR-21: sent once the email is confirmed. */
  welcome: (d: { nickname: string; url: string }): EmailContent => {
    const p = [
      `Hi ${d.nickname}, your email is confirmed. You're all set!`,
      "Browse parties near you, join one, or host your own game night in three steps.",
    ];
    return { subject: "Welcome to B&B 🎲", text: text(p, d.url), html: layout("Welcome to B&B", p, { label: "Find a party", url: d.url }) };
  },

  /** FR-06, FR-22: password reset link. */
  reset: (d: { nickname: string; url: string }): EmailContent => {
    const p = [
      `Hi ${d.nickname},`,
      "Someone (hopefully you) asked to reset your B&B password. Use the button below to choose a new one.",
      "The link is valid for 1 hour and works once. If you did not ask for this, ignore this email - your password stays the same.",
    ];
    return { subject: "Reset your B&B password", text: text(p, d.url), html: layout("Reset your password", p, { label: "Choose a new password", url: d.url }) };
  },

  /** Security notice after a password change. */
  passwordChanged: (d: { nickname: string }): EmailContent => {
    const p = [
      `Hi ${d.nickname},`,
      "Your B&B password was just changed, and you were logged out on all devices.",
      "If this was not you, reset your password right away and contact the B&B team.",
    ];
    return { subject: "Your B&B password was changed", text: text(p), html: layout("Password changed", p) };
  },

  /** FR-23: a party you joined was edited by the host. */
  partyUpdated: (d: { nickname: string; title: string; changes: string[]; url: string }): EmailContent => {
    const p = [
      `Hi ${d.nickname},`,
      `The host changed "${d.title}": ${d.changes.join(", ")}.`,
      "Please check the new details. If you can no longer come, leave the party so someone else can take your seat.",
    ];
    return { subject: `"${d.title}" was updated`, text: text(p, d.url), html: layout("Party updated", p, { label: "See the party", url: d.url }) };
  },

  /** FR-23: a party you joined was cancelled. */
  partyCancelled: (d: { nickname: string; title: string; when: string; url: string }): EmailContent => {
    const p = [`Hi ${d.nickname},`, `Sorry - the host cancelled "${d.title}" (${d.when}).`, "Find another game night on B&B."];
    return { subject: `"${d.title}" was cancelled`, text: text(p, d.url), html: layout("Party cancelled", p, { label: "Find another party", url: d.url }) };
  },

  /** FR-23: the host role of a party you joined moved to someone else. */
  hostChanged: (d: { nickname: string; title: string; newHost: string; url: string }): EmailContent => {
    const p = [`Hi ${d.nickname},`, `${d.newHost} is now the host of "${d.title}".`];
    return { subject: `New host for "${d.title}"`, text: text(p, d.url), html: layout("New host", p, { label: "See the party", url: d.url }) };
  },

  /** To admins: a member asked for help with an unpaid settlement share. */
  settlementEscalated: (d: { title: string; note: string; url: string }): EmailContent => {
    const p = [
      `A settlement for "${d.title}" was escalated to the admins.`,
      d.note ? `Note from the requester: ${d.note}` : "No note was added.",
    ];
    return { subject: `Settlement needs review: "${d.title}"`, text: text(p, d.url), html: layout("Settlement escalated", p, { label: "Open the queue", url: d.url }) };
  },
};

export type Template = keyof typeof templates;
export type TemplateData<T extends Template> = Parameters<(typeof templates)[T]>[0];

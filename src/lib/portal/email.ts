import { getSiteContent } from "@/lib/content";
import { getBusinessInfo } from "./business-info";
import { PortalError } from "./http";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Wraps a transactional email's already-filled content (a fillTemplate() result,
 * plus whatever a specific send appends -- an item table, tracking links) in the
 * shared branded shell: a dark header with the logo (or brand name if none is
 * set), a white card for the content, and a footer with the business's address
 * and social links. Degrades gracefully -- no logo falls back to text, a blank
 * address/social link is simply left out.
 */
export async function wrapEmailHtml(bodyHtml: string): Promise<string> {
  const [content, info] = await Promise.all([getSiteContent(), getBusinessInfo()]);
  const brandName = content.brandName || "Gotts Merch";

  const header = content.logoUrl
    ? `<img alt="${escapeHtml(brandName)}" height="28" src="${escapeHtml(content.logoUrl)}" style="display:block;border:0;" />`
    : `<span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">${escapeHtml(brandName)}</span>`;

  const socialLinks = [
    info.social.linkedinUrl ? { label: "LinkedIn", url: info.social.linkedinUrl } : null,
    info.social.facebookUrl ? { label: "Facebook", url: info.social.facebookUrl } : null,
    info.social.twitterUrl ? { label: "Twitter / X", url: info.social.twitterUrl } : null,
  ].filter((l): l is { label: string; url: string } => l !== null);
  const socialRow = socialLinks.length
    ? `<p style="margin:0 0 10px;font-size:13px;">${socialLinks
        .map((l) => `<a href="${escapeHtml(l.url)}" style="color:#1d4e89;text-decoration:none;margin-right:14px;">${l.label}</a>`)
        .join("")}</p>`
    : "";

  const addressLine = [info.address.line1, [info.address.city, info.address.state].filter(Boolean).join(", "), info.address.zip]
    .filter(Boolean)
    .join(", ");

  return `<div style="background:#f5f8fc;padding:24px 0;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid rgba(11,37,69,0.08);">
      <div style="background:#0b2545;padding:20px 28px;">${header}</div>
      <div style="padding:28px;color:#16263c;font-size:15px;line-height:1.5;">${bodyHtml}</div>
      <div style="padding:20px 28px;border-top:1px solid rgba(11,37,69,0.08);background:#f8fafc;">
        ${socialRow}
        <p style="margin:0 0 4px;font-size:13px;color:rgba(22,38,60,0.68);">${escapeHtml(brandName)}${addressLine ? ` · ${escapeHtml(addressLine)}` : ""}</p>
        <p style="margin:0;font-size:12px;color:rgba(22,38,60,0.5);">© ${new Date().getFullYear()} ${escapeHtml(brandName)}. All rights reserved.</p>
      </div>
    </div>
  </div>`;
}

/**
 * Sends a transactional email via Resend's API. Lazy-checked the same way
 * Stripe/Mercury are -- a deploy without RESEND_API_KEY set doesn't crash
 * on import, only the send itself fails, with a message that says what's
 * missing. The "from" address's domain must be verified in Resend first,
 * or Resend rejects the send. Pass `from` to use the address configured for
 * a specific email kind (see email-settings.ts); otherwise falls back to
 * EMAIL_FROM/the shared default.
 */
export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  from?: string;
  attachments?: { filename: string; content: string }[];
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new PortalError("Email isn't configured yet. Set RESEND_API_KEY to enable sending.", 500);
  const from = input.from || process.env.EMAIL_FROM || "Gotts Merch <notifications@gottsmerch.com>";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new PortalError(`Email couldn't be sent (${res.status}): ${body.slice(0, 300)}`, 502);
  }
}

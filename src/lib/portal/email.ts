import { PortalError } from "./http";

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

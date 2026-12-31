import { logCustomerEmail } from "@/lib/portal/customer-communication";
import { getCustomer } from "@/lib/portal/customers";
import { fillSubject, fillTemplate, getEmailTemplate } from "@/lib/portal/email-settings";
import { sendEmail, wrapEmailHtml } from "@/lib/portal/email";
import { createExemptionRequests, listExemptionRequests } from "@/lib/portal/exemption-requests";
import { handle, readJson } from "@/lib/portal/http";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "customers" }, async () => ({
    requests: await listExemptionRequests(),
  }));
}

/** Staff pick one or more customers plus a state; each gets their own request row and upload-link email. A customer with no email on file is skipped, not failed. */
export async function POST(request: Request) {
  return handle(request, { staff: true, area: "customers" }, async ({ user }) => {
    const body = await readJson(request);
    const customerIds = Array.isArray(body.customerIds) ? body.customerIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    const state = String(body.state || "");
    if (!customerIds.length) return { sent: [], skipped: [] };

    const requests = await createExemptionRequests(customerIds, state, user.name || user.email);
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "");
    const template = await getEmailTemplate("exemption_certificate_request");

    const sent: string[] = [];
    const skipped: string[] = [];
    for (const req of requests) {
      const customer = await getCustomer(req.customerId);
      const email = customer?.emails[0];
      if (!email) {
        skipped.push(req.customerName);
        continue;
      }
      const vars = { customer_name: req.customerName, state: req.state, link: `${siteUrl}/exemption-upload/${req.token}` };
      const subject = fillSubject(template.subject, vars);
      const html = await wrapEmailHtml(fillTemplate(template.body, vars));
      try {
        await sendEmail({ to: email, from: template.from, subject, html });
        await logCustomerEmail({ customerId: req.customerId, kind: "exemption_certificate_request", toEmail: email, subject, bodyHtml: html, status: "sent" });
        sent.push(req.customerName);
      } catch (error) {
        console.error("[exemption-requests]", error);
        await logCustomerEmail({
          customerId: req.customerId,
          kind: "exemption_certificate_request",
          toEmail: email,
          subject,
          bodyHtml: html,
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        });
        skipped.push(req.customerName);
      }
    }
    return { sent, skipped };
  });
}

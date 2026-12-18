import { NextResponse } from "next/server";
import { getCustomer } from "@/lib/portal/customers";
import { PortalError } from "@/lib/portal/http";
import { getJobByInvoiceToken, jobIsPaid, requestJobPayment } from "@/lib/portal/jobs";
import type { JobPaymentProvider } from "@/lib/portal/types";

type Params = { params: Promise<{ token: string }> };

/** Public, no-login counterpart to the staff "Request Payment" action -- reuses an existing pending link for the chosen provider if there is one, else creates a fresh one. */
export async function POST(request: Request, { params }: Params) {
  try {
    const { token } = await params;
    const job = await getJobByInvoiceToken(token);
    if (!job) throw new PortalError("This invoice link isn't valid.", 404);
    if (jobIsPaid(job)) throw new PortalError("This invoice is already paid.", 400);
    if (!job.customerId) throw new PortalError("This invoice has no customer on file.", 400);

    const body = (await request.json().catch(() => ({}))) as { provider?: unknown };
    const provider: JobPaymentProvider = body.provider === "stripe" ? "stripe" : "paypal";

    const existing = job.payments.find((p) => p.status === "pending" && p.provider === provider);
    if (existing) return NextResponse.json({ url: existing.checkoutUrl });

    const customer = await getCustomer(job.customerId);
    if (!customer) throw new PortalError("This invoice has no customer on file.", 400);

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://gottsmerch.com").replace(/\/$/, "");
    const { url } = await requestJobPayment(job, customer, siteUrl, "Customer via invoice link", provider);
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof PortalError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[invoice pay]", error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}

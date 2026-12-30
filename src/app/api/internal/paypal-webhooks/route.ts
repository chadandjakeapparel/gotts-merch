import { NextResponse } from "next/server";
import { db } from "@/lib/portal/db";

/**
 * TEMPORARY: lets us list/create/delete PayPal webhook subscriptions via
 * PayPal's own REST API, using the PAYPAL_CLIENT_ID/SECRET already set in
 * production -- no access to the PayPal Developer Dashboard needed. Gated
 * by PAYPAL_WEBHOOK_ADMIN_SECRET. Delete this route once the webhook is
 * confirmed working again.
 */
export const maxDuration = 30;

const BASE_URL = "https://api-m.paypal.com";

function unauthorized() {
  return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
}

function checkAuth(request: Request): boolean {
  const expected = process.env.PAYPAL_WEBHOOK_ADMIN_SECRET;
  if (!expected) return false;
  const got = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  return got === expected;
}

async function accessToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("PAYPAL_CLIENT_ID/SECRET not set.");
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(`${BASE_URL}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`OAuth failed (${res.status}): ${body.slice(0, 300)}`);
  return (JSON.parse(body) as { access_token: string }).access_token;
}

export async function GET(request: Request) {
  if (!checkAuth(request)) return unauthorized();
  const params = new URL(request.url).searchParams;

  const checkInvoiceId = params.get("check");
  if (checkInvoiceId) {
    const sql = await db();
    const rows = await sql`
      select id, job_id, status, paypal_invoice_id, paid_at, created_at
      from job_payments where paypal_invoice_id = ${checkInvoiceId}`;
    return NextResponse.json({ ok: true, rows });
  }

  if (params.get("pending") === "1") {
    const sql = await db();
    const rows = await sql`
      select id, job_id, status, paypal_invoice_id, created_at
      from job_payments
      where provider = 'paypal' and status = 'pending' and paypal_invoice_id is not null
      order by created_at`;
    return NextResponse.json({ ok: true, rows });
  }

  /** Cross-checks every row from ?pending=1 against PayPal's own invoice status, so we can tell "stuck" (PayPal says PAID) apart from "genuinely unpaid" without resending anything. */
  if (params.get("pendingStatus") === "1") {
    const sql = await db();
    const rows = await sql`
      select id, job_id, paypal_invoice_id
      from job_payments
      where provider = 'paypal' and status = 'pending' and paypal_invoice_id is not null
      order by created_at`;
    const token = await accessToken();
    const results = [];
    for (const row of rows) {
      const res = await fetch(`${BASE_URL}/v2/invoicing/invoices/${row.paypal_invoice_id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.text();
      const status = res.ok ? JSON.parse(body)?.status : `error ${res.status}`;
      results.push({ jobId: row.job_id, invoiceId: row.paypal_invoice_id, paypalStatus: status });
    }
    return NextResponse.json({ ok: true, results });
  }

  const token = await accessToken();
  const listEvents = params.get("events") === "1";
  const startTime = params.get("start");
  const path = listEvents
    ? `/v1/notifications/webhooks-events?page_size=20${startTime ? `&start_time=${encodeURIComponent(startTime)}` : ""}`
    : "/v1/notifications/webhooks";
  const res = await fetch(`${BASE_URL}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.text();
  if (!res.ok) return NextResponse.json({ ok: false, status: res.status, body }, { status: 502 });
  return NextResponse.json({ ok: true, data: JSON.parse(body) });
}

/** Resends a past event (?resend=<event_id>) so we can confirm verification now succeeds without waiting for a new real payment. PayPal accepts the resend request itself with 202 (queued); that's not the same as the redelivered webhook later succeeding. */
export async function PUT(request: Request) {
  if (!checkAuth(request)) return unauthorized();
  const eventId = new URL(request.url).searchParams.get("resend");
  if (!eventId) return NextResponse.json({ ok: false, error: "Missing ?resend=" }, { status: 400 });
  const token = await accessToken();
  const res = await fetch(`${BASE_URL}/v1/notifications/webhooks-events/${eventId}/resend`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
  });
  if (res.status === 204 || res.status === 202) return NextResponse.json({ ok: true, status: res.status });
  const body = await res.text();
  return NextResponse.json({ ok: false, status: res.status, body }, { status: 502 });
}

export async function POST(request: Request) {
  if (!checkAuth(request)) return unauthorized();
  const token = await accessToken();
  const url =
    (await request.json().catch(() => ({})))?.url || "https://gottsmerch.com/api/paypal/webhook";
  const res = await fetch(`${BASE_URL}/v1/notifications/webhooks`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      event_types: [{ name: "INVOICING.INVOICE.PAID" }, { name: "CHECKOUT.ORDER.APPROVED" }],
    }),
  });
  const body = await res.text();
  if (!res.ok) return NextResponse.json({ ok: false, status: res.status, body }, { status: 502 });
  return NextResponse.json({ ok: true, data: JSON.parse(body) });
}

export async function DELETE(request: Request) {
  if (!checkAuth(request)) return unauthorized();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, error: "Missing ?id=" }, { status: 400 });
  const token = await accessToken();
  const res = await fetch(`${BASE_URL}/v1/notifications/webhooks/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 204) return NextResponse.json({ ok: true });
  const body = await res.text();
  return NextResponse.json({ ok: false, status: res.status, body }, { status: 502 });
}

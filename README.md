# Gotts Merch

Storefront and staff portal for Gotts Merch — promotional products for the
hospitality industry (restaurants, hotels, bars, cafés, catering, and
clubs). The public site (home, product pages, the drag-and-drop
`/product_design_tool` designer, checkout) and the `/portal` back office
(CRM, jobs, invoices, purchase orders, bills, inventory, sales tax, and
staff/client logins) are one Next.js app.

## Tech stack

- **Framework**: Next.js 16 (App Router, React 19 Server Components),
  TypeScript, deployed on Vercel.
- **Styling**: hand-rolled CSS (`src/styles/site.css`, `src/app/portal/portal.css`)
  for the storefront and portal; Tailwind v4 is scoped to the designer tool
  only (`.gm-designer-scope` in `/product_design_tool`).
- **Database**: Postgres (any Postgres-compatible host, e.g. Neon) via the
  raw `postgres` driver — no ORM. Schema lives as one idempotent
  `create table if not exists` / `alter table ... add column if not exists`
  migration string in `src/lib/portal/db.ts`, run automatically on first
  connection.
- **File storage**: Vercel Blob (`@vercel/blob`) for uploads (exemption
  certificates, purchase order/bill documents, generated PDFs, designer
  saved-design assets) and for the legacy `/admin` site-content JSON blob.
- **Payments**: PayPal (Card Fields, unbranded) and Stripe Checkout, both
  optional per-invoice; Mercury Bill Pay (email-forward) and Mercury Books
  (direct API) for accounts payable/receivable bookkeeping.
- **Email**: Resend, via a single `sendEmail()` wrapper with a shared
  branded HTML shell (`wrapEmailHtml()` in `src/lib/portal/email.ts`).
- **Auth**: first-party, cookie-based sessions (HMAC-signed, `scrypt`
  password hashing) — no third-party auth provider. See `src/lib/portal/auth.ts`.
- **AI**: Anthropic's SDK (`@anthropic-ai/sdk`) for exemption-certificate
  field extraction.

## Local development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The portal needs `DATABASE_URL` and
`PORTAL_SESSION_SECRET` set locally to do anything beyond the storefront;
most integrations (Resend, PayPal/Stripe, Mercury, Vercel Blob) degrade
gracefully or no-op when their env vars are unset.

## Content and media

- Site copy and palette: `src/content/site-content.ts`
- Styles: `src/styles/site.css`
- Logo mark: `src/components/logo.tsx` (recreated from the brand reference —
  swap in a real exported SVG/PNG if one becomes available)

The quote-request form posts to `src/app/api/inquiry/route.ts`, which
validates the request and prepares a `mailto:` handoff. It does not store
submissions. Update `INQUIRY_EMAIL` in `src/content/site-content.ts` to a
real inbox before launch.

## Security

- Staff/client sessions are an HMAC-signed, `httpOnly` + `secure` +
  `sameSite=lax` cookie; passwords are hashed with `scrypt` and compared in
  constant time. Changing a password bumps `session_version`, ending every
  other session for that login immediately.
- Login is throttled per-IP (DB-backed, survives across serverless
  instances) with a cooldown after repeated failures — see
  `src/lib/portal/rate-limit.ts`, also reused by the public token-based
  file-download/feedback routes and the legacy `/admin` login.
- Staff roles (`admin` / `sales_rep` / `finance`) are restricted per
  back-office area via `src/lib/portal/permissions.ts`; every API route
  declares the area it needs via `handle()`.
- `next.config.ts` sets `X-Frame-Options`, a frame-ancestors CSP,
  `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and
  HSTS on every response.
- Mercury API calls go through a QuotaGuard static-IP proxy
  (`src/lib/portal/quotaguard.ts`), matching Mercury's IP allowlist.

## Quality checks

```bash
npm run verify
```

## Deployment

Deployed on Vercel from `main`.

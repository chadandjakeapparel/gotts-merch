import postgres from "postgres";
import { loadSalesTaxReferenceData } from "./sales-tax-data";

type Sql = ReturnType<typeof postgres>;

const globalForDb = globalThis as unknown as {
  portalSql?: Sql;
  portalSchema?: Promise<void>;
};

function connectionString() {
  // This app's real data has only ever lived behind the STORAGE_-prefixed
  // vars (the original Vercel Postgres/Neon storage integration), so those
  // are checked first. A second, unrelated Postgres/Supabase integration
  // connected to this same project (added for a different app entirely)
  // populates the plain-named vars below -- if those won it would silently
  // point this app at an empty database instead, with no error at all.
  const url =
    process.env.STORAGE_DATABASE_URL ||
    process.env.STORAGE_POSTGRES_URL ||
    process.env.STORAGE_DATABASE_URL_UNPOOLED ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL_UNPOOLED;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Connect a Postgres database (for example Neon from the Vercel Marketplace).",
    );
  }
  return url;
}

export function getSql(): Sql {
  if (!globalForDb.portalSql) {
    const url = connectionString();
    const local = /localhost|127\.0\.0\.1|\/var\/run|host=\//.test(url);
    globalForDb.portalSql = postgres(url, {
      max: 5,
      idle_timeout: 20,
      // Pooled (PgBouncer) connections cannot use prepared statements.
      prepare: false,
      ssl: local ? false : "require",
      onnotice: () => {},
    });
  }
  return globalForDb.portalSql;
}

const SCHEMA = `
create table if not exists clients (
  id serial primary key,
  name text not null,
  webhook_key text not null unique,
  low_stock_threshold integer not null default 6,
  created_at timestamptz not null default now()
);
-- Pre-existing databases created before the threshold was configurable.
alter table clients add column if not exists low_stock_threshold integer not null default 6;

create table if not exists users (
  id serial primary key,
  email text not null,
  name text not null default '',
  password_hash text not null,
  role text not null check (role in ('staff', 'client')),
  client_id integer references clients(id) on delete cascade,
  session_version integer not null default 1,
  must_change_password boolean not null default false,
  is_owner boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  check (role = 'staff' or client_id is not null)
);
create unique index if not exists users_email_key on users (lower(email));

-- Extra clients a client login can access beyond its primary users.client_id
-- -- e.g. the same person runs a business and a separate personal account
-- under one email, so their one login needs to switch between both rather
-- than needing two separate logins. users.client_id stays the default/
-- primary; this table only holds the additional grants.
create table if not exists user_client_access (
  user_id integer not null references users(id) on delete cascade,
  client_id integer not null references clients(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);

-- Pre-existing databases created before the owner flag existed.
alter table users add column if not exists is_owner boolean not null default false;

-- A staff login's role within the portal (separate from "staff" vs "client"
-- above, which is about client-data access). Defaults every existing and
-- new staff login to 'admin' (full access, same as today) so this never
-- narrows anyone's access on its own -- an owner has to hand out the
-- narrower roles deliberately from Roles & Permissions.
alter table users add column if not exists staff_role text not null default 'admin';
alter table users drop constraint if exists users_staff_role_check;
alter table users add constraint users_staff_role_check check (staff_role in ('admin', 'sales_rep', 'finance'));

-- Two-factor auth (TOTP), staff only. totp_secret is written as soon as
-- setup starts but totp_enabled only flips true once the login proves it by
-- entering a real code -- so a half-finished setup can't leave someone
-- locked out behind a secret they never confirmed. totp_backup_codes holds
-- sha256 hashes (one-time use, cleared on consumption), never the plaintext.
alter table users add column if not exists totp_secret text;
alter table users add column if not exists totp_enabled boolean not null default false;
alter table users add column if not exists totp_backup_codes jsonb not null default '[]';

-- Per-area access for the 'sales_rep' and 'finance' staff roles ('admin' is
-- always full access and never stored here). A role with no row for an area
-- defaults to allowed -- so every role starts with full access everywhere,
-- and an owner narrows it area by area from Roles & Permissions.
create table if not exists role_permissions (
  staff_role text not null check (staff_role in ('sales_rep', 'finance')),
  area text not null,
  allowed boolean not null default true,
  primary key (staff_role, area)
);

create table if not exists items (
  id serial primary key,
  client_id integer not null references clients(id) on delete cascade,
  style_number text not null,
  style_name text not null default '',
  color text not null,
  size text not null default '',
  qty integer not null default 0,
  unit_value numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Pre-existing databases created before "size" was tracked.
alter table items add column if not exists size text not null default '';
drop index if exists items_client_style_color_key;
create unique index if not exists items_client_style_color_size_key
  on items (client_id, lower(style_number), lower(color), lower(size));

create table if not exists orders (
  id serial primary key,
  client_id integer not null references clients(id) on delete cascade,
  source text not null default 'manual',
  external_id text unique,
  ref text not null default '',
  customer_name text not null default '',
  ship_to text not null default '',
  email text not null default '',
  notes text not null default '',
  status text not null default 'open'
    check (status in ('open', 'fulfilled', 'shipped', 'cancelled')),
  needs_review boolean not null default false,
  carrier text not null default '',
  tracking text not null default '',
  raw jsonb,
  created_at timestamptz not null default now(),
  fulfilled_at timestamptz,
  shipped_at timestamptz,
  cancelled_at timestamptz
);
create index if not exists orders_client_created_idx on orders (client_id, created_at desc);

create table if not exists order_lines (
  id serial primary key,
  order_id integer not null references orders(id) on delete cascade,
  item_id integer references items(id) on delete set null,
  style_number text not null default '',
  style_name text not null default '',
  color text not null default '',
  size text not null default '',
  qty integer not null default 0,
  unit_value numeric(12, 2) not null default 0,
  raw_text text not null default ''
);
alter table order_lines add column if not exists size text not null default '';
create index if not exists order_lines_order_idx on order_lines (order_id);

create table if not exists stock_moves (
  id serial primary key,
  client_id integer not null references clients(id) on delete cascade,
  kind text not null,
  item_id integer references items(id) on delete set null,
  order_id integer references orders(id) on delete set null,
  qty_delta integer not null default 0,
  label text not null default '',
  ref text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists stock_moves_client_created_idx on stock_moves (client_id, created_at desc);

create table if not exists leads (
  id serial primary key,
  company_name text not null default '',
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  source text not null default '',
  status text not null default 'new'
    check (status in ('new', 'contacted', 'qualified', 'proposal', 'won', 'lost')),
  estimated_value numeric(12, 2) not null default 0,
  owner text not null default '',
  notes text not null default '',
  lost_reason text not null default '',
  client_id integer references clients(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leads_status_idx on leads (status);

alter table leads add column if not exists contact_method text not null default 'email';
alter table leads drop constraint if exists leads_contact_method_check;
alter table leads add constraint leads_contact_method_check check (contact_method in ('email', 'phone', 'text'));

alter table leads add column if not exists job_name text not null default '';

create table if not exists lead_activities (
  id serial primary key,
  lead_id integer not null references leads(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'call', 'email', 'meeting', 'status')),
  body text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists lead_activities_lead_idx on lead_activities (lead_id, created_at desc);

-- 'estimate' activities (sent/approved) were added to the app's LeadActivity
-- type after this table's check constraint shipped, so existing databases
-- never got it -- logging one 500s until this runs.
alter table lead_activities drop constraint if exists lead_activities_kind_check;
alter table lead_activities add constraint lead_activities_kind_check check (kind in ('note', 'call', 'email', 'meeting', 'status', 'estimate'));

create table if not exists login_lockouts (
  id text primary key,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists sales_reps (
  id serial primary key,
  name text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists sales_reps_name_key on sales_reps (lower(name));
insert into sales_reps (name) values ('Steven Gottsegen'), ('Jake Gottsegen'), ('House Account')
  on conflict do nothing;

create table if not exists customers (
  id serial primary key,
  kind text not null default 'company' check (kind in ('company', 'individual')),
  company_name text not null default '',
  first_name text not null default '',
  last_name text not null default '',
  billing_address text not null default '',
  shipping_address text not null default '',
  phone text not null default '',
  point_of_contact text not null default '',
  sales_rep_id integer references sales_reps(id) on delete set null,
  subscribed boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customers_sales_rep_idx on customers (sales_rep_id);

-- Sub-customer records: a customer (e.g. a team/booster club) can belong
-- to a parent organization (e.g. the school), so orders stay on the
-- sub-account while the Customers page can still show how they're grouped.
-- Deleting the parent orphans its sub-accounts back to top-level rather
-- than deleting or blocking -- cycles are rejected in application code
-- (see assertNoParentCycle in customers.ts), not by the database.
alter table customers add column if not exists parent_customer_id integer references customers(id) on delete set null;
create index if not exists customers_parent_idx on customers (parent_customer_id);

-- Pre-existing databases created before a customer could hold inventory.
alter table customers add column if not exists inventory_held boolean not null default false;

-- A line of inventory can be earmarked as held for a particular customer;
-- only customers with inventory_held get offered for this.
alter table items add column if not exists held_for_customer_id integer references customers(id) on delete set null;
create index if not exists items_held_for_customer_idx on items (held_for_customer_id);

-- Pre-existing databases created before addresses were split into fields.
-- The old free-text billing_address/shipping_address columns are kept (not
-- dropped) so no data is lost, and their text is copied into the new line 1
-- once -- this only ever fires for a row whose line1 is still blank, so it
-- is a no-op after the first run.
alter table customers add column if not exists billing_name text not null default '';
alter table customers add column if not exists billing_line1 text not null default '';
alter table customers add column if not exists billing_line2 text not null default '';
alter table customers add column if not exists billing_city text not null default '';
alter table customers add column if not exists billing_state text not null default '';
alter table customers add column if not exists billing_zip text not null default '';
alter table customers add column if not exists billing_country text not null default 'US';
alter table customers add column if not exists shipping_name text not null default '';
alter table customers add column if not exists shipping_line1 text not null default '';
alter table customers add column if not exists shipping_line2 text not null default '';
alter table customers add column if not exists shipping_city text not null default '';
alter table customers add column if not exists shipping_state text not null default '';
alter table customers add column if not exists shipping_zip text not null default '';
alter table customers add column if not exists shipping_country text not null default 'US';
update customers set billing_line1 = billing_address where billing_line1 = '' and billing_address <> '';
update customers set shipping_line1 = shipping_address where shipping_line1 = '' and shipping_address <> '';

-- Optionally links a customer to a client (the inventory/order/login tenant),
-- so a customer can have portal login credentials. Created on demand, the
-- first time a login is added from the customer's page.
alter table customers add column if not exists client_id integer references clients(id) on delete set null;
create index if not exists customers_client_idx on customers (client_id);
create unique index if not exists customers_client_unique_idx on customers (client_id) where client_id is not null;

-- Invoice payment terms, shown in the invoice PDF's header.
alter table customers add column if not exists payment_terms text not null default 'due_on_receipt'
  check (payment_terms in ('due_on_receipt', 'net_15', 'net_30', 'net_60'));

-- A customer can have several shipping addresses; exactly one is primary.
create table if not exists customer_shipping_addresses (
  id serial primary key,
  customer_id integer not null references customers(id) on delete cascade,
  name text not null default '',
  line1 text not null default '',
  line2 text not null default '',
  city text not null default '',
  state text not null default '',
  zip text not null default '',
  country text not null default 'US',
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_shipping_addresses_customer_idx on customer_shipping_addresses (customer_id);
create unique index if not exists customer_shipping_addresses_primary_key
  on customer_shipping_addresses (customer_id) where is_primary;

-- Pre-existing customers (from before addresses could be multiple) get
-- their old shipping_* columns copied in as their primary address; a
-- no-op once every customer has one.
insert into customer_shipping_addresses (customer_id, name, line1, line2, city, state, zip, country, is_primary)
select c.id, c.shipping_name, c.shipping_line1, c.shipping_line2, c.shipping_city, c.shipping_state, c.shipping_zip, c.shipping_country, true
from customers c
where not exists (select 1 from customer_shipping_addresses a where a.customer_id = c.id and a.is_primary);

create table if not exists customer_emails (
  id serial primary key,
  customer_id integer not null references customers(id) on delete cascade,
  email text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists customer_emails_customer_idx on customer_emails (customer_id);

create table if not exists jobs (
  id serial primary key,
  customer_id integer references customers(id) on delete set null,
  job_name text not null default '',
  contact_name text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'in_production', 'ready', 'delivered')),
  in_hand_date date,
  goods_ordered boolean not null default false,
  po_numbers text not null default '',
  decoration_type text not null default '',
  quantity integer not null default 0,
  production_facility text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_status_idx on jobs (status);
create index if not exists jobs_customer_idx on jobs (customer_id);

-- The job this lead was converted into -- set once, whether that happened via
-- the customer approving a sent estimate or staff marking the lead Won
-- directly from the CRM board; guards against creating a second job either way.
alter table leads add column if not exists job_id integer references jobs(id) on delete set null;

alter table jobs add column if not exists notes text not null default '';
alter table jobs add column if not exists sales_order_number text not null default '';
alter table jobs add column if not exists invoice_number text not null default '';

-- A manual override of the Job Board's Paid/Not Paid badge, for jobs that
-- are settled outside Stripe (check, cash, no prepayment required). Null
-- means "figure it out from job_payments" (the default, automatic behavior).
alter table jobs add column if not exists payment_override text check (payment_override in ('paid', 'not_paid'));
-- Backs the auto-assigned Sales Order Number: a new job gets "SO-GM" plus
-- the next value, unless it's given one explicitly (e.g. importing legacy
-- data). Numbering was asked to start at 84944 -- guarded by the sequence's
-- current value (not "ran before") so this restart fires exactly once,
-- the first deploy after it was added, and never again.
create sequence if not exists sales_order_number_seq;
do $$
begin
  if (select last_value from sales_order_number_seq) < 84944 then
    alter sequence sales_order_number_seq restart with 84944;
  end if;
end $$;

create table if not exists job_activities (
  id serial primary key,
  job_id integer not null references jobs(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'status', 'change')),
  body text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists job_activities_job_idx on job_activities (job_id, created_at desc);

create table if not exists job_files (
  id serial primary key,
  job_id integer not null references jobs(id) on delete cascade,
  file_name text not null default '',
  url text not null default '',
  content_type text not null default '',
  size integer not null default 0,
  uploaded_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists job_files_job_idx on job_files (job_id, created_at desc);

alter table jobs add column if not exists tax_rate numeric(5, 2) not null default 0;

-- A job's own line items -- carried over from its estimate on approval
-- (same shape as estimate_line_items), and editable from there on so the
-- Job Board has the real order detail without cross-referencing the CRM.
create table if not exists job_line_items (
  id serial primary key,
  job_id integer not null references jobs(id) on delete cascade,
  item_name text not null default '',
  description text not null default '',
  color text not null default '',
  size text not null default '',
  quantity integer not null default 1,
  unit_price numeric(12, 2) not null default 0,
  taxable boolean not null default true,
  sort_order integer not null default 0
);
create index if not exists job_line_items_job_idx on job_line_items (job_id, sort_order);

-- The Get a Quote section at the bottom of the homepage -- its copy, and
-- every dropdown/checkbox option list on the quote form -- managed from
-- /portal/quote. Single row (id is always 1).
create table if not exists quote_section (
  id integer primary key default 1,
  eyebrow text not null default '',
  title text not null default '',
  body text not null default '',
  note text not null default '',
  venue_types jsonb not null default '[]',
  quantities jsonb not null default '[]',
  product_options jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  constraint quote_section_single_row check (id = 1)
);

-- Seeds the row once with the copy and option lists already live on the
-- site, so moving this into the portal doesn't change anything on first deploy.
insert into quote_section (id, eyebrow, title, body, note, venue_types, quantities, product_options)
select
  1,
  'Start a quote',
  'Tell us what you need on the line.',
  'Share your venue and the products you''re picturing — from a single apron order to a full multi-location rollout. We''ll follow up with pricing and material recommendations.',
  'Replace this space with an approved customer quote once one is available.',
  '["Restaurant","Bar / nightlife","Hotel / resort","Café / coffee shop","Catering","Country club / private club","Other"]'::jsonb,
  '["Under 50","50–200","200–500","500+"]'::jsonb,
  '["Apparel (polos, aprons, chef coats, rain jackets)","Menus, print & tabletop (menu jackets, coasters, napkins, matchboxes, stickers)","Drinkware & to-go (cups, sleeves, stirrers, to-go bags)","Pens & retail merchandise","Not sure yet"]'::jsonb
where not exists (select 1 from quote_section);

-- Business/corporation letterhead details -- used on estimate PDFs and
-- wherever else the portal needs them. Single row (id is always 1).
create table if not exists business_info (
  id integer primary key default 1,
  business_name text not null default '',
  address_line1 text not null default '',
  address_line2 text not null default '',
  city text not null default '',
  state text not null default '',
  zip text not null default '',
  email text not null default '',
  phone text not null default '',
  ein text not null default '',
  remit_line1 text not null default '',
  remit_line2 text not null default '',
  remit_city text not null default '',
  remit_state text not null default '',
  remit_zip text not null default '',
  updated_at timestamptz not null default now(),
  constraint business_info_single_row check (id = 1)
);
-- Shown in the site footer and the bottom of every transactional email -- blank hides that link.
alter table business_info add column if not exists linkedin_url text not null default '';
alter table business_info add column if not exists facebook_url text not null default '';
alter table business_info add column if not exists twitter_url text not null default '';

-- Seeds the row with what's already known from the codebase; staff fill in
-- the rest (address, phone, EIN, remit-to) from the admin page.
insert into business_info (id, business_name, email)
select 1, 'Gotts Merch', 'hello@gottsmerch.com'
where not exists (select 1 from business_info);

-- The "From" address used for each kind of outgoing transactional email
-- (order confirmation, shipment confirmation, etc.), editable from
-- /portal/admin/email-settings instead of being hardcoded per call site.
create table if not exists email_settings (
  id integer primary key default 1,
  order_confirmation_from text not null default 'Gotts Merch <notifications@gottsmerch.com>',
  shipment_confirmation_from text not null default 'Gotts Merch <notifications@gottsmerch.com>',
  processing_started_from text not null default 'Gotts Merch <notifications@gottsmerch.com>',
  saved_design_link_from text not null default 'Gotts Merch <notifications@gottsmerch.com>',
  updated_at timestamptz not null default now(),
  constraint email_settings_single_row check (id = 1)
);
insert into email_settings (id)
select 1
where not exists (select 1 from email_settings);

-- The table above originally defaulted to "Gott's Merch" (with an
-- apostrophe); corrected to "Gotts Merch" to match the business's actual
-- name. Only touches rows still holding that exact old default, so it
-- never overwrites a from-address staff have since customized.
update email_settings set order_confirmation_from = 'Gotts Merch <notifications@gottsmerch.com>' where order_confirmation_from = 'Gott''s Merch <notifications@gottsmerch.com>';
update email_settings set shipment_confirmation_from = 'Gotts Merch <notifications@gottsmerch.com>' where shipment_confirmation_from = 'Gott''s Merch <notifications@gottsmerch.com>';
update email_settings set processing_started_from = 'Gotts Merch <notifications@gottsmerch.com>' where processing_started_from = 'Gott''s Merch <notifications@gottsmerch.com>';
update email_settings set saved_design_link_from = 'Gotts Merch <notifications@gottsmerch.com>' where saved_design_link_from = 'Gott''s Merch <notifications@gottsmerch.com>';

-- Editable subject + body copy for each email kind, so staff can tweak
-- wording from /portal/admin/email-settings instead of needing a code
-- change. Bodies are plain text with {{placeholder}} tokens (order_number,
-- customer_name, link) filled in and escaped at send time -- see
-- fillTemplate/fillSubject in email-settings.ts.
alter table email_settings add column if not exists order_confirmation_subject text not null default 'Your order is confirmed -- {{order_number}}';
alter table email_settings add column if not exists order_confirmation_body text not null default 'Hi {{customer_name}}, your order {{order_number}} has been received and paid in full. We''ll be in touch with next steps.';
alter table email_settings add column if not exists shipment_confirmation_subject text not null default 'Your order has shipped -- {{order_number}}';
alter table email_settings add column if not exists shipment_confirmation_body text not null default 'Hi {{customer_name}}, your order {{order_number}} has shipped! Here''s what''s on the way.';
alter table email_settings add column if not exists processing_started_subject text not null default 'Your order is in production -- {{order_number}}';
alter table email_settings add column if not exists processing_started_body text not null default 'Good news, {{customer_name}} -- your order {{order_number}} is now in production. We''ll let you know as soon as it ships.';
alter table email_settings add column if not exists saved_design_link_subject text not null default 'Your saved design';
alter table email_settings add column if not exists saved_design_link_body text not null default 'Here''s the link back to the design you just saved. Open it any time to keep editing: {{link}}';
alter table email_settings add column if not exists exemption_certificate_request_from text not null default 'Gotts Merch <notifications@gottsmerch.com>';
alter table email_settings add column if not exists exemption_certificate_request_subject text not null default 'Please upload your {{state}} sales tax exemption certificate';
alter table email_settings add column if not exists exemption_certificate_request_body text not null default 'Hi {{customer_name}}, to keep your account tax-exempt in {{state}} we need a current exemption certificate on file. Upload it here, no login needed: {{link}}';

-- Tasks: assignable from the Tasks page, a CRM lead, or a Job Board job.
-- Deleting a lead/job takes its tasks with it (same as lead_activities);
-- deleting a staff login just clears who it was assigned to/by.
create table if not exists tasks (
  id serial primary key,
  name text not null default '',
  notes text not null default '',
  complete_by date,
  completed boolean not null default false,
  completed_at timestamptz,
  assigned_to_user_id integer references users(id) on delete set null,
  assigned_by_user_id integer references users(id) on delete set null,
  lead_id integer references leads(id) on delete cascade,
  job_id integer references jobs(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tasks_assigned_to_idx on tasks (assigned_to_user_id);
create index if not exists tasks_lead_idx on tasks (lead_id);
create index if not exists tasks_job_idx on tasks (job_id);

-- Files: staff-only folders of uploaded files, optionally shared externally
-- by a password-protected link (share_token stays stable even when sharing
-- is turned off, so re-enabling it doesn't change the link).
create table if not exists file_folders (
  id serial primary key,
  name text not null default '',
  parent_folder_id integer references file_folders(id) on delete cascade,
  share_token text not null default '',
  share_title text not null default '',
  share_externally boolean not null default false,
  share_password_hash text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists file_folders_share_token_idx on file_folders (share_token);
alter table file_folders add column if not exists share_title text not null default '';
alter table file_folders add column if not exists parent_folder_id integer references file_folders(id) on delete cascade;
create index if not exists file_folders_parent_idx on file_folders (parent_folder_id);

create table if not exists folder_files (
  id serial primary key,
  folder_id integer not null references file_folders(id) on delete cascade,
  file_name text not null default '',
  url text not null default '',
  content_type text not null default '',
  size integer not null default 0,
  uploaded_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists folder_files_folder_idx on folder_files (folder_id, created_at desc);

-- The share password in the clear, alongside the hash already used to
-- check it -- this gates a read-only link, not an account, so staff being
-- able to view and re-share the code outweighs one-way hashing it.
alter table file_folders add column if not exists share_password text not null default '';

-- Feedback left by whoever's viewing a shared folder; visible to staff on
-- the folder's own page, never echoed back on the public share page.
create table if not exists folder_feedback (
  id serial primary key,
  folder_id integer not null references file_folders(id) on delete cascade,
  name text not null default '',
  email text not null default '',
  message text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists folder_feedback_folder_idx on folder_feedback (folder_id, created_at desc);

-- Estimates: one per lead, built by staff and sent for the customer to
-- approve or request changes on from their portal. Approving moves the
-- lead to Won and creates a Job Board job from the line items.
create table if not exists estimates (
  id serial primary key,
  lead_id integer not null references leads(id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'approved', 'changes_requested')),
  tax_rate numeric(5, 2) not null default 0,
  notes text not null default '',
  created_by text not null default '',
  sent_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists estimates_lead_unique_idx on estimates (lead_id);

create table if not exists estimate_line_items (
  id serial primary key,
  estimate_id integer not null references estimates(id) on delete cascade,
  item_name text not null default '',
  description text not null default '',
  color text not null default '',
  size text not null default '',
  quantity integer not null default 1,
  unit_price numeric(12, 2) not null default 0,
  taxable boolean not null default true,
  sort_order integer not null default 0
);
create index if not exists estimate_line_items_estimate_idx on estimate_line_items (estimate_id, sort_order);

alter table jobs add column if not exists estimate_id integer references estimates(id) on delete set null;
create index if not exists jobs_estimate_idx on jobs (estimate_id);

-- Pre-existing databases created before tax moved from a flat dollar amount
-- to a rate applied per taxable line item.
alter table estimates add column if not exists tax_rate numeric(5, 2) not null default 0;
alter table estimate_line_items add column if not exists taxable boolean not null default true;

-- Pre-existing databases created before a line item's catalog-matched name
-- and its free-text description became separate fields -- what was called
-- "description" was really the item name, so carry its values over rather
-- than losing them.
do $$
begin
  if exists (select 1 from information_schema.columns where table_name = 'estimate_line_items' and column_name = 'description')
    and not exists (select 1 from information_schema.columns where table_name = 'estimate_line_items' and column_name = 'item_name')
  then
    alter table estimate_line_items rename column description to item_name;
  end if;
end $$;
alter table estimate_line_items add column if not exists item_name text not null default '';
alter table estimate_line_items add column if not exists description text not null default '';
alter table estimate_line_items add column if not exists color text not null default '';
alter table estimate_line_items add column if not exists size text not null default '';

-- Catalog items: a master product list (name/number, display name, type,
-- vendor) managed from /portal/items -- independent of any client's own
-- stock inventory -- used to autocomplete estimate line item descriptions.
-- Expected to hold many thousands of rows, imported from a spreadsheet.
create table if not exists catalog_items (
  id serial primary key,
  item_number text not null,
  display_name text not null default '',
  item_type text not null default '',
  primary_vendor text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists catalog_items_number_key on catalog_items (item_number);
create index if not exists catalog_items_type_idx on catalog_items (item_type);
create index if not exists catalog_items_vendor_idx on catalog_items (primary_vendor);
create index if not exists catalog_items_display_name_idx on catalog_items (lower(display_name));

-- Wrapped in "table didn't exist yet" rather than plain "create table if not
-- exists" so the starter posting below is inserted exactly once, the moment
-- the table is first created -- never reappearing after someone deletes it.
do $$
begin
  if to_regclass('public.job_postings') is null then
    create table job_postings (
      id serial primary key,
      title text not null default '',
      location text not null default '',
      employment_type text not null default '',
      summary text not null default '',
      description text not null default '',
      requirements text not null default '',
      compensation text not null default '',
      benefits text not null default '',
      apply_url text not null default '',
      status text not null default 'not_live' check (status in ('live', 'not_live')),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index job_postings_status_idx on job_postings (status, updated_at desc);

    insert into job_postings (
      title, location, employment_type, summary, description, requirements, compensation, benefits, status
    ) values (
      'Account Executive', '', 'Full-time',
      $jpseed$Join HALO's sales team as an Account Executive, building and growing client relationships while delivering creative promotional brand solutions.$jpseed$,
      $jpseed$We are HALO! We connect people and brands to create unforgettable, meaningful, and lasting experiences that build brand engagement and loyalty for our over 60,000 clients globally, including over 100 of the Fortune 500. Our nearly 2,000 employees and 1,000 Account Executives located in 40+ sales offices across the United States are the reason HALO is #1 in our $25B industry.

HALO is looking for an Account Executive with 5+ years of proactive B2B sales experience to join an existing dynamic team! You will be tasked with learning and understanding our portfolio of projects, our capabilities and competitive advantages, generating meetings and penetrate new business with existing clients. You will also be responsible for developing, managing, and growing existing client accounts while meeting sales targets and expectations. Last but not least, you must exhibit high levels of professionalism and establish excellent customer relationships, manage client projects and deliver creative promotional brand solutions.

Note: this is a requisition created to help source external candidates for future opportunities. While HALO does not have any openings for this role at the moment, we are looking to proactively source for when the business need arises.

## Responsibilities

## Prospecting and Proactive Sales

- Identify new markets and business opportunities with existing clients
- Meet or exceed annual sales and gross profit goals

## Client and Project Management

- Develop and maintain strong client relationships
- Provide ongoing written and verbal communication throughout projects with both clients and internal support teams
- Handle challenges or obstacles with clients and/or vendors
- Understand and utilize all internal support resources and processes to mitigate project risk and maximize profits

## Sales Team Leadership

- Work closely with your support team to manage project workflow ensuring all project components are on task, on time and on budget
- Provide managerial support, leadership and clear direction on all projects
- Consistently demonstrate and convey a positive attitude, strong work ethic, trustworthiness and empathy

## More About HALO

At HALO, we energize our clients' brands and amplify their stories to capture the attention of those who matter most. That's why over 60,000 small- and mid-sized businesses partner with us, making us the global leader in the branded merchandise industry.

- Career Advancement: At HALO, we're passionate about promoting from within. Internal promotions have been key to our exponential growth over the past few years. With so many industry leaders at HALO, you'll have the opportunity to accelerate your career by learning from their experience, insights, and skills. Plus, you'll gain access to HALO's influential global network, leadership opportunities, and diverse perspectives.
- Culture: We love working here, and we're confident you will too. At HALO, you'll experience a culture of ingenuity, inclusion, and relentless determination. We push the limits of possibility and imagination by staying curious, humble, and bold breaking through yesterday's limits. Diversity fuels our creativity, and we thrive when each of us contributes to an inclusive environment based on respect, dignity, and equity. We hold ourselves to a high standard of excellence with a commitment to results and supporting one another with accountability, transparency, and dependability.
- Recognition: At HALO, your success is our success. You can count on us to celebrate your wins. Colleagues across the company will join in recognizing your milestones and nominating you for awards. Over time, you'll accumulate recognition that can be converted into gift cards, trips, concert tickets, and merchandise from your favorite brands.
- Flexibility: Many of our roles offer hybrid work options, and we pride ourselves on flexible schedules that help you balance professional and personal demands. We believe that supporting our customers is a top priority and trust that you and your manager will collaborate to create a schedule that achieves this goal.

## How to Apply

Click Apply above to submit your application. A resume is optional. Once you've submitted your application, you'll receive a confirmation email.

## Application Deadline

Applications are reviewed and processed only when there is a specific need or opportunity, rather than on a fixed schedule or at a set deadline. Because they are reviewed on an as-needed basis, a job posting will be removed once the position has been filled or is no longer available.

HALO is an equal opportunity employer. We celebrate diversity and are committed to creating an inclusive environment for all employees. We insist on an environment of mutual respect where equal employment opportunities are available to all applicants without regard to race, color, religion, sex, pregnancy (including childbirth, lactation and related medical conditions), national origin, age, physical and mental disability, marital status, sexual orientation, gender identity, gender expression, genetic information (including characteristics and testing), military and veteran status, and any other characteristic protected by applicable law. Inclusion is a core value at HALO and we seek to recruit, develop and retain the most talented people.

HALO participates in E-Verify. Please see the following notices in English and Spanish for important information: [E-Verify Participation](https://www.e-verify.gov/sites/default/files/everify/posters/EVerifyParticipationPoster.pdf) and [Right to Work](https://www.e-verify.gov/sites/default/files/everify/posters/IER_RightToWorkPoster%20Eng_Es.pdf).

HALO is committed to working with and providing reasonable accommodations to individuals with disabilities. If you need reasonable accommodation because of a disability for any part of the employment process, including the online application and/or overall selection process, you may email us at {{inquiryEmail}}.$jpseed$,
      $jpseed$- Bachelor's degree (BA) in marketing, communications, business or related field, or equivalent combination of experience and education
- 5+ years' experience in a creative B2B sales role
- Proficient in Microsoft applications (Word, Excel, Outlook and PowerPoint)
- Established prospecting and presentation skills and account management experience
- Some experience in or exposure to the promotional products industry is a major plus
- Excellent oral, written and interpersonal communication skills
- Strong business math experience
- Detail oriented, exceptional organizational skills and the ability to deliver under deadlines with a high level of accuracy
- Strong work ethic that supports working independently, under minimal supervision as well as the ability to work effectively in a collaborative team environment with a dynamic range of people
- Ability to handle sensitive situations with tact and well-reasoned judgment
- Proven ability to provide outstanding client service
- Curious, flexible with a positive "can do" attitude
- Ability to effectively provide, receive and respond positively to constructive feedback
- Willing to proactively seek out information, training and other resources needed to facilitate continual professional development necessary to be successful in this position
- Must be able to travel up to 6x a year$jpseed$,
      $jpseed$This position has a salary range of $60,000-$80,000, determined by an existing book of business brought to HALO or based on account(s) HALO plans to assign once employed. In addition to a competitive base salary, this role offers biweekly commission payments ranging from 9%-35% based on gross margin achieved. This range is a general guideline reflecting a broad spectrum of US labor markets; compensation decisions also account for the scope of the role, your experience, location, education, key skills, and internal and external market data.$jpseed$,
      $jpseed$At HALO, we offer benefits that support all aspects of your life, helping you find a work-life balance that's right for you. Our comprehensive benefits include nationwide coverage for Medical, Dental, Vision, Life, and Disability insurance, along with additional Voluntary Benefits. Prepare for your financial future with our 401(k) Retirement Savings Plan, Health Savings Accounts (HSA), and Flexible Spending Accounts (FSA).$jpseed$,
      'not_live'
    );
  end if;
end $$;

create table if not exists vendors (
  id serial primary key,
  name text not null default '',
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  address_name text not null default '',
  address_line1 text not null default '',
  address_line2 text not null default '',
  address_city text not null default '',
  address_state text not null default '',
  address_zip text not null default '',
  address_country text not null default 'US',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists vendors_name_idx on vendors (lower(name));

-- Links this vendor to an existing Mercury Books vendor (a banking recipient
-- Mercury has already linked to a counterparty) -- Mercury's API can't create
-- vendors, only list ones that already exist there, so this is a one-time
-- manual pick rather than a find-or-create like customers.mercury_customer_id.
alter table vendors add column if not exists mercury_recipient_id text;
alter table vendors add column if not exists mercury_counterparty_id text;
alter table vendors add column if not exists mercury_vendor_name text not null default '';

create sequence if not exists purchase_order_number_seq;

create table if not exists purchase_orders (
  id serial primary key,
  po_number integer not null default 0,
  vendor_id integer references vendors(id) on delete set null,
  job_id integer references jobs(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'received', 'cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists purchase_orders_number_key on purchase_orders (po_number);
create index if not exists purchase_orders_vendor_idx on purchase_orders (vendor_id);
create index if not exists purchase_orders_job_idx on purchase_orders (job_id);
create index if not exists purchase_orders_status_idx on purchase_orders (status);

-- Points at this PO's "PO #GM<n>" folder under Files -- left null until the
-- first document is attached, at which point that folder (and its "Purchase
-- Order" parent, if needed) is created lazily rather than for every PO.
alter table purchase_orders add column if not exists folder_id integer references file_folders(id) on delete set null;

-- Points at this job's "<order number> -- Submitted Art" folder under Files --
-- left null until the customer's first uploaded image is saved there (see
-- captureCheckoutSession), at which point that folder (and its shared
-- "Submitted Art" parent, if needed) is created lazily, same pattern as
-- purchase_orders.folder_id above.
alter table jobs add column if not exists folder_id integer references file_folders(id) on delete set null;

-- Who and where this PO's goods ship to -- defaulted client-side to the
-- business's own address at creation time, but stored and editable per PO.
alter table purchase_orders add column if not exists ship_to_name text not null default '';
alter table purchase_orders add column if not exists ship_to_line1 text not null default '';
alter table purchase_orders add column if not exists ship_to_line2 text not null default '';
alter table purchase_orders add column if not exists ship_to_city text not null default '';
alter table purchase_orders add column if not exists ship_to_state text not null default '';
alter table purchase_orders add column if not exists ship_to_zip text not null default '';
alter table purchase_orders add column if not exists ship_to_country text not null default 'US';

-- Whether the vendor has invoiced for this PO -- independent of status, set manually by staff.
alter table purchase_orders add column if not exists billed boolean not null default false;

create table if not exists purchase_order_lines (
  id serial primary key,
  purchase_order_id integer not null references purchase_orders(id) on delete cascade,
  item_name text not null default '',
  description text not null default '',
  color text not null default '',
  size text not null default '',
  quantity integer not null default 0,
  unit_cost numeric(10, 2) not null default 0,
  sort_order integer not null default 0
);
create index if not exists purchase_order_lines_po_idx on purchase_order_lines (purchase_order_id, sort_order);

-- A purchase order can now cover goods for more than one job (one vendor
-- order split across jobs), so the links move from the single job_id
-- column above to this join table; job_id itself is left in place rather
-- than dropped, and this one-time copy carries over anything already set.
create table if not exists purchase_order_jobs (
  purchase_order_id integer not null references purchase_orders(id) on delete cascade,
  job_id integer not null references jobs(id) on delete cascade,
  primary key (purchase_order_id, job_id)
);
create index if not exists purchase_order_jobs_job_idx on purchase_order_jobs (job_id);
insert into purchase_order_jobs (purchase_order_id, job_id)
  select id, job_id from purchase_orders where job_id is not null
  on conflict do nothing;

-- A Stripe Checkout Session requested for a job -- a job can have more than
-- one (an expired link replaced by a fresh one), so this is a log, not a
-- single column on jobs. The webhook flips a row to 'paid'/'expired' by
-- matching stripe_session_id; nothing else in the app writes those states.
create table if not exists job_payments (
  id serial primary key,
  job_id integer not null references jobs(id) on delete cascade,
  stripe_session_id text not null unique,
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'canceled')),
  amount numeric(12, 2) not null default 0,
  checkout_url text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists job_payments_job_idx on job_payments (job_id, created_at desc);

-- Mercury Books invoice id (via the Books Invoicing API, not a raw journal
-- entry -- Mercury's Accounts Receivable ledger only accepts changes
-- through an invoice object) once this job's invoice has been posted, plus
-- the subtotal/tax it was posted with, so a later change to the invoice can
-- be detected against what Mercury was last told and the invoice corrected
-- in place instead of silently drifting from it.
alter table jobs add column if not exists mercury_ar_entry_id text;
alter table jobs add column if not exists mercury_ar_subtotal numeric;
alter table jobs add column if not exists mercury_ar_tax numeric;

-- Payment collection isn't posted to Mercury at all -- marking an invoice
-- paid there requires matching a real, settled bank transaction, which
-- Mercury's API doesn't expose a way to do without one, so that stays a
-- manual step in Mercury (same as reconciling Stripe deposits already is).
alter table jobs drop column if exists mercury_payment_entry_id;
alter table jobs drop column if exists mercury_payment_amount;

-- The Mercury Invoicing customer id (from /ar/customers) matched or
-- created for this customer, reused on every invoice so the same portal
-- customer never gets a duplicate Mercury customer record.
alter table customers add column if not exists mercury_customer_id text;

-- Tracking numbers for a job's shipment -- a separate table, not a single
-- column, because a shipment can span several cartons, each with its own
-- tracking number and carrier.
create table if not exists job_shipments (
  id serial primary key,
  job_id integer not null references jobs(id) on delete cascade,
  tracking_number text not null,
  carrier text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists job_shipments_job_idx on job_shipments (job_id, created_at desc);

-- When the customer was last emailed a shipment notification, so the Job
-- Board can show it was already sent (and let staff resend deliberately)
-- instead of sending a duplicate without realizing one already went out.
alter table jobs add column if not exists shipment_notified_at timestamptz;

-- When staff last manually sent this job's order confirmation -- for jobs
-- created directly on the Job Board (not through online checkout, which
-- already emails its own order confirmation automatically on capture).
alter table jobs add column if not exists order_confirmation_sent_at timestamptz;

-- The date this job is scheduled to run at its production facility -- shown
-- on the Job Board card and what the Calendar view places jobs on, separate
-- from in_hand_date (when the customer needs it, not when it's produced).
alter table jobs add column if not exists production_date date;

-- Which processor created a payment link -- PayPal joined Stripe as a
-- second option, so job_payments rows need to say which one they're from.
-- stripe_session_id was NOT NULL UNIQUE when Stripe was the only option;
-- a PayPal row leaves it null, which a UNIQUE constraint already allows.
alter table job_payments add column if not exists provider text not null default 'stripe';
alter table job_payments add column if not exists paypal_order_id text;
alter table job_payments alter column stripe_session_id drop not null;

-- A random, unguessable token so a customer can open a public, no-login
-- invoice-and-pay page for a job -- generated lazily on first request
-- rather than for every job up front.
alter table jobs add column if not exists invoice_token text unique;

-- Helcim joined as a third processor. HelcimPay.js has no checkout-session
-- URL to redirect to -- it renders a modal client-side from a checkoutToken,
-- and the matching secretToken (kept server-side only, never sent to the
-- browser) later verifies the transaction response's hash. Both expire
-- after 60 minutes. helcim_transaction_id is filled in once paid.
alter table job_payments add column if not exists helcim_checkout_token text;
alter table job_payments add column if not exists helcim_secret_token text;
alter table job_payments add column if not exists helcim_transaction_id text;

-- Gates an order from the client's own view of their portal until a staff
-- member signs off on it. Null means pending; set means visible. The
-- default now() only backfills orders that existed before this column was
-- added (already-live under the old always-visible behavior) -- every
-- insert from here on sets it explicitly, so the default never applies to a
-- genuinely new order.
alter table orders add column if not exists approved_at timestamptz default now();

-- PayPal moved from a plain Orders-API checkout link to a hosted PayPal
-- Invoice (nicer UI) -- paypal_order_id stays for any in-flight order from
-- before this change; new PayPal payments key off this column instead.
alter table job_payments add column if not exists paypal_invoice_id text;

-- Which processor(s) customers are allowed to pay with -- a single settings
-- row, same shape as business_info. Seeded with PayPal as the only one
-- enabled; staff change it from the Credit Card Processing admin page.
create table if not exists payment_processor_settings (
  id integer primary key default 1,
  stripe_enabled boolean not null default false,
  paypal_enabled boolean not null default true,
  helcim_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint payment_processor_settings_single_row check (id = 1)
);

insert into payment_processor_settings (id, stripe_enabled, paypal_enabled, helcim_enabled)
select 1, false, true, false
where not exists (select 1 from payment_processor_settings);

-- Lets staff mark a customer inactive without deleting them -- deleting is
-- blocked outright once they have any jobs (see deleteCustomer).
alter table customers add column if not exists active boolean not null default true;

-- Pricing for the Lovable-built designer (a separate app/database) -- staff
-- edit it here, and a daily cron job pushes this row's config into that
-- app's own Supabase, so there's one place to edit pricing instead of two.
-- Single row, same shape as business_info. last_synced_at is null until the
-- first successful push.
create table if not exists designer_pricing_settings (
  id integer primary key default 1,
  config jsonb not null default '{}',
  last_synced_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint designer_pricing_settings_single_row check (id = 1)
);

insert into designer_pricing_settings (id, config)
select 1, '{
  "basePrice": { "tee": 8.5, "longsleeve": 12, "crew": 18, "hoodie": 24 },
  "deliveryPerUnit": { "tee": 0.75, "longsleeve": 0.9, "crew": 1.25, "hoodie": 1.5 },
  "sizeUpcharge": { "2XL": 2, "3XL": 3 },
  "printFirstColor": 2.5,
  "printExtraColor": 0.75,
  "maxColors": 4,
  "quantityBreaks": [
    { "min": 1, "discount": 0 },
    { "min": 12, "discount": 0.15 },
    { "min": 24, "discount": 0.25 },
    { "min": 50, "discount": 0.35 },
    { "min": 100, "discount": 0.45 }
  ],
  "rushOptions": [
    { "id": "standard", "label": "Standard", "days": "10 business days", "surcharge": 0 },
    { "id": "rush", "label": "Rush", "days": "5 business days", "surcharge": 0.25 },
    { "id": "express", "label": "Express", "days": "3 business days", "surcharge": 0.5 }
  ]
}'::jsonb
where not exists (select 1 from designer_pricing_settings);

-- The in-house custom designer was removed in favor of the Lovable-built
-- one. Its data was exported first; this is a no-op once both are gone.
drop table if exists custom_designs cascade;
drop table if exists design_products cascade;

-- Real per-color product photos for the /product_design_tool designer,
-- uploaded by staff at /portal/admin/designer-products. key is the same
-- path the designer would otherwise guess by naming convention (e.g.
-- "/products/tee-front-navy.png"), so a staff upload simply takes priority
-- over that guess; a color with neither falls back to tinting the base
-- placeholder image (see getSideImage in designer-products.ts).
create table if not exists designer_product_images (
  key text primary key,
  url text not null,
  updated_at timestamptz not null default now()
);

-- Where the print area (the box a customer's design must stay inside) sits
-- on each product side, set by staff at /portal/admin/designer-products.
-- key is "{productId}:{sideId}" -- the same box applies to every color of
-- that side, since only the photo changes between colors, not the garment
-- shape. A side with no row here just uses its hardcoded catalog default
-- (see PRODUCTS in designer-catalog.ts).
create table if not exists designer_print_areas (
  key text primary key,
  left_pct double precision not null,
  top_pct double precision not null,
  width_pct double precision not null,
  height_pct double precision not null,
  updated_at timestamptz not null default now()
);

-- Per-product color customizations set by staff at
-- /portal/admin/designer-products. A row for a color_id that already exists
-- in that product's catalog color list (see APPAREL_COLORS in
-- designer-catalog.ts) renames/recolors it for that product only; a row
-- whose color_id isn't in the catalog is a brand-new color staff added just
-- for that product. A product with no rows here just uses its catalog
-- default color list unchanged.
create table if not exists designer_product_colors (
  product_id text not null,
  color_id text not null,
  name text not null,
  hex text not null,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (product_id, color_id)
);

-- Staff-created products, added one at a time at /portal/admin/designer-products
-- or in bulk via CSV import, on top of the handful of built-in products
-- hardcoded in PRODUCTS (designer-catalog.ts). sizes and sides are stored as
-- JSON here since each product's side list (and, for apparel, its own size
-- run -- a crewneck starting at S vs. a hoodie starting at XS) is set once
-- at creation rather than edited field-by-field like the override tables
-- above. A new product's sides start with a shared placeholder image, same
-- as the built-in ones, until staff upload a real photo per color via the
-- existing designer_product_images flow.
create table if not exists designer_products (
  id text primary key,
  name text not null,
  category text not null default 'Apparel',
  description text not null default '',
  sizes jsonb not null default '[]',
  sides jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Staff edits to a product's name, item number, or brand -- applies to ANY
-- product (built-in or staff-created) the same way, since the built-in ones
-- are hardcoded and have no row of their own to update directly. An empty
-- name means "not renamed"; the base product's own name is kept instead.
create table if not exists designer_product_overrides (
  product_id text primary key,
  name text not null default '',
  item_number text not null default '',
  brand text not null default '',
  updated_at timestamptz not null default now()
);

-- Every save a customer makes from /product_design_tool. token is the public
-- link's id -- NOT unique here on purpose: saving again under the same
-- token (continuing from the link, or saving again in the same session)
-- inserts another row with that token rather than overwriting, so staff can
-- see the whole history of a customer coming back and revising their
-- design (see /portal/admin/saved-designs). The newest row for a token is
-- what the link shows when reopened.
create table if not exists designer_saved_designs (
  id serial primary key,
  token text not null,
  email text not null default '',
  name text not null default '',
  product_id text not null,
  color_id text not null,
  design jsonb not null,
  quantities jsonb not null,
  rush_id text,
  price_cents integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists designer_saved_designs_token_idx on designer_saved_designs (token);
create index if not exists designer_saved_designs_email_idx on designer_saved_designs (lower(email));

-- A customer's self-checkout cart from /product_design_tool, turned into
-- one PayPal order at checkout and, once that order is captured, into a
-- Job (see designer-cart.ts). paypal_order_id is set once the PayPal
-- order is created (a customer can abandon checkout before that, leaving
-- it null) and is what both the direct capture call and the PayPal
-- webhook's fallback capture look this row up by.
create table if not exists designer_checkout_sessions (
  id serial primary key,
  paypal_order_id text unique,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  cart jsonb not null,
  customer_name text not null default '',
  customer_email text not null default '',
  customer_phone text not null default '',
  shipping_name text not null default '',
  shipping_line1 text not null default '',
  shipping_line2 text not null default '',
  shipping_city text not null default '',
  shipping_state text not null default '',
  shipping_zip text not null default '',
  shipping_country text not null default 'US',
  subtotal_cents integer not null default 0,
  total_cents integer not null default 0,
  job_id integer references jobs(id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists designer_checkout_sessions_order_idx on designer_checkout_sessions (paypal_order_id);
alter table designer_checkout_sessions add column if not exists billing_name text not null default '';
alter table designer_checkout_sessions add column if not exists billing_line1 text not null default '';
alter table designer_checkout_sessions add column if not exists billing_line2 text not null default '';
alter table designer_checkout_sessions add column if not exists billing_city text not null default '';
alter table designer_checkout_sessions add column if not exists billing_state text not null default '';
alter table designer_checkout_sessions add column if not exists billing_zip text not null default '';
alter table designer_checkout_sessions add column if not exists billing_country text not null default 'US';

-- Sales tax compliance (Phase 1: settings, categories, exemptions -- no calculation yet, nothing
-- here changes an invoice total or a checkout amount). Single-tenant (one seller), so this is keyed
-- by state alone rather than a separate sellers table.

-- Per-state mode, never delegable -- same "governs where money goes, whatever Roles & Permissions
-- says" precedent as Credit Card Processing. Default off for both: going live needs a real
-- registration number, an effective date, and an admin's own switch (see sales_tax_mode_change_log).
create table if not exists sales_tax_state_setting (
  state text primary key,
  mode text not null default 'off',
  registration_number text not null default '',
  registration_effective_date date,
  switched_by text,
  switched_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into sales_tax_state_setting (state, mode)
values ('FL', 'off'), ('NY', 'off')
on conflict (state) do nothing;

-- Audit trail of every mode flip -- who, when, and what registration info was on file at the time.
create table if not exists sales_tax_mode_change_log (
  id serial primary key,
  state text not null,
  old_mode text not null,
  new_mode text not null,
  registration_number text not null default '',
  registration_effective_date date,
  changed_by text not null,
  changed_at timestamptz not null default now(),
  reason text not null default ''
);

-- Tax category for the ops catalog (Items) -- feeds the calculation engine once it exists. Blank
-- means "needs review" (unmapped), not "not taxable".
alter table catalog_items add column if not exists tax_category text not null default '';

-- Same override table the designer catalog already uses for name/item number/brand -- tax_category
-- joins them so there's still one edit path for every product field, built-in or staff-created.
alter table designer_product_overrides add column if not exists tax_category text not null default '';

-- A customer's sales tax exemption claim for one state. Not unique per customer+state on purpose --
-- certificates expire and get renewed (Florida's resale certificate is annual), so the old one stays
-- as history rather than being overwritten. A claim only reduces calculated tax once staff mark it
-- verified (verified_by/verified_at); an uploaded certificate alone doesn't. document_url points at
-- the uploaded certificate file (same blob storage every other upload in this app uses).
create table if not exists customer_tax_exemptions (
  id serial primary key,
  customer_id integer not null references customers(id) on delete cascade,
  state text not null,
  certificate_type text not null default '',
  certificate_number text not null default '',
  valid_from date,
  valid_to date,
  document_url text not null default '',
  document_name text not null default '',
  verified_by text,
  verified_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_tax_exemptions_customer_idx on customer_tax_exemptions (customer_id);

-- Phase 2: the calculation engine. Reference data (rates/rules) is loaded from the checked-in
-- JSON files in lib/portal/tax-data by loadSalesTaxReferenceData() -- see sales-tax-data.ts --
-- whenever its checksum changes, recorded in sales_tax_data_load. Never edit these rows by hand.
create table if not exists sales_tax_data_load (
  id serial primary key,
  kind text not null,
  version text not null default '',
  checksum text not null,
  row_count integer not null,
  loaded_at timestamptz not null default now()
);
create index if not exists sales_tax_data_load_kind_idx on sales_tax_data_load (kind, loaded_at desc);

create table if not exists sales_tax_fl_rates (
  county text not null,
  calendar_year integer not null,
  effective_from date not null,
  effective_to date not null,
  state_rate_pct numeric(6,3) not null,
  county_surtax_pct numeric(6,3) not null,
  combined_rate_pct numeric(6,3) not null,
  surtax_item_cap_usd numeric(12,2) not null,
  source text not null default '',
  primary key (county, calendar_year)
);

create table if not exists sales_tax_ny_rates (
  jurisdiction text not null,
  effective_from date not null,
  kind text not null default '',
  reporting_code text not null default '',
  combined_rate_pct numeric(6,3) not null,
  in_mctd boolean not null default false,
  clothing_local_exemption text not null default '',
  clothing_rate_under_110_pct numeric(6,3),
  effective_to date,
  source text not null default '',
  primary key (jurisdiction, effective_from)
);

create table if not exists sales_tax_rules (
  id text primary key,
  state text not null,
  topic text not null default '',
  item text not null default '',
  taxability text not null default '',
  conditions text not null default '',
  source_url text not null default '',
  source_name text not null default '',
  effective_date date,
  status text not null default '',
  notes text not null default '',
  rules_version text not null default ''
);

-- Open business fact FL-SHIP-01 asks Jake to supply: can a customer avoid the shipping charge
-- (e.g. a pickup option)? Default "unknown" -- per the rules, that means treat shipping as
-- taxable and flag it, not guess "no".
create table if not exists sales_tax_shipping_policy (
  state text primary key,
  customer_can_avoid_shipping text not null default 'unknown',
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into sales_tax_shipping_policy (state, customer_can_avoid_shipping) values ('FL','unknown'), ('NY','unknown')
  on conflict (state) do nothing;

-- One per calculation -- see sales-tax-engine.ts. Separate from every table that feeds a real
-- invoice total, PDF, email or payment: this never gets joined into those, only read back for
-- admin display and, once a state is live and the tax date is on/after its effective date, used
-- to set the real tax charged (still never by editing this table, only by reading estimated_tax).
create table if not exists tax_estimate (
  id serial primary key,
  invoice_kind text not null,
  invoice_id text not null,
  state text not null default '',
  mode_at_calculation text not null default 'off',
  status text not null,
  tax_date date not null,
  ship_to_snapshot jsonb not null default '{}',
  jurisdiction text not null default '',
  reporting_code text not null default '',
  lookup_method text not null default '',
  lookup_version text not null default '',
  lookup_data_version text not null default '',
  rate_version text not null default '',
  rule_version text not null default '',
  estimated_tax numeric(12,2),
  flags jsonb not null default '[]',
  reason text not null default '',
  calculated_at timestamptz not null default now(),
  supersedes_id integer references tax_estimate(id)
);
create index if not exists tax_estimate_invoice_idx on tax_estimate (invoice_kind, invoice_id, calculated_at desc);

create table if not exists tax_estimate_line (
  id serial primary key,
  estimate_id integer not null references tax_estimate(id) on delete cascade,
  line_id text not null default '',
  category text not null default '',
  quantity numeric not null default 0,
  unit_price numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  taxable_base numeric(12,2) not null default 0,
  rate_applied numeric(8,5) not null default 0,
  tax_before_rounding numeric(14,6) not null default 0,
  rule_ids jsonb not null default '[]',
  flags jsonb not null default '[]'
);
create index if not exists tax_estimate_line_estimate_idx on tax_estimate_line (estimate_id);

-- Self-service exemption certificate collection: staff email a customer a
-- one-time link (see exemption-requests.ts); the customer uploads their
-- certificate with no portal login, the file gets read automatically (see
-- exemption-ocr.ts) and an unverified customer_tax_exemptions row is
-- created from whatever was extracted -- a human still has to verify it.
create table if not exists customer_tax_exemption_requests (
  id serial primary key,
  customer_id integer not null references customers(id) on delete cascade,
  token text not null unique,
  state text not null,
  status text not null default 'pending',
  sent_by text not null default '',
  sent_at timestamptz not null default now(),
  submitted_at timestamptz,
  exemption_id integer references customer_tax_exemptions(id) on delete set null,
  canceled_at timestamptz
);
create index if not exists customer_tax_exemption_requests_customer_idx on customer_tax_exemption_requests (customer_id);
create index if not exists customer_tax_exemption_requests_token_idx on customer_tax_exemption_requests (token);

-- A vendor bill not tied to a formal Purchase Order (e.g. a one-off invoice,
-- a recurring expense). Its documents live in Files the same lazy-folder way
-- a PO's do -- see ensureBillFolder in bills.ts.
create table if not exists bills (
  id serial primary key,
  vendor_id integer references vendors(id) on delete set null,
  vendor_name text not null default '',
  job_id integer references jobs(id) on delete set null,
  notes text not null default '',
  folder_id integer references file_folders(id) on delete set null,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bills_vendor_idx on bills (vendor_id);
create index if not exists bills_job_idx on bills (job_id);

-- Accrual posting to Mercury Books: a bill books as one line against whichever
-- GL expense ledger it's categorized under, the moment it's entered -- not
-- when it's paid. amount/ledger start blank on older rows, which just means
-- they predate this and are never picked up by the Mercury sync.
alter table bills add column if not exists amount numeric(12,2) not null default 0;
alter table bills add column if not exists ledger_id text not null default '';
alter table bills add column if not exists ledger_name text not null default '';
alter table bills add column if not exists reference_number text not null default '';
alter table bills add column if not exists issued_date date not null default current_date;
alter table bills add column if not exists due_date date;
-- The posted Mercury bill's id/line id, plus the amount+ledger it was last
-- posted with (mirrors jobs.mercury_ar_*) -- lets a later edit tell whether
-- Mercury still matches and correct it in place rather than re-posting.
alter table bills add column if not exists mercury_bill_id text;
alter table bills add column if not exists mercury_bill_line_id text;
alter table bills add column if not exists mercury_bill_amount numeric(12,2);
alter table bills add column if not exists mercury_bill_ledger_id text;
-- Paid tracking here is portal-only bookkeeping, not a Mercury Books write --
-- Mercury has no API to mark a bill paid without matching it to an actual
-- settled transaction (its own docs: "Mark paid without a matching
-- transaction -- Not available today. Do this in Books."). This just
-- records what staff says happened so the portal's own bill list is useful,
-- independent of whatever a bookkeeper later reconciles inside Mercury.
alter table bills add column if not exists paid boolean not null default false;
alter table bills add column if not exists paid_at timestamptz;
alter table bills add column if not exists paid_method text not null default '';
alter table bills add column if not exists paid_note text not null default '';

-- One row per time a Purchase Order or Bill document was emailed to Mercury's
-- Bill Pay inbox for approval (see mercury-bill-pay.ts) -- a file can be sent
-- more than once (e.g. a resend), so this is an append-only log, not a flag
-- on folder_files. There's no API to read back whether Mercury approved it,
-- so this only ever records that staff sent it, not what happened after.
create table if not exists mercury_bill_sends (
  id serial primary key,
  folder_file_id integer not null references folder_files(id) on delete cascade,
  sent_by text not null default '',
  sent_at timestamptz not null default now()
);
create index if not exists mercury_bill_sends_file_idx on mercury_bill_sends (folder_file_id, sent_at desc);

-- General audit trail for sensitive actions that don't already have their own purpose-built log
-- (sales_tax_mode_change_log keeps doing that one job). actor_user_id is kept even though
-- actor_label is the display copy, so a deleted/renamed login doesn't erase who did what.
create table if not exists audit_log (
  id serial primary key,
  created_at timestamptz not null default now(),
  actor_label text not null default '',
  actor_user_id integer,
  action text not null,
  summary text not null,
  meta jsonb not null default '{}'
);
create index if not exists audit_log_created_at_idx on audit_log (created_at desc);

-- Links a saved design to the logged-in client who saved it, so they can find it again in
-- the portal without needing their original /design/<token> link. Set automatically on save
-- when the request carries a client session; null for anonymous saves (the only kind that
-- existed before this column), which the portal falls back to matching by email for.
alter table designer_saved_designs add column if not exists customer_id integer references customers(id) on delete set null;
create index if not exists designer_saved_designs_customer_idx on designer_saved_designs (customer_id);

-- Tracks a vendor return from request through reimbursement. ra_number is the vendor's own
-- number (there's nothing for us to auto-assign, unlike a PO), so it's just free text.
create table if not exists return_authorizations (
  id serial primary key,
  vendor_id integer references vendors(id) on delete set null,
  ra_number text not null default '',
  status text not null default 'open' check (status in ('open', 'shipped', 'completed', 'cancelled')),
  reimbursement_method text not null default 'other' check (reimbursement_method in ('credit', 'refund', 'replacement', 'other')),
  notes text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists return_authorizations_vendor_idx on return_authorizations (vendor_id);
create index if not exists return_authorizations_status_idx on return_authorizations (status);

alter table return_authorizations add column if not exists tracking_number text not null default '';
alter table return_authorizations add column if not exists carrier text not null default '';

-- An invoice's own ship-to, independent of the customer's address on file --
-- blank (the default) means "use the customer's shipping address", same
-- fallback the invoice PDF already used before this existed.
alter table jobs add column if not exists ship_to_name text not null default '';
alter table jobs add column if not exists ship_to_line1 text not null default '';
alter table jobs add column if not exists ship_to_line2 text not null default '';
alter table jobs add column if not exists ship_to_city text not null default '';
alter table jobs add column if not exists ship_to_state text not null default '';
alter table jobs add column if not exists ship_to_zip text not null default '';
alter table jobs add column if not exists ship_to_country text not null default 'US';

-- Tax category per line item (see tax-categories.ts) -- lets the sales tax
-- engine apply FL/NY's per-category rules instead of one flat rate for the
-- whole invoice. Blank means "needs review", same convention as elsewhere.
alter table job_line_items add column if not exists tax_category text not null default '';

-- The sales tax engine's own calculated tax for this job, in place of the
-- flat manual tax rate -- only ever set for a FL/NY ship-to once that state
-- is live for this tax date and the engine could calculate cleanly (see
-- isLiveForTaxDate() in sales-tax.ts). Null means "use the manual rate",
-- the behavior every job had before this existed.
alter table jobs add column if not exists tax_override_amount numeric;

-- A customer's own permanent identifier -- assigned once when the record is
-- created (createCustomer, importCustomers) and never touched by an update,
-- so it can't change afterward. Backfilled once below for customers created
-- before this existed; safe to run on every deploy since it only ever
-- matches rows that still have no number.
create sequence if not exists customer_number_seq;
alter table customers add column if not exists customer_number text not null default '';
update customers set customer_number = 'CUST-' || lpad(nextval('customer_number_seq')::text, 6, '0')
  where customer_number = '';

-- A customer's own Files folder ("Customer Docs" -> customer name), lazily
-- created on the first document upload -- same pattern as
-- purchase_orders.folder_id/jobs.folder_id below, so a customer's documents
-- live in the File Cabinet itself rather than a separate table.
alter table customers add column if not exists folder_id integer references file_folders(id) on delete set null;

-- One-time move of any customer document uploaded while customer_files was
-- its own table into the File Cabinet, then the table is dropped for good.
-- Guarded by the table's existence, so this is a no-op on every deploy after
-- the first one that finds it.
do $$
declare
  root_id integer;
  rec record;
  new_folder_id integer;
  base_token text;
  candidate_token text;
  suffix integer;
begin
  if exists (select 1 from information_schema.tables where table_name = 'customer_files') then
    select id into root_id from file_folders where parent_folder_id is null and name = 'Customer Docs';
    if root_id is null then
      insert into file_folders (name, parent_folder_id, share_token, created_by)
      values ('Customer Docs', null, 'customer-docs', 'system')
      returning id into root_id;
    end if;

    for rec in
      select c.id as customer_id, coalesce(nullif(c.company_name, ''), nullif(trim(c.first_name || ' ' || c.last_name), ''), 'Customer #' || c.id) as display_name
      from customers c
      where c.folder_id is null and exists (select 1 from customer_files cf where cf.customer_id = c.id)
    loop
      base_token := lower(regexp_replace(rec.display_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || rec.customer_id;
      candidate_token := base_token;
      suffix := 2;
      while exists (select 1 from file_folders where share_token = candidate_token) loop
        candidate_token := base_token || '-' || suffix;
        suffix := suffix + 1;
      end loop;

      insert into file_folders (name, parent_folder_id, share_token, created_by)
      values (rec.display_name, root_id, candidate_token, 'system')
      returning id into new_folder_id;

      insert into folder_files (folder_id, file_name, url, content_type, size, uploaded_by, created_at)
      select new_folder_id, file_name, url, content_type, size, uploaded_by, created_at
      from customer_files where customer_id = rec.customer_id;

      update customers set folder_id = new_folder_id where id = rec.customer_id;
    end loop;

    drop table customer_files;
  end if;
end $$;

-- Every email the portal has sent to a customer (order/shipment/processing
-- confirmations, exemption certificate requests, etc.), for the Communication
-- tab's trail -- recorded alongside the real send, success or failure, never
-- instead of it.
create table if not exists customer_email_log (
  id serial primary key,
  customer_id integer not null references customers(id) on delete cascade,
  job_id integer references jobs(id) on delete set null,
  kind text not null default '',
  to_email text not null default '',
  subject text not null default '',
  body_html text not null default '',
  status text not null default 'sent' check (status in ('sent', 'failed')),
  error text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists customer_email_log_customer_id_idx on customer_email_log (customer_id, created_at desc);

-- Renames the Purchase Order root Files folder to match the name staff
-- actually expect; a no-op once it's already been renamed.
update file_folders set name = 'Purchase Order Docs' where parent_folder_id is null and name = 'Purchase Order';

-- Saved "ship to" addresses staff can pick from on a purchase order instead of retyping the same
-- warehouse/location address every time -- a label plus a full address, nothing fancier.
create table if not exists po_ship_to_addresses (
  id serial primary key,
  label text not null default '',
  name text not null default '',
  line1 text not null default '',
  line2 text not null default '',
  city text not null default '',
  state text not null default '',
  zip text not null default '',
  country text not null default 'US',
  created_at timestamptz not null default now()
);

-- Points at this job's general "Job Files / <order number>" folder under Files -- separate from
-- jobs.folder_id, which is the customer's "Submitted Art" folder for this job. Left null until the
-- first general file is attached, same lazy-create-on-first-use pattern as the other folder_id columns.
alter table jobs add column if not exists files_folder_id integer references file_folders(id) on delete set null;

-- One-time move of any job file uploaded while job_files was its own table into the File Cabinet,
-- then the table is dropped for good. Guarded by the table's existence, so this is a no-op on every
-- deploy after the first one that finds it. Mirrors the customer_files migration above.
do $$
declare
  root_id integer;
  rec record;
  new_folder_id integer;
  base_token text;
  candidate_token text;
  suffix integer;
begin
  if exists (select 1 from information_schema.tables where table_name = 'job_files') then
    select id into root_id from file_folders where parent_folder_id is null and name = 'Job Files';
    if root_id is null then
      insert into file_folders (name, parent_folder_id, share_token, created_by)
      values ('Job Files', null, 'job-files', 'system')
      returning id into root_id;
    end if;

    for rec in
      select j.id as job_id, coalesce(nullif(j.sales_order_number, ''), nullif(j.job_name, ''), 'Job #' || j.id) as display_name
      from jobs j
      where j.files_folder_id is null and exists (select 1 from job_files jf where jf.job_id = j.id)
    loop
      base_token := lower(regexp_replace(rec.display_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || rec.job_id;
      candidate_token := base_token;
      suffix := 2;
      while exists (select 1 from file_folders where share_token = candidate_token) loop
        candidate_token := base_token || '-' || suffix;
        suffix := suffix + 1;
      end loop;

      insert into file_folders (name, parent_folder_id, share_token, created_by)
      values (rec.display_name, root_id, candidate_token, 'system')
      returning id into new_folder_id;

      insert into folder_files (folder_id, file_name, url, content_type, size, uploaded_by, created_at)
      select new_folder_id, file_name, url, content_type, size, uploaded_by, created_at
      from job_files where job_id = rec.job_id;

      update jobs set files_folder_id = new_folder_id where id = rec.job_id;
    end loop;

    drop table job_files;
  end if;
end $$;

-- designer_product_images.key used to be derived purely from a product side's
-- image path (e.g. "/products/tee-front-navy.png"). Every staff-created
-- product defaults to the same placeholder image path (see
-- APPAREL_DEFAULT_SIDES/OTHER_DEFAULT_SIDES in designer-catalog-db.ts), so a
-- photo uploaded for one such product's front/navy could silently collide
-- with -- and overwrite -- another product's upload at the exact same key.
-- Keys are now "{productId}:{sideId}:{colorId}" (see uploadedPhotoKey in
-- designer-catalog.ts), which can't collide across products. This copies
-- every existing row forward onto the new key for every product whose sides
-- reference that old path. A row that matches more than one product (an
-- actual past collision) gets copied to all of them -- the same photo each
-- was already silently showing -- nothing is deleted or guessed at, and
-- nothing runs twice (each insert is on conflict do nothing).
do $$
declare
  t record;
  r record;
  new_key text;
begin
  for t in select * from (values
    ('tee', 'front', '/products/tee-front'), ('tee', 'back', '/products/tee-back'),
    ('tee', 'left-sleeve', '/products/tee-front-left-sleeve'), ('tee', 'right-sleeve', '/products/tee-front-right-sleeve'),
    ('longsleeve', 'front', '/products/longsleeve-front'), ('longsleeve', 'back', '/products/longsleeve-back'),
    ('longsleeve', 'left-sleeve', '/products/longsleeve-front-left-sleeve'), ('longsleeve', 'right-sleeve', '/products/longsleeve-front-right-sleeve'),
    ('crew', 'front', '/products/crew-front'), ('crew', 'back', '/products/crew-back'),
    ('crew', 'left-sleeve', '/products/crew-front-left-sleeve'), ('crew', 'right-sleeve', '/products/crew-front-right-sleeve'),
    ('hoodie', 'front', '/products/hoodie-front'), ('hoodie', 'back', '/products/hoodie-back'),
    ('hoodie', 'left-sleeve', '/products/hoodie-front-left-sleeve'), ('hoodie', 'right-sleeve', '/products/hoodie-front-right-sleeve')
  ) as x(product_id, side_id, old_prefix) loop
    -- Left/right sleeve reuse front's image as their own old_prefix with a
    -- "-left-sleeve"/"-right-sleeve" suffix, so a plain front/back tuple's
    -- "-%.png" pattern would also match THOSE keys -- excluded here by
    -- requiring the captured colorId to be hyphen-free (real color ids always
    -- are; a sleeve suffix never is).
    for r in
      select key, url from designer_product_images
      where key like (t.old_prefix || '-%.png')
        and substring(key from length(t.old_prefix) + 2 for length(key) - length(t.old_prefix) - 5) !~ '-'
    loop
      new_key := t.product_id || ':' || t.side_id || ':'
        || substring(r.key from length(t.old_prefix) + 2 for length(r.key) - length(t.old_prefix) - 5);
      insert into designer_product_images (key, url) values (new_key, r.url) on conflict (key) do nothing;
    end loop;
  end loop;

  -- Clean up rows an earlier version of this block mis-copied before the
  -- hyphen guard above existed -- a front/back key for a built-in product
  -- whose "colorId" segment contains a hyphen is never real (see above).
  delete from designer_product_images
  where key ~ '^(tee|longsleeve|crew|hoodie):(front|back):.*-.*$';

  for t in
    select p.id as product_id, s.value ->> 'id' as side_id,
           regexp_replace(s.value ->> 'image', '\.[a-zA-Z0-9]+$', '') as old_prefix
    from designer_products p, jsonb_array_elements(p.sides) s
  loop
    for r in select key, url from designer_product_images where key like (t.old_prefix || '-%.png') loop
      new_key := t.product_id || ':' || t.side_id || ':'
        || substring(r.key from length(t.old_prefix) + 2 for length(r.key) - length(t.old_prefix) - 5);
      insert into designer_product_images (key, url) values (new_key, r.url) on conflict (key) do nothing;
    end loop;
  end loop;
end $$;
`;

/** Creates the tables on first use, so a fresh database needs no setup step. Also loads/refreshes the sales tax rate and rule reference data -- see sales-tax-data.ts. */
export async function db(): Promise<Sql> {
  const sql = getSql();
  if (!globalForDb.portalSchema) {
    globalForDb.portalSchema = sql
      .unsafe(SCHEMA)
      .then(() => loadSalesTaxReferenceData(sql))
      .then(
        () => undefined,
        (error) => {
          globalForDb.portalSchema = undefined;
          throw error;
        },
      );
  }
  await globalForDb.portalSchema;
  return sql;
}

export type OrderStatus = "open" | "fulfilled" | "shipped" | "cancelled";

export type Item = {
  id: number;
  styleNumber: string;
  styleName: string;
  color: string;
  size: string;
  qty: number;
  unitValue: number;
  /** Units on open (not yet fulfilled) orders. */
  committed: number;
  /** The customer this line is being held for, if any. */
  heldForCustomerId: number | null;
  updatedAt: string;
};

export type OrderLine = {
  id: number;
  itemId: number | null;
  styleNumber: string;
  styleName: string;
  color: string;
  size: string;
  qty: number;
  unitValue: number;
  rawText: string;
};

export type Order = {
  id: number;
  source: "manual" | "jotform";
  ref: string;
  customerName: string;
  shipTo: string;
  email: string;
  notes: string;
  status: OrderStatus;
  needsReview: boolean;
  /** When a staff member signed off on this order -- null means it's not shown in the client's own portal view yet. A manual (staff-entered) order is approved the moment it's created; a JotForm order starts out pending. */
  approvedAt: string | null;
  carrier: string;
  tracking: string;
  createdAt: string;
  fulfilledAt: string | null;
  shippedAt: string | null;
  cancelledAt: string | null;
  lines: OrderLine[];
};

export type StockMove = {
  id: number;
  kind: "received" | "adjusted" | "imported" | "fulfilled" | "restored" | "added" | "deleted";
  itemId: number | null;
  orderId: number | null;
  qtyDelta: number;
  label: string;
  ref: string;
  note: string;
  createdAt: string;
};

export type PortalState = {
  items: Item[];
  orders: Order[];
  moves: StockMove[];
  /** Flag a style as low stock at or below this many units on hand. */
  lowStockThreshold: number;
};

export type ClientSummary = {
  id: number;
  name: string;
  webhookKey: string;
  itemCount: number;
  units: number;
  openOrders: number;
  userCount: number;
};

export type LeadStatus = "new" | "contacted" | "qualified" | "proposal" | "won" | "lost";

export type ContactMethod = "email" | "phone" | "text";

export type LeadActivity = {
  id: number;
  kind: "note" | "call" | "email" | "meeting" | "status" | "estimate";
  body: string;
  createdBy: string;
  createdAt: string;
};

export type Lead = {
  id: number;
  companyName: string;
  contactName: string;
  jobName: string;
  email: string;
  phone: string;
  source: string;
  status: LeadStatus;
  contactMethod: ContactMethod;
  estimatedValue: number;
  owner: string;
  notes: string;
  lostReason: string;
  clientId: number | null;
  /** The Job Board job this lead was converted into, if any -- set once, either by the customer approving a sent estimate or by staff marking the lead Won directly. */
  jobId: number | null;
  createdAt: string;
  updatedAt: string;
  activities: LeadActivity[];
};

export type CustomerKind = "company" | "individual";

export type SalesRep = {
  id: number;
  name: string;
};

export type Address = {
  name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
};

/** A saved "ship to" address staff can pick from on a purchase order instead of retyping it. */
export type ShipToAddressPreset = Address & {
  id: number;
  label: string;
};

export type ShippingAddress = Address & {
  id: number;
  isPrimary: boolean;
};

export type CustomerPaymentTerms = "due_on_receipt" | "net_15" | "net_30" | "net_60";

export type Customer = {
  id: number;
  kind: CustomerKind;
  companyName: string;
  firstName: string;
  lastName: string;
  billingAddress: Address;
  /** The primary shipping address; also the first entry in shippingAddresses. */
  shippingAddress: Address;
  shippingAddresses: ShippingAddress[];
  emails: string[];
  phone: string;
  pointOfContact: string;
  salesRepId: number | null;
  subscribed: boolean;
  /** Whether this business holds inventory on this customer's behalf. */
  inventoryHeld: boolean;
  /** Marked inactive rather than deleted -- hidden from the customers list by default, but still usable everywhere else (existing jobs, invoices, etc. are unaffected). */
  active: boolean;
  /** Invoice payment terms -- shown in the invoice PDF's header. */
  paymentTerms: CustomerPaymentTerms;
  notes: string;
  /** The linked client (inventory/login tenant), if portal credentials have been set up for this customer. */
  clientId: number | null;
  createdAt: string;
  updatedAt: string;
  /** The Mercury Invoicing customer id (/ar/customers) matched or created for this customer, reused on every Mercury invoice, else null. */
  mercuryCustomerId: string | null;
  /** The parent organization this customer is a sub-account of (e.g. a school a team orders under), else null. */
  parentCustomerId: number | null;
  /** Assigned once when the customer record is created and never changed after -- blank only for customers created before this existed, which get backfilled on the next deploy. */
  customerNumber: string;
  /** This customer's own Files folder ("Customer Docs" -> customer name) -- null until the first document is attached. */
  folderId: number | null;
  files: FolderFile[];
};

/** One row of the Communication tab's trail -- every email the portal has sent to this customer, success or failure. */
export type CustomerEmailLogEntry = {
  id: number;
  /** The job this email was about, if any (e.g. a shipment or order confirmation), else null. */
  jobId: number | null;
  /** The email-settings template key used (e.g. "order_confirmation", "shipment_confirmation") -- see email-settings.ts. */
  kind: string;
  toEmail: string;
  subject: string;
  bodyHtml: string;
  status: "sent" | "failed";
  error: string;
  createdAt: string;
};

export type JobStatus = "pending" | "in_production" | "ready" | "delivered";

export type JobActivity = {
  id: number;
  kind: "note" | "status" | "change";
  body: string;
  createdBy: string;
  createdAt: string;
};

export type JobLineItem = {
  id: number;
  itemName: string;
  description: string;
  color: string;
  size: string;
  quantity: number;
  unitPrice: number;
  taxable: boolean;
  /** Sales tax category (see tax-categories.ts) -- blank means not yet mapped, not "not taxable". */
  taxCategory: string;
};

export type JobPaymentStatus = "pending" | "paid" | "expired" | "canceled";

/** A processor customers can be asked to pay with going forward -- Helcim was dropped entirely, so it's never one of these. */
export type JobPaymentProvider = "stripe" | "paypal";

export type JobPayment = {
  id: number;
  /** "helcim" only ever appears on a payment made before it was dropped -- kept so that history still reads correctly. */
  provider: JobPaymentProvider | "helcim";
  status: JobPaymentStatus;
  amount: number;
  checkoutUrl: string;
  createdBy: string;
  createdAt: string;
  paidAt: string | null;
};

/** A manual override of the Job Board's Paid/Not Paid badge; null means figure it out from the job's processor payments. */
export type JobPaymentOverride = "paid" | "not_paid" | null;

/** One tracking number for a job's shipment -- a shipment with several cartons gets one of these per carton. */
export type JobShipment = {
  id: number;
  trackingNumber: string;
  /** e.g. "UPS", "FedEx", "USPS", "DHL", "Other" -- a best-effort guess from the tracking number's format, always editable. */
  carrier: string;
  createdBy: string;
  createdAt: string;
};

export type Job = {
  id: number;
  customerId: number | null;
  jobName: string;
  contactName: string;
  status: JobStatus;
  /** "YYYY-MM-DD", or blank if not set. */
  inHandDate: string;
  goodsOrdered: boolean;
  poNumbers: string;
  decorationType: string;
  quantity: number;
  productionFacility: string;
  /** "YYYY-MM-DD", when this job is scheduled to run at its production facility -- separate from inHandDate -- or blank if not scheduled. */
  productionDate: string;
  salesOrderNumber: string;
  invoiceNumber: string;
  notes: string;
  /** Set when this job was auto-created from an approved estimate. */
  estimateId: number | null;
  /** Carried over from the estimate on approval, or built up directly on the job; same shape as an estimate's. */
  lineItems: JobLineItem[];
  taxRate: number;
  /** The sales tax engine's own calculated tax, charged in place of taxRate -- set only for a live FL/NY ship-to the engine could calculate cleanly. Null means taxRate is what's actually charged, as before. */
  taxOverrideAmount: number | null;
  /** This invoice's own ship-to -- blank fields mean "use the customer's shipping address" (the PDF's old, and still default, behavior). */
  shipToAddress: Address;
  createdAt: string;
  updatedAt: string;
  activities: JobActivity[];
  files: FolderFile[];
  /** This job's general Files folder ("Job Files" -> "<order number>") -- null until the first general file is attached. Separate from the customer's own Submitted Art folder for this job. */
  filesFolderId: number | null;
  /** This job's "Submitted Art" folder (the customer's own artwork) -- null when none was submitted. */
  artFolderId: number | null;
  /** How many files that folder holds -- only filled in by the staff job lists (listJobs, listJobsByCustomer), 0 elsewhere. */
  artFileCount: number;
  payments: JobPayment[];
  paymentOverride: JobPaymentOverride;
  /** Mercury Books invoice id (Invoicing API, not a raw journal entry) once this job's invoice has been posted to Mercury, else null. */
  mercuryArEntryId: string | null;
  /** Pre-tax subtotal actually posted on the Mercury invoice above, so a later change to the invoice can be detected against it, else null. */
  mercuryArSubtotal: number | null;
  /** Tax amount actually posted on the Mercury invoice above, else null. */
  mercuryArTax: number | null;
  shipments: JobShipment[];
  /** When the customer was last emailed a shipment notification, else null. */
  shipmentNotifiedAt: string | null;
  /** When staff last manually sent this job's order confirmation, else null. */
  orderConfirmationSentAt: string | null;
  /** Sandbox FL/NY sales tax estimate, for staff visibility only (see tax-estimates.ts) -- never the real tax charged unless that state is live and the job's tax date is past its registration's effective date. Null if the ship-to isn't FL/NY or no estimate has been calculated. */
  taxEstimate: JobTaxEstimate | null;
};

export type JobTaxEstimate = {
  state: string;
  status: string;
  jurisdiction: string | null;
  estimatedTax: number | null;
  flags: string[];
  reason: string;
  calculatedAt: string;
};

export type Vendor = {
  id: number;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: Address;
  notes: string;
  /** The Mercury Books vendor this one is linked to -- null until staff picks one, since Mercury's API can't create vendors, only list existing ones. */
  mercuryRecipientId: string | null;
  mercuryCounterpartyId: string | null;
  /** Snapshotted at link time, so the list can show which Mercury vendor this is without a live fetch. */
  mercuryVendorName: string;
  createdAt: string;
  updatedAt: string;
};

export type PurchaseOrderStatus = "draft" | "sent" | "received" | "cancelled";

export type PurchaseOrderLine = {
  id: number;
  itemName: string;
  description: string;
  color: string;
  size: string;
  quantity: number;
  unitCost: number;
};

export type PurchaseOrder = {
  id: number;
  /** Auto-assigned, sequential -- shown to vendors as "PO #GM<poNumber>" (the GM prefix is display-only). */
  poNumber: number;
  vendorId: number | null;
  /** The job(s)/sales order(s) this purchase order is sourcing goods for -- more than one when goods are ordered together for several jobs at once. */
  jobIds: number[];
  status: PurchaseOrderStatus;
  /** Whether the vendor has invoiced for this PO -- tracked independently of status; set manually by staff. */
  billed: boolean;
  notes: string;
  lines: PurchaseOrderLine[];
  /** Who and where this PO's goods ship to -- defaults to the business's own address, but editable per PO. */
  shipToAddress: Address;
  /** The Files folder this PO's documents live in ("Purchase Order" -> "PO #GM<n>") -- null until the first document is attached. */
  folderId: number | null;
  files: (FolderFile & { mercurySends: MercuryBillSend[] })[];
  createdAt: string;
  updatedAt: string;
};

export type ReturnAuthorizationStatus = "open" | "shipped" | "completed" | "cancelled";

/** How the vendor is making this right -- a straight refund, store credit, or a replacement shipment. */
export type ReimbursementMethod = "credit" | "refund" | "replacement" | "other";

/** Tracks a vendor return from request through reimbursement -- the RA number is the vendor's own, not auto-assigned like a PO number. */
export type ReturnAuthorization = {
  id: number;
  vendorId: number | null;
  raNumber: string;
  status: ReturnAuthorizationStatus;
  reimbursementMethod: ReimbursementMethod;
  notes: string;
  /** The tracking number for the package being shipped back to the vendor -- "" until it's shipped. */
  trackingNumber: string;
  /** Best-effort carrier guess (see shipping.ts's detectCarrier) -- always staff-editable. */
  carrier: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

/** One time a file was emailed to Mercury's Bill Pay inbox -- see mercury-bill-pay.ts. There's no read-back on whether Mercury approved it, only that staff sent it. */
export type MercuryBillSend = { sentBy: string; sentAt: string };

/** How staff recorded a bill as paid -- "mercury_card" is the only method the portal can also confirm in Mercury Books (by matching the card's own transaction to the bill there); "other" is just a portal-side note. */
export type BillPaidMethod = "mercury_card" | "other";

/** A vendor bill not tied to a Purchase Order (e.g. a one-off invoice, a recurring expense). Shares the same Files/Mercury-send mechanics as a PO. */
export type Bill = {
  id: number;
  vendorId: number | null;
  /** Snapshotted at creation -- lets a bill name a vendor that isn't (or isn't yet) in the Vendors list. */
  vendorName: string;
  jobId: number | null;
  notes: string;
  /** Dollar total this bill books against `ledgerId` in Mercury -- 0 means it hasn't been given one yet and won't be picked up by the Mercury sync. */
  amount: number;
  /** The Mercury Books GL expense ledger this bill's amount is categorized under. */
  ledgerId: string;
  /** Snapshotted at the time ledgerId was chosen, so the list can show a category name without a live Mercury fetch. */
  ledgerName: string;
  /** The vendor's own bill/invoice number, if any -- passed through to Mercury as referenceNumber. */
  referenceNumber: string;
  /** "YYYY-MM-DD" -- the bill's accrual date (Mercury's effectiveDate), defaults to the day it's entered. */
  issuedDate: string;
  /** "YYYY-MM-DD", or "" if not set. */
  dueDate: string;
  /** Whether this bill is posted in Mercury Books and matches its current amount/ledger -- Mercury has no API way to record payment there, so this never reflects paid status, only the bill itself. */
  mercurySynced: boolean;
  paid: boolean;
  paidAt: string;
  paidMethod: BillPaidMethod | null;
  paidNote: string;
  folderId: number | null;
  files: (FolderFile & { mercurySends: MercuryBillSend[] })[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type EstimateStatus = "draft" | "sent" | "approved" | "changes_requested";

export type EstimateLineItem = {
  id: number;
  /** The catalog item's name -- shown in bold on the printed estimate. */
  itemName: string;
  /** Free-text detail -- shown in italics, indented under the item name. */
  description: string;
  color: string;
  size: string;
  quantity: number;
  unitPrice: number;
  taxable: boolean;
};

export type Estimate = {
  id: number;
  leadId: number;
  status: EstimateStatus;
  lineItems: EstimateLineItem[];
  /** Sales tax percentage applied to taxable line items' amounts. */
  taxRate: number;
  notes: string;
  createdBy: string;
  sentAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** An open (not yet approved) estimate, joined with its lead's name -- for the KPIs "Open estimates" drill-down. */
export type OpenEstimateSummary = {
  id: number;
  leadId: number;
  leadTitle: string;
  status: EstimateStatus;
  createdAt: string;
  total: number;
};

/** A master product record, independent of any client's own stock inventory -- used to autocomplete estimate line items. */
export type CatalogItem = {
  id: number;
  itemNumber: string;
  displayName: string;
  itemType: string;
  primaryVendor: string;
  /** Sales tax category (see sales-tax.ts TAX_CATEGORIES) -- blank means not yet mapped, not "not taxable". */
  taxCategory: string;
  createdAt: string;
  updatedAt: string;
};

export type JobPostingStatus = "live" | "not_live";

export type JobPosting = {
  id: number;
  title: string;
  location: string;
  employmentType: string;
  summary: string;
  /** The main body -- responsibilities, "about us," etc. Plain text; blank lines separate paragraphs, lines starting with "* " render as a bullet. */
  description: string;
  requirements: string;
  compensation: string;
  benefits: string;
  /** Where "Apply" sends candidates; blank hides the button. */
  applyUrl: string;
  status: JobPostingStatus;
  createdAt: string;
  updatedAt: string;
};

export type FolderFile = {
  id: number;
  fileName: string;
  url: string;
  contentType: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
};

export type FileFolder = {
  id: number;
  name: string;
  parentFolderId: number | null;
  subfolderCount: number;
  shareToken: string;
  shareTitle: string;
  shareExternally: boolean;
  /** Whether a share password has been set. */
  hasSharePassword: boolean;
  /** The share password in the clear, so staff can view and re-share it -- this is an access code for a read-only link, not a login credential. */
  sharePassword: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  files: FolderFile[];
  feedback: FolderFeedback[];
};

export type FolderFeedback = {
  id: number;
  name: string;
  email: string;
  message: string;
  createdAt: string;
};

/** A folder's ancestry, root-first, for breadcrumb navigation. */
export type FolderPathEntry = { id: number; name: string };

export type Task = {
  id: number;
  name: string;
  notes: string;
  /** "YYYY-MM-DD", or blank if not set. */
  completeBy: string;
  completed: boolean;
  completedAt: string | null;
  assignedToUserId: number | null;
  assignedToName: string;
  assignedByUserId: number | null;
  assignedByName: string;
  leadId: number | null;
  leadTitle: string;
  jobId: number | null;
  jobTitle: string;
  createdAt: string;
  updatedAt: string;
};

export type PortalUser = {
  id: number;
  email: string;
  name: string;
  role: "staff" | "client";
  /** Null for a client login; only meaningful when role is "staff". */
  staffRole: "admin" | "sales_rep" | "finance" | null;
  clientId: number | null;
  mustChangePassword: boolean;
  /** Whether two-factor (TOTP) is turned on -- only ever true for a staff login. */
  totpEnabled: boolean;
  /** The account owner; protected from removal, even by other staff logins. */
  isOwner: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

/** A login as it relates to one particular client: its own (primary) login, or one granted extra access to it. */
export type PortalUserAccess = PortalUser & { access: "primary" | "granted" };

/** What the browser knows about the signed-in person. */
export type Viewer = {
  name: string;
  email: string;
  role: "staff" | "client";
  /** Which backend areas this staff login can use; a client viewer gets every area true (unused). */
  permissions: Record<import("./permissions").AreaKey, boolean>;
  /** Admin staff role -- can see Client Logins and Roles & Permissions. Always false for a client viewer. */
  isAdmin: boolean;
};

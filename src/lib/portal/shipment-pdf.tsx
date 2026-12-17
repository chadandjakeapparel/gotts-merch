import { Document, Image, Link, Page, Path, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { BusinessInfo } from "./business-info";
import { carrierTrackingUrl } from "./shipping";
import type { Customer, Job } from "./types";

const NAVY = "#0b2545";
const BLUE = "#1d4e89";
const INK = "#16263c";
const LINE = "#d7dee8";
const MUTED = "#5b6b82";

const styles = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 64, paddingHorizontal: 48, fontSize: 10, color: INK, fontFamily: "Helvetica" },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 },
  brandRow: { flexDirection: "row", alignItems: "center" },
  logoImage: { width: 32, height: 32, objectFit: "contain" },
  brandName: { fontSize: 17, fontFamily: "Helvetica-Bold", color: NAVY, marginLeft: 10 },
  brandNameAccent: { color: BLUE },
  docTitle: { fontSize: 20, fontFamily: "Helvetica-Bold", color: NAVY, textAlign: "right" },
  docMeta: { fontSize: 9, color: MUTED, textAlign: "right", marginTop: 4 },
  rule: { borderBottomWidth: 2, borderBottomColor: NAVY, marginBottom: 18 },
  infoBlock: { maxWidth: 260, marginBottom: 22 },
  infoLabel: { fontSize: 8, fontFamily: "Helvetica-Bold", color: MUTED, letterSpacing: 1, marginBottom: 4, textTransform: "uppercase" },
  infoValue: { fontSize: 10.5, color: INK, marginBottom: 2 },
  sectionLabel: { fontSize: 8, fontFamily: "Helvetica-Bold", color: MUTED, letterSpacing: 1, marginBottom: 6, textTransform: "uppercase" },
  table: { borderWidth: 1, borderColor: LINE, marginBottom: 24 },
  tableHeadRow: { flexDirection: "row", backgroundColor: NAVY },
  tableHeadCell: { padding: 7, fontSize: 8.5, fontFamily: "Helvetica-Bold", color: "#ffffff", textTransform: "uppercase", letterSpacing: 0.5 },
  tableRow: { flexDirection: "row", borderTopWidth: 1, borderTopColor: LINE },
  tableCell: { padding: 7, fontSize: 9.5 },
  tableItemAttrs: { fontSize: 8.5, color: MUTED, marginTop: 2 },
  colDesc: { flex: 3 },
  colQty: { flex: 0.7, textAlign: "right" },
  colCarrier: { flex: 1 },
  colTracking: { flex: 2 },
  trackingLink: { color: BLUE, textDecoration: "none" },
  footer: { position: "absolute", bottom: 28, left: 48, right: 48, borderTopWidth: 1, borderTopColor: LINE, paddingTop: 10, textAlign: "center" },
  footerText: { fontSize: 8.5, color: MUTED },
});

/** The site's default "G" mark, shown only when no logo has been uploaded in the admin site editor's Brand section. */
function FallbackLogoMark() {
  return (
    <Svg height={26} viewBox="0 0 48 48" width={26}>
      <Path d="M24 4a20 20 0 1 0 20 20h-9a11 11 0 1 1-3.1-13.9" fill="none" stroke={NAVY} strokeLinecap="round" strokeWidth={7} />
      <Path d="M27 17.5h12.5L33 24.5H25.5L27 17.5Z" fill={BLUE} />
    </Svg>
  );
}

const fmtDate = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";

function customerTitle(c: Pick<Customer, "kind" | "companyName" | "firstName" | "lastName">) {
  return c.kind === "company"
    ? c.companyName || "Unnamed company"
    : [c.firstName, c.lastName].filter(Boolean).join(" ") || "Unnamed customer";
}

/** A printable copy of the shipment notification email: the job's shipped line items and its tracking numbers. */
export function ShipmentPdfDocument({
  job,
  customer,
  business,
  logoUrl,
}: {
  job: Job;
  customer: Customer;
  business: BusinessInfo;
  /** The logo uploaded in the admin site editor's Brand section, if any -- falls back to the default mark when blank. */
  logoUrl?: string;
}) {
  const billName = customerTitle(customer);
  const docNumber = job.salesOrderNumber || `JOB-${String(job.id).padStart(5, "0")}`;
  const label = job.salesOrderNumber ? `Sales Order ${job.salesOrderNumber}` : job.jobName || `Job #${job.id}`;
  const businessName = business.businessName || "Gotts Merch";

  return (
    <Document title={`Shipment Notification - ${docNumber} - ${billName}`}>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.headerRow}>
          <View style={styles.brandRow}>
            {logoUrl ? (
              // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf's Image renders into a PDF, not the DOM; it has no alt prop.
              <Image src={logoUrl} style={styles.logoImage} />
            ) : (
              <FallbackLogoMark />
            )}
            <Text style={styles.brandName}>
              Gotts<Text style={styles.brandNameAccent}> Merch</Text>
            </Text>
          </View>
          <View>
            <Text style={styles.docTitle}>Shipment Notification</Text>
            <Text style={styles.docMeta}>{label}</Text>
            <Text style={styles.docMeta}>{fmtDate(new Date().toISOString())}</Text>
          </View>
        </View>
        <View style={styles.rule} />

        <View style={styles.infoBlock}>
          <Text style={styles.infoLabel}>Shipped To</Text>
          <Text style={styles.infoValue}>{billName}</Text>
        </View>

        <Text style={styles.sectionLabel}>Items Shipped</Text>
        <View style={styles.table}>
          <View style={styles.tableHeadRow}>
            <Text style={[styles.tableHeadCell, styles.colDesc]}>Item</Text>
            <Text style={[styles.tableHeadCell, styles.colQty]}>Qty</Text>
          </View>
          {job.lineItems
            .filter((li) => li.quantity > 0)
            .map((li) => {
              const variant = [li.color, li.size].filter(Boolean).join(" · ");
              return (
                <View key={li.id} style={styles.tableRow}>
                  <View style={[styles.tableCell, styles.colDesc]}>
                    <Text>{li.itemName || "Item"}</Text>
                    {variant ? <Text style={styles.tableItemAttrs}>{variant}</Text> : null}
                  </View>
                  <Text style={[styles.tableCell, styles.colQty]}>{li.quantity}</Text>
                </View>
              );
            })}
        </View>

        <Text style={styles.sectionLabel}>Tracking</Text>
        <View style={styles.table}>
          <View style={styles.tableHeadRow}>
            <Text style={[styles.tableHeadCell, styles.colCarrier]}>Carrier</Text>
            <Text style={[styles.tableHeadCell, styles.colTracking]}>Tracking Number</Text>
          </View>
          {job.shipments.map((s) => {
            const url = carrierTrackingUrl(s.carrier, s.trackingNumber);
            return (
              <View key={s.id} style={styles.tableRow}>
                <Text style={[styles.tableCell, styles.colCarrier]}>{s.carrier || "Carrier"}</Text>
                <View style={[styles.tableCell, styles.colTracking]}>
                  {url ? (
                    <Link src={url} style={styles.trackingLink}>
                      {s.trackingNumber}
                    </Link>
                  ) : (
                    <Text>{s.trackingNumber}</Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>{businessName}</Text>
        </View>
      </Page>
    </Document>
  );
}

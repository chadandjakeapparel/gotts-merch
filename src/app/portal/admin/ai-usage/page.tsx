import Link from "next/link";
import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/portal/access-denied";
import { PortalHeader } from "@/components/portal/portal-header";
import { LIMIT_PER_BROWSER, LIMIT_TOTAL, listLogoUsage } from "@/lib/portal/ai-logos";
import { can } from "@/lib/portal/permissions";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function AiUsagePage() {
  const user = await requireUser();
  if (user.role !== "staff") redirect("/portal");

  if (!(await can(user, "saved-designs"))) {
    return (
      <div className="portal">
        <PortalHeader current="ai-usage" viewer={await toViewer(user)} />
        <main className="portal-main">
          <AccessDenied area="AI Logo Usage" />
        </main>
      </div>
    );
  }
  const guests = await listLogoUsage();
  const images = guests.reduce((sum, g) => sum + g.images, 0);
  const totals = [
    ["Guests", guests.length],
    ["Images made", images],
    ["Average per guest", guests.length ? Math.round((images / guests.length) * 10) / 10 : 0],
    ["Guests with more than 5 requests in a day", guests.filter((g) => g.busiest > 5).length],
  ] as const;
  const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" });

  return (
    <div className="portal">
      <PortalHeader current="ai-usage" viewer={await toViewer(user)} />
      <main className="portal-main">
        <div className="portal-crm">
          <div className="portal-title-row">
            <div>
              <span className="portal-eyebrow">Staff</span>
              <h1>AI logo usage</h1>
              <p className="portal-hint">
                Images made with &ldquo;Create with AI&rdquo;, by guest. The limit is {LIMIT_PER_BROWSER} requests per guest in 24
                hours, and {LIMIT_TOTAL} across the whole site. A new idea or an edit makes up to 2 images (new ideas made 4 before January 2, 2027). A guest is one
                browser, so one person on a phone and a computer shows twice. Your team&apos;s own tests are included.
              </p>
            </div>
          </div>
          <div className="portal-role-summary">
            {totals.map(([label, value]) => (
              <div className="portal-role-summary-card" key={label}>
                <span className="portal-eyebrow">{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <div className="portal-table-wrap">
            <table className="portal-table">
              <thead>
                <tr>
                  <th>Guest</th>
                  <th className="r">Images</th>
                  <th className="r">Requests</th>
                  <th className="r">Most requests in a day</th>
                  <th>Last used</th>
                </tr>
              </thead>
              <tbody>
                {guests.map((g) => (
                  <tr key={g.visitorId}>
                    <td>{g.folderId ? <Link href={`/portal/files/${g.folderId}`}>{g.name}</Link> : g.name}</td>
                    <td className="r">{g.images}</td>
                    <td className="r">{g.requests}</td>
                    <td className="r">{g.busiest}</td>
                    <td>{when.format(g.lastUsed)}</td>
                  </tr>
                ))}
                {!guests.length && (
                  <tr>
                    <td colSpan={5} className="portal-muted">
                      No AI logos have been made yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}

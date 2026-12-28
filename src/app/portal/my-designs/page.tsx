import Link from "next/link";
import { MyDesignsApp } from "@/components/portal/my-designs-app";
import { PortalHeader } from "@/components/portal/portal-header";
import { getCustomersForClientIds } from "@/lib/portal/customers";
import { listAllDesignerProducts } from "@/lib/portal/designer-catalog-db";
import { listDesignerSavedDesignThreadsForClient, type SavedDesignThread } from "@/lib/portal/designer-saved-designs";
import { requireUser, toViewer } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

export default async function MyDesignsPage() {
  const user = await requireUser();
  const viewer = await toViewer(user);

  if (user.role === "staff") {
    return (
      <div className="portal">
        <PortalHeader current="my-designs" viewer={viewer} />
        <main className="portal-main narrow">
          <section className="portal-panel portal-empty">
            <h1>My designs</h1>
            <p className="portal-muted">This is the client-facing view. Staff review every saved design from Saved Designs.</p>
            <Link className="portal-btn primary" href="/portal/admin/saved-designs">Go to Saved Designs</Link>
          </section>
        </main>
      </div>
    );
  }

  let threads: SavedDesignThread[] = [];
  let loadError = "";
  try {
    const customers = await getCustomersForClientIds(user.clientIds);
    const knownEmails = [user.email, ...customers.flatMap((c) => c.emails)];
    threads = await listDesignerSavedDesignThreadsForClient(customers.map((c) => c.id), knownEmails);
  } catch (error) {
    console.error("[portal]", error);
    loadError = "Your saved designs couldn't be loaded. Refresh the page to try again.";
  }
  const products = await listAllDesignerProducts();

  return (
    <div className="portal">
      <PortalHeader current="my-designs" viewer={viewer} />
      <main className="portal-main">
        {loadError ? <p className="portal-msg err" role="alert">{loadError}</p> : null}
        <MyDesignsApp products={products} threads={threads} />
      </main>
    </div>
  );
}

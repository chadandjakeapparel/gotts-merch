import { listNexusTotals } from "@/lib/portal/nexus";
import { handle } from "@/lib/portal/http";

export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => ({
    totals: await listNexusTotals(),
  }));
}

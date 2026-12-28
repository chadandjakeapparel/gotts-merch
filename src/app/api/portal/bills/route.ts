import { createBill, listBills } from "@/lib/portal/bills";
import { handle, readJson } from "@/lib/portal/http";
import { toBillInput } from "@/lib/portal/inputs";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const bills = await listBills();
    return { bills };
  });
}

export async function POST(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async ({ user }) => {
    const body = await readJson(request);
    const id = await createBill(toBillInput(body), user.name || user.email);
    return { id };
  });
}

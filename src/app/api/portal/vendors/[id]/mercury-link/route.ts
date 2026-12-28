import { handle, int, readJson, text } from "@/lib/portal/http";
import { setVendorMercuryLink } from "@/lib/portal/vendors";

type Params = { params: Promise<{ id: string }> };

/** Sets (or, with a blank recipientId, clears) which Mercury Books vendor this vendor is linked to. */
export async function PATCH(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const id = int((await params).id);
    const body = await readJson(request);
    const recipientId = text(body.recipientId, 200);
    await setVendorMercuryLink(
      id,
      recipientId
        ? { recipientId, counterpartyId: body.counterpartyId ? text(body.counterpartyId, 200) : null, name: text(body.name, 200) }
        : null,
    );
    return {};
  });
}

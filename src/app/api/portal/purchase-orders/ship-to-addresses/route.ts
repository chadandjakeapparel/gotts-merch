import { createShipToAddressPreset, listShipToAddressPresets } from "@/lib/portal/ship-to-addresses";
import { handle, readJson, text } from "@/lib/portal/http";
import { toAddressInput } from "@/lib/portal/inputs";

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => ({
    presets: await listShipToAddressPresets(),
  }));
}

export async function POST(request: Request) {
  return handle(request, { staff: true, area: "purchase-orders" }, async () => {
    const body = await readJson(request);
    const preset = await createShipToAddressPreset({ label: text(body.label, 120), ...toAddressInput(body) });
    return { preset };
  });
}

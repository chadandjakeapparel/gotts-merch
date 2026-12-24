import { getEmailSettings, updateEmailSettings, type EmailSettingsInput } from "@/lib/portal/email-settings";
import { handle, readJson } from "@/lib/portal/http";

function str(value: unknown) {
  return typeof value === "string" ? value : "";
}

function readInput(body: Record<string, unknown>): EmailSettingsInput {
  return {
    orderConfirmationFrom: str(body.orderConfirmationFrom),
    shipmentConfirmationFrom: str(body.shipmentConfirmationFrom),
    processingStartedFrom: str(body.processingStartedFrom),
    savedDesignLinkFrom: str(body.savedDesignLinkFrom),
  };
}

export async function GET(request: Request) {
  return handle(request, { staff: true, area: "email-settings" }, async () => ({ emailSettings: await getEmailSettings() }));
}

export async function PATCH(request: Request) {
  return handle(request, { staff: true, area: "email-settings" }, async () => {
    const body = await readJson(request);
    await updateEmailSettings(readInput(body));
    return {};
  });
}

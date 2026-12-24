import { getEmailSettings, updateEmailSettings, type EmailSettingsInput } from "@/lib/portal/email-settings";
import { handle, readJson } from "@/lib/portal/http";

function str(value: unknown) {
  return typeof value === "string" ? value : "";
}

function readInput(body: Record<string, unknown>): EmailSettingsInput {
  return {
    orderConfirmationFrom: str(body.orderConfirmationFrom),
    orderConfirmationSubject: str(body.orderConfirmationSubject),
    orderConfirmationBody: str(body.orderConfirmationBody),
    shipmentConfirmationFrom: str(body.shipmentConfirmationFrom),
    shipmentConfirmationSubject: str(body.shipmentConfirmationSubject),
    shipmentConfirmationBody: str(body.shipmentConfirmationBody),
    processingStartedFrom: str(body.processingStartedFrom),
    processingStartedSubject: str(body.processingStartedSubject),
    processingStartedBody: str(body.processingStartedBody),
    savedDesignLinkFrom: str(body.savedDesignLinkFrom),
    savedDesignLinkSubject: str(body.savedDesignLinkSubject),
    savedDesignLinkBody: str(body.savedDesignLinkBody),
    exemptionCertificateRequestFrom: str(body.exemptionCertificateRequestFrom),
    exemptionCertificateRequestSubject: str(body.exemptionCertificateRequestSubject),
    exemptionCertificateRequestBody: str(body.exemptionCertificateRequestBody),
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

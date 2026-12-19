import { getPaymentProcessorSettings, setPaymentProcessorSettings } from "@/lib/portal/payment-settings";
import { handle, readJson } from "@/lib/portal/http";

/** Which payment processor(s) customers are allowed to pay with -- never delegable, since it governs where every customer's money actually goes. */
export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => ({ settings: await getPaymentProcessorSettings() }));
}

export async function PATCH(request: Request) {
  return handle(request, { adminOnly: true }, async () => {
    const body = await readJson(request);
    await setPaymentProcessorSettings({
      stripe: body.stripe === true,
      paypal: body.paypal === true,
      helcim: body.helcim === true,
    });
    return {};
  });
}

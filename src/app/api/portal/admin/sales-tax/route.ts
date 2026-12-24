import {
  getSalesTaxShippingPolicies,
  getSalesTaxStateSettings,
  listSalesTaxModeChanges,
  setSalesTaxMode,
  setSalesTaxRegistration,
  setSalesTaxShippingPolicy,
  type SalesTaxState,
  type ShippingAvoidable,
} from "@/lib/portal/sales-tax";
import { handle, PortalError, readJson } from "@/lib/portal/http";
import { listAllTaxExemptions } from "@/lib/portal/tax-exemptions";

const STATES = new Set<SalesTaxState>(["FL", "NY"]);

function requireState(value: unknown): SalesTaxState {
  const state = String(value || "").toUpperCase();
  if (!STATES.has(state as SalesTaxState)) throw new PortalError("Unknown state.", 404);
  return state as SalesTaxState;
}

/** Never delegable -- same precedent as Credit Card Processing: this governs whether any customer in FL or NY is charged tax at all, whatever Roles & Permissions says. */
export async function GET(request: Request) {
  return handle(request, { adminOnly: true }, async () => {
    const [settings, changes, shippingPolicies, exemptions] = await Promise.all([
      getSalesTaxStateSettings(),
      listSalesTaxModeChanges(),
      getSalesTaxShippingPolicies(),
      listAllTaxExemptions(),
    ]);
    return { settings, changes, shippingPolicies, exemptions };
  });
}

/** Updates registration info, or flips a state's mode -- body carries { state, action: "registration" | "mode", ... }. */
export async function PATCH(request: Request) {
  return handle(request, { adminOnly: true }, async (ctx) => {
    const body = await readJson(request);
    const state = requireState(body.state);
    const changedBy = ctx.user.name || ctx.user.email;

    if (body.action === "shipping_policy") {
      const value: ShippingAvoidable = body.customerCanAvoidShipping === "yes" || body.customerCanAvoidShipping === "no" ? body.customerCanAvoidShipping : "unknown";
      const policy = await setSalesTaxShippingPolicy(state, value, changedBy);
      return { policy };
    }

    if (body.action === "mode") {
      const mode = body.mode === "live" ? "live" : "off";
      const setting = await setSalesTaxMode(
        state,
        {
          mode,
          registrationNumber: typeof body.registrationNumber === "string" ? body.registrationNumber : undefined,
          registrationEffectiveDate: body.registrationEffectiveDate === undefined
            ? undefined
            : (typeof body.registrationEffectiveDate === "string" && body.registrationEffectiveDate ? body.registrationEffectiveDate : null),
          reason: typeof body.reason === "string" ? body.reason : "",
        },
        changedBy,
      );
      return { setting };
    }

    const setting = await setSalesTaxRegistration(
      state,
      {
        registrationNumber: typeof body.registrationNumber === "string" ? body.registrationNumber : "",
        registrationEffectiveDate: typeof body.registrationEffectiveDate === "string" && body.registrationEffectiveDate
          ? body.registrationEffectiveDate
          : null,
      },
      changedBy,
    );
    return { setting };
  });
}

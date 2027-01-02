"use client";

import {
  PayPalCardCvvField,
  PayPalCardExpiryField,
  PayPalCardFieldsProvider,
  PayPalCardNameField,
  PayPalCardNumberField,
  PayPalProvider,
  usePayPalCardFieldsOneTimePaymentSession,
} from "@paypal/react-paypal-js";
import { CheckCircle2, Pencil, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PrintArea, Product } from "@/lib/designer-catalog";
import { ShippingIncluded } from "./ShippingIncluded";
import { AddressAutocomplete, type ResolvedAddress } from "./AddressAutocomplete";
import { CartItemRow, money } from "./CartItemRow";
import { clearCart, useCart, type CartItem } from "./cart-store";
import { useProductImagesFor } from "./use-product-images";

const PAYPAL_CLIENT_ID = process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID || "";
const PAYPAL_ENVIRONMENT = process.env.NEXT_PUBLIC_PAYPAL_ENV === "sandbox" ? "sandbox" : "production";
/**
 * PayPal's card-field web components fill whatever box they're given -- without an
 * explicit height here they fall back to the browser's default unstyled <iframe> size
 * (a few hundred pixels tall), which is what made the payment step look broken.
 */
const CARD_FIELD_CLASS = "mt-1.5 flex h-11 w-full items-center rounded-md border border-input bg-transparent px-3 shadow-sm";

interface CustomerForm {
  name: string;
  email: string;
  phone: string;
  shippingLine1: string;
  shippingLine2: string;
  shippingCity: string;
  shippingState: string;
  shippingZip: string;
  billingSameAsShipping: boolean;
  billingLine1: string;
  billingLine2: string;
  billingCity: string;
  billingState: string;
  billingZip: string;
}

const EMPTY_FORM: CustomerForm = {
  name: "",
  email: "",
  phone: "",
  shippingLine1: "",
  shippingLine2: "",
  shippingCity: "",
  shippingState: "",
  shippingZip: "",
  billingSameAsShipping: true,
  billingLine1: "",
  billingLine2: "",
  billingCity: "",
  billingState: "",
  billingZip: "",
};

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

/** A section card matching the rest of the designer's panel styling. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
      <h2 className="font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function OrderSummary({
  cart,
  products,
  productImages,
  printAreaOverrides,
}: {
  cart: CartItem[];
  products: Product[];
  productImages: Record<string, string>;
  printAreaOverrides: Record<string, PrintArea>;
}) {
  const total = cart.reduce((sum, item) => sum + item.totalCents, 0);
  return (
    <aside className="lg:sticky lg:top-6">
      <Section title={`Order summary — ${cart.length} ${cart.length === 1 ? "item" : "items"}`}>
        <ul className="space-y-3">
          {cart.map((item) => (
            <CartItemRow
              key={item.id}
              item={item}
              products={products}
              productImages={productImages}
              printAreaOverrides={printAreaOverrides}
              readOnly
            />
          ))}
        </ul>
        <div className="mt-4 flex items-end justify-between border-t border-border pt-4">
          <span className="font-semibold">Total</span>
          <span className="font-display text-2xl font-extrabold">{money.format(total / 100)}</span>
        </div>
        <ShippingIncluded className="mt-3" />
      </Section>
    </aside>
  );
}

function PayButton({
  orderId,
  totalCents,
  onPaid,
  onError,
}: {
  orderId: string;
  totalCents: number;
  onPaid: (jobId: number) => void;
  onError: (message: string) => void;
}) {
  const { submit, submitResponse, error } = usePayPalCardFieldsOneTimePaymentSession();
  const [stage, setStage] = useState<"idle" | "submitting" | "capturing">("idle");

  useEffect(() => {
    if (error) {
      setStage("idle");
      onError(error.message || "Your card couldn't be charged. Try again.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  useEffect(() => {
    const resp = submitResponse as { state?: string; data?: { message?: string } } | null;
    if (!resp) return;
    if (resp.state === "succeeded") {
      setStage("capturing");
      postJson("/api/cart/capture", { orderId })
        .then((data) => {
          clearCart();
          onPaid(data.jobId);
        })
        .catch((e: Error) => {
          setStage("idle");
          onError(e.message);
        });
    } else if (resp.state === "failed") {
      setStage("idle");
      onError(resp.data?.message || "Your card couldn't be charged. Try again.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitResponse]);

  async function handleClick() {
    setStage("submitting");
    try {
      await submit(orderId);
    } catch (e) {
      setStage("idle");
      onError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    }
  }

  return (
    <Button size="lg" className="w-full" disabled={stage !== "idle"} onClick={handleClick}>
      {stage === "idle" ? `Pay ${money.format(totalCents / 100)}` : "Processing…"}
    </Button>
  );
}

function CheckoutForm({
  form,
  setForm,
  onOrderCreated,
  cart,
}: {
  form: CustomerForm;
  setForm: (f: CustomerForm) => void;
  cart: CartItem[];
  onOrderCreated: (orderId: string, totalCents: number) => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function set<K extends keyof CustomerForm>(key: K, value: CustomerForm[K]) {
    setForm({ ...form, [key]: value });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.name.trim() || !form.email.trim() || !form.shippingLine1.trim() || !form.shippingCity.trim() || !form.shippingState.trim() || !form.shippingZip.trim()) {
      setError("Fill in your name, email and full shipping address.");
      return;
    }
    const billing = form.billingSameAsShipping
      ? { line1: form.shippingLine1, line2: form.shippingLine2, city: form.shippingCity, state: form.shippingState, zip: form.shippingZip }
      : { line1: form.billingLine1, line2: form.billingLine2, city: form.billingCity, state: form.billingState, zip: form.billingZip };
    if (!billing.line1.trim() || !billing.city.trim() || !billing.state.trim() || !billing.zip.trim()) {
      setError("Fill in your full billing address.");
      return;
    }
    setSubmitting(true);
    try {
      const data = await postJson("/api/cart/checkout", {
        items: cart.map((item) => ({
          productId: item.productId,
          colorId: item.colorId,
          design: item.design,
          quantities: item.quantities,
          rushId: item.rushId,
          proofKey: item.proofKey,
        })),
        customer: {
          name: form.name,
          email: form.email,
          phone: form.phone,
          shippingName: form.name,
          shippingLine1: form.shippingLine1,
          shippingLine2: form.shippingLine2,
          shippingCity: form.shippingCity,
          shippingState: form.shippingState,
          shippingZip: form.shippingZip,
          shippingCountry: "US",
          billingName: form.name,
          billingLine1: billing.line1,
          billingLine2: billing.line2,
          billingCity: billing.city,
          billingState: billing.state,
          billingZip: billing.zip,
          billingCountry: "US",
        },
      });
      onOrderCreated(data.orderId, data.totalCents);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Section title="Contact">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="co-name">Full name</Label>
            <Input id="co-name" required className="mt-1.5" value={form.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div>
            <Label htmlFor="co-email">Email</Label>
            <Input id="co-email" type="email" required className="mt-1.5" value={form.email} onChange={(e) => set("email", e.target.value)} />
          </div>
        </div>
        <div className="mt-4">
          <Label htmlFor="co-phone">Phone</Label>
          <Input id="co-phone" type="tel" className="mt-1.5" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
        </div>
      </Section>

      <Section title="Shipping address">
        <div className="space-y-3">
          <div>
            <Label htmlFor="co-line1">Street address</Label>
            <AddressAutocomplete
              id="co-line1"
              required
              placeholder="123 Main St"
              value={form.shippingLine1}
              onChange={(v) => set("shippingLine1", v)}
              onResolved={(a: ResolvedAddress) =>
                setForm({
                  ...form,
                  shippingLine1: a.line1 || form.shippingLine1,
                  shippingCity: a.city || form.shippingCity,
                  shippingState: a.state || form.shippingState,
                  shippingZip: a.zip || form.shippingZip,
                })
              }
            />
          </div>
          <div>
            <Label htmlFor="co-line2">Apt, suite, etc. (optional)</Label>
            <Input
              id="co-line2"
              className="mt-1.5"
              value={form.shippingLine2}
              onChange={(e) => set("shippingLine2", e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-1">
              <Label htmlFor="co-city">City</Label>
              <Input id="co-city" required className="mt-1.5" value={form.shippingCity} onChange={(e) => set("shippingCity", e.target.value)} />
            </div>
            <div>
              <Label htmlFor="co-state">State</Label>
              <Input id="co-state" required className="mt-1.5" value={form.shippingState} onChange={(e) => set("shippingState", e.target.value)} />
            </div>
            <div>
              <Label htmlFor="co-zip">ZIP</Label>
              <Input id="co-zip" required className="mt-1.5" value={form.shippingZip} onChange={(e) => set("shippingZip", e.target.value)} />
            </div>
          </div>
        </div>
      </Section>

      <Section title="Billing address">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-input accent-primary"
            checked={form.billingSameAsShipping}
            onChange={(e) => set("billingSameAsShipping", e.target.checked)}
          />
          Same as shipping address
        </label>
        {!form.billingSameAsShipping && (
          <div className="mt-4 space-y-3">
            <div>
              <Label htmlFor="co-bline1">Street address</Label>
              <AddressAutocomplete
                id="co-bline1"
                required
                placeholder="123 Main St"
                value={form.billingLine1}
                onChange={(v) => set("billingLine1", v)}
                onResolved={(a: ResolvedAddress) =>
                  setForm({
                    ...form,
                    billingLine1: a.line1 || form.billingLine1,
                    billingCity: a.city || form.billingCity,
                    billingState: a.state || form.billingState,
                    billingZip: a.zip || form.billingZip,
                  })
                }
              />
            </div>
            <div>
              <Label htmlFor="co-bline2">Apt, suite, etc. (optional)</Label>
              <Input
                id="co-bline2"
                className="mt-1.5"
                value={form.billingLine2}
                onChange={(e) => set("billingLine2", e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <Label htmlFor="co-bcity">City</Label>
                <Input id="co-bcity" required className="mt-1.5" value={form.billingCity} onChange={(e) => set("billingCity", e.target.value)} />
              </div>
              <div>
                <Label htmlFor="co-bstate">State</Label>
                <Input id="co-bstate" required className="mt-1.5" value={form.billingState} onChange={(e) => set("billingState", e.target.value)} />
              </div>
              <div>
                <Label htmlFor="co-bzip">ZIP</Label>
                <Input id="co-bzip" required className="mt-1.5" value={form.billingZip} onChange={(e) => set("billingZip", e.target.value)} />
              </div>
            </div>
          </div>
        )}
      </Section>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={submitting}>
        {submitting ? "Continuing…" : "Continue to payment"}
      </Button>
    </form>
  );
}

/** Read-only recap of the contact/shipping step, shown once the customer has moved on to payment. */
function ShippingSummary({ form, onEdit }: { form: CustomerForm; onEdit: () => void }) {
  return (
    <Section title="Contact & shipping">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1 text-sm">
          <p className="font-medium">{form.name}</p>
          <p className="text-muted-foreground">{form.email}</p>
          <p className="text-muted-foreground">
            {form.shippingLine1}
            {form.shippingLine2 ? `, ${form.shippingLine2}` : ""}
          </p>
          <p className="text-muted-foreground">
            {form.shippingCity}, {form.shippingState} {form.shippingZip}
          </p>
          {!form.billingSameAsShipping && (
            <>
              <p className="pt-2 font-medium">Billing address</p>
              <p className="text-muted-foreground">
                {form.billingLine1}
                {form.billingLine2 ? `, ${form.billingLine2}` : ""}
              </p>
              <p className="text-muted-foreground">
                {form.billingCity}, {form.billingState} {form.billingZip}
              </p>
            </>
          )}
        </div>
        <Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" />
          Edit
        </Button>
      </div>
    </Section>
  );
}

function PaymentStep({ orderId, totalCents, onPaid }: { orderId: string; totalCents: number; onPaid: (jobId: number) => void }) {
  const [error, setError] = useState("");

  if (!PAYPAL_CLIENT_ID) {
    return (
      <Section title="Payment">
        <p className="text-sm text-destructive">Card payments aren&apos;t configured yet. Contact us to complete this order.</p>
      </Section>
    );
  }

  return (
    <Section title="Payment">
      <PayPalProvider clientId={PAYPAL_CLIENT_ID} environment={PAYPAL_ENVIRONMENT} components={["card-fields"]}>
        <PayPalCardFieldsProvider amount={{ value: (totalCents / 100).toFixed(2), currencyCode: "USD" }}>
          <div className="space-y-3">
            <div>
              <Label>Name on card</Label>
              <PayPalCardNameField placeholder="Jane Doe" containerClassName={CARD_FIELD_CLASS} />
            </div>
            <div>
              <Label>Card number</Label>
              <PayPalCardNumberField placeholder="1234 5678 9012 3456" containerClassName={CARD_FIELD_CLASS} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Expiry</Label>
                <PayPalCardExpiryField placeholder="MM / YY" containerClassName={CARD_FIELD_CLASS} />
              </div>
              <div>
                <Label>CVV</Label>
                <PayPalCardCvvField placeholder="CVV" containerClassName={CARD_FIELD_CLASS} />
              </div>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <PayButton orderId={orderId} totalCents={totalCents} onPaid={onPaid} onError={setError} />
          </div>
        </PayPalCardFieldsProvider>
      </PayPalProvider>
    </Section>
  );
}

export function CheckoutApp({ products }: { products: Product[] }) {
  const cart = useCart();
  const { images: productImages, printAreas: printAreaOverrides } = useProductImagesFor(
    cart.map((item) => item.productId),
  );
  const [form, setForm] = useState<CustomerForm>(EMPTY_FORM);
  const [order, setOrder] = useState<{ orderId: string; totalCents: number } | null>(null);
  const [jobId, setJobId] = useState<number | null>(null);

  if (jobId !== null) {
    return (
      <div className="gm-designer-scope mx-auto max-w-lg px-4 py-20 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
        <h1 className="mt-4 font-display text-2xl font-extrabold">Thanks for your order!</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your payment went through and we&apos;ve got your order. We&apos;ll be in touch with next steps.
        </p>
        <Button className="mt-6" asChild>
          <Link href="/">Back to the site</Link>
        </Button>
      </div>
    );
  }

  if (!cart.length) {
    return (
      <div className="gm-designer-scope mx-auto max-w-lg px-4 py-20 text-center">
        <ShoppingBag className="mx-auto h-10 w-10 text-muted-foreground" />
        <h1 className="mt-4 font-display text-2xl font-extrabold">Your cart is empty</h1>
        <Button className="mt-6" asChild>
          <Link href="/product_design_tool">Start designing</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="gm-designer-scope mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="font-display text-2xl font-extrabold sm:text-3xl">Checkout</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-8">
        <div className="order-2 space-y-6 lg:order-1">
          {!order ? (
            <CheckoutForm form={form} setForm={setForm} cart={cart} onOrderCreated={(orderId, totalCents) => setOrder({ orderId, totalCents })} />
          ) : (
            <>
              <ShippingSummary form={form} onEdit={() => setOrder(null)} />
              <PaymentStep orderId={order.orderId} totalCents={order.totalCents} onPaid={setJobId} />
            </>
          )}
        </div>
        <div className="order-1 lg:order-2">
          <OrderSummary cart={cart} products={products} productImages={productImages} printAreaOverrides={printAreaOverrides} />
        </div>
      </div>
    </div>
  );
}

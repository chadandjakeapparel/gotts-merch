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
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clearCart, useCart, type CartItem } from "./cart-store";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const PAYPAL_CLIENT_ID = process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID || "";
const PAYPAL_ENVIRONMENT = process.env.NEXT_PUBLIC_PAYPAL_ENV === "sandbox" ? "sandbox" : "production";

interface CustomerForm {
  name: string;
  email: string;
  phone: string;
  shippingLine1: string;
  shippingLine2: string;
  shippingCity: string;
  shippingState: string;
  shippingZip: string;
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
    <Button className="w-full" disabled={stage !== "idle"} onClick={handleClick}>
      {stage === "idle" ? `Pay ${money.format(totalCents / 100)}` : "Processing…"}
    </Button>
  );
}

function CheckoutForm({
  cart,
  onOrderCreated,
}: {
  cart: CartItem[];
  onOrderCreated: (orderId: string, totalCents: number) => void;
}) {
  const [form, setForm] = useState<CustomerForm>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function set<K extends keyof CustomerForm>(key: K, value: CustomerForm[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.name.trim() || !form.email.trim() || !form.shippingLine1.trim() || !form.shippingCity.trim() || !form.shippingState.trim() || !form.shippingZip.trim()) {
      setError("Fill in your name, email and full shipping address.");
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
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="co-name">Full name</Label>
          <Input id="co-name" required value={form.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div>
          <Label htmlFor="co-email">Email</Label>
          <Input id="co-email" type="email" required value={form.email} onChange={(e) => set("email", e.target.value)} />
        </div>
      </div>
      <div>
        <Label htmlFor="co-phone">Phone</Label>
        <Input id="co-phone" type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
      </div>
      <div>
        <Label htmlFor="co-line1">Shipping address</Label>
        <Input
          id="co-line1"
          required
          className="mb-2"
          placeholder="Street address"
          value={form.shippingLine1}
          onChange={(e) => set("shippingLine1", e.target.value)}
        />
        <Input
          placeholder="Apt, suite, etc. (optional)"
          value={form.shippingLine2}
          onChange={(e) => set("shippingLine2", e.target.value)}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-1">
          <Label htmlFor="co-city">City</Label>
          <Input id="co-city" required value={form.shippingCity} onChange={(e) => set("shippingCity", e.target.value)} />
        </div>
        <div>
          <Label htmlFor="co-state">State</Label>
          <Input id="co-state" required value={form.shippingState} onChange={(e) => set("shippingState", e.target.value)} />
        </div>
        <div>
          <Label htmlFor="co-zip">ZIP</Label>
          <Input id="co-zip" required value={form.shippingZip} onChange={(e) => set("shippingZip", e.target.value)} />
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? "Continuing…" : "Continue to payment"}
      </Button>
    </form>
  );
}

function PaymentStep({ orderId, totalCents, onPaid }: { orderId: string; totalCents: number; onPaid: (jobId: number) => void }) {
  const [error, setError] = useState("");

  if (!PAYPAL_CLIENT_ID) {
    return (
      <p className="text-sm text-destructive">
        Card payments aren&apos;t configured yet. Contact us to complete this order.
      </p>
    );
  }

  return (
    <PayPalProvider
      clientId={PAYPAL_CLIENT_ID}
      environment={PAYPAL_ENVIRONMENT}
      components={["card-fields"]}
    >
      <PayPalCardFieldsProvider amount={{ value: (totalCents / 100).toFixed(2), currencyCode: "USD" }}>
        <div className="space-y-3">
          <div>
            <Label>Name on card</Label>
            <PayPalCardNameField />
          </div>
          <div>
            <Label>Card number</Label>
            <PayPalCardNumberField />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Expiry</Label>
              <PayPalCardExpiryField />
            </div>
            <div>
              <Label>CVV</Label>
              <PayPalCardCvvField />
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <PayButton orderId={orderId} totalCents={totalCents} onPaid={onPaid} onError={setError} />
        </div>
      </PayPalCardFieldsProvider>
    </PayPalProvider>
  );
}

export function CheckoutApp() {
  const cart = useCart();
  const [order, setOrder] = useState<{ orderId: string; totalCents: number } | null>(null);
  const [jobId, setJobId] = useState<number | null>(null);

  if (jobId !== null) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-extrabold">Thanks for your order!</h1>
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
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-extrabold">Your cart is empty</h1>
        <Button className="mt-6" asChild>
          <Link href="/product_design_tool">Start designing</Link>
        </Button>
      </div>
    );
  }

  const total = cart.reduce((sum, item) => sum + item.totalCents, 0);

  return (
    <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
      <h1 className="font-display text-2xl font-extrabold">Checkout</h1>
      <div className="mt-4 flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3 text-sm">
        <span className="text-muted-foreground">
          {cart.length} {cart.length === 1 ? "item" : "items"}
        </span>
        <span className="font-semibold">{money.format(total / 100)}</span>
      </div>

      <div className="mt-6">
        {!order ? (
          <CheckoutForm cart={cart} onOrderCreated={(orderId, totalCents) => setOrder({ orderId, totalCents })} />
        ) : (
          <PaymentStep orderId={order.orderId} totalCents={order.totalCents} onPaid={setJobId} />
        )}
      </div>
    </div>
  );
}

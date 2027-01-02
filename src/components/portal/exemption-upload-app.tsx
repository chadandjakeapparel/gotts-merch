"use client";

import { useEffect, useState } from "react";
import { LogoMark } from "@/components/logo";
import { fitForm } from "@/lib/upload-form";

type RequestInfo = { customerName: string; state: string; status: "pending" | "submitted" | "canceled"; expired: boolean };

async function readError(response: Response): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  return data?.error || "Something went wrong. Try again.";
}

export function ExemptionUploadApp({ token, logoUrl, brandName }: { token: string; logoUrl: string; brandName: string }) {
  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<RequestInfo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const response = await fetch(`/api/exemption-upload/${token}`);
        const data = (await response.json()) as { ok: boolean; request?: RequestInfo; error?: string };
        if (!data.ok || !data.request) throw new Error(data.error || "This link isn't valid.");
        setInfo(data.request);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "This link isn't valid.");
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`/api/exemption-upload/${token}`, { method: "POST", body: await fitForm(formData, token) });
      if (!response.ok) throw new Error(await readError(response));
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const brand = (
    <div className="portal-share-brand">
      <LogoMark brandName={brandName} logoUrl={logoUrl} size={44} />
    </div>
  );

  if (loading) {
    return (
      <div className="portal-crm portal-share-gate">
        {brand}
        <p>Loading…</p>
      </div>
    );
  }

  if (loadError || !info) {
    return (
      <div className="portal-crm portal-share-gate">
        {brand}
        <div className="portal-title-row">
          <div>
            <span className="portal-eyebrow">Exemption certificate</span>
            <h1>Link not available</h1>
          </div>
        </div>
        <p className="portal-msg err">{loadError || "This link isn't valid."}</p>
      </div>
    );
  }

  if (info.status === "canceled") {
    return (
      <div className="portal-crm portal-share-gate">
        {brand}
        <div className="portal-title-row">
          <div>
            <span className="portal-eyebrow">Exemption certificate</span>
            <h1>This request was canceled</h1>
          </div>
        </div>
        <p>Reach out to us if you still need to submit a certificate.</p>
      </div>
    );
  }

  if (info.expired) {
    return (
      <div className="portal-crm portal-share-gate">
        {brand}
        <div className="portal-title-row">
          <div>
            <span className="portal-eyebrow">Exemption certificate</span>
            <h1>This link has expired</h1>
          </div>
        </div>
        <p>Ask us to send a new one and we&apos;ll get you a fresh link.</p>
      </div>
    );
  }

  if (info.status === "submitted" || done) {
    return (
      <div className="portal-crm portal-share-gate">
        {brand}
        <div className="portal-title-row">
          <div>
            <span className="portal-eyebrow">Exemption certificate</span>
            <h1>Thanks!</h1>
          </div>
        </div>
        <p className="portal-msg ok">Your certificate was received. Our team will review it shortly.</p>
      </div>
    );
  }

  return (
    <div className="portal-crm portal-share-gate">
      {brand}
      <div className="portal-title-row">
        <div>
          <span className="portal-eyebrow">Exemption certificate</span>
          <h1>Upload your {info.state} exemption certificate</h1>
        </div>
      </div>
      <p>
        Hi {info.customerName}, to keep your account tax-exempt in {info.state} we need a current exemption
        certificate on file. Upload a photo or PDF of it below -- no account or login needed.
      </p>
      <form onSubmit={submit}>
        <label className="portal-field">
          Certificate file (JPG, PNG, or PDF)
          <input
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            type="file"
          />
        </label>
        {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
        <span className="portal-row-actions">
          <button className="portal-btn primary" disabled={busy || !file} type="submit">
            {busy ? "Uploading…" : "Upload certificate"}
          </button>
        </span>
      </form>
    </div>
  );
}

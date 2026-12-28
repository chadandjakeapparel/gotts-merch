"use client";

import { useState } from "react";
import { api } from "./api";

export function AccountForm({
  email,
  mustChange,
  minLength,
  isStaff,
  totpEnabled,
}: {
  email: string;
  mustChange: boolean;
  minLength: number;
  isStaff: boolean;
  totpEnabled: boolean;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (next.length < minLength) return setMessage({ kind: "err", text: `Use at least ${minLength} characters for the new password.` });
    if (next !== confirm) return setMessage({ kind: "err", text: "The new passwords don't match." });
    setBusy(true);
    setMessage(null);
    try {
      await api("POST", "/api/portal/password", { current, next });
      if (mustChange) {
        window.location.assign("/portal");
        return;
      }
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage({ kind: "ok", text: "Password changed. You've been signed out on other devices." });
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error ? err.message : "The password couldn't be changed." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="portal-panel">
        <form className="portal-form" onSubmit={submit}>
          <div>
            <span className="portal-eyebrow">My account</span>
            <h1>{mustChange ? "Choose your own password" : "Change password"}</h1>
            <p className="portal-muted">
              {mustChange
                ? "You signed in with a temporary password. Set one only you know to continue."
                : <>Signed in as <strong>{email}</strong>.</>}
            </p>
          </div>
          <input autoComplete="username" hidden readOnly type="email" value={email} />
          <label className="portal-field">{mustChange ? "Temporary password" : "Current password"}
            <input autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} required type="password" value={current} />
          </label>
          <label className="portal-field">New password
            <input autoComplete="new-password" minLength={minLength} onChange={(e) => setNext(e.target.value)} required type="password" value={next} />
          </label>
          <label className="portal-field">Confirm new password
            <input autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} required type="password" value={confirm} />
          </label>
          <p className="portal-hint">At least {minLength} characters. A short phrase is easier to remember than a jumble of symbols.</p>
          {message ? <p className={`portal-msg ${message.kind}`} role={message.kind === "err" ? "alert" : "status"}>{message.text}</p> : null}
          <button className="portal-btn primary" disabled={busy} type="submit">{busy ? "Saving…" : "Save new password"}</button>
        </form>
      </section>
      {isStaff && !mustChange ? <TwoFactorSection initialEnabled={totpEnabled} /> : null}
    </>
  );
}

type EnrollStep = { kind: "setup"; secret: string; qrDataUrl: string } | { kind: "backup-codes"; codes: string[] };

function TwoFactorSection({ initialEnabled }: { initialEnabled: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [enroll, setEnroll] = useState<EnrollStep | null>(null);
  const [code, setCode] = useState("");
  const [showPasswordFor, setShowPasswordFor] = useState<"disable" | "regenerate" | null>(null);
  const [password, setPassword] = useState("");

  async function startSetup() {
    setBusy(true);
    setMessage(null);
    try {
      const data = await api<{ secret: string; qrDataUrl: string }>("POST", "/api/portal/account/totp/setup");
      setEnroll({ kind: "setup", secret: data.secret, qrDataUrl: data.qrDataUrl });
      setCode("");
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error ? err.message : "Couldn't start setup. Try again." });
    } finally {
      setBusy(false);
    }
  }

  async function confirmSetup(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const data = await api<{ backupCodes: string[] }>("POST", "/api/portal/account/totp/confirm", { code });
      setEnroll({ kind: "backup-codes", codes: data.backupCodes });
      setEnabled(true);
      setCode("");
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error ? err.message : "That code didn't match." });
    } finally {
      setBusy(false);
    }
  }

  async function disable(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await api("POST", "/api/portal/account/totp/disable", { password });
      setEnabled(false);
      setShowPasswordFor(null);
      setPassword("");
      setMessage({ kind: "ok", text: "Two-factor authentication is off." });
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error ? err.message : "Couldn't turn off two-factor." });
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const data = await api<{ backupCodes: string[] }>("POST", "/api/portal/account/totp/backup-codes", { password });
      setEnroll({ kind: "backup-codes", codes: data.backupCodes });
      setShowPasswordFor(null);
      setPassword("");
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error ? err.message : "Couldn't make new backup codes." });
    } finally {
      setBusy(false);
    }
  }

  if (enroll?.kind === "backup-codes") {
    return (
      <section className="portal-panel portal-secret" role="status">
        <span className="portal-eyebrow">Two-factor authentication</span>
        <h2>Save your backup codes</h2>
        <p className="portal-muted">
          Each code signs you in once if you lose access to your authenticator app. They won&apos;t be shown again -- store them somewhere safe.
        </p>
        <ul className="portal-backup-codes">
          {enroll.codes.map((c) => <li key={c}><code>{c}</code></li>)}
        </ul>
        <button className="portal-btn primary" onClick={() => setEnroll(null)} type="button">I&apos;ve saved these</button>
      </section>
    );
  }

  if (enroll?.kind === "setup") {
    return (
      <section className="portal-panel">
        <form className="portal-form" onSubmit={confirmSetup}>
          <div>
            <span className="portal-eyebrow">Two-factor authentication</span>
            <h2>Scan this code</h2>
            <p className="portal-muted">Scan it with an authenticator app (like Google Authenticator or 1Password), or enter the key by hand.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- a locally generated data URL, not a remote image next/image would optimize */}
          <img alt="Two-factor setup QR code" height={200} src={enroll.qrDataUrl} width={200} />
          <p className="portal-hint">Manual key: <code>{enroll.secret}</code></p>
          <label className="portal-field">Code from your app
            <input autoComplete="one-time-code" autoFocus inputMode="numeric" onChange={(e) => setCode(e.target.value)} required value={code} />
          </label>
          {message ? <p className={`portal-msg ${message.kind}`} role={message.kind === "err" ? "alert" : "status"}>{message.text}</p> : null}
          <span className="portal-row-actions">
            <button className="portal-btn primary" disabled={busy} type="submit">{busy ? "Confirming…" : "Confirm"}</button>
            <button className="portal-btn" onClick={() => setEnroll(null)} type="button">Cancel</button>
          </span>
        </form>
      </section>
    );
  }

  return (
    <section className="portal-panel">
      <span className="portal-eyebrow">Two-factor authentication</span>
      <h2>{enabled ? "Two-factor authentication is on" : "Two-factor authentication is off"}</h2>
      <p className="portal-muted">
        {enabled
          ? "You'll need a code from your authenticator app each time you sign in."
          : "Add a second step at sign-in using an authenticator app, so a stolen password alone isn't enough to get in."}
      </p>
      {message ? <p className={`portal-msg ${message.kind}`} role={message.kind === "err" ? "alert" : "status"}>{message.text}</p> : null}

      {!enabled ? (
        <button className="portal-btn primary" disabled={busy} onClick={() => void startSetup()} type="button">Turn on two-factor</button>
      ) : showPasswordFor ? (
        <form className="portal-form" onSubmit={showPasswordFor === "disable" ? disable : regenerate}>
          <label className="portal-field">Confirm your password
            <input autoComplete="current-password" autoFocus onChange={(e) => setPassword(e.target.value)} required type="password" value={password} />
          </label>
          <span className="portal-row-actions">
            <button className={`portal-btn ${showPasswordFor === "disable" ? "danger" : "primary"}`} disabled={busy} type="submit">
              {busy ? "Working…" : showPasswordFor === "disable" ? "Turn off two-factor" : "Make new backup codes"}
            </button>
            <button className="portal-btn" onClick={() => { setShowPasswordFor(null); setPassword(""); }} type="button">Cancel</button>
          </span>
        </form>
      ) : (
        <span className="portal-row-actions">
          <button className="portal-btn" onClick={() => setShowPasswordFor("regenerate")} type="button">New backup codes</button>
          <button className="portal-btn danger" onClick={() => setShowPasswordFor("disable")} type="button">Turn off two-factor</button>
        </span>
      )}
    </section>
  );
}

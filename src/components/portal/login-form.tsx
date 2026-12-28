"use client";

import { useState } from "react";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");

  function proceed(data: { mustChangePassword?: boolean }) {
    window.location.assign(data.mustChangePassword ? "/portal/account?welcome=1" : "/portal");
  }

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/portal/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await response.json()) as {
        ok: boolean;
        error?: string;
        status?: "ok" | "mfa_required";
        challenge?: string;
        mustChangePassword?: boolean;
      };
      if (!data.ok) throw new Error(data.error || "That email and password don't match.");
      if (data.status === "mfa_required" && data.challenge) {
        setChallenge(data.challenge);
        setBusy(false);
        return;
      }
      proceed(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Try again.");
      setBusy(false);
    }
  }

  async function submitCode(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/portal/login/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge, code }),
      });
      const data = (await response.json()) as { ok: boolean; error?: string; mustChangePassword?: boolean };
      if (!data.ok) throw new Error(data.error || "That code didn't match.");
      proceed(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code didn't match. Try again.");
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <main className="portal-login">
        <form className="portal-login-card" onSubmit={submitCode}>
          <span className="portal-eyebrow">Client portal</span>
          <h1>Enter your code</h1>
          <p className="portal-muted">Open your authenticator app and enter the current 6-digit code, or one of your backup codes.</p>
          <label className="portal-field" htmlFor="portal-mfa-code">
            Code
            <input
              autoComplete="one-time-code"
              autoFocus
              id="portal-mfa-code"
              inputMode="numeric"
              onChange={(e) => setCode(e.target.value)}
              required
              value={code}
            />
          </label>
          {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
          <button className="portal-btn primary" disabled={busy} type="submit">{busy ? "Verifying…" : "Verify"}</button>
          <button
            className="portal-link"
            onClick={() => {
              setChallenge("");
              setCode("");
              setError("");
            }}
            type="button"
          >
            Back to sign-in
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="portal-login">
      <form className="portal-login-card" onSubmit={submitPassword}>
        <span className="portal-eyebrow">Client portal</span>
        <h1>Sign in</h1>
        <p className="portal-muted">See the inventory we hold for you and follow your orders from received to shipped.</p>
        <label className="portal-field" htmlFor="portal-email">
          Email
          <input autoComplete="username" autoFocus id="portal-email" onChange={(e) => setEmail(e.target.value)} required type="email" value={email} />
        </label>
        <label className="portal-field" htmlFor="portal-password">
          Password
          <input autoComplete="current-password" id="portal-password" onChange={(e) => setPassword(e.target.value)} required type="password" value={password} />
        </label>
        {error ? <p className="portal-msg err" role="alert">{error}</p> : null}
        <button className="portal-btn primary" disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</button>
        <p className="portal-hint">Forgot your password? Contact your account manager and they&apos;ll send you a new temporary one.</p>
      </form>
    </main>
  );
}

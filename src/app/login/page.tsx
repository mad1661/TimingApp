"use client";

import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase-client";

function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.startsWith("/login")) return "/";
  return raw;
}

/** Flat mark — no BrandMark gloss/gradient/shadow (see BrandMark.tsx). */
function FlatMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-10 w-10 items-center justify-center font-display text-lg font-bold text-white"
      style={{
        backgroundColor: "var(--color-nhra-red)",
        backgroundImage: "none",
        boxShadow: "none",
      }}
    >
      TD
    </span>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  async function establishSession(idToken: string) {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      try {
        await signOut(getFirebaseAuth());
      } catch {
        /* ignore */
      }
      throw new Error(body.error || "Sign-in rejected");
    }
  }

  async function onEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setBusy(true);
    try {
      const cred = await signInWithEmailAndPassword(
        getFirebaseAuth(),
        email.trim(),
        password,
      );
      const idToken = await cred.user.getIdToken();
      await establishSession(idToken);
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function onForgotPassword() {
    setError("");
    setInfo("");
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter your email above, then click Forgot password?");
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(getFirebaseAuth(), trimmed);
      setInfo(
        "If that account exists, a password reset email is on the way. Check your inbox.",
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not send reset email",
      );
    } finally {
      setBusy(false);
    }
  }

  // Solid surface tokens only — kill body radial gradients from globals.css
  // and avoid card/button glow (.bg-nhra-card.rounded-xl / button.bg-nhra-red).
  return (
    <div
      className="flex min-h-screen w-full flex-col items-center justify-center px-4 py-10"
      style={{
        backgroundColor: "var(--color-nhra-darker)",
        backgroundImage: "none",
      }}
    >
      <div className="mb-8 flex w-full max-w-sm flex-col items-center gap-3 text-center">
        <FlatMark />
        <h1 className="font-display text-3xl font-bold tracking-wide text-white">
          Timing Data
        </h1>
        <p className="text-sm text-gray-400">
          Sign in with an allowlisted account to continue.
        </p>
      </div>

      <div
        className="w-full max-w-sm space-y-4 border border-nhra-border p-5"
        style={{ backgroundColor: "var(--color-nhra-dark)", boxShadow: "none" }}
      >
        <form onSubmit={onEmailSubmit} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-gray-400">Email</span>
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-nhra-border px-3 py-2 text-sm text-white outline-none focus:border-nhra-accent"
              style={{
                backgroundColor: "var(--color-nhra-darker)",
                boxShadow: "none",
              }}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-gray-400">Password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-nhra-border px-3 py-2 text-sm text-white outline-none focus:border-nhra-accent"
              style={{
                backgroundColor: "var(--color-nhra-darker)",
                boxShadow: "none",
              }}
            />
          </label>
          {/* Avoid `bg-nhra-red` on buttons — globals.css adds sheen + glow. */}
          <button
            type="submit"
            disabled={busy}
            className="w-full px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            style={{
              backgroundColor: "var(--color-nhra-red)",
              backgroundImage: "none",
              boxShadow: "none",
            }}
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="text-center">
          <button
            type="button"
            onClick={onForgotPassword}
            disabled={busy}
            className="text-sm font-medium text-nhra-accent hover:underline disabled:opacity-50"
          >
            Forgot password?
          </button>
        </div>

        {info && (
          <p className="text-sm text-green-400" role="status">
            {info}
          </p>
        )}
        {error && (
          <p className="text-sm text-red-400" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-nhra-darker text-sm text-gray-400">
          Loading…
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

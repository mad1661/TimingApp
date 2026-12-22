"use client";

import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import BrandMark from "@/components/BrandMark";
import { getFirebaseAuth, getGoogleProvider } from "@/lib/firebase-client";

function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.startsWith("/login")) return "/";
  return raw;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function establishSession(idToken: string) {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Drop the client Auth session so a non-allowlisted Google account
      // doesn't linger in indexedDB after a 403.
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

  async function onGoogle() {
    setError("");
    setBusy(true);
    try {
      const cred = await signInWithPopup(getFirebaseAuth(), getGoogleProvider());
      const idToken = await cred.user.getIdToken();
      await establishSession(idToken);
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-8 flex flex-col items-center gap-3 text-center">
        <BrandMark />
        <h1 className="font-display text-3xl font-bold tracking-wide text-white">
          Timing Data
        </h1>
        <p className="text-sm text-gray-400">
          Sign in with an allowlisted account to continue.
        </p>
      </div>

      <div className="space-y-4 rounded-xl border border-nhra-border bg-nhra-card p-5">
        <button
          type="button"
          onClick={onGoogle}
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-nhra-border bg-nhra-darker px-3 py-2.5 text-sm font-semibold text-white hover:border-nhra-accent/40 disabled:opacity-50"
        >
          Continue with Google
        </button>

        <div className="flex items-center gap-3 text-[0.7rem] font-semibold uppercase tracking-wider text-gray-500">
          <span className="h-px flex-1 bg-nhra-border" />
          or email
          <span className="h-px flex-1 bg-nhra-border" />
        </div>

        <form onSubmit={onEmailSubmit} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-gray-400">Email</span>
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-nhra-border bg-nhra-darker px-3 py-2 text-sm text-white outline-none focus:border-nhra-accent"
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
              className="w-full rounded-lg border border-nhra-border bg-nhra-darker px-3 py-2 text-sm text-white outline-none focus:border-nhra-accent"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-nhra-red px-3 py-2.5 text-sm font-semibold text-white hover:bg-nhra-red/85 disabled:opacity-50"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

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
        <div className="flex min-h-screen items-center justify-center text-sm text-gray-400">
          Loading…
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

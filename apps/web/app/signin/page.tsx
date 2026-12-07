"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { RelayMark } from "@/components/icons/brands";
import { PRODUCT } from "@/lib/brand";
import { AgentError, api } from "@/lib/client/agent-transport";

/** Sign-in only: logins are made by the seed script, so there's no sign-up. */
export default function SignIn() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Already signed in: straight to the workspace.
  useEffect(() => {
    api("/auth/me").then(
      () => router.replace("/"),
      () => {},
    );
  }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/auth/login", { method: "POST", json: { username, password } });
      // A full load, not a client navigation: Next keeps pages it has shown alive, and the workspace
      // must start fresh for whoever just signed in.
      window.location.replace("/");
    } catch (err) {
      setError(err instanceof AgentError ? err.message : "Couldn't sign in. Try again.");
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh place-items-center bg-white px-4">
      <main className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <RelayMark size={40} />
          <h1 className="mt-5 font-serif text-[40px] leading-[1] tracking-tight">Welcome back</h1>
          <p className="mt-2 text-[14px] text-muted">Sign in to {PRODUCT} to see what your agent has been up to.</p>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-medium text-ink-2">Username</span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoFocus
              required
              className="h-11 w-full rounded-xl bg-surface px-3.5 text-[14px] ring-1 ring-line outline-none focus:bg-white focus:ring-ink"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-medium text-ink-2">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              className="h-11 w-full rounded-xl bg-surface px-3.5 text-[14px] ring-1 ring-line outline-none focus:bg-white focus:ring-ink"
            />
          </label>
          {error && (
            <p role="alert" className="text-[12.5px] text-danger-ink">
              {error}
            </p>
          )}
          <button disabled={busy || !username || !password} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-medium text-white shadow-float transition-opacity disabled:opacity-40">
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <>Sign in <ArrowRight className="size-4" /></>}
          </button>
        </form>
        <p className="mt-6 text-center text-[12px] text-faint">Judging? Use the login you were given. There’s no sign-up.</p>
      </main>
    </div>
  );
}

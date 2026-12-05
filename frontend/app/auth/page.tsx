"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { useSession } from "@/lib/useSession";
import { cn } from "@/lib/utils";

type Mode = "sign-in" | "sign-up";

/** Only same-site paths, so a crafted link cannot send people to another site after sign-in. */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/memories";
  return value;
}

export default function AuthPage() {
  const { supabase } = useSession();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("sign-in");
  const [recovery, setRecovery] = useState(false);
  const [next, setNext] = useState("/memories");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    // Read browser-only URL state after mount, then listen for Supabase's PKCE recovery event.
    /* eslint-disable react-hooks/set-state-in-effect */
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "sign-up") setMode("sign-up");
    if (params.get("account_deleted") === "1") setMessage("Your account and saved journal entries were deleted.");
    setNext(safeNext(params.get("next")));
    if (window.location.hash.includes("type=recovery")) setRecovery(true);
    /* eslint-enable react-hooks/set-state-in-effect */

    if (!supabase) return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
    });
    return () => subscription.unsubscribe();
  }, [supabase]);

  function changeMode(nextMode: Mode) {
    setMode(nextMode);
    setRecovery(false);
    setError("");
    setMessage("");
    const params = new URLSearchParams(window.location.search);
    params.delete("account_deleted");
    if (nextMode === "sign-up") params.set("mode", "sign-up");
    else params.delete("mode");
    const query = params.toString();
    window.history.replaceState(null, "", query ? `/auth?${query}` : "/auth");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!supabase) {
      setError("Accounts are not set up on this deployment.");
      return;
    }
    setBusy(true);
    try {
      if (recovery) {
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        setRecovery(false);
        setPassword("");
        setMessage("Password updated. Sign in with your new password.");
        window.history.replaceState(null, "", "/auth");
      } else if (mode === "sign-in") {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
        router.replace(next);
      } else {
        const { data, error: authError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin + "/memories" },
        });
        if (authError) throw authError;
        if (data.session) router.replace(next);
        else setMessage("Account created. Open the verification email we sent, then sign in.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendPasswordReset() {
    setError("");
    setMessage("");
    if (!supabase) {
      setError("Accounts are not set up on this deployment.");
      return;
    }
    if (!email.trim()) {
      setError("Enter your email address, then choose Reset password.");
      return;
    }
    setBusy(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + "/auth",
      });
      if (resetError) throw resetError;
      setMessage("If an account uses this address, a reset link is on its way.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the reset email.");
    } finally {
      setBusy(false);
    }
  }

  const heading = recovery ? "Choose a new password" : mode === "sign-up" ? "Create an account" : "Sign in";
  const submitLabel = recovery ? "Update password" : mode === "sign-up" ? "Create account" : "Sign in";

  return (
    <AppShell>
      <div className="mx-auto max-w-md px-4 py-12 sm:px-6 md:py-20">
        <h1 className="text-display-lg font-bold">{heading}</h1>
        <p className="mt-3 text-muted">
          {recovery
            ? "Your reset link worked. Pick a new password to finish."
            : "An account keeps a private travel journal and lets you email yourself travel news. Planning and Ask work without one."}
        </p>

        {!recovery && (
          <div role="tablist" aria-label="Account access" className="mt-8 grid grid-cols-2 rounded-full bg-ink/5 p-1 text-sm font-semibold">
            {(["sign-in", "sign-up"] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => changeMode(m)}
                className={cn(
                  "rounded-full px-4 py-2 transition-colors",
                  mode === m ? "bg-paper text-ink shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {m === "sign-in" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={submit} className="mt-6 space-y-5">
          {!recovery && (
            <label className="block">
              <span className="field-label">Email</span>
              <input
                className="field"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          <label className="block">
            <span className="field-label">{recovery ? "New password" : "Password"}</span>
            <span className="relative block">
              <input
                className="field pr-12"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete={mode === "sign-in" && !recovery ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={mode === "sign-up" || recovery ? "password-hint" : undefined}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-field text-muted hover:text-ink"
              >
                {showPassword ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
              </button>
            </span>
            {(mode === "sign-up" || recovery) && (
              <span id="password-hint" className="field-hint">
                At least 8 characters.
              </span>
            )}
          </label>

          <div aria-live="polite" className="space-y-3">
            {error && <Notice tone="error">{error}</Notice>}
            {message && <Notice tone="success">{message}</Notice>}
            {!supabase && <Notice>Accounts are not set up on this deployment.</Notice>}
          </div>

          <Button type="submit" size="lg" loading={busy} disabled={!supabase} className="w-full">
            {submitLabel}
          </Button>

          {mode === "sign-in" && !recovery && (
            <button type="button" onClick={sendPasswordReset} disabled={busy} className="link text-sm">
              Reset password
            </button>
          )}
        </form>

        <p className="mt-10 text-sm text-muted">
          Journal entries are private to your account. Supabase handles sign-in; NomadsAI never sees your password.
        </p>
      </div>
    </AppShell>
  );
}

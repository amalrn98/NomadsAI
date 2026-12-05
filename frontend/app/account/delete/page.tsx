"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { ApiError, apiRequest } from "@/lib/api";
import { useSession } from "@/lib/useSession";

const CONFIRMATION = "DELETE MY ACCOUNT";

export default function DeleteAccountPage() {
  const router = useRouter();
  const { supabase, session, ready } = useSession();
  const [email, setEmail] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteAccount(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!supabase || !session) return;
    if (confirmation !== CONFIRMATION) {
      setError(`Type ${CONFIRMATION} exactly to continue.`);
      return;
    }
    if (!window.confirm("Delete your account and every journal entry now? This cannot be undone.")) return;

    setBusy(true);
    try {
      await apiRequest("/api/account/delete", {
        method: "DELETE",
        token: session.access_token,
        body: { confirm_email: email, confirmation },
      });
      await supabase.auth.signOut({ scope: "local" });
      router.replace("/auth?account_deleted=1");
    } catch (err) {
      if (err instanceof ApiError && err.status >= 500) {
        setError("Account deletion is not available right now. Nothing was deleted. Try again later.");
      } else if (err instanceof ApiError && err.status === 0) {
        setError("The result could not be confirmed. Reload this page and check whether you are still signed in before trying again.");
      } else {
        setError(err instanceof Error ? err.message : "Account deletion could not be completed.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 md:py-16">
        <h1 className="text-display-lg font-bold">Delete account</h1>
        <p className="mt-3 text-muted">
          This permanently deletes your sign-in and every travel journal entry stored with it. Plans saved in this browser
          are not affected. Backups made before deletion follow the database provider&apos;s retention period.
        </p>

        {!ready ? (
          <div className="mt-8 h-40 animate-pulse rounded-panel bg-line-soft" aria-busy="true" />
        ) : !supabase || !session ? (
          <div className="mt-8">
            <Notice>Sign in to the account you want to delete.</Notice>
            <ButtonLink href="/auth?next=/account/delete" className="mt-4">
              Sign in
            </ButtonLink>
          </div>
        ) : (
          <form onSubmit={deleteAccount} className="mt-8 space-y-5 rounded-panel border border-danger/30 bg-paper p-5 sm:p-6">
            <label className="block">
              <span className="field-label">Your account email</span>
              <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="block">
              <span className="field-label">Type {CONFIRMATION}</span>
              <input className="field" type="text" autoComplete="off" required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
            </label>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="danger" loading={busy} disabled={!email.trim() || confirmation !== CONFIRMATION}>
                Delete my account
              </Button>
              <ButtonLink href="/account" variant="ghost">
                Cancel
              </ButtonLink>
            </div>
          </form>
        )}
      </div>
    </AppShell>
  );
}

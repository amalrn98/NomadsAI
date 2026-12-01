"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabaseClient } from "@/lib/supabase";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
const CONFIRMATION = "DELETE MY ACCOUNT";

export default function DeleteAccountPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function deleteAccount() {
    setStatus(null);
    if (confirmation !== CONFIRMATION) return setStatus(`Type "${CONFIRMATION}" exactly to continue.`);
    const supabase = getSupabaseClient();
    if (!supabase) return setStatus("Account services are unavailable.");
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return setStatus("Your session has expired. Sign in again before deleting your account.");
    if (!window.confirm("This permanently deletes your account and saved travel memories. Continue?")) return;

    setBusy(true);
    try {
      const response = await fetch(`${API_BASE}/api/account/delete`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ confirm_email: email, confirmation }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setStatus(body.detail || "Account deletion could not be completed.");
        return;
      }
      await supabase.auth.signOut({ scope: "local" });
      router.replace("/auth?account_deleted=1");
    } catch {
      setStatus("The deletion result could not be confirmed. Contact support before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <div className="rounded-2xl border border-red-500/40 bg-slate-900 p-8 text-white">
        <p className="text-sm font-semibold uppercase tracking-wide text-red-300">Account controls</p>
        <h1 className="mt-2 text-3xl font-bold">Delete your NomadsAI account</h1>
        <p className="mt-4 text-sm leading-6 text-white/75">
          This permanently deletes your Supabase Auth account. The database cascades deletion to travel memories
          owned by that account. Previously created manual backups are not changed automatically and remain
          subject to the backup retention policy.
        </p>
        <div className="mt-6 space-y-4">
          <label className="block text-sm">
            Confirm your verified account email
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-lg border border-white/20 bg-white/10 px-3 py-2" required />
          </label>
          <label className="block text-sm">
            Type {CONFIRMATION}
            <input type="text" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)}
              className="mt-2 w-full rounded-lg border border-white/20 bg-white/10 px-3 py-2" required />
          </label>
          <button type="button" onClick={deleteAccount} disabled={busy || !email.trim() || confirmation !== CONFIRMATION}
            className="rounded-lg bg-red-600 px-5 py-3 font-semibold text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? "Deleting account…" : "Permanently delete account"}
          </button>
          {status && <p className="text-sm text-red-200" role="status">{status}</p>}
          <p className="text-xs text-white/55">If deletion is unavailable, contact support. Do not submit repeated requests while a result is uncertain.</p>
          <Link href="/auth" className="inline-block text-sm underline underline-offset-4">Return to account sign-in</Link>
        </div>
      </div>
    </main>
  );
}

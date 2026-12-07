"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { API_BASE } from "@/lib/api";
import { useSession } from "@/lib/useSession";
import { storageGet, storageRemove, storageSet } from "@/lib/storage";

const IDEMPOTENCY_STORAGE_KEY = "nomadsai:digest:idempotency";
const REGIONS = ["Europe", "Asia", "North America", "South America", "Africa", "Oceania", "Middle East"];

type PendingDigest = { key: string; region: string };
type Status = { tone: "info" | "error" | "success"; text: string };

export default function DigestPage() {
  const { supabase, session, ready } = useSession();
  const [region, setRegion] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingDigest | null>(null);
  const honeypot = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Restore an unfinished request so a retry reuses its idempotency key and cannot send twice.
    try {
      const stored = storageGet("session", IDEMPOTENCY_STORAGE_KEY);
      if (!stored) return;
      const parsed = JSON.parse(stored) as PendingDigest | null;
      if (parsed && typeof parsed.key === "string" && typeof parsed.region === "string") {
        /* eslint-disable react-hooks/set-state-in-effect */
        setPending(parsed);
        setRegion(parsed.region);
        setStatus({ tone: "info", text: "An earlier request may not have finished. Check it to see the result; it will not send twice." });
        /* eslint-enable react-hooks/set-state-in-effect */
      }
    } catch {
      storageRemove("session", IDEMPOTENCY_STORAGE_KEY);
    }
  }, []);

  function clearPending() {
    storageRemove("session", IDEMPOTENCY_STORAGE_KEY);
    setPending(null);
  }

  async function send() {
    const token = session?.access_token;
    if (!token) return;
    setStatus(null);
    setBusy(true);
    const request = pending ?? { key: crypto.randomUUID(), region };
    storageSet("session", IDEMPOTENCY_STORAGE_KEY, JSON.stringify(request));
    setPending(request);
    try {
      const res = await fetch(`${API_BASE}/api/digest/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": request.key },
        body: JSON.stringify({ region: request.region || null, website: honeypot.current?.value ?? "" }),
      });
      if (res.ok) {
        clearPending();
        setStatus({ tone: "success", text: `Sent to ${session.user.email}. It can take a few minutes to arrive.` });
      } else if (res.status === 401) {
        setStatus({ tone: "error", text: "Your session has expired. Sign in again." });
      } else if (res.status === 409) {
        setStatus({ tone: "info", text: "This request is still being processed. Check again in a moment." });
      } else if (res.status === 422) {
        clearPending();
        setStatus({ tone: "error", text: "That request could not be matched. Choose a region and send again." });
      } else if (res.status === 429) {
        setStatus({ tone: "error", text: "Too many requests. Try again later." });
      } else if (res.status === 400) {
        const body = await res.json().catch(() => ({}));
        clearPending();
        setStatus({ tone: "error", text: typeof body.detail === "string" ? body.detail : "The request was not accepted." });
      } else {
        setStatus({ tone: "error", text: "The email could not be sent. The email service may not be set up yet; try again later." });
      }
    } catch {
      setStatus({ tone: "error", text: "Could not reach the server. Check the request again; it will not send twice." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 md:py-16">
        <h1 className="text-display-lg font-bold">Travel news by email</h1>
        <p className="mt-3 text-muted">
          A short list of recent travel news, with a link to each source, sent to the email on your account. Headlines are
          found by web search and are not checked by NomadsAI.
        </p>

        {!ready ? (
          <div className="mt-8 h-32 animate-pulse rounded-panel bg-line-soft" aria-busy="true" />
        ) : !supabase ? (
          <Notice className="mt-8">Accounts are not set up on this deployment, so email is unavailable.</Notice>
        ) : !session ? (
          <div className="mt-8 rounded-panel border border-line bg-paper p-6">
            <p>Sign in so the email goes to an address you have verified.</p>
            <ButtonLink href="/auth?next=/digest" className="mt-4">
              Sign in
            </ButtonLink>
          </div>
        ) : (
          <div className="mt-8 rounded-panel border border-line bg-paper p-5 sm:p-6">
            <input ref={honeypot} type="text" name="website" autoComplete="off" tabIndex={-1} aria-hidden="true" className="hidden" />
            <label className="block">
              <span className="field-label">Region</span>
              <select className="field" value={region} onChange={(e) => setRegion(e.target.value)} disabled={Boolean(pending) || busy}>
                <option value="">Anywhere</option>
                {REGIONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <p className="field-hint">Sends to {session.user.email}.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button onClick={send} loading={busy}>
                {pending ? "Check earlier request" : "Email me the news"}
              </Button>
              {pending && !busy && (
                <Button variant="ghost" onClick={() => { clearPending(); setStatus(null); }}>
                  Start a new request
                </Button>
              )}
            </div>
          </div>
        )}

        <div aria-live="polite" className="mt-4">
          {status && <Notice tone={status.tone}>{status.text}</Notice>}
        </div>
      </div>
    </AppShell>
  );
}

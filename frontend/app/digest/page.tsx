"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getSupabaseClient } from "@/lib/supabase";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
const IDEMPOTENCY_STORAGE_KEY = "nomadsai:digest:idempotency";

type PendingDigest = { key: string; region: string };

export default function DigestPage() {
	const [region, setRegion] = useState("");
	const [status, setStatus] = useState<string | null>(null);
	const [needsSignIn, setNeedsSignIn] = useState(false);
	const [busy, setBusy] = useState(false);
	const [pendingDigest, setPendingDigest] = useState<PendingDigest | null>(null);
	const idempotencyKey = useRef<string | null>(null);
	const honeypot = useRef<HTMLInputElement>(null);

	useEffect(() => {
		const restorePendingRequest = () => {
			try {
				const stored = sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY);
				if (!stored) return;
				const parsed = JSON.parse(stored) as PendingDigest;
				if (typeof parsed.key === "string" && typeof parsed.region === "string") {
					idempotencyKey.current = parsed.key;
					setPendingDigest(parsed);
					setRegion(parsed.region);
					setStatus("A previous digest request may still be processing. Retry it to safely check its result.");
				}
			} catch {
				sessionStorage.removeItem(IDEMPOTENCY_STORAGE_KEY);
			}
		};
		const timer = window.setTimeout(restorePendingRequest, 0);
		return () => window.clearTimeout(timer);
	}, []);

	async function sendDigest() {
		setStatus(null);
		setNeedsSignIn(false);
		const supabase = getSupabaseClient();
		const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
		const token = data.session?.access_token;
		if (!token) {
			setNeedsSignIn(true);
			setStatus("Sign in to receive the digest at your account email.");
			return;
		}
		setBusy(true);
		const request = pendingDigest ?? {
			key: idempotencyKey.current ?? crypto.randomUUID(),
			region,
		};
		idempotencyKey.current = request.key;
		sessionStorage.setItem(IDEMPOTENCY_STORAGE_KEY, JSON.stringify(request));
		setPendingDigest(request);
		try {
			const res = await fetch(`${API_BASE}/api/digest/send`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${token}`,
					"Idempotency-Key": request.key,
				},
				body: JSON.stringify({ region: request.region || null, website: honeypot.current?.value ?? "" }),
			});
			if (res.ok) {
				idempotencyKey.current = null;
				sessionStorage.removeItem(IDEMPOTENCY_STORAGE_KEY);
				setPendingDigest(null);
				setStatus("Sent! Check the inbox of your account email.");
			} else if (res.status === 401) {
				setNeedsSignIn(true);
				setStatus("Your session expired. Please sign in again.");
			} else if (res.status === 409) {
				setStatus("This digest request is still processing. Retry with the same details in a moment.");
			} else if (res.status === 422) {
				setStatus("This request key is already bound to different details. Reload the page before starting a new request.");
			} else if (res.status === 429) setStatus("Too many requests. Please try again later.");
			else setStatus("The digest could not be sent. Please try again later.");
		} catch {
			setStatus("Could not reach the server. Retry safely using the same request details.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="space-y-6">
			<input
				ref={honeypot}
				type="text"
				name="website"
				autoComplete="off"
				tabIndex={-1}
				aria-hidden="true"
				className="hidden"
			/>
			<h1 className="text-2xl font-semibold">Weekly Email Digest</h1>
			<p className="text-sm text-white/70">
				Get source-linked travel news sent to the email address on your account.
			</p>
			<div className="card grid md:grid-cols-2 gap-3">
				<select
					value={region}
					onChange={(e) => setRegion(e.target.value)}
					aria-label="Region"
					disabled={Boolean(pendingDigest) || busy}
					className="rounded bg-white/10 px-3 py-2 outline-none disabled:opacity-60"
				>
					<option value="">All regions</option>
					<option>Europe</option>
					<option>Asia</option>
					<option>North America</option>
				</select>
				<div>
					<button
						onClick={sendDigest}
						disabled={busy}
						className="px-4 py-2 rounded bg-brand text-black font-medium hover:bg-brand-light disabled:opacity-60"
					>
						{busy ? "Sending…" : pendingDigest ? "Retry previous request" : "Send me the latest news"}
					</button>
				</div>
			</div>
			{status && (
				<div className="text-sm text-white/70" role="status">
					{status}{" "}
					{needsSignIn && (
						<Link href="/auth" className="underline">Go to sign in</Link>
					)}
				</div>
			)}
		</div>
	);
}

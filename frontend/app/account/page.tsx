"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { useSession } from "@/lib/useSession";

export default function AccountPage() {
  const { supabase, session, ready } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
    router.replace("/");
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 md:py-16">
        <h1 className="text-display-lg font-bold">Account</h1>

        {!ready ? (
          <div className="mt-8 h-40 animate-pulse rounded-panel bg-line-soft" aria-busy="true" />
        ) : !supabase ? (
          <Notice className="mt-8">Accounts are not set up on this deployment.</Notice>
        ) : !session ? (
          <div className="mt-6">
            <p className="text-muted">
              You are not signed in. Planning and Ask work without an account. Sign in to keep a travel journal and get
              travel news by email.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <ButtonLink href="/auth?next=/account">Sign in</ButtonLink>
              <ButtonLink href="/auth?mode=sign-up&next=/account" variant="outline">
                Create account
              </ButtonLink>
            </div>
          </div>
        ) : (
          <>
            <dl className="mt-8 divide-y divide-line-soft rounded-panel border border-line bg-paper">
              <div className="px-5 py-4">
                <dt className="text-sm font-semibold text-muted">Signed in as</dt>
                <dd className="mt-0.5 break-all text-lg font-semibold">{session.user.email}</dd>
              </div>
              {session.user.created_at && (
                <div className="px-5 py-4">
                  <dt className="text-sm font-semibold text-muted">Member since</dt>
                  <dd className="mt-0.5">
                    {new Date(session.user.created_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
                  </dd>
                </div>
              )}
            </dl>

            <ul className="mt-6 divide-y divide-line-soft rounded-panel border border-line bg-paper">
              {[
                { href: "/memories", title: "Travel journal", body: "Private notes from places you have been." },
                { href: "/digest", title: "Travel news by email", body: "Send recent headlines to your account email." },
              ].map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="block px-5 py-4 hover:bg-chart">
                    <span className="font-semibold">{item.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">{item.body}</span>
                  </Link>
                </li>
              ))}
            </ul>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button variant="outline" onClick={signOut} loading={busy}>
                Sign out
              </Button>
              <ButtonLink href="/account/delete" variant="ghost" className="text-danger hover:bg-danger-wash">
                Delete account
              </ButtonLink>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

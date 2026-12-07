"use client";

import { useEffect } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";

/** Catches render errors in any page so the app shows a way back instead of a blank screen. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6" role="alert">
        <h1 className="text-display-lg font-bold">This page hit an error</h1>
        <p className="mt-4 text-lg text-muted">
          Your saved plan is still in this browser. Try loading the page again, or start from the home page.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button size="lg" onClick={() => retry()}>
            Try again
          </Button>
          <ButtonLink href="/" size="lg" variant="outline">
            Go to home
          </ButtonLink>
        </div>
      </div>
    </AppShell>
  );
}

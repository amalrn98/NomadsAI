import { AppShell } from "@/components/AppShell";
import { ButtonLink } from "@/components/Button";

export default function NotFound() {
  return (
    <AppShell>
      <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6">
        <h1 className="text-display-lg font-bold">This page does not exist</h1>
        <p className="mt-4 text-lg text-muted">The link may be old or mistyped.</p>
        <ButtonLink href="/" size="lg" className="mt-8">
          Plan a trip
        </ButtonLink>
      </div>
    </AppShell>
  );
}

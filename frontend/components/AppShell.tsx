"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { BookOpen, Map, MessageCircle, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/useSession";
import { Wordmark } from "./Wordmark";
import { ButtonLink } from "./Button";

const NAV = [
  { href: "/", label: "Plan", Icon: Map, match: (p: string) => p === "/" || p.startsWith("/results") },
  { href: "/chat", label: "Ask", Icon: MessageCircle, match: (p: string) => p.startsWith("/chat") },
  { href: "/memories", label: "Journal", Icon: BookOpen, match: (p: string) => p.startsWith("/memories") },
] as const;

function isAccountPath(pathname: string) {
  return ["/account", "/auth", "/digest"].some((p) => pathname.startsWith(p));
}

export function AppShell({
  children,
  footer = true,
  fullHeight = false,
  tone = "light",
}: {
  children: ReactNode;
  footer?: boolean;
  /** "dark" blends the header into a dark first section (home, results). */
  tone?: "light" | "dark";
  /** Fill the viewport (chat). Removes page padding so the child can manage scrolling. */
  fullHeight?: boolean;
}) {
  const pathname = usePathname() || "/";
  const { session, ready } = useSession();
  const dark = tone === "dark";

  return (
    <div className={cn("flex flex-col", fullHeight ? "h-dvh" : "min-h-dvh pb-24 md:pb-0")}>
      <a
        href="#main"
        className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-paper focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
      >
        Skip to content
      </a>

      <header
        className={cn(
          "no-print sticky top-0 z-40 border-b backdrop-blur-md",
          dark ? "border-paper/10 bg-ink/90 text-paper" : "border-line-soft bg-chart/90",
        )}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="NomadsAI home" className="rounded-lg">
            <Wordmark inverted={dark} />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAV.map(({ href, label, match }) => {
              const active = match(pathname);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-full px-4 py-2 text-[0.95rem] font-semibold transition-colors",
                    dark
                      ? active
                        ? "bg-paper text-ink"
                        : "text-paper/75 hover:bg-paper/10 hover:text-paper"
                      : active
                        ? "bg-ink text-paper"
                        : "text-ink/75 hover:bg-ink/5 hover:text-ink",
                  )}
                >
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {ready && session ? (
              <Link
                href="/account"
                aria-current={isAccountPath(pathname) ? "page" : undefined}
                className={cn(
                  "hidden items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold md:inline-flex",
                  dark ? "border-paper/25 text-paper hover:border-paper" : "border-ink/20 bg-paper hover:border-ink",
                )}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-signal text-xs font-bold uppercase">
                  {(session.user.email || "?").charAt(0)}
                </span>
                Account
              </Link>
            ) : (
              <ButtonLink href="/auth" variant={dark ? "primary" : "dark"} size="sm" className={cn(!ready && "invisible")}>
                Sign in
              </ButtonLink>
            )}
          </div>
        </div>
      </header>

      <main id="main" className={cn("flex-1", fullHeight && "min-h-0")}>
        {children}
      </main>

      {footer && <SiteFooter />}

      {/* Bottom tab bar for phones and small tablets. */}
      <nav
        aria-label="Main"
        className={cn(
          "no-print z-40 border-t border-line bg-paper md:hidden",
          fullHeight ? "" : "fixed inset-x-0 bottom-0",
        )}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <ul className="mx-auto grid max-w-md grid-cols-4">
          {[...NAV, { href: "/account", label: "Account", Icon: UserRound, match: isAccountPath }].map(
            ({ href, label, Icon, match }) => {
              const active = match(pathname);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className="flex flex-col items-center gap-1 py-2 text-xs font-semibold"
                  >
                    <span
                      className={cn(
                        "flex h-8 w-14 items-center justify-center rounded-full transition-colors",
                        active ? "bg-signal text-ink" : "text-muted",
                      )}
                    >
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className={active ? "text-ink" : "text-muted"}>{label}</span>
                  </Link>
                </li>
              );
            },
          )}
        </ul>
      </nav>
    </div>
  );
}

function SiteFooter() {
  return (
    <footer className="no-print border-t border-line-soft">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1fr_auto]">
        <div className="max-w-md">
          <Wordmark />
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Plans are written by Google Gemini from your brief. They are suggestions: check prices,
            opening hours and availability with the provider before you book.
          </p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-10 gap-y-2 text-sm">
          <Link className="text-muted hover:text-ink" href="/">Plan a trip</Link>
          <Link className="text-muted hover:text-ink" href="/digest">Travel news by email</Link>
          <Link className="text-muted hover:text-ink" href="/chat">Ask a question</Link>
          <Link className="text-muted hover:text-ink" href="/account">Account</Link>
          <Link className="text-muted hover:text-ink" href="/memories">Travel journal</Link>
          <a className="text-muted hover:text-ink" href="https://github.com/amalrn98/NomadsAI" rel="noreferrer" target="_blank">
            Source code
          </a>
        </nav>
      </div>
    </footer>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Copy, MessageCircle, Printer, Share2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { ShaderBackdrop } from "@/components/ShaderBackdrop";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { dayDate, formatDateRange, loadPlan, splitActivity, type PlanDay, type StoredPlan } from "@/lib/plan";

/** Plans come from localStorage, so treat every link as untrusted and allow only http(s). */
function safeHttpUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

function dayNumber(day: PlanDay, index: number): number {
  const n = Math.trunc(Number(day.day));
  return Number.isFinite(n) && n > 0 ? n : index + 1;
}

function travelersLabel(n?: number | null) {
  if (!n) return null;
  return n === 1 ? "1 traveler" : `${n} travelers`;
}

function planAsText(stored: StoredPlan) {
  const { plan } = stored;
  const lines = [
    `${plan.destination}: ${plan.total_days}-day plan from NomadsAI`,
    formatDateRange(plan.departure_date, plan.return_date) ?? "",
    "",
    plan.summary,
    "",
  ];
  for (const day of plan.itinerary) {
    lines.push(`Day ${day.day}${day.title ? `: ${day.title}` : ""}`);
    day.activities.forEach((a) => lines.push(`- ${a}`));
    lines.push("");
  }
  lines.push(`Budget estimate: ${plan.estimated_budget}`);
  lines.push("Written by Google Gemini. Check prices, hours and bookings with the provider.");
  return lines.filter((l, i, all) => !(l === "" && all[i - 1] === "")).join("\n");
}

export default function ResultsPage() {
  const [stored, setStored] = useState<StoredPlan | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    // localStorage is only available after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStored(loadPlan());
    setLoaded(true);
  }, []);

  async function share() {
    if (!stored) return;
    const text = planAsText(stored);
    if (navigator.share) {
      try {
        await navigator.share({ title: `${stored.plan.destination} trip plan`, text });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Plan copied to the clipboard.");
    } catch {
      setStatus("Copying is blocked in this browser. Use Print to save a PDF instead.");
    }
  }

  if (!loaded) {
    return (
      <AppShell>
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6" aria-busy="true">
          <div className="h-10 w-2/3 animate-pulse rounded-field bg-line-soft" />
          <div className="mt-4 h-5 w-1/3 animate-pulse rounded-field bg-line-soft" />
        </div>
      </AppShell>
    );
  }

  if (!stored) {
    return (
      <AppShell>
        <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6">
          <h1 className="text-display-lg font-bold">No plan on this device yet</h1>
          <p className="mt-4 text-lg text-muted">
            Plans are kept in this browser after you create them. Describe a trip to make your first one.
          </p>
          <ButtonLink href="/" size="lg" className="mt-8">
            Plan a trip
          </ButtonLink>
        </div>
      </AppShell>
    );
  }

  const { plan, brief } = stored;
  const dates = formatDateRange(plan.departure_date, plan.return_date);
  const facts = [dates, `${plan.total_days} ${plan.total_days === 1 ? "day" : "days"}`, travelersLabel(plan.travelers)].filter(
    Boolean,
  ) as string[];
  const showOrigin = plan.from_city && plan.from_city !== "Not specified";
  const sources = (plan.sources ?? []).flatMap((s) => {
    const href = safeHttpUrl(s.url);
    return href ? [{ title: s.title, href, stale: s.freshness_status === "stale" }] : [];
  });

  return (
    <AppShell overlay>
      {/* Trip header */}
      <header className="relative isolate overflow-hidden">
        <ShaderBackdrop className="no-print" intensity={0.85} />
        <div aria-hidden className="no-print pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-24 bg-gradient-to-b from-transparent to-chart" />
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-24 sm:px-6 md:pb-16 md:pt-28">
          {showOrigin && (
            <p className="flex items-center gap-2 text-sm font-medium text-ink/70">
              <span>From {plan.from_city}</span>
              <span aria-hidden className="h-px w-8 border-t border-dashed border-signal" />
            </p>
          )}
          <h1 className="mt-2 text-display-xl font-bold">{plan.destination}</h1>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Trip details">
            {facts.map((fact) => (
              <li key={fact} className="rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-sm font-medium backdrop-blur-sm">
                {fact}
              </li>
            ))}
            {plan.budget_tier && (
              <li className="rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-sm font-medium backdrop-blur-sm">
                {budgetLabel(plan.budget_tier)}
              </li>
            )}
          </ul>
          <p className="mt-6 max-w-3xl text-lg leading-relaxed text-ink/80">{plan.summary}</p>

          <div className="no-print mt-8 flex flex-wrap gap-2">
            <Button variant="primary" onClick={share}>
              {typeof navigator !== "undefined" && "share" in navigator ? (
                <Share2 className="h-4 w-4" aria-hidden />
              ) : (
                <Copy className="h-4 w-4" aria-hidden />
              )}
              Share plan
            </Button>
            <Button variant="outline" className="border-white/20 bg-white/[0.04] backdrop-blur-sm hover:border-white/50 hover:bg-white/10" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden />
              Print or save PDF
            </Button>
            <ButtonLink
              href={`/chat?destination=${encodeURIComponent(plan.destination)}`}
              variant="outline"
              className="border-white/20 bg-white/[0.04] backdrop-blur-sm hover:border-white/50 hover:bg-white/10"
            >
              <MessageCircle className="h-4 w-4" aria-hidden />
              Ask about this trip
            </ButtonLink>
          </div>
          <div aria-live="polite" className="mt-3 text-sm text-signal">
            {status}
          </div>
        </div>
      </header>

      {/* Day jump bar */}
      {plan.itinerary.length > 1 && (
        <nav aria-label="Jump to day" className="no-print sticky top-16 z-30 border-b border-white/[0.06] bg-night/80 backdrop-blur-md">
          <ul className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 py-2.5 sm:px-6">
            {plan.itinerary.map((day, i) => (
              <li key={i}>
                <a
                  href={`#day-${dayNumber(day, i)}`}
                  className="block whitespace-nowrap rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-sm font-semibold hover:border-signal/60"
                >
                  Day {dayNumber(day, i)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
        <section aria-labelledby="days-heading">
          <h2 id="days-heading" className="sr-only">
            Day by day
          </h2>
          <ol className="relative">
            {plan.itinerary.map((day, i) => (
              <DayStop
                key={i}
                day={day}
                n={dayNumber(day, i)}
                date={dayDate(plan.departure_date, dayNumber(day, i))}
                last={i === plan.itinerary.length - 1}
              />
            ))}
          </ol>
        </section>

        <aside className="space-y-6 lg:sticky lg:top-32 lg:self-start" aria-label="Trip notes">
          {plan.highlights.length > 0 && (
            <AsideBlock title="Highlights">
              <ul className="space-y-2">
                {plan.highlights.map((h) => (
                  <li key={h} className="flex gap-2.5">
                    <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-signal-deep" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </AsideBlock>
          )}
          <AsideBlock title="Budget estimate">
            <p>{plan.estimated_budget}</p>
            <p className="mt-2 text-xs text-muted">A rough AI estimate, not a quote.</p>
          </AsideBlock>
          {plan.cultural_insights && <AsideBlock title="Local customs">{plan.cultural_insights}</AsideBlock>}
          {plan.local_recommendations && <AsideBlock title="Local picks">{plan.local_recommendations}</AsideBlock>}
          {plan.travel_tips && <AsideBlock title="Practical tips">{plan.travel_tips}</AsideBlock>}

          {sources.length > 0 && (
            <AsideBlock title="Web references">
              <ul className="space-y-2">
                {sources.slice(0, 6).map((s) => (
                  <li key={s.href.href}>
                    <a href={s.href.href} target="_blank" rel="noopener noreferrer nofollow" className="link break-words">
                      {s.title || s.href.hostname}
                    </a>
                    {s.stale && <span className="text-xs text-muted"> (published over a year ago)</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Search results Gemini read while planning. Not checked by NomadsAI.</p>
            </AsideBlock>
          )}

          <Notice>
            {plan.data_notice ||
              "Written by Google Gemini. Prices, opening hours and availability can be wrong or out of date. Confirm with the provider before you book."}
          </Notice>

          {brief && (
            <details className="rounded-field border border-line-soft bg-paper px-4 py-3 text-sm">
              <summary className="cursor-pointer font-semibold">Your brief</summary>
              <p className="mt-2 whitespace-pre-wrap text-muted">{brief}</p>
            </details>
          )}

          <ButtonLink href="/" variant="outline" className="no-print w-full">
            Plan another trip
          </ButtonLink>
        </aside>
      </div>
    </AppShell>
  );
}

function AsideBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-4 text-[0.95rem] leading-relaxed">
      <h3 className="mb-2 font-display text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function DayStop({ day, n, date, last }: { day: PlanDay; n: number; date: string | null; last: boolean }) {
  const tips = [
    day.local_secrets && { label: "Local tip", text: day.local_secrets },
    day.cultural_insight && { label: "Good to know", text: day.cultural_insight },
    day.travel_tips && { label: "Getting around", text: day.travel_tips },
  ].filter(Boolean) as { label: string; text: string }[];

  // Reveal pattern adapted from the 21st.dev Timeline (https://21st.dev/@kuratlielia/components/timeline):
  // the stop pops in when the day scrolls into view, then the route line draws toward the next day.
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(false);

  return (
    <motion.li
      id={`day-${n}`}
      className="relative scroll-mt-32 pb-12 pl-14 last:pb-0 sm:pl-20"
      onViewportEnter={() => setShown(true)}
      viewport={{ once: true, amount: 0.15 }}
    >
      {/* Route line and stop marker */}
      {!last && (
        <motion.span
          aria-hidden
          className="print-reveal absolute bottom-0 left-[1.2rem] top-12 origin-top border-l-2 border-dashed border-signal/35 sm:left-[1.7rem] sm:top-16"
          initial={reduce ? false : { scaleY: 0 }}
          animate={shown ? { scaleY: 1 } : undefined}
          transition={{ type: "spring", visualDuration: 0.7, bounce: 0, delay: 0.15 }}
        />
      )}
      <motion.span
        aria-hidden
        className="print-reveal absolute left-0 top-0 flex h-10 w-10 items-center justify-center rounded-full bg-signal font-display text-lg font-bold text-night shadow-[0_0_0_6px_#060912,0_0_32px_-2px_rgba(255,197,51,0.55)] sm:h-14 sm:w-14 sm:text-2xl"
        initial={reduce ? false : { scale: 0.4, opacity: 0 }}
        animate={shown ? { scale: 1, opacity: 1 } : undefined}
        transition={{ type: "spring", visualDuration: 0.36, bounce: 0.32 }}
      >
        {n}
      </motion.span>

      <motion.div
        className="print-reveal pt-1 sm:pt-2"
        initial={reduce ? false : { opacity: 0, y: 12, filter: "blur(4px)" }}
        animate={shown ? { opacity: 1, y: 0, filter: "blur(0px)" } : undefined}
        transition={{ duration: 0.4, ease: [0.2, 0, 0, 1], delay: 0.05 }}
      >
        <p className="text-sm font-semibold text-muted">{date ? `Day ${n}, ${date}` : `Day ${n}`}</p>
        <h3 className="mt-0.5 font-display text-2xl font-bold leading-tight sm:text-[1.75rem]">
          {day.title || day.theme || `Day ${n}`}
        </h3>
        {day.title && day.theme && day.theme !== day.title && <p className="mt-1 text-muted">{day.theme}</p>}

        <ul className="mt-5 divide-y divide-line-soft rounded-panel border border-line-soft bg-paper">
          {day.activities.map((activity, i) => {
            const { when, text } = splitActivity(activity);
            return (
              <li key={i} className="grid gap-1 px-4 py-3.5 sm:grid-cols-[7.5rem_1fr] sm:gap-4 sm:px-5">
                <span className="text-sm font-semibold text-ink/70">{when ?? ""}</span>
                <span className="leading-relaxed">{text}</span>
              </li>
            );
          })}
        </ul>

        {day.highlights && day.highlights.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Day ${n} highlights`}>
            {day.highlights.map((h) => (
              <li key={h} className="rounded-full bg-signal-wash px-3 py-1 text-sm font-medium">
                {h}
              </li>
            ))}
          </ul>
        )}

        {tips.length > 0 && (
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            {tips.map((tip) => (
              <div key={tip.label} className="rounded-field border border-white/[0.06] bg-white/[0.03] px-4 py-3 text-sm leading-relaxed">
                <dt className="font-semibold">{tip.label}</dt>
                <dd className="mt-0.5 text-ink/80">{tip.text}</dd>
              </div>
            ))}
          </dl>
        )}
      </motion.div>
    </motion.li>
  );
}

/** "mid-range" -> "Mid-range budget"; "budget" -> "Budget" (not "Budget budget"). */
function budgetLabel(tier: string): string {
  const label = tier.charAt(0).toUpperCase() + tier.slice(1);
  return /budget/i.test(tier) ? label : `${label} budget`;
}

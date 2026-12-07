"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { Composer, ComposerChip } from "@/components/Composer";
import { Globe } from "@/components/Globe";
import { ShaderBackdrop } from "@/components/ShaderBackdrop";
import { Notice } from "@/components/Notice";
import { ApiError, apiRequest, warmBackend } from "@/lib/api";
import { savePlan, type TravelPlan } from "@/lib/plan";
import { storageGet, storageSet } from "@/lib/storage";
import { cn } from "@/lib/utils";

const DRAFT_KEY = "nomadsai:brief-draft";
const MAX_BRIEF = 2000;

const EXAMPLES = [
  "Five slow days in Kyoto in early April with my partner. Temples, food markets, no 6am starts.",
  "A long weekend in Lisbon for two friends on a tight budget. We like live music and walking.",
  "Ten days in Kerala with my parents in their 60s. Backwaters, easy pace, vegetarian food.",
  "Three days in Istanbul from Dubai next month, first time, interested in history and cafes.",
];

// Rotate through the box while it is empty, so people see what a good brief looks like.
const PLACEHOLDERS = [
  "A week in Vietnam in February with two kids, beaches and street food…",
  "Four days in Mexico City for a food-obsessed couple…",
  "A slow fortnight in Japan by train, no early starts…",
  "A weekend in Jaipur with my parents, easy pace…",
  "Ten days in Portugal on a student budget…",
];

// Quick details that append a sentence starter to the brief.
const DETAILS: [string, string][] = [
  ["When", "We are going in "],
  ["Who", "Travelling with "],
  ["Budget", "Our budget is "],
  ["Pace", "We prefer a pace that is "],
];

const INTERESTS = ["Food", "History", "Art", "Nature", "Nightlife", "Shopping", "Architecture", "Beaches", "Hiking", "Family"];

type Mode = "brief" | "form";
type FormState = {
  from: string;
  to: string;
  start: string;
  end: string;
  travelers: number;
  budget: string;
  interests: string[];
};

function progressMessage(seconds: number) {
  if (seconds < 8) return "Reading your brief";
  if (seconds < 30) return "Writing your day-by-day plan. This usually takes 20 to 40 seconds.";
  return "Still working. If the server was idle, the first plan can take about a minute.";
}

export default function HomePage() {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<Mode>("brief");
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [clarify, setClarify] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Structured form state.
  const [form, setForm] = useState<FormState>({
    from: "",
    to: "",
    start: "",
    end: "",
    travelers: 2,
    budget: "moderate",
    interests: ["Food", "History"],
  });

  useEffect(() => {
    warmBackend();
    const draft = storageGet("session", DRAFT_KEY);
    // Restore a draft after navigating back from a plan.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (draft) setBrief(draft);
  }, []);

  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  function updateBrief(value: string) {
    setBrief(value);
    storageSet("session", DRAFT_KEY, value);
  }

  async function run(path: string, body: unknown, briefText?: string) {
    setError(null);
    setClarify(null);
    setElapsed(0);
    setBusy(true);
    try {
      const plan = await apiRequest<TravelPlan>(path, { body, timeoutMs: 180000 });
      if (!savePlan(plan, briefText)) {
        setError("Your browser blocked saving the plan, so it can't be shown. Allow site storage or leave private browsing, then try again.");
        setBusy(false);
        return;
      }
      router.push("/results");
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setClarify(err.message);
        if (mode === "brief") textareaRef.current?.focus();
      } else {
        setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
      }
      setBusy(false);
    }
  }

  function submitBrief(event?: FormEvent) {
    event?.preventDefault();
    const text = brief.trim();
    if (text.length < 8) {
      setClarify("Add a little more: where you are going and for how long.");
      textareaRef.current?.focus();
      return;
    }
    run("/api/plan/brief", { brief: text }, text);
  }

  function submitForm(event: FormEvent) {
    event.preventDefault();
    if (form.end < form.start) {
      setError("The return date must be on or after the departure date.");
      return;
    }
    run("/api/plan/", {
      from_city: form.from.trim(),
      destination: form.to.trim(),
      departure_date: form.start,
      return_date: form.end,
      travelers: form.travelers,
      budget: form.budget,
      interests: form.interests.length ? form.interests.map((i) => i.toLowerCase()) : ["sightseeing"],
    });
  }

  const today = new Date().toISOString().slice(0, 10);

  function addDetail(starter: string) {
    const base = brief.trimEnd();
    const next = (base ? `${base}${/[.!?]$/.test(base) ? "" : "."} ` : "") + starter;
    updateBrief(next.slice(0, MAX_BRIEF));
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  return (
    <AppShell overlay>
      <section className="relative isolate overflow-hidden">
        <ShaderBackdrop />
        {/* Fade the animated field into the page below. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-40 bg-gradient-to-b from-transparent to-chart" />

        <div className="relative mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-2 px-4 pb-16 pt-20 sm:px-6 md:pt-24 lg:min-h-[min(100svh,920px)] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-6 lg:pb-20">
          <div className="relative -mx-4 h-[min(92vw,400px)] sm:mx-0 lg:order-2 lg:-ml-10 lg:-mr-28 lg:h-[min(640px,72vh)]">
            <Globe className="h-full w-full" />
          </div>

          <div className="relative -mt-10 lg:mt-0">
            <h1 className="text-display-xl font-bold">
              Where to,
              <br />
              and for how long?
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-ink/70">
              Describe the trip the way you would tell a friend. Google Gemini drafts a day-by-day plan you can check,
              share and refine.
            </p>

            <div className="mt-8">
              {mode === "brief" ? (
                <form onSubmit={submitBrief}>
                  <Composer
                    ref={textareaRef}
                    id="brief"
                    label="Describe your trip"
                    value={brief}
                    onChange={updateBrief}
                    onSubmit={() => submitBrief()}
                    placeholders={PLACEHOLDERS}
                    busy={busy}
                    maxLength={MAX_BRIEF}
                    minRows={3}
                    submitLabel="Plan my trip"
                    describedBy="brief-help"
                    toolbar={
                      <>
                        {DETAILS.map(([label, starter]) => (
                          <ComposerChip key={label} disabled={busy} onClick={() => addDetail(starter)} icon={<Plus className="h-3.5 w-3.5" aria-hidden />}>
                            {label}
                          </ComposerChip>
                        ))}
                      </>
                    }
                  />
                </form>
              ) : (
                <StructuredForm form={form} setForm={setForm} busy={busy} today={today} onSubmit={submitForm} elapsed={elapsed} />
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-sm text-ink/60">
                {busy && mode === "brief" ? (
                  <PlanningProgress seconds={elapsed} />
                ) : (
                  <p id="brief-help">
                    {mode === "brief"
                      ? "Include the place and trip length. Dates, budget and who is coming help."
                      : "Prefer to type it out?"}
                  </p>
                )}
                {!busy && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode(mode === "brief" ? "form" : "brief");
                      setError(null);
                      setClarify(null);
                    }}
                    className="font-semibold text-ink underline decoration-white/30 underline-offset-4 hover:decoration-signal"
                  >
                    {mode === "brief" ? "Use a form instead" : "Describe it in my own words"}
                  </button>
                )}
              </div>

              <div aria-live="polite" className="mt-3 space-y-3">
                {clarify && <Notice title="One more detail">{clarify}</Notice>}
                {error && <Notice tone="error">{error}</Notice>}
              </div>
            </div>

            {mode === "brief" && !busy && (
              <div className="mt-8">
                <p className="text-sm font-semibold text-ink/60">Or start from one of these</p>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {EXAMPLES.map((example) => (
                    <li key={example}>
                      <button
                        type="button"
                        onClick={() => {
                          updateBrief(example);
                          textareaRef.current?.focus();
                        }}
                        className="h-full w-full rounded-panel border border-white/10 bg-white/[0.03] px-4 py-3 text-left text-sm leading-relaxed text-ink/80 backdrop-blur-sm transition-colors hover:border-signal/50 hover:bg-white/[0.07] hover:text-ink"
                      >
                        {example}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="how" className="border-t border-white/[0.06]">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="how" className="text-display-md font-bold">How a plan is made</h2>
          <ol className="relative mt-8 grid gap-8 md:grid-cols-3 md:gap-6">
            {[
              ["Describe it", "Say where, how long, who is coming, what you enjoy and what to avoid. Rough is fine: misspelled places and phrases like “next month” work."],
              ["Gemini drafts it", "Gemini works out the destination and dates, reads a few current web references, and writes each day with timings, highlights and local tips."],
              ["You check and adjust", "Every plan is a suggestion. Confirm prices, hours and bookings with the provider, then ask follow-up questions in Ask."],
            ].map(([title, body], i) => (
              <li key={title} className="relative flex gap-4 md:block">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-signal font-display text-lg font-bold text-night shadow-[0_0_24px_-6px_rgba(255,197,51,0.8)]">
                  {i + 1}
                </span>
                <div className="md:mt-4">
                  <h3 className="text-xl font-semibold">{title}</h3>
                  <p className="mt-1.5 max-w-prose text-muted">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </AppShell>
  );
}

function PlanningProgress({ seconds, onDark = true }: { seconds: number; onDark?: boolean }) {
  return (
    <div className="min-w-0 flex-1" role="status" aria-live="polite">
      <div className={cn("h-1 w-full overflow-hidden rounded-full sm:max-w-xs", "bg-white/10")}>
        <div className="h-full w-2/5 animate-route-progress rounded-full bg-signal" />
      </div>
      <p className={cn("mt-2 text-sm", onDark ? "text-ink/70" : "text-muted")}>
        {progressMessage(seconds)} <span className="tabular-nums">({seconds}s)</span>
      </p>
    </div>
  );
}

function StructuredForm({
  form,
  setForm,
  busy,
  today,
  onSubmit,
  elapsed,
}: {
  form: FormState;
  setForm: Dispatch<SetStateAction<FormState>>;
  busy: boolean;
  today: string;
  onSubmit: (event: FormEvent) => void;
  elapsed: number;
}) {
  return (
    <form onSubmit={onSubmit} className="grid gap-4 rounded-[24px] border border-white/[0.12] bg-[#0B1226]/75 p-5 text-ink shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:grid-cols-2 sm:p-6">
      <label className="block">
        <span className="field-label">Leaving from</span>
        <input className="field" required minLength={2} maxLength={120} value={form.from} disabled={busy}
          onChange={(e) => setForm({ ...form, from: e.target.value })} placeholder="Kochi" autoComplete="address-level2" />
      </label>
      <label className="block">
        <span className="field-label">Going to</span>
        <input className="field" required minLength={2} maxLength={120} value={form.to} disabled={busy}
          onChange={(e) => setForm({ ...form, to: e.target.value })} placeholder="Kyoto" />
      </label>
      <label className="block">
        <span className="field-label">Departure</span>
        <input className="field" type="date" required min={today} value={form.start} disabled={busy}
          onChange={(e) => setForm({ ...form, start: e.target.value, end: form.end && form.end < e.target.value ? e.target.value : form.end })} />
      </label>
      <label className="block">
        <span className="field-label">Return</span>
        <input className="field" type="date" required min={form.start || today} value={form.end} disabled={busy}
          onChange={(e) => setForm({ ...form, end: e.target.value })} />
      </label>
      <label className="block">
        <span className="field-label">Travelers</span>
        <select className="field" value={form.travelers} disabled={busy}
          onChange={(e) => setForm({ ...form, travelers: Number(e.target.value) })}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>{n === 1 ? "Just me" : `${n} people`}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="field-label">Budget</span>
        <select className="field" value={form.budget} disabled={busy}
          onChange={(e) => setForm({ ...form, budget: e.target.value })}>
          <option value="budget">Budget</option>
          <option value="moderate">Moderate</option>
          <option value="premium">Premium</option>
          <option value="luxury">Luxury</option>
        </select>
      </label>
      <fieldset className="sm:col-span-2">
        <legend className="field-label">Interests</legend>
        <div className="flex flex-wrap gap-2">
          {INTERESTS.map((interest) => {
            const on = form.interests.includes(interest);
            return (
              <ComposerChip
                key={interest}
                pressed={on}
                disabled={busy}
                onClick={() =>
                  setForm({
                    ...form,
                    interests: on ? form.interests.filter((i) => i !== interest) : [...form.interests, interest].slice(0, 10),
                  })
                }
              >
                {interest}
              </ComposerChip>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-col gap-3 border-t border-line-soft pt-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
        {busy ? <PlanningProgress seconds={elapsed} onDark={false} /> : <span className="text-sm text-muted">All fields are required.</span>}
        <Button type="submit" size="lg" loading={busy}>
          {busy ? "Planning" : "Plan my trip"}
        </Button>
      </div>
    </form>
  );
}

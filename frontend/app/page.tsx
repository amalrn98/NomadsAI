"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { ApiError, apiRequest, warmBackend } from "@/lib/api";
import { savePlan, type TravelPlan } from "@/lib/plan";
import { cn } from "@/lib/utils";

const DRAFT_KEY = "nomadsai:brief-draft";
const MAX_BRIEF = 2000;

const EXAMPLES = [
  "Five slow days in Kyoto in early April with my partner. Temples, food markets, no 6am starts.",
  "A long weekend in Lisbon for two friends on a tight budget. We like live music and walking.",
  "Ten days in Kerala with my parents in their 60s. Backwaters, easy pace, vegetarian food.",
  "Three days in Istanbul from Dubai next month, first time, interested in history and cafes.",
];

const INTERESTS = ["Food", "History", "Art", "Nature", "Nightlife", "Shopping", "Architecture", "Beaches", "Hiking", "Family"];

type Mode = "brief" | "form";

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
  const [form, setForm] = useState({
    from: "",
    to: "",
    start: "",
    end: "",
    travelers: 2,
    budget: "moderate",
    interests: ["Food", "History"] as string[],
  });

  useEffect(() => {
    warmBackend();
    const draft = sessionStorage.getItem(DRAFT_KEY);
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
    sessionStorage.setItem(DRAFT_KEY, value);
  }

  async function run(path: string, body: unknown, briefText?: string) {
    setError(null);
    setClarify(null);
    setElapsed(0);
    setBusy(true);
    try {
      const plan = await apiRequest<TravelPlan>(path, { body, timeoutMs: 180000 });
      savePlan(plan, briefText);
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

  return (
    <AppShell>
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 md:pt-16">
        <div className="max-w-3xl">
          <h1 className="text-display-xl font-bold">Where to, and for how long?</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
            Describe the trip the way you would tell a friend. Google Gemini reads it and drafts a
            day-by-day plan you can check, share and refine.
          </p>
        </div>

        <div className="mt-8 max-w-3xl">
          <div role="tablist" aria-label="How to describe your trip" className="mb-3 inline-flex rounded-full bg-ink/5 p-1 text-sm font-semibold">
            {(["brief", "form"] as Mode[]).map((m) => (
              <button
                key={m}
                role="tab"
                type="button"
                aria-selected={mode === m}
                disabled={busy}
                onClick={() => {
                  setMode(m);
                  setError(null);
                  setClarify(null);
                }}
                className={cn(
                  "rounded-full px-4 py-1.5 transition-colors",
                  mode === m ? "bg-paper text-ink shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {m === "brief" ? "In my own words" : "Use a form"}
              </button>
            ))}
          </div>

          {mode === "brief" ? (
            <form onSubmit={submitBrief} className="rounded-panel border border-line bg-paper shadow-[0_1px_0_#C9D3DC]">
              <label htmlFor="brief" className="sr-only">
                Describe your trip
              </label>
              <textarea
                ref={textareaRef}
                id="brief"
                value={brief}
                onChange={(e) => updateBrief(e.target.value.slice(0, MAX_BRIEF))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submitBrief();
                }}
                disabled={busy}
                rows={5}
                placeholder="For example: a week in Vietnam in February with two kids. We want beaches and street food, and want to avoid long bus rides."
                className="block w-full resize-none rounded-t-panel bg-transparent px-5 pb-3 pt-5 text-lg leading-relaxed text-ink placeholder:text-muted/70 focus:outline-none disabled:text-muted sm:px-6 sm:pt-6"
                aria-describedby="brief-help"
              />
              <div className="flex flex-col gap-3 border-t border-line-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                {busy ? (
                  <PlanningProgress seconds={elapsed} />
                ) : (
                  <p id="brief-help" className="text-sm text-muted">
                    Include the place and trip length. Dates, budget and who is coming help.
                  </p>
                )}
                <Button type="submit" size="lg" loading={busy} className="shrink-0">
                  {busy ? "Planning" : "Plan my trip"}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitForm} className="grid gap-4 rounded-panel border border-line bg-paper p-5 sm:grid-cols-2 sm:p-6">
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
                      <button
                        key={interest}
                        type="button"
                        aria-pressed={on}
                        disabled={busy}
                        onClick={() =>
                          setForm({
                            ...form,
                            interests: on ? form.interests.filter((i) => i !== interest) : [...form.interests, interest].slice(0, 10),
                          })
                        }
                        className={cn(
                          "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
                          on ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink hover:border-ink/50",
                        )}
                      >
                        {interest}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <div className="flex flex-col gap-3 border-t border-line-soft pt-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                {busy ? <PlanningProgress seconds={elapsed} /> : <span className="text-sm text-muted">All fields are required.</span>}
                <Button type="submit" size="lg" loading={busy}>
                  {busy ? "Planning" : "Plan my trip"}
                </Button>
              </div>
            </form>
          )}

          <div aria-live="polite" className="mt-3 space-y-3">
            {clarify && <Notice title="One more detail">{clarify}</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
          </div>

          {mode === "brief" && !busy && (
            <div className="mt-6">
              <p className="text-sm font-semibold">Start from an example</p>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {EXAMPLES.map((example) => (
                  <li key={example}>
                    <button
                      type="button"
                      onClick={() => {
                        updateBrief(example);
                        textareaRef.current?.focus();
                      }}
                      className="h-full w-full rounded-field border border-line-soft bg-paper/60 px-4 py-3 text-left text-sm leading-relaxed text-ink/85 transition-colors hover:border-ink/40 hover:bg-paper"
                    >
                      {example}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="how" className="border-t border-line-soft bg-paper">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="how" className="text-display-md font-bold">How a plan is made</h2>
          <ol className="relative mt-8 grid gap-8 md:grid-cols-3 md:gap-6">
            {[
              ["Describe it", "Say where, how long, who is coming, what you enjoy and what to avoid. Rough is fine: misspelled places and phrases like “next month” work."],
              ["Gemini drafts it", "Gemini works out the destination and dates, reads a few current web references, and writes each day with timings, highlights and local tips."],
              ["You check and adjust", "Every plan is a suggestion. Confirm prices, hours and bookings with the provider, then ask follow-up questions in Ask."],
            ].map(([title, body], i) => (
              <li key={title} className="relative flex gap-4 md:block">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-signal font-display text-lg font-bold">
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

function PlanningProgress({ seconds }: { seconds: number }) {
  return (
    <div className="min-w-0 flex-1" role="status" aria-live="polite">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-chart sm:max-w-xs">
        <div className="h-full w-2/5 animate-route-progress rounded-full bg-signal-deep" />
      </div>
      <p className="mt-2 text-sm text-muted">
        {progressMessage(seconds)} <span className="tabular-nums">({seconds}s)</span>
      </p>
    </div>
  );
}

import { storageGet, storageSet } from "@/lib/storage";

export type PlanSource = {
  title: string;
  url: string;
  snippet?: string;
  retrieved_at?: string;
  published_at?: string | null;
  freshness_status?: "unverified" | "recent_unverified" | "stale";
  verified?: boolean;
};

export type PlanDay = {
  day: number;
  title?: string | null;
  theme?: string | null;
  activities: string[];
  highlights?: string[];
  cultural_insight?: string | null;
  local_secrets?: string | null;
  travel_tips?: string | null;
};

export type TravelPlan = {
  summary: string;
  itinerary: PlanDay[];
  highlights: string[];
  estimated_budget: string;
  cultural_insights: string;
  local_recommendations: string;
  travel_tips: string;
  ai_provider: string;
  from_city: string;
  destination: string;
  total_days: number;
  departure_date?: string | null;
  return_date?: string | null;
  travelers?: number | null;
  budget_tier?: string | null;
  interests?: string[];
  data_status?: string;
  verified?: boolean;
  retrieved_at?: string | null;
  sources?: PlanSource[];
  data_notice?: string;
};

export type StoredPlan = { plan: TravelPlan; brief?: string; createdAt: string };

// Key kept from the previous release so a plan generated before an update still opens.
const STORAGE_KEY = "travelPlanData";

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const optStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Coerce an untrusted plan (from localStorage or an older release) into the
 * shape the UI renders, so a missing or mistyped field shows as empty instead
 * of throwing. Returns null when there is nothing usable.
 */
export function normalizePlan(input: unknown): TravelPlan | null {
  if (!isObj(input) || !Array.isArray(input.itinerary)) return null;
  const itinerary: PlanDay[] = input.itinerary.filter(isObj).map((d, i) => {
    const n = Math.trunc(Number(d.day));
    return {
      day: Number.isFinite(n) && n > 0 ? n : i + 1,
      title: optStr(d.title),
      theme: optStr(d.theme),
      activities: strList(d.activities),
      highlights: strList(d.highlights),
      cultural_insight: optStr(d.cultural_insight),
      local_secrets: optStr(d.local_secrets),
      travel_tips: optStr(d.travel_tips),
    };
  });
  if (itinerary.length === 0) return null;
  const total = Math.trunc(Number(input.total_days));
  const travelers = Math.trunc(Number(input.travelers));
  const freshness = new Set(["unverified", "recent_unverified", "stale"]);
  const sources: PlanSource[] = (Array.isArray(input.sources) ? input.sources : []).filter(isObj).flatMap((s) =>
    typeof s.url === "string"
      ? [
          {
            title: str(s.title, s.url),
            url: s.url,
            snippet: optStr(s.snippet) ?? undefined,
            retrieved_at: optStr(s.retrieved_at) ?? undefined,
            published_at: optStr(s.published_at),
            freshness_status: freshness.has(s.freshness_status as string)
              ? (s.freshness_status as PlanSource["freshness_status"])
              : "unverified",
            verified: false,
          },
        ]
      : [],
  );
  return {
    summary: str(input.summary),
    itinerary,
    highlights: strList(input.highlights),
    estimated_budget: str(input.estimated_budget, "Not estimated"),
    cultural_insights: str(input.cultural_insights),
    local_recommendations: str(input.local_recommendations),
    travel_tips: str(input.travel_tips),
    ai_provider: str(input.ai_provider),
    from_city: str(input.from_city),
    destination: str(input.destination, "Your trip"),
    total_days: Number.isFinite(total) && total > 0 ? total : itinerary.length,
    departure_date: optStr(input.departure_date),
    return_date: optStr(input.return_date),
    travelers: Number.isFinite(travelers) && travelers > 0 ? travelers : null,
    budget_tier: optStr(input.budget_tier),
    interests: strList(input.interests),
    data_status: optStr(input.data_status) ?? undefined,
    verified: input.verified === true,
    retrieved_at: optStr(input.retrieved_at),
    sources,
    data_notice: optStr(input.data_notice) ?? undefined,
  };
}

/** Save a plan. Returns false when the browser refuses storage (private mode, quota). */
export function savePlan(plan: TravelPlan, brief?: string): boolean {
  const stored: StoredPlan = { plan, brief, createdAt: new Date().toISOString() };
  return storageSet("local", STORAGE_KEY, JSON.stringify(stored));
}

export function loadPlan(): StoredPlan | null {
  const raw = storageGet("local", STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObj(parsed)) return null;
    // Older releases stored the bare plan object.
    const wrapped = isObj(parsed.plan);
    const plan = normalizePlan(wrapped ? parsed.plan : parsed);
    if (!plan) return null;
    return {
      plan,
      brief: wrapped ? (optStr(parsed.brief) ?? undefined) : undefined,
      createdAt: wrapped ? str(parsed.createdAt) : "",
    };
  } catch {
    return null;
  }
}

const SLOT = /^(morning|late morning|midday|lunch|afternoon|late afternoon|evening|night|dinner|breakfast|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[:\-–]\s*/i;

/** Split "Morning: Visit the market" into a time label and the activity text. */
export function splitActivity(activity: string): { when: string | null; text: string } {
  const match = activity.match(SLOT);
  if (!match) return { when: null, text: activity };
  const when = match[1].trim();
  return { when: when.charAt(0).toUpperCase() + when.slice(1), text: activity.slice(match[0].length).trim() };
}

export function formatDateRange(start?: string | null, end?: string | null): string | null {
  if (!start) return null;
  const fmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
  const a = new Date(`${start}T00:00:00`);
  if (Number.isNaN(a.getTime())) return null;
  if (!end || end === start) return fmt.format(a);
  const b = new Date(`${end}T00:00:00`);
  if (Number.isNaN(b.getTime())) return fmt.format(a);
  return `${fmt.format(a)} to ${fmt.format(b)}`;
}

export function dayDate(start: string | null | undefined, dayNumber: number): string | null {
  if (!start) return null;
  const d = new Date(`${start}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  d.setDate(d.getDate() + dayNumber - 1);
  return new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(d);
}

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

export function savePlan(plan: TravelPlan, brief?: string) {
  const stored: StoredPlan = { plan, brief, createdAt: new Date().toISOString() };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
}

export function loadPlan(): StoredPlan | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    // Older releases stored the bare plan object.
    if (parsed && Array.isArray(parsed.itinerary)) return { plan: parsed, createdAt: "" };
    if (parsed?.plan && Array.isArray(parsed.plan.itinerary)) return parsed as StoredPlan;
  } catch {
    /* fall through */
  }
  return null;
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

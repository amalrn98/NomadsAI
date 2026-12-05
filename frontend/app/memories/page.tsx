"use client";

import { FormEvent, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button, ButtonLink } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { ApiError, apiRequest } from "@/lib/api";
import { useSession } from "@/lib/useSession";

type Memory = {
  id: string;
  title: string;
  content: string;
  destination: string;
  created_at: string;
  image_url: string | null;
  mood: string | null;
  weather: string | null;
  companions: string[];
};

type Draft = { title: string; content: string; destination: string; mood: string; weather: string; companions: string; imageUrl: string };

const EMPTY: Draft = { title: "", content: "", destination: "", mood: "", weather: "", companions: "", imageUrl: "" };
const MOODS = ["Adventure", "Relaxed", "Cultural", "Romantic", "Foodie", "Nature"];
const WEATHER = ["Sunny", "Cloudy", "Rainy", "Snowy"];

function isHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function capitalise(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export default function JournalPage() {
  const { supabase, session, ready } = useSession();
  const token = session?.access_token;
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    apiRequest<Memory[]>("/api/memory/", { token, signal: controller.signal })
      .then(setMemories)
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Could not load your journal.");
          setMemories([]);
        }
      });
    return () => controller.abort();
  }, [token]);

  function openNew() {
    setEditingId(null);
    setDraft(EMPTY);
    setError("");
  }

  function openEdit(memory: Memory) {
    setEditingId(memory.id);
    setDraft({
      title: memory.title,
      content: memory.content,
      destination: memory.destination,
      mood: memory.mood ?? "",
      weather: memory.weather ?? "",
      companions: memory.companions.join(", "),
      imageUrl: memory.image_url ?? "",
    });
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!token || !draft) return;
    const imageUrl = draft.imageUrl.trim();
    if (imageUrl && !isHttpsUrl(imageUrl)) {
      setError("The photo link must start with https://");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await apiRequest<Memory>(`/api/memory/${editingId ?? ""}`, {
        method: editingId ? "PATCH" : "POST",
        token,
        body: {
          title: draft.title.trim(),
          content: draft.content,
          destination: draft.destination.trim(),
          image_url: imageUrl || null,
          mood: draft.mood || null,
          weather: draft.weather || null,
          companions: draft.companions.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 20),
        },
      });
      setMemories((current) =>
        editingId ? (current ?? []).map((m) => (m.id === editingId ? saved : m)) : [saved, ...(current ?? [])],
      );
      setDraft(null);
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this entry.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(memory: Memory) {
    if (!token || !window.confirm(`Delete "${memory.title}"? This cannot be undone.`)) return;
    setError("");
    try {
      await apiRequest(`/api/memory/${memory.id}`, { method: "DELETE", token });
      setMemories((current) => (current ?? []).filter((m) => m.id !== memory.id));
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? "That entry was already deleted." : "Could not delete this entry.");
    }
  }

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-display-lg font-bold">Travel journal</h1>
        <p className="mt-2 max-w-xl text-muted">Notes from places you have been. Private to your account.</p>
      </div>
      {session && !draft && (
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" aria-hidden />
          New entry
        </Button>
      )}
    </div>
  );

  let body: React.ReactNode;
  if (!ready) {
    body = <div className="mt-10 h-32 animate-pulse rounded-panel bg-line-soft" aria-busy="true" />;
  } else if (!supabase) {
    body = <Notice className="mt-8">Accounts are not set up on this deployment, so the journal is unavailable.</Notice>;
  } else if (!session) {
    body = (
      <div className="mt-10 rounded-panel border border-line bg-paper p-6 sm:p-8">
        <h2 className="text-xl font-semibold">Sign in to keep a journal</h2>
        <p className="mt-2 max-w-prose text-muted">
          Write down what you saw, ate and would do again. Entries are stored in your account and only you can read them.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <ButtonLink href="/auth?next=/memories">Sign in</ButtonLink>
          <ButtonLink href="/auth?mode=sign-up&next=/memories" variant="outline">
            Create account
          </ButtonLink>
        </div>
      </div>
    );
  } else {
    body = (
      <>
        {draft && (
          <form onSubmit={save} className="mt-8 grid gap-4 rounded-panel border border-line bg-paper p-5 sm:grid-cols-2 sm:p-6">
            <h2 className="text-xl font-semibold sm:col-span-2">{editingId ? "Edit entry" : "New entry"}</h2>
            <label className="block">
              <span className="field-label">Title</span>
              <input className="field" required maxLength={160} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <label className="block">
              <span className="field-label">Place</span>
              <input className="field" required maxLength={160} value={draft.destination} onChange={(e) => setDraft({ ...draft, destination: e.target.value })} />
            </label>
            <label className="block sm:col-span-2">
              <span className="field-label">What happened</span>
              <textarea className="field min-h-[9rem]" maxLength={10000} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
            </label>
            <label className="block">
              <span className="field-label">Mood</span>
              <select className="field" value={draft.mood} onChange={(e) => setDraft({ ...draft, mood: e.target.value })}>
                <option value="">Not set</option>
                {MOODS.map((m) => (
                  <option key={m} value={m.toLowerCase()}>{m}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Weather</span>
              <select className="field" value={draft.weather} onChange={(e) => setDraft({ ...draft, weather: e.target.value })}>
                <option value="">Not set</option>
                {WEATHER.map((w) => (
                  <option key={w} value={w.toLowerCase()}>{w}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Who was there</span>
              <input className="field" value={draft.companions} onChange={(e) => setDraft({ ...draft, companions: e.target.value })} aria-describedby="companions-hint" />
              <span id="companions-hint" className="field-hint">Separate names with commas.</span>
            </label>
            <label className="block">
              <span className="field-label">Photo link (optional)</span>
              <input className="field" type="url" inputMode="url" placeholder="https://" value={draft.imageUrl} onChange={(e) => setDraft({ ...draft, imageUrl: e.target.value })} aria-describedby="photo-hint" />
              <span id="photo-hint" className="field-hint">A link to a photo you have already uploaded somewhere.</span>
            </label>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" loading={busy}>
                {editingId ? "Save changes" : "Save entry"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => { setDraft(null); setEditingId(null); }} disabled={busy}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {error && <Notice tone="error" className="mt-6">{error}</Notice>}

        {memories === null ? (
          <div className="mt-8 h-32 animate-pulse rounded-panel bg-line-soft" aria-busy="true" />
        ) : memories.length === 0 && !draft ? (
          <div className="mt-10 rounded-panel border border-dashed border-line p-8">
            <h2 className="text-xl font-semibold">No entries yet</h2>
            <p className="mt-2 text-muted">Start with the last place you visited, even a single line.</p>
            <Button className="mt-5" onClick={openNew}>
              <Plus className="h-4 w-4" aria-hidden />
              Write the first entry
            </Button>
          </div>
        ) : (
          <ul className="mt-10 grid gap-5 md:grid-cols-2">
            {memories.map((memory) => (
              <li key={memory.id} className="flex flex-col overflow-hidden rounded-panel border border-line-soft bg-paper">
                {memory.image_url && isHttpsUrl(memory.image_url) && (
                  // User-supplied external photo; next/image would need every host allow-listed.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={memory.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[16/9] w-full object-cover" />
                )}
                <div className="flex flex-1 flex-col p-5">
                  <p className="text-sm font-semibold text-muted">
                    {memory.destination}, {new Date(memory.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                  <h2 className="mt-1 font-display text-xl font-bold">{memory.title}</h2>
                  {memory.content && <p className="mt-2 line-clamp-6 whitespace-pre-wrap leading-relaxed text-ink/85">{memory.content}</p>}
                  {(memory.mood || memory.weather || memory.companions.length > 0) && (
                    <ul className="mt-4 flex flex-wrap gap-1.5 text-sm">
                      {memory.mood && <li className="rounded-full bg-signal-wash px-2.5 py-0.5">{capitalise(memory.mood)}</li>}
                      {memory.weather && <li className="rounded-full bg-chart px-2.5 py-0.5">{capitalise(memory.weather)}</li>}
                      {memory.companions.length > 0 && <li className="rounded-full bg-chart px-2.5 py-0.5">With {memory.companions.join(", ")}</li>}
                    </ul>
                  )}
                  <div className="mt-auto flex gap-1 pt-5">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(memory)}>
                      <Pencil className="h-4 w-4" aria-hidden />
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" className="text-danger hover:bg-danger-wash" onClick={() => remove(memory)}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                      Delete
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        {header}
        {body}
      </div>
    </AppShell>
  );
}

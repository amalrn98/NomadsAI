"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUp, MapPin, Square, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Markdown } from "@/components/Markdown";
import { RouteGlyph } from "@/components/Wordmark";
import { API_BASE, friendlyStatus, warmBackend } from "@/lib/api";
import { cn } from "@/lib/utils";

type Message = { id: string; role: "user" | "assistant"; content: string; failed?: boolean };

const SUGGESTIONS = [
  "What should I pack for Iceland in October?",
  "Is a week enough for Rajasthan, and which cities should I pick?",
  "How do I get from Tokyo to Kyoto, and is a rail pass worth it?",
  "What tipping customs should I know for Morocco?",
];

// Backend limits: 30 messages, 8000 characters each, 24000 in total.
const HISTORY_LIMIT = 20;
const MAX_INPUT = 4000;

function newId() {
  return Math.random().toString(36).slice(2);
}

export default function ChatPage() {
  return (
    <Suspense>
      <Chat />
    </Suspense>
  );
}

function Chat() {
  const params = useSearchParams();
  const [destination, setDestination] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    warmBackend();
    const place = params.get("destination")?.trim().slice(0, 160);
    // Read the trip context from the link once.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (place) setDestination(place);
  }, [params]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  function resizeInput() {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }

  function updateAssistant(id: string, change: (m: Message) => Message) {
    setMessages((prev) => prev.map((m) => (m.id === id ? change(m) : m)));
  }

  async function send(text: string) {
    const content = text.trim().slice(0, MAX_INPUT);
    if (!content || streaming) return;

    const user: Message = { id: newId(), role: "user", content };
    const assistantId = newId();
    const history = [...messages.filter((m) => m.content.trim() && !m.failed), user]
      .slice(-HISTORY_LIMIT)
      .map(({ role, content }) => ({ role, content }));

    setMessages((prev) => [...prev, user, { id: assistantId, role: "assistant", content: "" }]);
    setInput("");
    requestAnimationFrame(resizeInput);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch(`${API_BASE}/api/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, destination: destination || undefined }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) throw new Error(friendlyStatus(response.status));

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handle = (event: string) => {
        const line = event.split("\n").find((l) => l.startsWith("data:"));
        if (!line) return;
        const payload = JSON.parse(line.slice(5).trim());
        if (payload.type === "content" && typeof payload.content === "string") {
          updateAssistant(assistantId, (m) => ({ ...m, content: m.content + payload.content }));
        } else if (payload.type === "error") {
          throw new Error(payload.error || "The reply stopped early. Try again.");
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        events.forEach(handle);
        if (done) break;
      }
      if (buffer.trim()) handle(buffer);
    } catch (err) {
      if (controller.signal.aborted) {
        updateAssistant(assistantId, (m) => (m.content ? m : { ...m, content: "Stopped.", failed: true }));
      } else {
        const message =
          err instanceof TypeError
            ? "Could not reach the NomadsAI server. It may be waking up; try again in a few seconds."
            : err instanceof Error
              ? err.message
              : "The reply stopped early. Try again.";
        updateAssistant(assistantId, (m) => ({ ...m, content: m.content ? `${m.content}\n\n${message}` : message, failed: !m.content }));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }

  const empty = messages.length === 0;

  return (
    <AppShell fullHeight footer={false}>
      <div className="mx-auto flex h-full max-w-3xl flex-col px-4 sm:px-6">
        <div ref={scrollRef} className="flex-1 overflow-y-auto py-6" aria-live="polite" aria-busy={streaming}>
          {empty ? (
            <div className="flex h-full flex-col justify-end pb-4 md:justify-center">
              <h1 className="text-display-lg font-bold">Ask about a trip</h1>
              <p className="mt-3 max-w-xl text-muted">
                Routes, timing, customs, what to pack, whether a plan is realistic. Gemini answers; check anything you
                will pay for at the source.
              </p>
              <ul className="mt-6 grid gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      onClick={() => send(s)}
                      className="h-full w-full rounded-field border border-line-soft bg-paper px-4 py-3 text-left text-sm leading-relaxed hover:border-ink/40"
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ol className="space-y-6">
              {messages.map((m) => (
                <li key={m.id} className={cn("flex gap-3", m.role === "user" && "justify-end")}>
                  {m.role === "assistant" && <RouteGlyph className="mt-0.5 h-7 w-7 shrink-0" />}
                  {m.role === "user" ? (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-panel rounded-br-md bg-ink px-4 py-2.5 text-paper">
                      <span className="sr-only">You: </span>
                      {m.content}
                    </div>
                  ) : (
                    <div className={cn("min-w-0 flex-1 pt-0.5", m.failed && "text-danger")}>
                      <span className="sr-only">NomadsAI: </span>
                      {m.content ? (
                        <Markdown text={m.content} />
                      ) : (
                        <span className="inline-flex items-center gap-1 text-muted" role="status">
                          Thinking
                          <span className="inline-block h-4 w-0.5 animate-caret bg-ink" aria-hidden />
                        </span>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="border-t border-line-soft bg-chart pb-3 pt-3" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          {destination && (
            <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-signal-wash py-1 pl-3 pr-1 text-sm font-medium">
              <MapPin className="h-3.5 w-3.5" aria-hidden />
              Talking about {destination}
              <button
                type="button"
                onClick={() => setDestination(null)}
                className="ml-1 rounded-full p-1 hover:bg-ink/10"
                aria-label={`Stop focusing on ${destination}`}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-end gap-2 rounded-panel border border-line bg-paper p-2 focus-within:border-ink"
          >
            <label htmlFor="chat-input" className="sr-only">
              Message
            </label>
            <textarea
              ref={inputRef}
              id="chat-input"
              rows={1}
              value={input}
              maxLength={MAX_INPUT}
              onChange={(e) => {
                setInput(e.target.value);
                resizeInput();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={destination ? `Ask about ${destination}` : "Ask a travel question"}
              className="max-h-[200px] min-h-[2.75rem] flex-1 resize-none bg-transparent px-3 py-2.5 leading-relaxed focus:outline-none"
            />
            {streaming ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-paper hover:bg-ink-soft"
                aria-label="Stop the reply"
              >
                <Square className="h-4 w-4 fill-current" aria-hidden />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-signal text-ink hover:bg-signal-deep disabled:opacity-40"
                aria-label="Send"
              >
                <ArrowUp className="h-5 w-5" aria-hidden />
              </button>
            )}
          </form>
          <p className="mt-2 hidden text-xs text-muted sm:block">
            Enter to send, Shift and Enter for a new line. Conversations are not saved.
          </p>
        </div>
      </div>
    </AppShell>
  );
}

"use client";

/**
 * Prompt composer adapted from the 21st.dev "AI Prompt Input" (Motoko UI,
 * https://21st.dev/@senommu/components/ai-prompt-input). Kept: auto-growing
 * textarea, rotating placeholder, toolbar row and a send button that shows
 * progress. Dropped: the model picker, attachments and dictation, which
 * NomadsAI does not have. Styled with the NomadsAI tokens.
 */

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp, Loader2, Square } from "lucide-react";
import { cn } from "@/lib/utils";

const EASE = [0.2, 0, 0, 1] as const;

type ComposerProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** Accessible name for the text box. */
  label: string;
  /** Example phrases that rotate while the box is empty. */
  placeholders: readonly string[];
  placeholderInterval?: number;
  busy?: boolean;
  /** Show a stop button while busy (chat streaming). */
  onStop?: () => void;
  disabled?: boolean;
  maxLength?: number;
  minRows?: number;
  maxRows?: number;
  /** Left side of the toolbar row. */
  toolbar?: ReactNode;
  submitLabel: string;
  describedBy?: string;
  size?: "lg" | "md";
  className?: string;
};

function RotatingPlaceholder({ phrases, interval, active }: { phrases: readonly string[]; interval: number; active: boolean }) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!active || reduce || phrases.length < 2) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % phrases.length), interval);
    return () => window.clearInterval(id);
  }, [active, reduce, phrases.length, interval]);

  if (!active) return null;
  const current = phrases[index % phrases.length] ?? "";
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={current}
          className="block text-muted/75"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6, filter: "blur(4px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, filter: "blur(4px)" }}
          transition={{ duration: 0.35, ease: EASE }}
        >
          {current}
        </motion.span>
      </AnimatePresence>
    </div>
  );
}

export const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer(
  {
    id,
    value,
    onChange,
    onSubmit,
    label,
    placeholders,
    placeholderInterval = 3600,
    busy = false,
    onStop,
    disabled = false,
    maxLength,
    minRows = 2,
    maxRows = 10,
    toolbar,
    submitLabel,
    describedBy,
    size = "lg",
    className,
  },
  ref,
) {
  const reduce = useReducedMotion();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => textareaRef.current as HTMLTextAreaElement);
  const hasText = value.trim().length > 0;

  // Grow with the text between minRows and maxRows, then scroll.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const styles = window.getComputedStyle(el);
    const line = Number.parseFloat(styles.lineHeight) || 28;
    const padding = Number.parseFloat(styles.paddingTop) + Number.parseFloat(styles.paddingBottom);
    const min = line * minRows + padding;
    const max = line * maxRows + padding;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, min), max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [value, minRows, maxRows]);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    // On phones Enter adds a new line; the send button submits.
    if (!(event.metaKey || event.ctrlKey) && window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    if (!busy && hasText) onSubmit();
  }

  const showStop = busy && onStop;

  return (
    <div
      className={cn(
        "group relative rounded-[24px] border border-white/[0.12] bg-[#0B1226]/70 text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl transition-[border-color,box-shadow] focus-within:border-signal/50 focus-within:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_0_4px_rgba(255,197,51,0.12),0_24px_60px_-20px_rgba(0,0,0,0.8)]",
        className,
      )}
    >
      <div className={cn("relative", size === "lg" ? "px-5 pt-5 sm:px-6 sm:pt-6" : "px-4 pt-3.5")}>
        <div className={cn("relative", size === "lg" ? "text-lg leading-7" : "text-base leading-7")}>
          <RotatingPlaceholder phrases={placeholders} interval={placeholderInterval} active={!value} />
          <textarea
            ref={textareaRef}
            id={id}
            value={value}
            onChange={(e) => onChange(maxLength ? e.target.value.slice(0, maxLength) : e.target.value)}
            onKeyDown={onKeyDown}
            disabled={disabled || (busy && !onStop)}
            rows={minRows}
            aria-label={label}
            aria-describedby={describedBy}
            className="relative block w-full resize-none bg-transparent p-0 text-ink focus:outline-none disabled:text-muted"
          />
        </div>
      </div>

      <div className={cn("flex items-center gap-2", size === "lg" ? "px-3 pb-3 pt-3 sm:px-4 sm:pb-4" : "px-2.5 pb-2.5 pt-2")}>
        <div className="-mx-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {toolbar}
        </div>
        {maxLength && value.length > maxLength * 0.8 && (
          <span className="shrink-0 text-xs tabular-nums text-muted">
            {value.length}/{maxLength}
          </span>
        )}
        <motion.button
          type={showStop ? "button" : "submit"}
          onClick={showStop ? onStop : undefined}
          disabled={showStop ? false : disabled || busy || !hasText}
          aria-label={showStop ? "Stop" : submitLabel}
          title={showStop ? "Stop" : submitLabel}
          whileTap={reduce ? undefined : { scale: 0.92 }}
          className={cn(
            "relative flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
            size === "lg" ? "h-12 w-12" : "h-10 w-10",
            showStop
              ? "bg-ink text-night hover:bg-ink-soft"
              : hasText || busy
                ? "bg-signal text-night shadow-[0_0_24px_-4px_rgba(255,197,51,0.7)] hover:bg-signal-deep"
                : "bg-white/[0.06] text-muted",
          )}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={showStop ? "stop" : busy ? "busy" : "send"}
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6, filter: "blur(4px)" }}
              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6, filter: "blur(4px)" }}
              transition={{ duration: 0.2, ease: EASE }}
              className="flex"
            >
              {showStop ? (
                <Square className="h-4 w-4 fill-current" aria-hidden />
              ) : busy ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <ArrowUp className="h-5 w-5" strokeWidth={2.4} aria-hidden />
              )}
            </motion.span>
          </AnimatePresence>
        </motion.button>
      </div>
    </div>
  );
});

/** Small pill for the composer toolbar. */
export function ComposerChip({
  children,
  onClick,
  disabled,
  pressed,
  icon,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors disabled:opacity-50",
        pressed ? "border-signal bg-signal text-night" : "border-white/10 bg-white/[0.04] text-ink/80 hover:border-white/25 hover:bg-white/[0.08] hover:text-ink",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

import { cn } from "@/lib/utils";

/** Route glyph (origin, path, destination) plus the product name. */
export function RouteGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("h-8 w-8", className)} aria-hidden>
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill="#101A36" stroke="rgba(255,255,255,0.14)" />
      <path
        d="M9 22c3.5 0 4-6 7-6s3.5-6 7-6"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="0.1 4"
      />
      <circle cx="9" cy="22" r="2.6" fill="#FFFFFF" />
      <circle cx="23" cy="10" r="3.6" fill="#FFC533" />
    </svg>
  );
}

export function Wordmark({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <RouteGlyph />
      <span
        className={cn(
          "font-display text-[1.35rem] font-bold leading-none tracking-[-0.03em]",
          inverted ? "text-paper" : "text-ink",
        )}
      >
        nomadsai
      </span>
    </span>
  );
}

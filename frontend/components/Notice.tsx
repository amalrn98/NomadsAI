import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type Tone = "info" | "error" | "success";

const tones: Record<Tone, { box: string; Icon: typeof Info }> = {
  info: { box: "border-signal-deep/40 bg-signal-wash text-ink", Icon: Info },
  error: { box: "border-danger/30 bg-danger-wash text-danger", Icon: AlertCircle },
  success: { box: "border-ok/30 bg-ok-wash text-ok", Icon: CheckCircle2 },
};

export function Notice({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  const { box, Icon } = tones[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-field border px-4 py-3 text-sm leading-relaxed", box, className)}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && "mt-0.5")}>{children}</div>}
      </div>
    </div>
  );
}

import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AdminPagination as AdminPaginationShape } from "../adminApi";

export const adminInputClass =
  // text-base on phones keeps iOS from zooming into a focused input.
  "w-full min-h-10 border border-vault-border bg-vault-bg px-3 py-2 text-base text-vault-text outline-none transition-colors placeholder:text-vault-muted/50 focus:border-vault-muted disabled:opacity-50 sm:min-h-9 sm:text-sm";

export const adminSelectClass = cn(adminInputClass, "appearance-none pr-8");

export const adminTextareaClass = cn(adminInputClass, "min-h-[72px] resize-y");

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type ButtonSize = "sm" | "md";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-vault-accent text-vault-bg hover:opacity-90",
  secondary: "border border-vault-border bg-transparent text-vault-text hover:bg-vault-elevated",
  ghost: "text-vault-muted hover:bg-vault-elevated hover:text-vault-text",
  danger: "border border-vault-danger/40 bg-vault-danger/5 text-vault-danger hover:bg-vault-danger/10",
  subtle: "bg-vault-elevated text-vault-text hover:bg-vault-border",
};

const buttonSizes: Record<ButtonSize, string> = {
  // 36px/40px touch targets on phones, denser on desktop.
  sm: "h-9 px-3 text-[11px] gap-1.5 sm:h-7 sm:px-2.5",
  md: "h-10 px-4 text-xs gap-2 sm:h-9 sm:px-3.5",
};

export function AdminButton({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex flex-shrink-0 items-center justify-center font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      {...props}
    />
  );
}

export function AdminInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(adminInputClass, className)} {...props} />;
}

export function AdminSelect({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(adminSelectClass, className)} {...props}>
      {children}
    </select>
  );
}

export function AdminTextarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(adminTextareaClass, className)} {...props} />;
}

export function AdminField({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-vault-muted">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[10px] leading-relaxed text-vault-muted">{hint}</span>}
    </label>
  );
}

export function AdminCard({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("border border-vault-border bg-vault-surface", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start gap-2 border-b border-vault-border px-3 py-3 sm:gap-3 sm:px-4">
          <div className="min-w-0 flex-1">
            {title && <h2 className="text-xs font-semibold text-vault-text">{title}</h2>}
            {description && (
              <p className="mt-1 text-[11px] leading-relaxed text-vault-muted">{description}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-3 sm:p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function AdminStat({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  const toneClass =
    tone === "success"
      ? "text-vault-success"
      : tone === "warning"
        ? "text-vault-warning"
        : tone === "danger"
          ? "text-vault-danger"
          : "text-vault-text";
  return (
    <div className="border border-vault-border bg-vault-surface p-2.5 sm:p-3">
      <p className="text-[10px] uppercase tracking-wider text-vault-muted">{label}</p>
      <p className={cn("mt-1.5 text-base font-semibold leading-none sm:text-lg", toneClass)}>{value}</p>
      {sub && <p className="mt-1.5 text-[10px] leading-relaxed text-vault-muted">{sub}</p>}
    </div>
  );
}

type BadgeTone = "default" | "success" | "warning" | "danger" | "muted";

const badgeTones: Record<BadgeTone, string> = {
  default: "border-vault-border bg-vault-elevated text-vault-text",
  success: "border-vault-success/30 bg-vault-success/10 text-vault-success",
  warning: "border-vault-warning/30 bg-vault-warning/10 text-vault-warning",
  danger: "border-vault-danger/30 bg-vault-danger/10 text-vault-danger",
  muted: "border-vault-border bg-transparent text-vault-muted",
};

export function AdminBadge({
  children,
  tone = "default",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide",
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function statusTone(status: string): BadgeTone {
  if (["active", "ok", "completed", "approved", "moved", "archived"].includes(status)) {
    return "success";
  }
  if (["degraded", "readonly", "draining", "pending", "uploading", "retrying", "finalizing", "stalled"].includes(status)) {
    return "warning";
  }
  if (["disabled", "down", "failed", "rejected", "cancelled", "destroyed", "expired"].includes(status)) {
    return "danger";
  }
  return "muted";
}

export function AdminLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-xs text-vault-muted">
      <Loader2 size={14} className="animate-spin" /> {label}
    </div>
  );
}

export function AdminEmpty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-xs text-vault-muted">{children}</p>;
}

export function AdminError({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 border border-vault-danger/25 bg-vault-danger/5 px-3 py-2 text-xs text-vault-danger">
      <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

export function AdminPagination({
  pagination,
  onPage,
  disabled,
}: {
  pagination: AdminPaginationShape | null;
  onPage: (page: number) => void;
  disabled?: boolean;
}) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 border-t border-vault-border px-2 py-2 sm:px-4 sm:py-3">
      <AdminButton
        size="sm"
        variant="ghost"
        onClick={() => onPage(Math.max(1, pagination.page - 1))}
        disabled={disabled || pagination.page <= 1}
      >
        <ChevronLeft size={13} /> <span className="hidden sm:inline">Previous</span><span className="sm:hidden">Prev</span>
      </AdminButton>
      <span className="text-[10px] text-vault-muted">
        Page {pagination.page} of {pagination.totalPages} · {pagination.total} total
      </span>
      <AdminButton
        size="sm"
        variant="ghost"
        onClick={() => onPage(Math.min(pagination.totalPages, pagination.page + 1))}
        disabled={disabled || pagination.page >= pagination.totalPages}
      >
        Next <ChevronRight size={13} />
      </AdminButton>
    </div>
  );
}

export function UsageBar({ used, total }: { used: number; total: number | null }) {
  if (!total || total <= 0) {
    return <div className="h-1.5 w-full bg-vault-elevated" />;
  }
  const pct = Math.min(100, Math.max(0, Math.round((used / total) * 100)));
  return (
    <div className="h-1.5 w-full bg-vault-elevated">
      <div
        className={cn(
          "h-full transition-all",
          pct >= 90 ? "bg-vault-danger" : pct >= 75 ? "bg-vault-warning" : "bg-vault-success",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

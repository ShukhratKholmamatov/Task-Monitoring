/** Small design-system primitives. Restrained by design: thin borders, 6px radius, no gradients. */
import * as Dialog from "@radix-ui/react-dialog";
import * as DM from "@radix-ui/react-dropdown-menu";
import clsx from "clsx";
import { AlertTriangle, Inbox, Loader2, Lock, X } from "lucide-react";
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api";
import type { UserMini } from "@/lib/types";

// ------------------------------------------------------------------ Button
type Variant = "primary" | "secondary" | "ghost" | "danger" | "success";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand text-white hover:bg-brand/90 dark:text-bg border border-transparent",
  secondary: "bg-surface text-fg border border-line hover:bg-subtle",
  ghost: "text-fg hover:bg-subtle border border-transparent",
  danger: "bg-danger text-white hover:bg-danger/90 border border-transparent",
  success: "bg-success text-white hover:bg-success/90 border border-transparent",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded font-medium transition-colors disabled:opacity-50",
        size === "sm" ? "h-7 px-2 text-xs" : "h-8 px-3 text-sm",
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx("inline-grid h-8 w-8 shrink-0 place-items-center rounded text-muted hover:bg-subtle hover:text-fg", className)}
      {...rest}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Badge / Avatar
export function Badge({ tone = "neutral", children, className }: { tone?: "neutral" | "info" | "success" | "warning" | "danger" | "brand"; children: ReactNode; className?: string }) {
  const tones = {
    neutral: "bg-subtle text-muted border-line",
    info: "bg-accent/10 text-accent border-accent/20",
    success: "bg-success/10 text-success border-success/20",
    warning: "bg-warning/10 text-warning border-warning/25",
    danger: "bg-danger/10 text-danger border-danger/20",
    brand: "bg-brand/10 text-brand border-brand/20",
  };
  return (
    <span className={clsx("inline-flex h-5 items-center gap-1 whitespace-nowrap rounded border px-1.5 text-2xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}

export function Avatar({ user, size = 24, className }: { user: Pick<UserMini, "initials" | "avatar_color" | "full_name"> | null | undefined; size?: number; className?: string }) {
  if (!user) {
    return <span className={clsx("inline-block shrink-0 rounded-full border border-dashed border-line", className)} style={{ width: size, height: size }} />;
  }
  return (
    <span
      title={user.full_name}
      className={clsx("inline-grid shrink-0 select-none place-items-center rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, background: user.avatar_color, fontSize: Math.max(9, size * 0.4) }}
    >
      {user.initials}
    </span>
  );
}

export function UserChip({ user, size = 20 }: { user: UserMini | null | undefined; size?: number }) {
  const { t } = useTranslation();
  if (!user) return <span className="text-muted">{t("common.notSet")}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Avatar user={user} size={size} />
      <span className="truncate">{user.full_name}</span>
    </span>
  );
}

export function AvatarStack({ users, max = 3, size = 20 }: { users: (UserMini | null | undefined)[]; max?: number; size?: number }) {
  const list = users.filter(Boolean) as UserMini[];
  return (
    <span className="inline-flex items-center -space-x-1.5">
      {list.slice(0, max).map((u) => (
        <Avatar key={u.id} user={u} size={size} className="ring-2 ring-surface" />
      ))}
      {list.length > max && <span className="pl-2.5 text-2xs text-muted">+{list.length - max}</span>}
    </span>
  );
}

// ------------------------------------------------------------------ progress
export function ProgressBar({ value, tone = "accent", className }: { value: number; tone?: "accent" | "success" | "warning"; className?: string }) {
  const color = { accent: "bg-accent", success: "bg-success", warning: "bg-warning" }[tone];
  return (
    <div className={clsx("h-1.5 w-full overflow-hidden rounded-full bg-subtle", className)} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx("h-full rounded-full", color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

// ------------------------------------------------------------------ states
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx("h-4 w-4 animate-spin text-muted", className)} />;
}

export function Loading({ rows = 4 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 p-1" aria-busy="true" aria-label={t("common.loading")}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 animate-pulse rounded bg-subtle" style={{ opacity: 1 - i * 0.15 }} />
      ))}
    </div>
  );
}

export function EmptyState({ title, hint, action, icon }: { title: string; hint?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      <div className="mb-2 text-muted/70">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="mt-1 max-w-md text-sm text-muted">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Error state that distinguishes "no permission / not found" from transient failures. */
export function ErrorState({ error, onRetry, notFoundText }: { error: unknown; onRetry?: () => void; notFoundText?: string }) {
  const { t } = useTranslation();
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 403) {
    return <EmptyState icon={<Lock className="h-6 w-6" />} title={t("state.denied")} hint={t("state.deniedHint")} />;
  }
  if (status === 404) {
    return <EmptyState icon={<Lock className="h-6 w-6" />} title={notFoundText ?? t("state.notFound")} hint={t("state.notFoundHint")} />;
  }
  return (
    <EmptyState
      icon={<AlertTriangle className="h-6 w-6 text-danger" />}
      title={status === 0 ? t("state.offline") : t("state.error")}
      hint={t("state.errorHint")}
      action={onRetry && <Button onClick={onRetry}>{t("common.retry")}</Button>}
    />
  );
}

export function InlineError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-1 text-xs text-danger">
      {children}
    </p>
  );
}

// ------------------------------------------------------------------ form bits
export function Field({ label, hint, error, children, className, htmlFor }: { label?: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={className}>
      {label && (
        <label className="label" htmlFor={htmlFor}>
          {label}
        </label>
      )}
      {children}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      <InlineError>{error}</InlineError>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={clsx("inline-flex cursor-pointer items-center gap-2 text-sm", disabled && "cursor-not-allowed opacity-60")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx("relative h-4 w-7 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-line")}
      >
        <span className={clsx("absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-all", checked ? "left-3.5" : "left-0.5")} />
      </button>
      {label}
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: ReactNode }[]; size?: "sm" | "md" }) {
  return (
    <div role="tablist" className="inline-flex rounded border border-line bg-subtle p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "inline-flex items-center gap-1.5 rounded-[4px] px-2.5 font-medium transition-colors",
            size === "sm" ? "h-6 text-xs" : "h-7 text-sm",
            value === o.value ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
          )}
        >
          {o.icon}
          <span className="hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div role="tablist" className="flex gap-4 overflow-x-auto border-b border-line">
      {tabs.map((tb) => (
        <button
          key={tb.value}
          role="tab"
          type="button"
          aria-selected={value === tb.value}
          onClick={() => onChange(tb.value)}
          className={clsx(
            "-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-0.5 pb-2 pt-1 text-sm font-medium",
            value === tb.value ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
          )}
        >
          {tb.label}
          {tb.count !== undefined && <span className="rounded bg-subtle px-1.5 text-2xs text-muted">{tb.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Modal
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-900/40" />
        <Dialog.Content
          className={clsx(
            "fixed left-1/2 top-[6vh] z-50 flex max-h-[88vh] w-[calc(100vw-24px)] -translate-x-1/2 flex-col rounded-lg border border-line bg-surface shadow-pop",
            width,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-0.5 text-sm text-muted">{description}</Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{typeof title === "string" ? title : ""}</Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <IconButton label={t("common.close")} className="-mr-1 -mt-1">
                <X className="h-4 w-4" />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Styled replacement for window.confirm; the caller owns `open` and runs the action in onConfirm. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  danger = true,
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  message?: ReactNode;
  confirmLabel?: ReactNode;
  danger?: boolean;
  loading?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant={danger ? "danger" : "primary"} loading={loading} onClick={onConfirm} autoFocus>
            {confirmLabel ?? t("common.confirm")}
          </Button>
        </>
      }
    >
      {message && <p className="text-sm text-muted">{message}</p>}
    </Modal>
  );
}

// ------------------------------------------------------------------ Menu
export function Menu({ trigger, children, align = "end" }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end" }) {
  return (
    <DM.Root modal={false}>
      <DM.Trigger asChild>{trigger}</DM.Trigger>
      <DM.Portal>
        <DM.Content align={align} sideOffset={4} className="z-50 min-w-[180px] rounded-md border border-line bg-surface p-1 text-sm shadow-pop">
          {children}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

export function MenuItem({ onSelect, children, danger, icon, disabled }: { onSelect?: () => void; children: ReactNode; danger?: boolean; icon?: ReactNode; disabled?: boolean }) {
  return (
    <DM.Item
      disabled={disabled}
      onSelect={onSelect}
      className={clsx(
        "flex cursor-pointer select-none items-center gap-2 rounded px-2 py-1.5 outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-subtle",
        danger && "text-danger",
      )}
    >
      {icon && <span className="text-muted">{icon}</span>}
      {children}
    </DM.Item>
  );
}

export const MenuSeparator = () => <DM.Separator className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <DM.Label className="px-2 py-1 text-2xs font-semibold uppercase tracking-wide text-muted">{children}</DM.Label>
);
export const MenuCheckbox = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <DM.CheckboxItem
    checked={checked}
    onCheckedChange={(v) => onChange(!!v)}
    onSelect={(e) => e.preventDefault()}
    className="flex cursor-pointer select-none items-center gap-2 rounded px-2 py-1.5 outline-none data-[highlighted]:bg-subtle"
  >
    <span className={clsx("grid h-3.5 w-3.5 place-items-center rounded-sm border", checked ? "border-accent bg-accent text-white" : "border-line")}>
      {checked && <svg viewBox="0 0 12 12" className="h-2.5 w-2.5"><path d="M2 6l3 3 5-6" stroke="currentColor" strokeWidth="2" fill="none" /></svg>}
    </span>
    {children}
  </DM.CheckboxItem>
);

// ------------------------------------------------------------------ Toasts
type Toast = { id: number; text: string; tone: "success" | "error" | "info" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-3), { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), tone === "error" ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(360px,calc(100vw-32px))] flex-col gap-2">
        {items.map((i) => (
          <div
            key={i.id}
            className={clsx(
              "pointer-events-auto rounded-md border bg-surface px-3 py-2 text-sm shadow-pop",
              i.tone === "error" ? "border-danger/40 text-danger" : i.tone === "success" ? "border-success/40" : "border-line",
            )}
          >
            {i.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ------------------------------------------------------------------ misc
export function Section({ title, action, children, className, bodyClass }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={clsx("card", className)}>
      <header className="flex min-h-[40px] items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </header>
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-7">{title}</h1>
          {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-subtle px-1 font-sans text-2xs text-muted">{children}</kbd>;
}

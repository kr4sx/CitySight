"use client";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, Info, Loader2, X } from "lucide-react";

export function ScrollableTable({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => setOverflows(box.scrollWidth > box.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, []);
  return <>
    {overflows && <p className="no-print mt-2 text-xs text-muted">Scroll horizontally to see all columns.</p>}
    <div ref={ref} role="region" aria-label={label} tabIndex={overflows ? 0 : undefined}
      className={`overflow-x-auto ${className ?? ""}`}>{children}</div>
  </>;
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({ variant = "secondary", size = "md", className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  const base = "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap";
  const sizes = size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-10 px-3.5 text-sm";
  const variants: Record<Variant, string> = {
    primary: "bg-forest text-ivory hover:bg-forest-soft",
    secondary: "bg-surface text-ink border border-line-strong hover:bg-ivory-deep",
    ghost: "text-ink hover:bg-ivory-deep",
    danger: "bg-surface text-critical border border-line-strong hover:bg-critical-soft",
  };
  return (
    <button type="button" className={`${base} ${sizes} ${variants[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange, size = "md", disabled, fit }: {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
  fit?: "objective";
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-fit={fit} className="cs-segmented flex w-full rounded-lg bg-ivory-deep p-0.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={o.title}
            disabled={disabled || o.disabled}
            onClick={() => onChange(o.value)}
            className={`min-w-0 flex-1 rounded-md px-2 py-1 leading-tight ${size === "sm" ? "min-h-7 text-[12px]" : "min-h-8 text-[13px]"} font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              active ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-muted hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Numeric input that only commits finite values on blur/Enter. */
export function NumberField({ label, value, onChange, min, max, step = 1, suffix, prefix, hint, disabled, id: idProp }: {
  label: string;
  value: number | null;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  prefix?: string;
  hint?: string;
  disabled?: boolean;
  id?: string;
}) {
  const auto = useId();
  const id = idProp ?? auto;
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => setText(value === null ? "" : String(value)), [value]);
  const commit = () => {
    const v = Number(text.replace(/[,\s]/g, ""));
    if (text.trim() === "" || !Number.isFinite(v)) return setText(value === null ? "" : String(value));
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
    setText(String(clamped));
    if (clamped !== value) onChange(clamped);
  };
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="field-label mb-1 block">
        {label}
      </label>
      <div className={`flex h-9 items-center rounded-lg border border-line-strong bg-surface px-2.5 text-sm focus-within:border-forest ${disabled ? "opacity-50" : ""}`}>
        {prefix && <span className="mr-1 text-muted">{prefix}</span>}
        <input
          id={id}
          inputMode="decimal"
          className="num w-full min-w-0 bg-transparent outline-none"
          value={text}
          disabled={disabled}
          aria-describedby={hint ? id + "-hint" : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
          step={step}
        />
        {suffix && <span className="ml-1 shrink-0 text-muted">{suffix}</span>}
      </div>
      {hint && (
        <p id={id + "-hint"} className="mt-1 text-[11px] text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Slider({ label, value, min, max, step, onChange, format, disabled, onCommit }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <div className="mb-0.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        <output htmlFor={id} className="num text-[12px] text-muted">
          {format ? format(value) : value}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
      />
    </div>
  );
}

export function Disclosure({ title, summary, children, defaultOpen = false, id }: { title: string; summary?: ReactNode; children: ReactNode; defaultOpen?: boolean; id?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const panel = useId();
  return (
    <section className="border-b border-line last:border-b-0" id={id}>
      <h3 className="m-0 font-sans text-[13px] font-semibold" style={{ fontFamily: "var(--font-sans)", letterSpacing: 0 }}>
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-ivory/60">
          <span className="flex-1 text-ink">{title}</span>
          {summary && !open && <span className="num truncate text-[12px] font-normal text-muted">{summary}</span>}
          <ChevronDown size={16} className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </h3>
      <div id={panel} hidden={!open} className="space-y-3 px-4 pb-4">
        {children}
      </div>
    </section>
  );
}

export function Notice({ tone = "info", title, children, action, className = "" }: { tone?: "info" | "warning" | "critical" | "demo"; title?: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  const tones = {
    info: "border-line bg-surface text-ink",
    warning: "border-warning-line bg-warning-soft text-warning-ink",
    critical: "border-critical-line bg-critical-soft text-critical",
    demo: "border-warning-line bg-warning-soft text-warning-ink",
  };
  const Icon = tone === "info" ? Info : AlertTriangle;
  return (
    <div role={tone === "critical" ? "alert" : "status"} className={`flex gap-2.5 rounded-[10px] border px-3 py-2.5 text-[13px] leading-snug ${tones[tone]} ${className}`}>
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5" : ""}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

export function Spinner({ label = "Loading", size = 16 }: { label?: string; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted" role="status">
      <Loader2 size={size} className="animate-spin" aria-hidden="true" />
      <span className="text-[13px]">{label}</span>
    </span>
  );
}

export function Metric({ label, value, detail, tone = "default", provenance }: { label: string; value: ReactNode; detail?: ReactNode; tone?: "default" | "positive" | "warning" | "muted"; provenance?: "observed" | "mapped" | "modelled" }) {
  const toneCls = tone === "positive" ? "text-success" : tone === "warning" ? "text-warning-ink" : tone === "muted" ? "text-muted" : "text-ink";
  return (
    <div className="min-w-0">
      <p className="eyebrow">{label}</p>
      <p className={`num mt-1.5 text-[26px] leading-none font-medium tracking-[-0.01em] ${toneCls}`}>{value}</p>
      {(detail || provenance) && (
        <p className="mt-1.5 text-[12px] leading-snug text-muted">
          {provenance && (
            <>
              <ProvenanceTag kind={provenance} />{" "}
            </>
          )}
          {detail}
        </p>
      )}
    </div>
  );
}

export function ProvenanceTag({ kind }: { kind: "observed" | "mapped" | "modelled" | "scenario" }) {
  const cls = {
    observed: "text-critical border-critical-line",
    mapped: "text-forest border-sage-deep",
    modelled: "text-warning-ink border-warning-line",
    scenario: "text-scenario border-scenario-line",
  }[kind];
  return <span className={`inline-block shrink-0 rounded-[4px] border px-1 py-px align-[1px] text-[9.5px] leading-[13px] font-semibold tracking-wide uppercase ${cls}`}>{kind}</span>;
}

export function Dialog({ open, title, children, onClose, actions }: { open: boolean; title: string; children: ReactNode; onClose: () => void; actions: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("button, [href], input")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-forest-deep/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className="card w-full max-w-md p-5 shadow-[var(--shadow-float)]">
        <div className="flex items-start gap-3">
          <h2 id={titleId} className="flex-1 text-xl">
            {title}
          </h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-ivory-deep">
            <X size={18} />
          </button>
        </div>
        <div className="mt-2 text-sm text-ink">{children}</div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">{actions}</div>
      </div>
    </div>
  );
}

export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="cs-page-header flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="text-[30px] leading-[1.1] text-ink sm:text-[34px]">{title}</h1>
        {children && <div className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

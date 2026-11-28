"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LayoutDashboard, MapPin, ArrowUpRight, Columns3, Database, FileText, Layers, Menu, Route, X } from "lucide-react";
import { CitySketch, Wordmark } from "../brand/Brand";
import { BRAND_MODULE } from "../lib/config";
import { formatAge } from "../lib/format";
import { useAppState, type DataMode } from "../state/AppState";
import { Button, Dialog } from "../ui";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/analysis", label: "Analysis", icon: Layers },
  { href: "/optimise", label: "Optimisation", icon: Route },
  { href: "/scenarios", label: "Scenarios", icon: Columns3 },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/data-sources", label: "Data sources", icon: Database },
];

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <ul className="cs-navigation space-y-1">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex h-10 items-center gap-3 rounded-lg px-3 text-[14px] transition-colors ${active ? "bg-forest-soft text-ivory" : "text-sage/80 hover:bg-forest-soft/60 hover:text-ivory"}`}
            >
              <Icon size={17} strokeWidth={1.75} aria-hidden="true" className={active ? "text-sage" : ""} />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ModeSwitch({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const { mode, setMode } = useAppState();
  const [confirm, setConfirm] = useState(false);
  const choose = (m: DataMode) => {
    if (m === mode) return;
    if (m === "demo") setConfirm(true);
    else setMode("real");
  };
  const light = tone === "light";
  return (
    <>
      <div role="radiogroup" aria-label="Data mode" className={`flex rounded-lg p-0.5 ${light ? "bg-forest-deep/60" : "bg-ivory-deep"}`}>
        {(["real", "demo"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => choose(m)}
            className={`h-7 flex-1 rounded-md px-3 text-[12px] font-semibold transition-colors ${
              mode === m ? (light ? "bg-sage text-forest-deep" : "bg-surface text-ink shadow-sm") : light ? "text-sage/70 hover:text-ivory" : "text-muted hover:text-ink"
            }`}
          >
            {m === "real" ? "Real data" : "Demo"}
          </button>
        ))}
      </div>
      <Dialog
        open={confirm}
        title="Switch to demonstration data?"
        onClose={() => setConfirm(false)}
        actions={
          <>
            <Button onClick={() => setConfirm(false)}>Keep real data</Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirm(false);
                setMode("demo");
              }}
            >
              Use synthetic demo
            </Button>
          </>
        }
      >
        <p>The demo dataset is a tiny synthetic example with one complaint, one basket, one food outlet and one footway. Every page, saved scenario and export will be labelled DEMO.</p>
        <p className="mt-2 text-muted">Results from demonstration data must never be used for real placement decisions.</p>
      </Dialog>
    </>
  );
}

function StatusBar() {
  const path = usePathname();
  const { mode, dataset, data, fixture, reloadDataset } = useAppState();
  let body: ReactNode;
  if (dataset.status === "loading" || dataset.status === "idle") body = <span className="text-muted">Loading {mode === "demo" ? "demonstration" : "pilot"} dataset…</span>;
  else if (dataset.status === "error")
    body = (
      <span className="flex flex-wrap items-center gap-x-2 text-critical">
        <span className="font-semibold">Dataset unavailable.</span>
        <span className="text-[#8d3027]">{dataset.error}</span>
        <button type="button" onClick={reloadDataset} className="font-semibold underline underline-offset-2">
          Retry
        </button>
      </span>
    );
  else if (data && data.mode === "demo")
    body = (
      <span className="flex flex-wrap items-center gap-x-2">
        <span className="rounded bg-warning px-1.5 py-px text-[11px] font-bold tracking-wider text-forest-deep">DEMO MODE</span>
        <span>Synthetic illustration — not for placement decisions.</span>
      </span>
    );
  else if (data) {
    const fresh = data.sources
      .filter((s) => s.id !== "demo")
      .map((s) => `${s.name.replace(/ — .*/, "")} ${s.status === "unavailable" ? "unavailable" : formatAge(s.fetchedAt) ?? "undated"}`);
    const issues = data.sources.filter((s) => s.status === "unavailable").length;
    body = (
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="font-semibold text-ink">Real data</span>
        <span className="text-muted">{data.areaLabel}</span>
        <span className="num text-muted">{fresh.join(" · ")}</span>
        {(issues > 0 || data.warnings.length > 0) && (
          <Link href="/data-sources" className={`font-medium underline underline-offset-2 ${issues ? "text-critical" : "text-warning-ink"}`}>
            {issues ? `${issues} source${issues > 1 ? "s" : ""} unavailable` : `${data.warnings.length} data caveat${data.warnings.length > 1 ? "s" : ""}`}
          </Link>
        )}
      </span>
    );
  }
  return (
    <div className="no-print">
      {fixture && (
        <div className="bg-[#2b2f5c] px-4 py-1 text-center text-[11px] font-semibold tracking-wide text-white sm:px-8" role="note">
          LOCAL FIXTURE API — synthetic development responses, not production data
        </div>
      )}
      <div
        className={`cs-context-bar flex min-h-9 items-center gap-3 border-b px-4 py-1.5 text-[12px] sm:px-8 ${data?.mode === "demo" ? "border-[#ecd3a8] bg-[#fbf3e4] text-warning-ink" : "border-line bg-surface/70"}`}
      >
        <div className="cs-breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{NAV.find(n => n.href === path)?.label ?? "CitySight"}</strong></div>
        <div className="min-w-0 flex-1" aria-live="polite">{body}</div>
        {path !== "/optimise" && <Link href="/optimise" className="cs-open-planner">Open planner <ArrowUpRight size={15}/></Link>}
        <div className="hidden w-[168px] shrink-0 sm:block lg:hidden">
          <ModeSwitch />
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const drawer = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    drawer.current?.querySelector<HTMLElement>("a,button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const sidebar = (onNavigate?: () => void) => (
    <div className="cs-sidebar on-dark flex h-full flex-col text-ivory">
      <div className="px-5 pt-7 pb-5">
        <Link href="/" onClick={onNavigate} aria-label="CitySight overview" className="inline-block">
          <Wordmark tone="light" />
        </Link>
        <p className="mt-3 text-[11px] font-medium tracking-wide text-sage/80">{BRAND_MODULE}</p>
      </div>
      <div className="cs-location"><MapPin size={16} /><div><small>Study area</small><strong>Siam–Chula, Bangkok</strong></div></div>
      <nav aria-label="Primary" className="px-3">
        <NavLinks onNavigate={onNavigate} />
      </nav>
      <div className="mt-auto px-5 pb-5">
        <CitySketch className="cs-contours mb-5 w-full text-sage/20" />
        <p className="eyebrow mb-2 !text-sage/60">Data mode</p>
        <ModeSwitch tone="light" />
        <p className="mt-4 text-[10.5px] leading-relaxed text-sage/50">Coverage is modelled. Every proposed site requires field verification.</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only z-[200] rounded-md bg-forest px-3 py-2 text-ivory focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to content
      </a>
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-[218px] lg:block">{sidebar()}</aside>
      <header className="no-print sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-forest-deep bg-forest px-4 text-ivory lg:hidden">
        <button type="button" aria-label="Open navigation" aria-expanded={open} aria-controls="nav-drawer" onClick={() => setOpen(true)} className="on-dark -ml-1 rounded-md p-2 hover:bg-forest-soft">
          <Menu size={20} />
        </button>
        <Link href="/" className="on-dark">
          <Wordmark tone="light" />
        </Link>
        {path !== "/optimise" && <Link className="ml-auto text-xs font-semibold" href="/optimise">Open planner <ArrowUpRight className="inline" size={14}/></Link>}
      </header>
      {open && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-forest-deep/50" onClick={() => setOpen(false)} />
          <div id="nav-drawer" ref={drawer} role="dialog" aria-modal="true" aria-label="Navigation" className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] shadow-xl">
            <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="on-dark absolute top-4 right-3 z-10 rounded-md p-1.5 text-sage hover:bg-forest-soft">
              <X size={18} />
            </button>
            {sidebar(() => setOpen(false))}
          </div>
        </div>
      )}
      <div className="app-frame lg:flex lg:h-dvh lg:flex-col lg:pl-[218px]">
        <StatusBar />
        <main id="main" tabIndex={-1} className="app-main outline-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

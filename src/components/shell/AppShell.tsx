"use client";
import dynamic from "next/dynamic";
import { useDashboardTools } from "../assistant/useDashboardTools";
import { useAssistantEnabled } from "../assistant/Enabled";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { LayoutDashboard, MapPin, ArrowUpRight, Columns3, Database, FileText, Layers, Menu, Route, X } from "lucide-react";
import { CitySketch, Wordmark } from "../brand/Brand";
import { BRAND_MODULE } from "../lib/config";
import { Timestamp } from "../sources/SourceEvidenceCards";
import { useAppState } from "../state/AppState";
import { ThemeToggle } from "./ThemeToggle";
import { StudyAreaPicker } from "./StudyAreaPicker";
import { clearWorkspace, readPreference, writePreference, subscribeStorage, storageStatus, serverStorageStatus } from "../state/workspace-store";
import { Button, Dialog } from "../ui";

const AssistantPanel = dynamic(() => import("../assistant/AssistantPanel"), { ssr: false });
const AreaBridge = dynamic(() => import("../assistant/AreaBridge"), { ssr: false });
const ScenarioBridge = dynamic(() => import("../assistant/ScenarioBridge"), { ssr: false });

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

function WorkspaceStatus() {
  const status = useSyncExternalStore(subscribeStorage, storageStatus, serverStorageStatus);
  const [confirm, setConfirm] = useState(false);
  const { restored } = useAppState();
  useDashboardTools({area_review_reset:() => {
    setConfirm(true);
    return {status:"awaiting_dashboard_confirmation",message:"Review the reset dialog. Your saved work is still present until you approve the deletion there."};
  }});
  const text = status === "unavailable" ? "Autosave unavailable" : status === "pending" ? "Saving…" :
    restored ? "Restored · saved locally" : "Saved on this device";
  return <div className="flex items-center gap-2 text-xs"><span aria-live="polite">{text}</span>
    <button type="button" onClick={() => setConfirm(true)} className="underline">Reset workspace</button>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Reset this workspace?"
      actions={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" onClick={() => {
        if (clearWorkspace()) window.location.replace("/"); else setConfirm(false);
      }}>Reset workspace</Button></>}>
      This deletes saved layouts, scenarios, map settings and area preferences on this device.
    </Dialog>
  </div>;
}

function StatusBar() {
  const assistant = useAssistantEnabled();
  const path = usePathname();
  const { bbox, setBbox, snapshotId, dataset, data, fixture, reloadDataset } = useAppState();
  const [showSnapshot, setShowSnapshot] = useState(false);
  useEffect(() => setShowSnapshot(false), [snapshotId, path]);
  let body: ReactNode;
  if (dataset.status === "loading" || dataset.status === "idle") body = <span className="text-muted">Loading study area…</span>;
  else if (dataset.status === "error" && dataset.httpStatus === 404)
    body = <span className="text-muted">Selected rectangle · awaiting a stored snapshot
      {(path === "/reports" || path === "/scenarios") && <Link href="/optimise" className="ml-2 font-semibold underline">Prepare in planner</Link>}
    </span>;
  else if (dataset.status === "error")
    body = (
      <span className="flex flex-wrap items-center gap-x-2 text-critical">
        <span className="font-semibold">Dataset unavailable.</span>
        <span className="text-critical">{dataset.error}</span>
        <button type="button" onClick={reloadDataset} className="font-semibold underline underline-offset-2">
          Retry
        </button>
      </span>
    );
  else if (data) {
    const issues = data.sources.filter((s) => s.status === "unavailable").length;
    body = (
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="font-semibold text-ink">Real data</span>
        <span className="text-muted">{data.areaLabel}</span>
        <button type="button" aria-expanded={showSnapshot} aria-controls="snapshot-evidence"
          data-snapshot-id={snapshotId ?? undefined} onClick={() => setShowSnapshot(v => !v)}
          className="font-medium text-muted underline underline-offset-2">Snapshot details</button>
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
        className="cs-context-bar flex min-h-9 flex-wrap items-center gap-3 border-b border-line bg-surface/70 px-4 py-1.5 text-[12px] sm:px-8"
      >
        <div className="cs-breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{NAV.find(n => n.href === path)?.label ?? "CitySight"}</strong></div>
        <div className="min-w-0 flex-[1_1_18rem]" aria-live="polite">{body}</div>
        <div className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1">
          {path !== "/optimise" && <Link href="/optimise" className="cs-open-planner">Open planner <ArrowUpRight size={15}/></Link>}
          <StudyAreaPicker bbox={bbox} onConfirm={setBbox} />
          {assistant && <AssistantPanel />}
          <ThemeToggle />
          <WorkspaceStatus />
        </div>
      </div>
      {data && snapshotId && (
        <section id="snapshot-evidence" hidden={!showSnapshot} aria-label="Selected snapshot evidence"
          className="border-b border-line bg-surface px-4 py-2 text-[12px] text-ink sm:px-8">
          <p className="break-all"><strong>Snapshot </strong><code>{snapshotId}</code></p>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            {data.sources.map(source => <p key={source.id}><strong>{source.name}</strong>{" · "}
              CitySight retrieval <Timestamp iso={source.fetchedAt} />
            </p>)}
          </div>
        </section>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const assistant = useAssistantEnabled();
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const { data, hydrated } = useAppState();
  const router = useRouter();
  const checkedPage = useRef(false);
  const restoringPath = useRef("");
  useEffect(() => {
    if (!hydrated) return;
    const current = path + (path === "/optimise" && new URLSearchParams(window.location.search).get("classic") === "1" ? "?classic=1" : "");
    if (!checkedPage.current) {
      checkedPage.current = true;
      let freshTab = false;
      try { freshTab = !sessionStorage.getItem("citysight.tab.v2"); sessionStorage.setItem("citysight.tab.v2","1"); } catch {}
      const last = readPreference("page");
      if (freshTab && current === "/" && typeof last === "string" && last !== "/" &&
          (NAV.some(n => n.href === last) || last === "/optimise?classic=1")) {
        restoringPath.current = last;
        router.replace(last);
        return;
      }
    }
    if (restoringPath.current && current === "/") return;
    restoringPath.current = "";
    writePreference("page", current);
  }, [path, hydrated, router]);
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
      <div className="cs-location"><MapPin size={16} /><div><small>Study area</small><strong>{data?.areaLabel ?? "Bangkok"}</strong></div></div>
      <nav aria-label="Primary" className="px-3">
        <NavLinks onNavigate={onNavigate} />
      </nav>
      <div className="mt-auto px-5 pb-5">
        <CitySketch className="cs-contours mb-5 w-full text-sage/20" />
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
        {assistant && <><div id="assistant-workspace-slot" /><AreaBridge /><ScenarioBridge /></>}
        <main id="main" tabIndex={-1} className="app-main outline-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

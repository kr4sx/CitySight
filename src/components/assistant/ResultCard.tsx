"use client";
import Link from "next/link";
import { BIN_TYPES, type BinType } from "@/lib/optimization/v2/bin-advice";
import { ArrowUpRight, CheckCheck, CircleAlert } from "lucide-react";
import { formatPct, formatPP, formatTHB } from "../lib/format";
import { object, type Data } from "./conversation";

export interface Activity {
  name: string;
  data: Data;
  ok: boolean;
}
const labels: Record<string, string> = {
  area_inspect: "Workspace context",
  area_search: "Location matches",
  area_prepared: "Prepared study areas",
  area_radius: "Study rectangle",
  area_check: "Stored snapshot check",
  area_select_cached: "Selected study area",
  area_acquire: "Study area acquisition",
  area_sources: "Data provenance",
  area_navigate: "Dashboard navigation",
  area_theme: "Dashboard appearance",
  planner_generate: "Generated layout",
  planner_evaluate: "Exact layout evaluation",
  planner_configure: "Planning settings",
  planner_priorities: "Installation priorities",
  planner_select: "Selected site",
  planner_inspect: "Planner context",
  scenario_delete: "Removed saved scenario",
  scenario_overwrite: "Replaced saved scenario",
  scenario_save: "Saved scenario",
  scenario_list: "Saved scenarios",
  scenario_restore: "Restored scenario",
  scenario_run_comparison: "Scenario comparison",
  scenario_compare_saved: "Saved scenario comparison",
  scenario_report: "Planning report",
};
export function toolLabel(name: string) {
  if (labels[name]) return labels[name];
  const words = name.split("_").filter(Boolean);
  return words.map((s, i) => (i === 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s)).join(" ");
}
const paths: Record<string, string> = {
  "/": "Overview",
  "/optimise": "Planner",
  "/optimise?classic=1": "Classic planner",
  "/analysis": "Analysis",
  "/scenarios": "Scenarios",
  "/reports": "Report",
  "/data-sources": "Data sources",
};
const amount = (v: unknown, formatter: (n: number) => string = String) =>
  typeof v === "number" && Number.isFinite(v) ? formatter(v) : null;
const title = (k: string) => k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
const display = (v: unknown): string =>
  typeof v === "boolean"
    ? v
      ? "Yes"
      : "No"
    : v == null
      ? "Unavailable"
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);
export function Evidence({ data }: { data: Data }) {
  return (
    <dl className="cs-assist-evidence">
      {Object.entries(data)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => (
          <div key={k}>
            <dt>{title(k)}</dt>
            <dd>
              {typeof v === "object" &&
              v !== null &&
              !(Array.isArray(v) && v.every((x) => typeof x !== "object")) ? (
                <details>
                  <summary>{Array.isArray(v) ? `${v.length} shown` : "Details"}</summary>
                  {Array.isArray(v) ? (
                    <ol>
                      {v.map((item, i) => (
                        <li key={i}>
                          {typeof item === "object" ? <Evidence data={object(item)} /> : display(item)}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <Evidence data={object(v)} />
                  )}
                </details>
              ) : Array.isArray(v) ? (
                v.map(display).join(", ")
              ) : (
                display(v)
              )}
            </dd>
          </div>
        ))}
    </dl>
  );
}
const itemRows = (v: unknown) => (Array.isArray(v) ? v.map(object) : []);
export default function ResultCard({ step, onNavigate }: { step: Activity; onNavigate: () => void }) {
  const { name, data, ok } = step;
  const m = object(data.metrics),
    costs = object(data.costs),
    counts = object(data.counts),
    target = object(object(data.plan).target);
  const facts = [
    ["Baseline coverage", amount(object(data.baseline).coveragePct, formatPct)],
    ["Achieved coverage", amount(m.coveragePct, formatPct)],
    ["Screened-site bound", amount(target.upperBoundPct, formatPct)],
    ["New sites", amount(counts.install)],
    ["Retained", amount(counts.retain)],
    ["Relocated", amount(counts.relocate)],
    ["Expenditure", amount(costs.totalTHB, formatTHB)],
    ["Stored observations", amount(data.features)],
    ["Street ways", amount(data.streets)],
    ["Phase coverage", amount(object(data.phase).coveragePct, formatPct)],
  ].filter(([, val]) => val !== null);
  const intervals = itemRows(data.intervals);
  const rates = intervals
    .map((row) => row.ppPer100kAdditionalBudget)
    .filter((v): v is number => typeof v === "number");
  const baseline = object(data.baseline);
  const change =
    typeof m.coveragePct === "number" && typeof baseline.coveragePct === "number"
      ? m.coveragePct - baseline.coveragePct
      : null;
  const targetExplanation: Record<string, string> = {
    met: "The exact evaluation meets the requested target.",
    infeasible_on_candidates:
      target.certificate === "site_union"
        ? "Even the union of all screened sites and fixed bins falls short of the requested target."
        : target.certificate === "budget_bound"
          ? "The lower bound on required installations exceeds what the spending limit can fund."
          : target.certificate === "installation_bound"
            ? "The lower bound on required installations exceeds the installation limit."
            : "The engine certified that the target is infeasible under the current constraints.",
    heuristic_shortfall: "The search stopped below the target. Feasibility remains unresolved.",
    undefined: "Coverage is undefined for this demand surface.",
  };
  const coord = object(data.phase);
  const advice = object(object(data.priority).advice);
  const destination =
    typeof data.path === "string" && Object.hasOwn(paths, data.path)
      ? data.path
      : name.startsWith("planner_")
        ? "/optimise"
        : name === "area_sources"
          ? "/data-sources"
          : null;
  const comparison = itemRows(data.rows).filter(
    (r) => typeof r.name === "string" && typeof r.coveragePct === "number",
  );
  const steps = itemRows(data.steps),
    matches = itemRows(data.matches);
  return (
    <article className="cs-assist-result" aria-label={toolLabel(name)}>
      <div className="cs-assist-result-title">
        {ok ? <CheckCheck size={15} /> : <CircleAlert size={15} />}
        <strong>{toolLabel(name)}</strong>
        {destination && (
          <Link href={destination} onClick={onNavigate}>
            Open {paths[destination]} <ArrowUpRight size={13} />
          </Link>
        )}
      </div>
      {typeof data.reason === "string" && <p>{data.reason}</p>}
      {typeof data.areaLabel === "string" && <p>{data.areaLabel}</p>}
      {facts.length > 0 && (
        <dl className="cs-assist-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {change !== null && (
        <p>
          Coverage changes by <strong>{formatPP(change)}</strong> against the mapped baseline
          {typeof costs.totalTHB === "number" ? ` at ${formatTHB(costs.totalTHB)} total expenditure` : ""}.
        </p>
      )}
      {typeof target.status === "string" && targetExplanation[target.status] && (
        <p>
          {targetExplanation[target.status]}{" "}
          {target.fallbackMinimumCertified === true
            ? "The engine certified the minimum installation count for the attainable fallback."
            : ""}
        </p>
      )}
      {data.fieldVerificationRequired === true && <p>Coverage is modelled. Verify proposed sites in the field.</p>}
      {comparison.length > 0 && (
        <div className="cs-assist-scroll-table">
          <table>
            <caption>Saved plan results</caption>
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Coverage</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {comparison.map((r, i) => (
                <tr key={i}>
                  <th>{String(r.name)}</th>
                  <td>{amount(r.coveragePct, formatPct)}</td>
                  <td>{amount(r.costTHB, formatTHB) ?? "Unavailable"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {intervals.map((r, i) => (
        <p key={i}>
          Budget interval {i + 1}: {amount(r.budgetIncreaseTHB, formatTHB)} additional budget ·{" "}
          {amount(r.gainPP, formatPP)} coverage · {amount(r.ppPer100kAdditionalBudget, (v) => v.toFixed(2))}{" "}
          coverage points per THB 100,000 of additional budget.
        </p>
      ))}
      {rates.length >= 2 && rates.at(-1)! < rates[0] && (
        <p>The last interval adds fewer coverage points per baht of additional budget than the first.</p>
      )}
      {data.coordinated === true && (
        <p>
          Some actions must be carried out together. Use the dashboard’s coordinated phases when scheduling
          installations.
        </p>
      )}
      {typeof coord.spentTHB === "number" && (
        <p>
          Completing this phase costs {formatTHB(coord.spentTHB)}
          {typeof coord.coveragePct === "number"
            ? ` and serves ${formatPct(coord.coveragePct)} of modelled demand`
            : ""}
          .
        </p>
      )}
      {typeof advice.type === "string" && (
        <p>
          <strong>{BIN_TYPES[advice.type as BinType] ?? advice.type}</strong> ·{" "}
          {typeof advice.reason === "string" ? advice.reason : "Field verification required."}
        </p>
      )}
      {steps.length > 0 && (
        <div className="cs-assist-scroll-table">
          <table>
            <caption>Installation sequence</caption>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Site</th>
                <th>Coverage</th>
                <th>Cost to date</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((r, i) => (
                <tr key={i}>
                  <td>{amount(r.rank)}</td>
                  <th>{String(r.id ?? "")}</th>
                  <td>{amount(r.cumulativePct, formatPct)}</td>
                  <td>{amount(r.spentTHB, formatTHB)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {matches.length > 0 && (
        <ul className="cs-assist-matches">
          {matches.map((m, i) => (
            <li key={i}>
              <strong>{String(m.name ?? "")}</strong> {Array.isArray(m.coordinate) && m.coordinate.join(", ")}
            </li>
          ))}
        </ul>
      )}
      {typeof data.approximation === "string" && <p>{data.approximation}</p>}

      {Array.isArray(data.warnings) &&
        data.warnings
          .filter((w): w is string => typeof w === "string")
          .slice(0, 2)
          .map((w, i) => <p key={i}>{w}</p>)}
      <details className="cs-assist-details">
        <summary>Dashboard evidence</summary>
        <Evidence data={data} />
      </details>
    </article>
  );
}

"use client";

import { Trash2, Container, Columns2, Sprout, Archive } from "lucide-react";
import type { LayoutEvaluation } from "@/lib/optimization/v2/contracts";
import type { InstallationStep } from "@/lib/optimization/v2/installation";
import {
  ADVICE_NOTE,
  BIN_TYPES,
  type BinType,
} from "@/lib/optimization/v2/bin-advice";
import { formatPct, formatPP, formatTHB } from "../lib/format";

const icons = {
  standard: Trash2,
  capacity: Container,
  dual: Columns2,
  food: Sprout,
  enclosed: Archive,
};

export function SiteDetails({ step }: { step: InstallationStep }) {
  const { advice } = step,
    c = advice.counts,
    Icon = icons[advice.type];
  const osm = (count: number) =>
    advice.unavailableSources.includes("osm") ? "—" : count;
  const tickets = (count: number) =>
    advice.unavailableSources.includes("traffy") ? "—" : count;
  return (
    <div className="cs-site-detail">
      <p className="flex items-center gap-2 font-semibold text-ink">
        <Icon size={17} aria-hidden /> {BIN_TYPES[advice.type]}
      </p>
      <p>{advice.reason}</p>
      <p>
        Within 100 m straight-line · {osm(c.food)} food · {osm(c.market)} market
        · {osm(c.retail)} retail · {osm(c.transit)} transit · {osm(c.bin)}{" "}
        mapped bins · {tickets(c.complaint)} waste reports (
        {tickets(c.overflow)} overflow). Counts are limited to the study
        rectangle.
      </p>
      <p>
        {advice.highDemand
          ? "A high-demand model cell is nearby."
          : "No high-demand model cell within this radius."}{" "}
        {advice.evidence}.
      </p>
      {advice.street && (
        <p>
          Screened mapped way · {advice.street.highway.replaceAll("_", " ")} (
          {advice.street.wayId}).
        </p>
      )}
      {advice.unavailableSources.length > 0 && (
        <p>
          Unavailable sources · {advice.unavailableSources.join(", ")}. Counts
          include available observations only.
        </p>
      )}
      <p>
        Field verification required · Check access, clear width and collection
        service.
      </p>
    </div>
  );
}

export function InstallationPriorities({
  evaluation,
  selected,
  onSelect,
  ideal,
  budget,
  phase,
  setPhase,
}: {
  evaluation: LayoutEvaluation | undefined;
  selected: string | null;
  onSelect: (id: string) => void;
  ideal: boolean;
  budget: number | null;
  phase: number | null;
  setPhase: (value: number) => void;
}) {
  const schedule = evaluation?.installation,
    steps = schedule?.steps ?? [];
  const independentPhases = !steps.some((step) => step.coordinated);
  const count = independentPhases
    ? Math.min(phase ?? steps.length, steps.length)
    : steps.length;
  const last = steps[count - 1];
  const types = Object.keys(BIN_TYPES) as BinType[];
  const bins = new Map(evaluation?.layout.map((b) => [b.id, b]));
  return (
    <section
      aria-labelledby="installation-priorities"
      className="cs-priorities border-t border-line bg-surface px-4 py-5 sm:px-6"
    >
      <h2 id="installation-priorities" className="text-xl font-semibold">
        Installation Priorities
      </h2>
      {ideal && (
        <p className="mt-1 text-sm">
          Hypothetical replacement network. The sequence starts with the
          original sites retained in the final design and assumes omitted
          inventory has been retired.
        </p>
      )}
      {!steps.length ? (
        <p role="status" className="mt-2 text-sm text-muted">
          {schedule?.unavailable ??
            (schedule
              ? "No new or relocated sites in this layout."
              : "Priorities are unavailable until the current layout has an exact evaluation.")}
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted">
            Starting coverage is {formatPct(schedule?.baselinePct, 2)}.
            Executable actions are ranked by additional coverage per ฿1,000,
            recalculated after each step.
          </p>
          <div className="my-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
            {types.map((type) => {
              const n = steps.filter((s) => s.advice.type === type).length,
                Icon = icons[type];
              return n ? (
                <span key={type} className="inline-flex items-center gap-1.5">
                  <Icon size={15} />
                  {n} × {BIN_TYPES[type]}
                </span>
              ) : null;
            })}
          </div>
          {!independentPhases && (
            <p className="mb-2 text-sm text-warning-ink">
              Some moves require coordination. Intermediate coverage describes
              the modelled order. Verify the affected sites together before
              setting phase boundaries.
            </p>
          )}
          {independentPhases && (
            <div className="cs-phase">
              <label>
                Phase through priority{" "}
                <select
                  aria-label="Phase through priority"
                  value={count}
                  onChange={(e) => setPhase(Number(e.target.value))}
                >
                  {Array.from({ length: steps.length + 1 }, (_, i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
              </label>
              <span>
                {formatTHB(last?.spentTHB ?? 0, true)} spent
                {budget !== null &&
                  " · " +
                    formatTHB(budget - (last?.spentTHB ?? 0), true) +
                    " remaining"}
              </span>
              <span>
                {formatPct(last?.cumulativePct ?? schedule?.baselinePct)}{" "}
                coverage · {steps.length - count} actions remaining
              </span>
            </div>
          )}
          <ol className="cs-priority-list">
            {steps.map((step) => {
              const b = bins.get(step.id)!;
              return (
                <li
                  key={step.id}
                  data-selected={selected === step.id}
                  data-phase={step.rank <= count}
                  data-priority={step.rank}
                >
                  <button
                    type="button"
                    className="cs-priority-pick"
                    aria-label={`Select priority ${step.rank}, ${BIN_TYPES[step.advice.type]}`}
                    aria-pressed={selected === step.id}
                    onClick={() => onSelect(step.id)}
                  >
                    <span className="cs-priority-number">{step.rank}</span>
                    <span>
                      <strong>{BIN_TYPES[step.advice.type]}</strong>
                      <small>
                        {b.action === "relocate" ? "Relocate" : "Install"} ·{" "}
                        {b.coordinate[1].toFixed(5)},{" "}
                        {b.coordinate[0].toFixed(5)}
                      </small>
                    </span>
                  </button>
                  <dl className="cs-step-metrics">
                    <div>
                      <dt>Marginal gain</dt>
                      <dd>{formatPP(step.marginalPP, 2)}</dd>
                    </div>
                    <div>
                      <dt>Cumulative</dt>
                      <dd>{formatPct(step.cumulativePct, 2)}</dd>
                    </div>
                    <div>
                      <dt>Cost</dt>
                      <dd>{formatTHB(step.costTHB, true)}</dd>
                    </div>
                    <div>
                      <dt>Per ฿1,000</dt>
                      <dd>
                        {step.efficiency === null
                          ? "—"
                          : formatPP(step.efficiency, 2)}
                      </dd>
                    </div>
                  </dl>
                  {selected !== step.id && (
                    <p className="cs-step-reason">
                      {step.advice.reason} Field verification required.
                    </p>
                  )}
                  {b.action === "relocate" && (
                    <p className="cs-step-reason">
                      Coverage gained {formatPP(step.gainedPP, 2)} · coverage
                      lost {formatPP(-step.lostPP, 2)}.
                    </p>
                  )}
                  {step.coordinated && (
                    <p className="cs-step-reason text-warning-ink">
                      Requires coordinated implementation.{" "}
                      {step.coordinationReason}
                    </p>
                  )}
                  {selected === step.id && <SiteDetails step={step} />}
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-muted">{ADVICE_NOTE}</p>
        </>
      )}
    </section>
  );
}

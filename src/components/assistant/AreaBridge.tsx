"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Coordinate } from "@/lib/contracts";
import { preparedAreas } from "@/lib/area-catalog";
import {
  areaPages,
  checkedBox,
  radiusRectangle,
} from "@/lib/assistant/area-tools";
import { useAppState } from "../state/AppState";
import { applyTheme, useTheme } from "../shell/ThemeToggle";
import { registerAssistantTools } from "./bus";
import { readArea, readOrAcquire, snapshotSummary } from "./area-client";
import type { StudyAreaSnapshot } from "@/lib/study-area";

async function places(key: "q" | "id", value: string, signal: AbortSignal) {
  const r = await fetch(
    "/api/assistant/places?" + new URLSearchParams({ [key]: value }),
    { signal },
  );
  if (!r.ok)
    throw new Error(
      r.status === 404
        ? "No verified place matches this ID."
        : "Place lookup failed. Use a prepared area, another place name or user-supplied coordinates.",
    );
  return r.json();
}
export default function AreaBridge() {
  const app = useAppState(),
    page = usePathname(),
    router = useRouter(),
    theme = useTheme();
  const live = useRef({ app, page, theme });
  live.current = { app, page, theme };
  const epoch = useRef(0);
  const boxKey = app.bbox.join(",");
  useEffect(() => {
    epoch.current++;
  }, [boxKey, page]);

  useEffect(() => {
    const inspect = () => {
      const { app: a, page, theme } = live.current;
      const loaded: StudyAreaSnapshot | null =
        a.data && a.snapshotId
          ? {
              schemaVersion: "1",
              bbox: a.bbox,
              snapshotId: a.snapshotId,
              dataset: a.data,
              network: a.areaNetwork,
            }
          : null;
      return {
        ...(loaded && snapshotSummary(loaded)),
        page:
          page +
          (page === "/optimise" &&
          new URLSearchParams(window.location.search).get("classic") === "1"
            ? "?classic=1"
            : ""),
        theme,
        bbox: a.bbox,
        snapshotId: a.snapshotId,
        loadStatus: a.dataset.status,
        fixture: a.fixture,
        storageAvailable: a.storageAvailable,
        savedScenarios: a.scenarios.length,
        selectedScenarioId: a.selectedScenarioId,
      };
    };
    async function select(
      args: Record<string, unknown>,
      signal: AbortSignal,
      acquire: boolean,
    ) {
      if (!live.current.app.hydrated || live.current.app.fixture)
        throw new Error(
          "Genuine workspace data must be available before switching study areas.",
        );
      const bbox = checkedBox(args.bbox),
        initial = epoch.current,
        startBox = live.current.app.bbox.join(","),
        startPage = live.current.page;
      const current = () =>
        initial === epoch.current &&
        startBox === live.current.app.bbox.join(",") &&
        startPage === live.current.page;
      const result = acquire
        ? await readOrAcquire(bbox, signal, current)
        : await readArea(bbox, signal);
      signal.throwIfAborted();
      if (result.status !== "cached") return result;
      if (!current())
        return {
          status: "superseded",
          bbox,
          reason: "The workspace changed while reading this snapshot.",
        };
      const snapshot = result.snapshot;
      if (!live.current.app.selectStoredSnapshot(snapshot))
        return {
          status: "superseded",
          bbox,
          reason: "The area change was declined.",
        };
      // Wait for the same shared state used by the map and planner. A subsequent tool may run immediately afterward.
      for (let attempt = 0; attempt < 100; attempt++) {
        signal.throwIfAborted();
        const actual = live.current.app;
        if (
          actual.snapshotId === snapshot.snapshotId &&
          actual.bbox.join() === bbox.join()
        )
          return { status: "selected", ...snapshotSummary(snapshot) };
        if (
          live.current.page !== startPage ||
          (actual.bbox.join() !== startBox &&
            actual.bbox.join() !== bbox.join())
        )
          break;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      return {
        status: "superseded",
        bbox,
        reason:
          "The selected snapshot was not active when the workspace was checked.",
      };
    }
    return registerAssistantTools({
      area_inspect: inspect,
      area_prepared: () => ({
        areas: preparedAreas.map((a) => ({ name: a.name, bbox: a.bbox })),
        rectangleOrder: "west,south,east,north",
      }),
      area_search: (a, signal) => places("q", String(a.query), signal),
      async area_radius(a, signal) {
        if ((a.locationId === null) === (a.coordinate === null))
          throw new Error(
            "Supply exactly one verified place ID or one user-provided longitude/latitude pair.",
          );
        const place =
          a.locationId === null
            ? null
            : await places("id", String(a.locationId), signal);
        const rectangle = radiusRectangle(
          (place?.coordinate ?? a.coordinate) as Coordinate,
          Number(a.radiusM),
        );
        const resolved = await readArea(rectangle.bbox, signal);
        if (resolved.status !== "cached" && resolved.status !== "uncached") {
          return { ...rectangle, location: place, ...resolved };
        }
        return {
          ...rectangle,
          location: place,
          studyArea:
            resolved.status === "cached"
              ? { status: "cached", ...snapshotSummary(resolved.snapshot) }
              : resolved,
        };
      },
      async area_check(a, signal) {
        const result = await readArea(checkedBox(a.bbox), signal);
        return result.status === "cached"
          ? { status: "cached", ...snapshotSummary(result.snapshot) }
          : result;
      },
      area_select_cached: (a, signal) => select(a, signal, false),
      area_acquire: (a, signal) => select(a, signal, true),
      area_sources: inspect,
      async area_navigate(a, signal) {
        if (typeof a.page !== "string" || !Object.hasOwn(areaPages, a.page))
          throw new Error("Choose one of the supported dashboard pages.");
        const href = areaPages[a.page as keyof typeof areaPages];
        router.push(href);
        for (let attempt = 0; attempt < 240; attempt++) {
          signal.throwIfAborted();
          const actual =
            live.current.page +
            (live.current.page === "/optimise" &&
            new URLSearchParams(window.location.search).get("classic") === "1"
              ? "?classic=1"
              : "");
          if (actual === href) return { status: "selected", page: href };
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return {
          status: "unavailable",
          reason:
            "The requested page was not visible before the navigation timeout.",
        };
      },
      area_theme(a) {
        if (a.theme !== "dark" && a.theme !== "light")
          throw new Error("Choose light or dark.");
        applyTheme(a.theme);
        return { theme: document.documentElement.dataset.theme };
      },
    });
  }, [router]);
  return null;
}

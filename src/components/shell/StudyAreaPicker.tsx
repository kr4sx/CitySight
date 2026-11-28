"use client";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { DEFAULT_BBOX, type BBox } from "@/lib/contracts";
import { preparedAreas } from "@/lib/area-catalog";
import { rectangleError, rectangleMetrics } from "../map/study-rectangle";
import { Button } from "../ui";

const StudyAreaMap = lazy(() =>
  import("./StudyAreaMap").then((m) => ({ default: m.StudyAreaMap })),
);
const labels = ["West", "South", "East", "North"];
type Props = { bbox: BBox; onConfirm: (bbox: BBox) => void };

function Editor({ bbox, onConfirm, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState(() => bbox.map(String));
  const [drawing, setDrawing] = useState(false);
  const [mapGeneration, setMapGeneration] = useState(0);
  const box = useMemo(
    () => values.map((v) => (v.trim() === "" ? NaN : Number(v))) as BBox,
    [values],
  );
  const error = rectangleError(box);
  const size = error ? null : rectangleMetrics(box);
  const dark = document.documentElement.dataset.theme === "dark";
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="study-area-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="fixed inset-0 m-auto max-h-[96dvh] w-[min(94vw,42rem)] max-w-none overflow-y-auto rounded-xl border border-line bg-surface p-4 text-ink shadow-xl backdrop:bg-black/55 sm:p-6"
    >
      <header className="mb-3">
        <h2 id="study-area-title" className="text-2xl">
          Change study area
        </h2>
        <p className="mt-1 text-sm text-muted">
          Choose a prepared area, or draw a rectangle within one to load its
          stored observations. Each side can span up to 0.02°. Other Bangkok
          areas may need source acquisition.
        </p>
      </header>
      <label className="mb-3 block text-xs text-muted">
        Prepared study areas
        <select
          aria-label="Prepared study areas"
          className="mt-1 block w-full rounded border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink"
          value={
            preparedAreas.find((a) => a.bbox.join(",") === box.join(","))
              ?.name ?? ""
          }
          onChange={(e) => {
            const area = preparedAreas.find((a) => a.name === e.target.value);
            if (area) {
              setDrawing(false);
              setValues(area.bbox.map(String));
              setMapGeneration((v) => v + 1);
            }
          }}
        >
          <option value="" disabled>
            Custom rectangle
          </option>
          {preparedAreas.map((a) => (
            <option key={a.name} value={a.name}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <Suspense
        fallback={
          <div role="status" className="py-8 text-muted">
            Loading Bangkok map…
          </div>
        }
      >
        <StudyAreaMap
          key={mapGeneration}
          box={box}
          onDraw={(b) => setValues(b.map(String))}
          drawing={drawing}
          setDrawing={setDrawing}
          dark={dark}
        />
      </Suspense>
      <fieldset className="mt-3">
        <legend className="field-label">Rectangle coordinates · degrees</legend>
        <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {labels.map((label, i) => (
            <label key={label} className="text-xs text-muted">
              {label}
              <input
                aria-label={label}
                value={values[i]}
                type="number"
                inputMode="decimal"
                step="0.00001"
                onChange={(e) => {
                  const v = e.target.value;
                  setValues((a) => a.map((x, j) => (j === i ? v : x)));
                }}
                className="mt-0.5 block w-full rounded border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink"
              />
            </label>
          ))}
        </div>
      </fieldset>
      {error ? (
        <p className="my-2 text-sm text-critical" role="alert">
          {error}
        </p>
      ) : (
        size && (
          <p className="my-2 text-sm text-muted" role="status">
            {Math.round(size.width).toLocaleString()} m wide ×{" "}
            {Math.round(size.height).toLocaleString()} m high ·{" "}
            {size.squareKm.toFixed(2)} km²
          </p>
        )
      )}
      <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <Button
          onClick={() => {
            setValues(DEFAULT_BBOX.map(String));
            setDrawing(false);
            setMapGeneration((v) => v + 1);
          }}
        >
          Reset to Siam–Chula
        </Button>
        <div className="flex gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!!error}
            onClick={() => {
              onConfirm(box);
              close();
            }}
          >
            Use this area
          </Button>
        </div>
      </footer>
    </dialog>
  );
}

export function StudyAreaPicker({ bbox, onConfirm }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <MapPin size={16} aria-hidden="true" />
        Change study area
      </Button>
      {open && (
        <Editor
          bbox={bbox}
          onConfirm={onConfirm}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

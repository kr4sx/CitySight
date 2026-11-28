"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Map as MLMap } from "maplibre-gl";
import type { BBox, Coordinate } from "@/lib/contracts";
import { BANGKOK_EXTENT } from "@/lib/study-area";
import { BinMap } from "../map/BinMap";
import { rectangleBetween, rectangleCorners } from "../map/study-rectangle";
import { Button } from "../ui";

export function StudyAreaMap({
  box,
  onDraw,
  drawing,
  setDrawing,
  dark,
}: {
  box: BBox;
  onDraw: (b: BBox) => void;
  drawing: boolean;
  setDrawing: (v: boolean) => void;
  dark: boolean;
}) {
  const [map, setMap] = useState<MLMap | null>(null);
  const [positions, setPositions] = useState<{ x: number; y: number }[]>([]);
  const opposite = useRef<Coordinate | null>(null);
  const initial = useRef(box);
  useEffect(() => {
    if (!map) return;
    const update = () => {
      if (
        !box.every(Number.isFinite) ||
        box[1] < -85 ||
        box[3] > 85 ||
        box[0] >= box[2] ||
        box[1] >= box[3]
      )
        return setPositions([]);
      setPositions(rectangleCorners(box).map((c) => map.project(c)));
    };
    update();
    map.on("move", update);
    map.on("resize", update);
    return () => {
      map.off("move", update);
      map.off("resize", update);
    };
  }, [map, box]);

  const fit = (b: BBox) =>
    map?.fitBounds(
      [
        [b[0], b[1]],
        [b[2], b[3]],
      ],
      { padding: 42, duration: 0, maxZoom: 17 },
    );
  const coordinate = (e: PointerEvent): Coordinate | undefined => {
    if (!map) return;
    const rect = map.getCanvas().getBoundingClientRect();
    const point = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
    return [point.lng, point.lat];
  };
  const start = (e: PointerEvent<HTMLElement>, corner?: number) => {
    if (!e.isPrimary || e.button !== 0) return;
    const point = coordinate(e);
    if (!point) return;
    e.preventDefault();
    e.stopPropagation();
    opposite.current =
      corner === undefined ? point : rectangleCorners(box)[(corner + 2) % 4];
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const update = (e: PointerEvent<HTMLElement>) => {
    const point = coordinate(e);
    if (
      opposite.current &&
      point &&
      e.currentTarget.hasPointerCapture(e.pointerId)
    )
      onDraw(rectangleBetween(opposite.current, point));
  };
  const finish = (e: PointerEvent<HTMLElement>) => {
    if (!opposite.current || !e.currentTarget.hasPointerCapture(e.pointerId))
      return;
    update(e);
    opposite.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDrawing(false);
  };
  const events = {
    onPointerMove: update,
    onPointerUp: finish,
    onPointerCancel: () => {
      opposite.current = null;
    },
  };
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-2">
        <Button
          onClick={() => setDrawing(!drawing)}
          disabled={!map}
          aria-pressed={drawing}
        >
          {drawing ? "Cancel drawing" : "Draw rectangle"}
        </Button>
        <Button onClick={() => fit(BANGKOK_EXTENT)} disabled={!map}>
          Show Bangkok
        </Button>
        <Button
          onClick={() => fit(box)}
          disabled={
            !map ||
            !box.every(Number.isFinite) ||
            box[0] >= box[2] ||
            box[1] >= box[3] ||
            box[1] < -85 ||
            box[3] > 85
          }
        >
          Zoom to rectangle
        </Button>
      </div>
      <div className="relative isolate h-[clamp(190px,31vh,345px)] overflow-hidden rounded-lg border border-line bg-ivory-deep">
        <BinMap
          areaNavigator
          bbox={initial.current}
          appearance={dark ? "dark" : "light"}
          attribution={[]}
          label="Bangkok area selection map"
          className="absolute inset-0"
          onMap={setMap}
        />
        {drawing && (
          <div
            data-testid="draw-study-area"
            className="absolute inset-0 z-10 cursor-crosshair touch-none"
            aria-hidden="true"
            onPointerDown={(e) => start(e)}
            {...events}
          />
        )}
        {positions.length === 4 && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute border-2 border-forest bg-sage-accent/15 ring-1 ring-white"
              style={{
                left: positions[0].x,
                top: positions[0].y,
                width: positions[1].x - positions[0].x,
                height: positions[2].y - positions[1].y,
              }}
            />
            {!drawing &&
              positions.map((p, i) => (
                <div
                  aria-hidden="true"
                  key={i}
                  data-testid={`area-corner-${i}`}
                  className="absolute z-10 grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center"
                  style={{
                    left: p.x,
                    top: p.y,
                    cursor: i % 2 ? "nesw-resize" : "nwse-resize",
                  }}
                  onPointerDown={(e) => start(e, i)}
                  {...events}
                >
                  <span className="pointer-events-none h-3 w-3 rounded-sm border-2 border-white bg-forest shadow-sm" />
                </div>
              ))}
          </>
        )}
      </div>
      <p className="mt-1 text-xs text-muted" aria-live="polite">
        {drawing
          ? "Drag between two corners to draw the new rectangle."
          : "Pan or zoom the map. Drag a corner to resize the rectangle."}
      </p>
    </>
  );
}

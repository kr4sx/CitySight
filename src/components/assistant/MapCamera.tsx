"use client";
import { useMapContext } from "../map/BinMap";
import { useDashboardTools } from "./useDashboardTools";
import { dashboardSchemas } from "@/lib/assistant/dashboard-tools";
import type { UrbanDataset } from "@/lib/contracts";
export function MapCamera({data}:{data:UrbanDataset}) {
  const {map} = useMapContext();
  useDashboardTools({
    map_camera(input) {
      const {action,id} = dashboardSchemas.map_camera.parse(input);
      if (!map) throw new Error("The analysis map is loading. Try again when the map is visible.");
      if (action === "fit_area") map.fitBounds(data.bbox,{padding:32,duration:0});
      if (action === "zoom_in" || action === "zoom_out") map.setZoom(map.getZoom() + (action === "zoom_in" ? 1 : -1));
      if (action === "locate_feature") {
        const feature = data.features.find(f => f.id === id);
        if (!feature) throw new Error("Select a feature ID from the current snapshot.");
        map.jumpTo({center:[feature.lon,feature.lat]});
      }
      return {area:data.areaLabel,zoom:map.getZoom(),longitude:map.getCenter().lng,latitude:map.getCenter().lat};
    }
  });
  return null;
}

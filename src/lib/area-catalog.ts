import {
  DEFAULT_AREA_LABEL,
  DEFAULT_BBOX,
  type BBox,
} from "./contracts";
const examples: [string, BBox][] = [
  [DEFAULT_AREA_LABEL, DEFAULT_BBOX],
  ["Asok", [100.557, 13.733, 100.565, 13.741]],
  ["Silom", [100.529, 13.724, 100.537, 13.732]],
  ["Chatuchak", [100.548, 13.797, 100.556, 13.805]],
  ["Custom rectangle near Ari", [100.54018, 13.77531, 100.54692, 13.78163]],
  ["Min Buri", [100.727, 13.81, 100.735, 13.818]],
];

export const preparedAreas = examples.map(([name,bbox]) => ({name,bbox}));

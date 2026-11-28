import { preparedAreas } from "../../src/lib/area-catalog";
import type { BBox } from "../../src/lib/contracts";
export const examples: [string,BBox][] = preparedAreas.map(({name,bbox}) => [name,bbox]);

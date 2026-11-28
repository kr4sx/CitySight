// Imported only by the feature-gated server route and its unit tests.
import catalog from "../../../data/places/bangkok.json";
import type { Coordinate } from "../contracts";

type PlaceRow = [string, string, number, number, string[], string, string];
function normalise(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
}
const index = (catalog.rows as PlaceRow[]).map((row) => ({
  row,
  names: [...new Set([row[1], ...row[4]].map(normalise))],
}));
function describe([id, name, lon, lat, , kind, modified]: PlaceRow) {
  const wikidata = id.startsWith("Q");
  return {
    id: (wikidata ? "wikidata:" : "geonames:") + id,
    name,
    coordinate: [lon, lat] as Coordinate,
    kind,
    source: wikidata ? "Wikidata (CC0)" : "GeoNames (CC BY 4.0)",
    url: wikidata
      ? "https://www.wikidata.org/wiki/" + id
      : "https://www.geonames.org/" + id,
    sourceModified: modified,
    indexRetrievedAt: catalog.retrievedAt,
  };
}
export function placeById(id: string) {
  const match =
    /^(wikidata:Q\d+|geonames:\d+)$/.test(id) &&
    index.find(
      ({ row }) =>
        (row[0].startsWith("Q") ? "wikidata:" : "geonames:") + row[0] === id,
    );
  return match ? describe(match.row) : null;
}
export function searchPlaces(raw: string) {
  const q = normalise(raw);
  if (q.length < 2 || raw.length > 80)
    throw new Error("Enter a place name between 2 and 80 characters.");
  const terms = q.split(" ");
  const matches = index
    .map(({ row, names }) => {
      const exact = names.includes(q);
      const prefix = !exact && names.some((n) => n.startsWith(q));
      const contains =
        !exact &&
        !prefix &&
        names.some((n) => terms.every((t) => n.includes(t)));
      return { row, score: exact ? 3 : prefix ? 2 : contains ? 1 : 0 };
    })
    .filter((m) => m.score)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.row[1].length - b.row[1].length ||
        a.row[0].localeCompare(b.row[0]),
    );
  const exactCount = matches.filter((m) => m.score === 3).length;
  return {
    matches: matches.slice(0, 8).map((m) => describe(m.row)),
    totalMatches: matches.length,
    exactCount,
    ambiguous: exactCount > 1 || (exactCount === 0 && matches.length > 1),
    scope:
      "Offline Bangkok gazetteer of named places. A result is a source point, which may be a landmark or an administrative centre.",
  };
}

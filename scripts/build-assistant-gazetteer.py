"""Build the offline Bangkok index from the referenced GeoNames dump and Wikidata entity JSON."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser()
parser.add_argument("geonames_th_zip", type=Path)
parser.add_argument("siam_paragon_entity", type=Path)
parser.add_argument("retrieved_at", help="UTC timestamp of retrieving these inputs")
args = parser.parse_args()
rows = []
with ZipFile(args.geonames_th_zip) as archive:
    for line in archive.open("TH.txt"):
        r = line.decode("utf-8").rstrip("\n").split("\t")
        lat, lon = float(r[4]), float(r[5])
        if r[8] == "TH" and r[10] == "40" and 100.32 <= lon <= 100.97 and 13.48 <= lat <= 13.96:
            aliases = sorted(set([r[2], *r[3].split(",")]) - {"", r[1]})
            rows.append([r[0], r[1], lon, lat, aliases, r[7], r[18]])
entity = json.loads(args.siam_paragon_entity.read_text())["entities"]["Q972334"]
claim = next(s for s in entity["claims"]["P625"] if s["rank"] != "deprecated" and s["mainsnak"]["snaktype"] == "value")
point = claim["mainsnak"]["datavalue"]["value"]
assert point["globe"] == "http://www.wikidata.org/entity/Q2"
rows.append([entity["id"], entity["labels"]["en"]["value"], point["longitude"], point["latitude"],
             [entity["labels"]["th"]["value"]], "shopping centre", entity["modified"][:10]])
output = Path(__file__).resolve().parents[1] / "data/places/bangkok.json"
result = {"retrievedAt": args.retrieved_at, "geoNamesZipSha256": hashlib.sha256(args.geonames_th_zip.read_bytes()).hexdigest(),
          "wikidataRevision": entity["lastrevid"], "rows": rows}
output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":"))+"\n")
print(f"{len(rows)} records in {output.name}")

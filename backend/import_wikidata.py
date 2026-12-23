"""Stock listings from Wikidata, matched to startups by website, for startups whose status no source states.

Writes data/listed.json.gz: [[domain, exchange, first listing day or "", Wikidata page], ...]. Run: python import_wikidata.py
"""
import csv
import gzip
import io
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

from submissions import domain

OUT = Path(__file__).parent / "data" / "listed.json.gz"
QUERY = """SELECT ?item ?site ?exLabel (MIN(?start) AS ?from) WHERE {
  ?item p:P414 ?st ; wdt:P856 ?site . ?st ps:P414 ?ex . OPTIONAL { ?st pq:P580 ?start }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} GROUP BY ?item ?site ?exLabel"""


def listings(rows):
    """One listing per site: the earliest dated one, else the first seen."""
    found = {}
    for r in rows:
        site, day = domain(r["site"]), r["from"][:10]
        if not site:
            continue
        old = found.get(site)
        if not old or (day and (not old[2] or day < old[2])):
            found[site] = [site, r["exLabel"], day, r["item"]]
    return list(found.values())


if __name__ == "__main__":
    if sys.argv[1:] == ["--test"]:
        got = listings([{"site": "https://www.a.com/", "exLabel": "Nasdaq", "from": "2020-05-01T00:00:00Z", "item": "q1"},
                        {"site": "http://a.com", "exLabel": "NYSE", "from": "2019-01-01T00:00:00Z", "item": "q1"},
                        {"site": "https://b.io", "exLabel": "LSE", "from": "", "item": "q2"}])
        assert got == [["a.com", "NYSE", "2019-01-01", "q1"], ["b.io", "LSE", "", "q2"]], got
        print("ok")
        sys.exit()
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": QUERY})
    request = urllib.request.Request(url, headers={"Accept": "text/csv", "User-Agent": "startup-globe/1.0"})
    with urllib.request.urlopen(request, timeout=180) as response:
        rows = list(csv.DictReader(io.TextIOWrapper(response, "utf-8")))
    found = listings(rows)
    OUT.write_bytes(gzip.compress(json.dumps(found).encode()))
    print(f"{len(found):,} listed companies with a website")

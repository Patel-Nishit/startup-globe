"""Builds data/techeu.json.gz: European startup funding rounds from the Tech.eu Funding Explorer (CC BY 4.0).

Run: python import_techeu.py   (about 10 minutes the first time; later runs fetch only what is new)

Amounts are converted from euros to US dollars at the European Central Bank rate of the round's day.
"""
import csv
import gzip
import io
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from bisect import bisect_right
from collections import defaultdict

from main import DATA

RAW = DATA / "raw"
ROUNDS = RAW / "techeu-rounds.jsonl"
EXITS = RAW / "techeu-exits.jsonl"
COMPANIES = RAW / "techeu-companies.jsonl"
DETAILS = RAW / "techeu-details.jsonl"  # one company a line, read one by one: the feed above only has new ones
API = "https://funding.tech.eu/api/v1/"
ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip"
AGENT = {"User-Agent": "startup-globe/1.0"}
# Tech.eu's names for countries GeoNames calls something else.
COUNTRY = {"UK": "United Kingdom", "Türkiye": "Turkey"}
# Startup funding is shares sold by a young company. These are loans, grants, tokens or sales by owners.
NOT_FUNDING = {"Debt", "Grant", "ICO", "debt", "debt financing", "private equity", "acquisition", "post-ipo equity",
               "post-ipo debt", "post-ipo secondary", "non-equity assistance", "product crowdfunding",
               "initial coin offering"}
# Established or listed companies whose large raises are in the dataset, checked by hand.
# shortcut: only the biggest are listed, extend it when one shows up near the top of the globe.
NOT_STARTUPS = {"Arm", "Philips", "Nokia", "Ubisoft", "Ocado", "Delivery Hero", "Just Eat Takeaway", "Wirecard",
                "Allegro", "InPost", "Adevinta", "Visma", "Imec", "Plenitude", "ABB E-mobility", "Nebius", "Sinch",
                "Farfetch", "DAZN", "IONITY", "Mainstream Renewable Power", "team.blue", "Propel Finance", "Cinch",
                "Berlin Brands Group", "Roivant Sciences"}


def get(url):
    for wait in (5, 30, 60, 120, 300, 600, 900, 900, 900):  # an hourly limit can take up to an hour to lift
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504):
                raise
            time.sleep(int(e.headers.get("retry-after") or wait))
        except (urllib.error.URLError, TimeoutError):
            time.sleep(wait)
    raise RuntimeError(f"Gave up on {url}")


def download(path, kind):
    """Walks every round, newest first. Saves each page so a stopped run carries on where it was."""
    seen, cursor = set(), None
    if path.exists():
        for line in path.read_text().splitlines():
            page = json.loads(line)
            seen.update(r["id"] for r in page["data"])
            cursor = page["nextCursor"]
    # A finished file is brought up to date from the newest round back to the first one already saved.
    # shortcut: edits and removals of old rounds are not picked up, delete the file now and then to catch them.
    updating = path.exists() and cursor is None
    RAW.mkdir(parents=True, exist_ok=True)
    with path.open("a") as out:
        while True:
            query = {"limit": 100} | ({"after": cursor} if cursor else {})
            page = json.loads(get(f"{API}{kind}?{urllib.parse.urlencode(query)}"))
            caught_up = updating and any(r["id"] in seen for r in page["data"])
            cursor = None if caught_up else page["nextCursor"]
            out.write(json.dumps({"data": page["data"], "nextCursor": cursor}) + "\n")
            out.flush()
            seen.update(r["id"] for r in page["data"])
            if len(seen) % 5000 < 100:
                print(f"{len(seen):,} {kind}")
            if not cursor:
                return
            time.sleep(0.7)  # stays under 120 a minute and 600 an hour


def download_companies(path):
    """Every company with its description and website, from the changes feed, oldest first.
    A finished file is brought up to date with the companies added or changed since it was last written."""
    since, cursor = "2000-01-01", None
    if path.exists():
        for line in path.read_text().splitlines():
            page = json.loads(line)
            since, cursor = page["since"], page["nextCursor"]
        if cursor is None:
            since = time.strftime("%Y-%m-%d", time.gmtime(path.stat().st_mtime - 86400))
    RAW.mkdir(parents=True, exist_ok=True)
    with path.open("a") as out:
        while True:
            query = {"type": "companies", "since": since, "limit": 100} | ({"after": cursor} if cursor else {})
            page = json.loads(get(f"{API}changes?{urllib.parse.urlencode(query)}"))
            cursor = page.get("nextCursor")
            out.write(json.dumps({"data": page["data"], "nextCursor": cursor, "since": since}) + "\n")
            out.flush()
            if not cursor:
                return
            time.sleep(0.7)


def fill_details(ids, most):
    """Reads up to `most` companies not yet saved, in the order given, one request each at the hourly limit.
    shortcut: a company's description is read once and never refreshed, re-read by deleting the file."""
    done = {json.loads(line)["id"] for line in DETAILS.read_text().splitlines()} if DETAILS.exists() else set()
    with DETAILS.open("a") as out:
        for n, cid in enumerate([c for c in ids if c not in done][:most]):
            c = json.loads(get(f"{API}companies/{cid}"))
            out.write(json.dumps({k: c.get(k) for k in ("id", "description", "website")}) + "\n")
            out.flush()
            if n % 500 == 499:
                print(f"{n + 1:,} company details", flush=True)
            time.sleep(6)  # 600 an hour


def dollars_per_euro():
    """Daily ECB reference rates since 1999, as a lookup that uses the last rate on or before a day."""
    path = RAW / "ecb-rates.zip"
    if not path.exists():
        path.write_bytes(get(ECB))
    with zipfile.ZipFile(path) as z:
        rows = csv.DictReader(io.TextIOWrapper(z.open(z.namelist()[0]), "utf-8"))
        rates = sorted((r["Date"], float(r["USD"])) for r in rows if r.get("USD", "N/A") not in ("N/A", ""))
    days = [d for d, _ in rates]

    def rate(day):
        return rates[max(bisect_right(days, day) - 1, 0)][1]

    return rate


def exit_event(e, rate):
    """An exit as a startup event: [day, status, text, US dollars, source]. Token sales and untyped exits: None."""
    kind = (e["type"] or "").lower()
    buyer = ", ".join(" ".join(b.split()) for b in (e["acquirors"] or "").split(";") if b.strip())
    if kind == "ipo":
        status, text = "listed", "Listed on the stock market"
    elif kind in ("merger", "mergers", "merge"):
        status, text = "acquired", f"Merged with {buyer}" if buyer else "Merged with another company"
    elif kind in ("acquisition", "acquihire", "buyout", "leveraged buyout", "management buyout"):
        status, text = "acquired", f"Acquired by {buyer}" if buyer else "Acquired"
    else:
        return None
    usd = e["valueEur"] * rate(e["date"]) if e["valueEur"] else None
    return [e["date"], status, text, round(usd) if usd else None, e["company"]["pageUrl"]]


def about(info, cid):
    """The company's description, cut at a sentence end near 200 characters."""
    text = " ".join((((info or {}).get(cid) or {}).get("description") or "").split())
    if len(text) <= 200:
        return text
    end = text.rfind(". ", 0, 200)
    return text[:end + 1] if end > 60 else text[:197].rsplit(" ", 1)[0] + "…"


def companies(rounds, rate, exits=(), info=None):
    by_company = defaultdict(list)
    for r in rounds:
        if r["stage"] in NOT_FUNDING or r["rawRoundType"] in NOT_FUNDING or r["company"]["name"] in NOT_STARTUPS:
            continue
        by_company[r["company"]["id"]].append(r)
    exited = defaultdict(list)
    for e in exits:
        event = e["company"] and exit_event(e, rate)
        if event:
            exited[e["company"]["id"]].append((event, e["company"]))
    out = []
    for cid, found in by_company.items():
        found.sort(key=lambda r: r["date"])
        c = found[-1]["company"]
        country = COUNTRY.get(c["country"], c["country"] or "")
        place = ", ".join(x for x in (c.get("city"), country) if x)
        rows = []
        for r in found:
            usd = None
            if r["currency"] == "USD" and r["amountNative"]:
                usd = r["amountNative"]
            elif r["amountEur"]:
                usd = r["amountEur"] * rate(r["date"])
            rows.append([r["date"], r["stage"] if r["stage"] not in (None, "Other") else "Funding round", round(usd) if usd else None, r["pageUrl"], r["investors"]])
        out.append({
            "id": f"te-{cid[:13].lower()}", "name": c["name"], "about": about(info, cid),
            "industry": (c["sectors"] or ["Other"])[0],
            "status": "unknown", "asOf": int(found[-1]["date"][:4]), "location": place,
            "website": ((info or {}).get(cid) or {}).get("website") or "",
            "page": c["pageUrl"], "rounds": rows, "sources": ["techeu"],
            "events": [[str(c["founded"]), "founded", "Founded", None, c["pageUrl"]]] if c.get("founded") else [],
        })
        ends = sorted(event for event, _ in exited.pop(cid, []))
        if ends:
            out[-1]["events"] += ends
            out[-1]["status"], out[-1]["asOf"] = ends[-1][1], int(ends[-1][0][:4])
    # Exits of companies with no rounds here can still tell us what became of a startup from another source,
    # so they are kept, but main.py only merges them and never shows them on their own.
    for cid, found in exited.items():
        ends = sorted(event for event, _ in found)
        c = found[0][1]
        out.append({
            "id": f"te-{cid[:13].lower()}", "name": c["name"], "about": "", "industry": "Other", "status": ends[-1][1],
            "asOf": int(ends[-1][0][:4]), "location": COUNTRY.get(c["country"], c["country"] or ""), "website": "",
            "page": c["pageUrl"], "rounds": [], "sources": ["techeu"], "events": ends,
        })
    # Ids keep only the first 13 characters of Tech.eu's, for short links; stop rather than merge two companies.
    assert len({c["id"] for c in out}) == len(out), "Two Tech.eu companies share a short id"
    return out


if __name__ == "__main__":
    download(ROUNDS, "rounds")
    download(EXITS, "exits")
    download_companies(COMPANIES)
    rounds, exits = ({r["id"]: r for line in path.read_text().splitlines() for r in json.loads(line)["data"]}
                     for path in (ROUNDS, EXITS))
    # Biggest raisers first: their pages are the ones people open. Pass a number to read more than 1,500.
    size = defaultdict(float)
    for r in rounds.values():
        size[r["company"]["id"]] += r["amountEur"] or 0
    fill_details(sorted(size, key=size.get, reverse=True), int(sys.argv[1]) if len(sys.argv) > 1 else 1500)
    # Later pages hold newer versions of a company, so they win.
    info = {c["id"]: c for line in COMPANIES.read_text().splitlines() for c in json.loads(line)["data"]}
    info |= {c["id"]: c for c in map(json.loads, DETAILS.read_text().splitlines())} if DETAILS.exists() else {}
    found = companies(rounds.values(), dollars_per_euro(), exits.values(), info)
    out = DATA / "techeu.json.gz"
    out.write_bytes(gzip.compress(json.dumps(found, separators=(",", ":")).encode(), 9, mtime=0))
    raised = sum(r[2] or 0 for c in found for r in c["rounds"])
    print(f"{len(rounds):,} rounds, {len(exits):,} exits, {len(found):,} companies, ${raised / 1e9:,.0f}B, {out.stat().st_size / 1e6:.1f} MB")

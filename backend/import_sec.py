"""Builds data/sec.json.gz: young US companies raising money privately, from SEC Form D filings.

Run: python import_sec.py   (after download_sec.py)

Form D is the notice a US company files within 15 days of first selling shares in a private round.
Most filings are investment funds and property deals, so only young companies in startup industries,
selling shares, options or SAFEs, are kept. Each round is counted once: amendments repeat its total.
"""
import csv
import gzip
import io
import json
import re
import zipfile
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime

from main import DATA

FOLDER = DATA / "raw" / "sec"
INDUSTRIES = {
    "Other Technology": "Technology", "Computers": "Technology", "Telecommunications": "Telecommunications",
    "Biotechnology": "Biotech", "Pharmaceuticals": "Pharmaceuticals", "Other Health Care": "Healthcare",
    "Business Services": "Business services", "Manufacturing": "Manufacturing", "Energy Conservation": "Clean energy",
    "Environmental Services": "Environment", "Agriculture": "Agriculture",
}
ENTITIES = {"Corporation", "Limited Liability Company"}
STATES = set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND "
             "OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split())
SMALLEST = 250_000  # in total: below this, most filers are small local businesses
# Amounts are self-reported, and some filings claim billions from one investor or with a $1M minimum ticket.
# Real large rounds list many investors and no such minimum, so a large round must look like one to count.
LARGE = 100_000_000
# Investment vehicles that file under a startup industry anyway.
VEHICLE = re.compile(r"\b(fund|funds|spv|feeder|a series of|series [a-z0-9]+ of|investors|investment|reit|trust|"
                     r"properties|holdings? (lp|llc)|capital partners|co-?invest)\b", re.I)


def iso(text):
    """Filing dates are '30-SEP-2026' in newer files and '2008-09-30 12:09:34' in older ones."""
    return text[:10] if text[:4].isdigit() else datetime.strptime(text, "%d-%b-%Y").date().isoformat()


def read(path):
    """The filings in one quarterly file that might be a startup's round."""
    csv.field_size_limit(10**9)
    with zipfile.ZipFile(path) as z:
        names = {n.rsplit("/", 1)[-1].upper(): n for n in z.namelist()}

        def table(name):
            return csv.DictReader(io.TextIOWrapper(z.open(names[name]), "utf-8", errors="replace"),
                                  delimiter="\t", quoting=csv.QUOTE_NONE)

        issuers = {r["ACCESSIONNUMBER"]: r for r in table("ISSUERS.TSV") if r["IS_PRIMARYISSUER_FLAG"] == "YES"}
        filed = {r["ACCESSIONNUMBER"]: r["FILING_DATE"] for r in table("FORMDSUBMISSION.TSV")}
        out = []
        for o in table("OFFERING.TSV"):
            i = issuers.get(o["ACCESSIONNUMBER"])
            shares = "true" in (o["ISEQUITYTYPE"], o["ISOPTIONTOACQUIRETYPE"], o["ISOTHERTYPE"])
            if (not i or o["INDUSTRYGROUPTYPE"] not in INDUSTRIES or i["ENTITYTYPE"] not in ENTITIES or not shares
                    or i["STATEORCOUNTRY"].strip() not in STATES
                    or o["ISPOOLEDINVESTMENTFUNDTYPE"] == "true" or o["ISBUSINESSCOMBINATIONTRANS"] == "true"
                    or VEHICLE.search(i["ENTITYNAME"])):
                continue
            try:
                sold = float(o["TOTALAMOUNTSOLD"])
            except ValueError:
                sold = 0
            day = iso(filed[o["ACCESSIONNUMBER"]])
            young = i["YEAROFINC_TIMESPAN_CHOICE"] in ("withinFiveYears", "yetToBeFormed")
            def number(key):
                try:
                    return float(o[key])
                except (KeyError, ValueError):
                    return 0

            out.append({
                "acc": o["ACCESSIONNUMBER"], "previous": o["PREVIOUSACCESSIONNUMBER"], "cik": i["CIK"].lstrip("0"),
                "name": i["ENTITYNAME"].strip(), "city": i["CITY"].strip(), "state": i["STATEORCOUNTRY"].strip(),
                "incorporated": int(i["YEAROFINC_VALUE_ENTERED"]) if i["YEAROFINC_VALUE_ENTERED"].isdigit() else None,
                "young": young, "industry": INDUSTRIES[o["INDUSTRYGROUPTYPE"]], "sold": sold, "filed": day,
                "investors": number("TOTALNUMBERALREADYINVESTED"), "minimum": number("MINIMUMINVESTMENTACCEPTED"),
                "first_sale": o["SALE_DATE"][:10] if re.match(r"\d{4}-\d\d-\d\d", o["SALE_DATE"]) else None,
            })
        return out


def tidy(name):
    """ACME ROBOTICS, INC. -> Acme Robotics, Inc. Mixed-case names are left as filed."""
    if name.upper() != name:
        return name
    return re.sub(r"[A-Za-z][A-Za-z']*", lambda m: m[0] if len(m[0]) <= 3 and m[0] in ("LLC", "AI", "USA") else m[0].capitalize(), name)


TODAY = datetime.now().date().isoformat()


def day_of(chain):
    """When a round's first sale happened, which filers sometimes mistype (one says 2112)."""
    return min((f["first_sale"] for f in chain if f["first_sale"]), default=chain[0]["filed"])


def companies(filings):
    by_acc = {f["acc"]: f for f in filings}

    def root(f):
        seen = set()
        while f["previous"] in by_acc and f["acc"] not in seen:
            seen.add(f["acc"])
            f = by_acc[f["previous"]]
        return f["acc"]

    rounds = defaultdict(list)
    for f in filings:
        rounds[root(f)].append(f)
    out = {}
    for chain in rounds.values():
        chain.sort(key=lambda f: f["filed"])
        latest, first = chain[-1], chain[0]
        c = out.setdefault(latest["cik"], {"filings": [], "young": False})
        c["young"] |= any(f["young"] for f in chain)
        c["filings"] += chain
        believable = latest["sold"] < LARGE or latest["investors"] >= 5 and latest["minimum"] < 1_000_000
        if latest["sold"] > 0 and believable and day_of(chain) <= TODAY:
            day = day_of(chain)
            link = f"https://www.sec.gov/Archives/edgar/data/{latest['cik']}/{latest['acc'].replace('-', '')}/"
            c.setdefault("rounds", []).append([day, "Private round (Form D)", round(latest["sold"]), link, []])
    result = []
    for cik, c in out.items():
        if not c["young"] or sum(r[2] for r in c.get("rounds", [])) < SMALLEST:
            continue
        last = max(c["filings"], key=lambda f: f["filed"])
        years = [f["incorporated"] for f in c["filings"] if f["incorporated"]]
        result.append({
            "id": f"sec-{cik}", "name": tidy(last["name"]), "about": "", "industry": last["industry"],
            # A filing shows the company was raising then, not that it still exists or is still private:
            # listed companies file Form D for private sales too.
            "status": "unknown", "asOf": int(last["filed"][:4]),
            "location": f"{last['city'].title()}, {last['state']}, USA" if len(last["state"]) == 2 else "",
            "website": "", "incorporated": min(years) if years else None,
            "page": "", "filed": last["filed"],
            "filings": f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={cik}&type=D",
            "rounds": sorted(c["rounds"]), "events": [], "sources": ["sec"],
        })
    return result


if __name__ == "__main__":
    files = sorted(FOLDER.glob("*.zip"))
    with ProcessPoolExecutor(4) as pool:
        filings = [f for part in pool.map(read, files) for f in part]
    found = companies(filings)
    out = DATA / "sec.json.gz"
    out.write_bytes(gzip.compress(json.dumps(found, separators=(",", ":")).encode(), 9, mtime=0))
    raised = sum(r[2] for c in found for r in c["rounds"])
    print(f"{len(files)} files, {len(filings):,} filings kept, {len(found):,} companies, ${raised / 1e9:,.0f}B, "
          f"{out.stat().st_size / 1e6:.1f} MB")

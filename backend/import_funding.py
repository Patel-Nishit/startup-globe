"""Builds data/funding.json.gz: funded startups beyond Y Combinator, with their rounds.

Run: python import_funding.py   (downloads into data/raw what is not there yet)

Sources, all reusable with credit:
  Crunchbase 2013 Snapshot, (c) 2013, CC BY 4.0: rounds up to December 2013, worldwide
  Value Add VC funding dataset, CC BY 4.0: rounds from 2018, mostly 2026
  Wikipedia, List of unicorn startup companies, CC BY-SA 4.0: valuations
  Wikidata, CC0: headquarters for the last two, and what became of the Crunchbase companies
"""
import csv
import gzip
import html
import io
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

from main import DATA, fold

RAW = DATA / "raw"
AGENT = {"User-Agent": "startup-globe/1.0", "Accept": "application/json, */*"}
csv.field_size_limit(10**9)

CB_STATUS = {"acquired": "acquired", "closed": "closed", "ipo": "listed"}  # "operating" in 2013 says nothing about today
CB_INDUSTRY = {
    "games_video": "Games and video", "network_hosting": "Hosting", "public_relations": "PR and marketing",
    "photo_video": "Photo and video", "real_estate": "Real estate", "ecommerce": "E-commerce", "web": "Consumer web",
    "biotech": "Biotech", "cleantech": "Clean energy", "finance": "Fintech", "": "Other",
}
CB_ROUND = {
    "angel": "Angel or seed", "venture": "Venture", "series-a": "Series A", "series-b": "Series B",
    "series-c+": "Series C or later", "private-equity": "Private equity", "crowdfunding": "Crowdfunding",
    "other": "Debt, grant or other",
}
# Typed into the snapshot as billions; the article it cites describes a small equity round.
CB_WRONG_ROUNDS = {("sigmacare", "2013-07-29")}

# Already on a stock exchange when these rounds were announced, so not startup funding.
NOT_STARTUPS = {"SK Hynix", "Meta", "CoreWeave", "IREN", "Kioxia", "Allbirds", "iSpecimen", "SharonAI Holdings"}
# On the unicorn list, but another company of the same name is in the 2013 snapshot.
NOT_IN_CRUNCHBASE = {"symphony", "bolt", "lucidsoftware", "lydia", "slice", "hailo", "rampholdings"}

# Value Add VC gives names only, and about half of its names that match a Y Combinator
# company belong to a different one. These were checked by hand against both descriptions.
SAME_AS_YC = {
    "Multiply Labs", "Relativity Space", "Flock Safety", "Brex", "Stripe", "Bland AI", "Tractian", "Taktile",
    "GrubMarket", "Replit", "Whatnot", "Supabase", "Legora", "Kalshi", "Corgi", "Array Labs", "Stoke Space",
    "AfterQuery", "Ollama", "Emergent", "Alpaca", "Bunkerhill Health", "Candid Health", "Blacksmith", "Starcloud",
    "TRM Labs", "Altay Therapeutics", "Angle Health", "Firecrawl", "Hubble Network", "Jeeves", "Halluminate", "Flai",
    "Vitalize", "WhiteLab Genomics", "Meticulous", "Infisical", "Vera Health", "Reflex", "Readily",
    # On the unicorn list, without a website to match by:
    "Sift", "Fivetran", "Webflow", "Checkr", "Razorpay", "Xendit", "Go1", "Astranis", "Rappi", "Flutterwave",
    "Rippling", "Faire", "Vanta", "Substack", "OpenSea", "Ajaib", "Deel", "Airbyte", "Slash", "HappyRobot",
}
# Value Add VC companies whose Wikidata entry is the right company, also checked by hand.
PLACE_BY_NAME = {
    "Anthropic", "DeepSeek", "Moonshot AI", "Reflection AI", "CesiumAstro", "True Anomaly", "Impulse Space",
    "ThreatLocker", "Multiverse Computing", "Zoox", "Decart", "Upwind Security", "Black Forest Labs", "Hugging Face",
    "Sakana AI", "CodeRabbit", "Quantifind", "Spiko", "Stability AI", "Kairos Power", "K Health", "Patronus AI",
    "Opentrons Labworks", "Phia", "Matternet", "Gravitics", "Wealthsimple", "Hex", "Hootsuite", "Life Biosciences",
}
# Headquarters Wikidata lacks or gives as a state, street or country. Entered by hand, city level.
PLACES = {
    "Waymo": "Mountain View, CA, USA", "xAI": "Palo Alto, CA, USA", "Crusoe": "San Francisco, CA, USA",
    "Cursor": "San Francisco, CA, USA", "Thinking Machines": "San Francisco, CA, USA",
    "Baseten": "San Francisco, CA, USA", "Sierra": "San Francisco, CA, USA", "Fal": "San Francisco, CA, USA",
    "Mercor": "San Francisco, CA, USA", "Physical Intelligence": "San Francisco, CA, USA",
    "Bedrock Robotics": "San Francisco, CA, USA", "Skild AI": "Pittsburgh, PA, USA", "Positron AI": "Reno, NV, USA",
    "Base Power": "Austin, TX, USA", "Suno": "Cambridge, MA, USA", "Oxide Computer": "Emeryville, CA, USA",
    "G42": "Abu Dhabi, United Arab Emirates", "Neko Health": "Stockholm, Sweden", "Oura": "Oulu, Finland",
    "Anduril Industries": "Costa Mesa, CA, USA", "Epic Games": "Cary, NC, USA", "Monzo": "London, United Kingdom",
    "Chainalysis": "New York City, NY, USA", "Morning Consult": "Washington, DC, USA", "Shein": "Singapore, Singapore",
}


def fetch(url, data=None):
    body = urllib.parse.urlencode(data).encode() if data else None
    for wait in (10, 30, 60, None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, body, AGENT), timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or wait is None:
                raise
            time.sleep(max(wait, int(e.headers.get("Retry-After") or 0)))


def raw(name, make):
    """The saved copy of a download, made on first use."""
    path = RAW / name
    if not path.exists():
        RAW.mkdir(parents=True, exist_ok=True)
        content = make()
        path.write_bytes(content)
    return path


def domain(url):
    host = urlparse(url if "//" in url else f"//{url}").hostname or ""
    return host.removeprefix("www.")


def plain(name):
    """A name reduced for comparing: no accents, punctuation or company suffix."""
    name = re.sub(r"\b(inc|llc|ltd|corp|co|gmbh|technologies|labs)\b\.?", "", fold(name))
    return re.sub(r"[^\w]", "", name) or fold(name)


def squash(name):
    return fold(name).replace(" ", "")


def same_name(a, b):
    a, b = plain(a), plain(b)
    return min(len(a), len(b)) > 2 and (a.startswith(b) or b.startswith(a))


def later():
    """What Wikidata says became of companies, by Crunchbase id: listings, buyers, closures."""
    queries = {
        "listed": """SELECT ?id ?c ?l ?ticker ?from ?to WHERE { ?c wdt:P2088 ?id; p:P414 ?s. ?s ps:P414 ?x.
            ?x rdfs:label ?l. FILTER(LANG(?l) = "en") OPTIONAL { ?s pq:P249 ?ticker }
            OPTIONAL { ?s pq:P580 ?from } OPTIONAL { ?s pq:P582 ?to } }""",
        "acquired": """SELECT ?id ?c ?l ?from ?to WHERE { ?c wdt:P2088 ?id; p:P749 ?s. ?s ps:P749 ?x; pq:P580 ?from.
            ?x rdfs:label ?l. FILTER(LANG(?l) = "en") OPTIONAL { ?s pq:P582 ?to } }""",
        "closed": "SELECT ?id ?c ?from WHERE { ?c wdt:P2088 ?id; wdt:P576 ?from }",
    }
    out = defaultdict(lambda: defaultdict(list))
    for kind, query in queries.items():
        saved = raw(f"wikidata-{kind}.json", lambda: fetch(
            "https://query.wikidata.org/sparql", {"format": "json", "query": query}))
        for row in json.loads(saved.read_bytes())["results"]["bindings"]:
            row = {k: v["value"] for k, v in row.items()}
            out[row["id"]][kind].append(row)
    return out


def update_status(c, known):
    """Applies what happened after the 2013 snapshot. Older or undated claims do not override it."""
    def recent(kind):
        rows = [r for r in known.get(kind, []) if r.get("from", "")[:4] >= "2013" and r["from"][:1].isdigit()]
        return sorted(rows, key=lambda r: r["from"])

    # A parent with the company's own name is its holding company, not a buyer.
    bought = [r for r in recent("acquired") if "to" not in r and not same_name(r["l"], c["name"])]
    noted = {e[0][:4] for e in c["events"] if e[1] == "listed"}
    listings = recent("listed")
    ended = recent("closed")
    events = [[r["from"][:10], "listed", f"Listed on {r['l']}" + (f" as {r['ticker']}" if r.get("ticker") else ""),
               None, r["c"]] for r in listings if r["from"][:4] not in noted]
    events += [[r["from"][:10], "acquired", f"Became part of {r['l']}", None, r["c"]] for r in bought]
    events += [[r["from"][:10], "closed", "Stopped operating as its own company", None, r["c"]] for r in ended[-1:]]
    if not events and not listings:
        return
    trading = [r for r in listings if "to" not in r]
    last_listing = trading[-1]["from"] if trading else ""
    if bought and bought[-1]["from"] >= last_listing:
        c["status"] = "acquired"
    elif ended and ended[-1]["from"] >= last_listing:
        if c["status"] != "acquired":  # a bought company is often wound up later
            c["status"] = "closed"
    elif trading:
        c["status"] = "listed"
    else:
        c["status"] = "unknown"  # it left the exchange, and nothing says why
    if c["status"] != "unknown":
        c.pop("asOf", None)
    c["events"] = sorted(c["events"] + events, key=lambda e: e[0])
    c["sources"].append("wikidata")


def shorten(text, size):
    """Plain text cut at the last full sentence, or word, that fits."""
    text = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())
    if len(text) <= size:
        return text
    cut = text[:size]
    stop = cut.rfind(". ")
    return cut[:stop + 1] if stop > size / 3 else cut.rsplit(" ", 1)[0] + "…"


def crunchbase():
    path = raw("crunchbase-2013.zip", lambda: fetch(
        "https://www.kaggle.com/api/v1/datasets/download/justinas/startup-investments"))
    iso3 = {}
    for line in (DATA / "countryInfo.txt").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            cols = line.split("\t")
            iso3[cols[1]] = "USA" if cols[1] == "USA" else cols[4]
    with zipfile.ZipFile(path) as z:
        def table(name):
            return csv.DictReader(io.TextIOWrapper(z.open(f"{name}.csv"), "utf-8"))

        def link(row):
            return row["source_url"] if row["source_url"].startswith("http") else None

        names, people = {}, {}
        for o in table("objects"):
            (people if o["entity_type"] == "Person" else names)[o["id"]] = o["name"]
        backers = defaultdict(list)
        for i in table("investments"):
            who = names.get(i["investor_object_id"]) or people.get(i["investor_object_id"])
            if who and who not in backers[i["funding_round_id"]]:
                backers[i["funding_round_id"]].append(who)
        founders = defaultdict(list)
        for p in table("relationships"):
            who = people.get(p["person_object_id"])
            company = p["relationship_object_id"]
            if who and re.search(r"\bco-?founder|\bfounder|founding partner", p["title"], re.I):
                if who not in founders[company]:
                    founders[company].append(who)
        events = defaultdict(list)
        for a in table("acquisitions"):
            if a["acquired_at"] and names.get(a["acquiring_object_id"]):
                usd = round(float(a["price_amount"] or 0)) if a["price_currency_code"] == "USD" else 0
                events[a["acquired_object_id"]].append(
                    [a["acquired_at"], "acquired", f"Acquired by {names[a['acquiring_object_id']]}", usd or None, link(a)])
        for m in table("milestones"):
            if m["milestone_at"] and m["description"]:
                events[m["object_id"]].append(
                    [m["milestone_at"], "news", shorten(m["description"], 200), None, link(m)])
        listed = {}
        for i in table("ipos"):
            if i["public_at"]:
                listed[i["object_id"]] = i["public_at"]
                ticker = f" as {i['stock_symbol']}" if i["stock_symbol"] else ""
                events[i["object_id"]].append([i["public_at"], "listed", f"Listed{ticker}", None, link(i)])
        since = later()
        rounds = defaultdict(list)
        for r in table("funding_rounds"):
            day = r["funded_at"]
            if day < "1995" or r["funding_round_type"] == "post-ipo" or day >= listed.get(r["object_id"], "9"):
                continue  # money raised after listing is not startup funding
            usd = round(float(r["raised_amount_usd"] or 0)) or None
            rounds[r["object_id"]].append(
                [day, CB_ROUND[r["funding_round_type"]], usd, link(r), backers[r["funding_round_id"]]])
        for c in table("objects"):
            money = [r for r in rounds[c["id"]] if (c["normalized_name"], r[0]) not in CB_WRONG_ROUNDS]
            total = sum(r[2] or 0 for r in money)
            founded = c["founded_at"][:4]
            if c["entity_type"] != "Company" or not total:
                continue
            # Old corporations, and large bodies with no founding date (telecoms, universities), are not startups.
            if founded and founded < "1995" or not founded and total > 2e8 or "University" in c["name"]:
                continue
            about = c["description"] or c["short_description"] or re.split(r"(?<=\.)\s", c["overview"])[0]
            place = [c["city"], c["state_code"] if c["country_code"] == "USA" else "", iso3.get(c["country_code"], "")]
            story = events[c["id"]]
            if c["founded_at"]:
                story.append([c["founded_at"], "founded", "Founded", None, None])
            if c["closed_at"]:
                story.append([c["closed_at"], "closed", "Closed", None, None])
            startup = {
                "id": f"cb-{c['entity_id']}",
                "name": c["name"],
                "about": " ".join(about.split())[:220],
                "industry": CB_INDUSTRY.get(c["category_code"], c["category_code"].capitalize()),
                "status": CB_STATUS.get(c["status"], "unknown"),
                "asOf": 2013,
                "location": ", ".join(p for p in place if p) if c["city"] else "",
                "website": c["homepage_url"],
                "rounds": sorted(money, key=lambda r: r[0]),
                "events": sorted(story, key=lambda e: e[0]),
                "founders": founders[c["id"]][:8],
                "story": shorten(c["overview"], 700),
                "sources": ["crunchbase"],
            }
            update_status(startup, since.get(c["permalink"].rsplit("/", 1)[-1], {}))
            yield startup


def wikidata(values):
    """Headquarters and website for each ?key bound by a SPARQL VALUES clause."""
    query = """SELECT ?key ?c ?h ?cc ?d ?w WHERE { hint:Query hint:optimizer "None" . %s
      ?c p:P159/ps:P159 ?hq. ?hq wdt:P17/wdt:P297 ?cc; rdfs:label ?h. FILTER(LANG(?h) = "en")
      OPTIONAL { ?c wdt:P571 ?d } OPTIONAL { ?c wdt:P856 ?w } }""" % values
    found = json.loads(fetch("https://query.wikidata.org/sparql", {"format": "json", "query": query}))
    return [{k: v["value"] for k, v in row.items()} for row in found["results"]["bindings"]]


def chunks(items, size):
    return [items[i:i + size] for i in range(0, len(items), size)]


def country_names():
    rows = (DATA / "countryInfo.txt").read_text(encoding="utf-8").splitlines()
    return {r.split("\t")[0]: r.split("\t")[4] for r in rows if r and not r.startswith("#")}


def unicorns():
    path = raw("unicorns.json", lambda: fetch("https://en.wikipedia.org/w/api.php", {
        "action": "parse", "page": "List_of_unicorn_startup_companies", "prop": "wikitext", "format": "json"}))
    text = json.loads(path.read_bytes())["parse"]["wikitext"]["*"]
    text = text[text.index("==List=="):text.index("== Former unicorns")]
    found = {}
    for row in re.split(r"\n\|-[^\n]*\n", text)[1:]:
        row = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", row, flags=re.S)
        cells = [c.strip() for c in re.split(r"\n\|", "\n" + row.strip())[1:]]
        link = re.search(r"\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]", cells[0]) if len(cells) >= 5 else None
        value = re.match(r"[\d.,]+", cells[1]) if link else None
        if not value:
            continue
        year = re.search(r"20\d\d", cells[2])
        industry = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", cells[3])
        found[link[1].strip()] = {
            "name": (link[2] or re.sub(r" \(.*\)$", "", link[1])).strip(),
            "valuation": [round(float(value[0].replace(",", "")) * 1e9), year and int(year[0])],
            "industry": re.split(r"[,/<]", industry)[0].strip().capitalize() or "Other",
            "country": fold(cells[4]),
        }

    def lookup():
        item = {}
        for part in chunks(sorted(found), 50):
            q = json.loads(fetch("https://en.wikipedia.org/w/api.php", {
                "action": "query", "prop": "pageprops", "ppprop": "wikibase_item", "redirects": 1,
                "format": "json", "titles": "|".join(part)}))["query"]
            came_from = defaultdict(list)
            for hop in q.get("normalized", []) + q.get("redirects", []):
                came_from[hop["to"]].append(hop["from"])
            for page in q["pages"].values():
                todo = [page["title"]] if "wikibase_item" in page.get("pageprops", {}) else []
                while todo:
                    title = todo.pop()
                    item[title] = page["pageprops"]["wikibase_item"]
                    todo += came_from[title]
            time.sleep(2)
        rows = []
        for part in chunks(sorted({item[t] for t in found if t in item}), 200):
            rows += wikidata("VALUES ?c { %s } BIND(?c AS ?key)" % " ".join(f"wd:{q}" for q in part))
            time.sleep(2)
        return json.dumps({"item": item, "rows": rows}).encode()

    known = json.loads(raw("unicorn-places.json", lookup).read_bytes())
    place = {row["c"].rsplit("/", 1)[1]: row for row in reversed(known["rows"])}
    names = country_names()
    seen = set()
    for title, u in found.items():
        item = known["item"].get(title, title)
        if item in seen:
            continue
        seen.add(item)
        row = place.get(item, {})
        # A link to a namesake shows up as a headquarters in another country.
        # Alchemy's link leads to a film company in the right country.
        if row and (u["name"] == "Alchemy" or fold(names[row["cc"]]) not in u["country"].replace("usa", "united states")):
            row = {}
        del u["country"]
        if u["name"] in SAME_AS_YC:
            u["yc"] = u["name"]
        yield u | {
            "id": "wp-" + re.sub(r"\W+", "-", title),
            "about": "",
            "status": "operating",
            "location": PLACES.get(u["name"]) or (f"{row['h']}, {names[row['cc']]}" if row else ""),
            "website": site(row.get("w")),
            "page": "https://en.wikipedia.org/wiki/" + urllib.parse.quote(title.replace(" ", "_")),
            "rounds": [],
            "sources": ["wikipedia"],
        }


def value_add_vc():
    path = raw("valueaddvc.csv", lambda: fetch("https://valueaddvc.com/data/valueaddvc-funding-rounds.csv"))
    companies = {}
    with path.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["company"] in NOT_STARTUPS:
                continue
            c = companies.setdefault(r["company"], {
                "id": "va-" + re.sub(r"\W+", "-", r["company"].lower()), "name": r["company"], "about": "",
                "industry": "Other", "status": "operating", "location": PLACES.get(r["company"], ""), "website": "", "rounds": [],
                "sources": ["valueaddvc"],
            })
            stage = r["stage_as_reported"]
            stage = stage[:1].upper() + stage[1:] if stage.lower() not in ("", "undisclosed") else "Round"
            usd = round(float(r["amount_usd_m"]) * 1e6) if r["amount_usd_m"] else None
            backers = [n.strip() for n in r["lead_investors"].split(";") if n.strip()]
            c["rounds"].append([r["announced"], stage, usd, r["source_url"], backers])
            if r["post_money_usd_m"]:
                c["valuation"] = [round(float(r["post_money_usd_m"]) * 1e6), int(r["announced"][:4])]

    def lookup():
        rows = []
        for part in chunks(sorted(PLACE_BY_NAME), 40):
            labels = " ".join(json.dumps(n, ensure_ascii=False) + "@en" for n in part)
            rows += wikidata("VALUES ?key { %s } ?c rdfs:label ?key." % labels)
            time.sleep(2)
        return json.dumps(rows).encode()

    matches = defaultdict(dict)
    for row in json.loads(raw("valueaddvc-places.json", lookup).read_bytes()):
        matches[row["key"]][row["c"]] = row
    names = country_names()
    for name, c in companies.items():
        c["rounds"] = without_repeats(c["rounds"])
        if name in PLACE_BY_NAME and matches[name]:
            row = next(iter(matches[name].values()))
            c |= {"location": f"{row['h']}, {names[row['cc']]}", "website": site(row.get("w"))}
        if name in SAME_AS_YC:
            c["yc"] = name
        yield c


def site(url):
    """Only the host: Wikidata links often point at one country's page or carry tracking codes."""
    return f"https://{urlparse(url).netloc}" if url else ""


def without_repeats(rounds):
    """Drops a raise listed twice: as the regulator's filing and again when the press wrote about it."""
    kept = []
    for r in sorted(rounds, key=lambda r: r[0]):
        for i, k in enumerate(kept):
            days = (as_date(r[0]) - as_date(k[0])).days
            alike = r[2] and k[2] and min(r[2], k[2]) / max(r[2], k[2])
            filing = "sec.gov" in (r[3] or "") + (k[3] or "")
            if alike and (alike > 0.75 and days < 120 and filing or alike > 0.9 and days < 45):
                kept[i] = k if k[1] != "Round" else r
                break
        else:
            kept.append(r)
    return kept


def as_date(text):
    return date.fromisoformat((text + "-01-01")[:10])


def merge(into, other):
    into["rounds"] = sorted(into["rounds"] + other["rounds"], key=lambda r: r[0])
    into["sources"] += [x for x in other["sources"] if x not in into["sources"]]
    for key in ("about", "location", "website", "page", "valuation", "yc", "events", "founders", "story"):
        if not into.get(key) and other.get(key):
            into[key] = other[key]
    if into["industry"] == "Other":
        into["industry"] = other["industry"]


def collect():
    recent = list(unicorns())
    by_name = {plain(c["name"]): c for c in recent}
    for c in value_add_vc():
        # A name on the unicorn list is well known enough to be the company in the news.
        if plain(c["name"]) in by_name:
            merge(by_name[plain(c["name"])], c)
        else:
            recent.append(c)
    by_domain = {domain(c["website"]): c for c in recent if c["website"]}
    listed = {squash(c["name"]): c for c in recent if "wikipedia" in c["sources"]}
    for c in crunchbase():
        match = None if squash(c["name"]) in NOT_IN_CRUNCHBASE else by_domain.get(domain(c["website"]))
        if not match or not same_name(match["name"], c["name"]):
            match = None if squash(c["name"]) in NOT_IN_CRUNCHBASE else listed.get(squash(c["name"]))
        if match:
            merge(match, c)
        else:
            recent.append(c)
    return recent


if __name__ == "__main__":
    startups = collect()
    for s in startups:
        s["domain"] = domain(s["website"])
    out = DATA / "funding.json.gz"
    out.write_bytes(gzip.compress(json.dumps(startups, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
    raised = sum(r[2] or 0 for s in startups for r in s["rounds"])
    print(f"{len(startups):,} startups, ${raised / 1e9:,.0f}B raised, {out.stat().st_size / 1e6:.1f} MB")
    print(Counter("+".join(sorted(s["sources"])) for s in startups))

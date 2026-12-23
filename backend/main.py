"""Serves funded startups, each placed in a city, with the money they raised."""
import csv
import gzip
import io
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import unicodedata
import urllib.request
import zipfile
import zlib
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import date
from functools import cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.gzip import GZipMiddleware

def read_env(path=Path(__file__).parent / ".env"):
    """KEY=value lines from backend/.env. A variable already set in the shell wins."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, _, value = line.partition("=")
            if key.strip() and not key.lstrip().startswith("#") and value.strip():
                os.environ.setdefault(key.strip(), value.strip().strip("'\""))


read_env()

import logos  # noqa: E402  (after read_env, so every module sees the settings)
from submissions import Idea, Submission, add, add_idea, ideas, apply, approved, domain, listing, note, review, too_many, website_checks

DATA = Path(__file__).parent / "data"
COMPANIES = DATA / "companies.json"
SOURCE = "https://yc-oss.github.io/api/companies/all.json"
DAY = 86400

STATUS = {"Active": "operating", "Public": "listed", "Acquired": "acquired", "Inactive": "closed"}
# Country names YC writes differently from GeoNames.
COUNTRY_ALIASES = {"usa": "US", "czechia": "CZ", "turkey": "TR", "netherlands": "NL"}


def fold(text):
    text = unicodedata.normalize("NFKD", text)
    return "".join(c for c in text if not unicodedata.combining(c)).casefold().strip()


@cache
def countries():
    """Folded country name -> (ISO code, display name)."""
    out = {}
    for line in (DATA / "countryInfo.txt").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            cols = line.split("\t")
            out[fold(cols[4])] = (cols[0], cols[4])
    by_code = {code: (code, name) for code, name in out.values()}
    return out | {alias: by_code[code] for alias, code in COUNTRY_ALIASES.items()}


@cache
def gazetteer():
    """(country code, folded city name) -> cities, official names first, then largest."""
    found = {}
    with zipfile.ZipFile(DATA / "cities5000.zip") as z, z.open("cities5000.txt") as f:
        for r in csv.reader(io.TextIOWrapper(f, "utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE):
            city = {"id": r[0], "name": r[1], "lat": float(r[4]), "lng": float(r[5]),
                    "admin": r[10], "pop": int(r[14])}
            official = {fold(r[1]), fold(r[2])}
            for name in official | {fold(n) for n in r[3].split(",") if n}:
                found.setdefault((r[8], name), []).append((name in official, city["pop"], city))
    return {k: [c for *_, c in sorted(v, key=lambda t: t[:2], reverse=True)] for k, v in found.items()}


@cache
def geocode(locations):
    """First place in 'City, Region, Country; ...' that names a known city, else None."""
    for place in locations.split(";"):
        parts = [p.strip() for p in place.split(",")]
        country = countries().get(fold(parts[-1]))
        if not country:
            continue
        matches = gazetteer().get((country[0], fold(parts[0])), [])
        if country[0] == "US" and len(parts) == 3:
            matches = [c for c in matches if c["admin"] == parts[1]]
        if matches:
            return matches[0] | {"country": country[1]}
    return None


@cache
def funding():
    """Funded startups from import_funding.py, or none if it has not been run."""
    path = DATA / "funding.json.gz"
    return json.loads(gzip.decompress(path.read_bytes())) if path.exists() else []


@cache
def sec():
    """Young US companies from SEC Form D filings (import_sec.py), or none if it has not been run."""
    path = DATA / "sec.json.gz"
    return json.loads(gzip.decompress(path.read_bytes())) if path.exists() else []


@cache
def techeu():
    """European startups from the Tech.eu Funding Explorer (import_techeu.py), or none if it has not been run."""
    path = DATA / "techeu.json.gz"
    return json.loads(gzip.decompress(path.read_bytes())) if path.exists() else []


LEGAL = r"\b(inc|incorporated|corp|corporation|co|company|llc|ltd|limited|holdings?|technologies|technology|labs|the)\b"
# European company forms, only at the end of a name: "Kleiner GmbH" is Kleiner, "AB InBev" stays.
FORM = r"[\s,]+(gmbh|ag|sa|sas|sarl|bv|b\.v\.|nv|ab|oy|oyj|as|asa|aps|srl|spa|plc|se|ug|kg|sl)\.?\s*$"
# Words that only qualify a name when they stand apart: "Harvey AI" is Harvey, but "X.AI" is not X.
QUALIFIER = r"\s(ai|business|systems|software|hq)\b"


def bare(name):
    """'Stripe, Inc.' and 'STRIPE' -> 'stripe', for comparing names from different sources."""
    plain = re.sub(FORM, "", fold(name))
    return re.sub(r"[^a-z0-9]", "", re.sub(QUALIFIER, "", re.sub(LEGAL, "", plain))) or fold(name)


def founded(s):
    found = [year_of(e[0]) for e in s.get("events", []) if e[1] == "founded"]
    return found[0] if found else year_of(s.get("batch"))


def region(place):
    """Two companies with the same name are one only in the same country, and in the US the same state."""
    return place["country"], place["admin"] if place["country"] == "United States" else ""


def where(location):
    """The city, or failing that a country named alone ("Germany"), for matching companies by place."""
    place = geocode(location)
    if place or not location:
        return place
    country = countries().get(fold(location.split(",")[-1]))
    return {"country": country[1], "admin": ""} if country else None


def add_found(details, found_elsewhere, source):
    """Adds rounds from another source to the startups they belong to, and the rest as startups of their own."""
    known, placeless, anywhere = defaultdict(list), defaultdict(list), defaultdict(list)
    for s in details.values():
        anywhere[bare(s["name"])].append(s)
        place = where(s["location"])
        if place:
            known[bare(s["name"]), region(place)].append(s)
        else:
            placeless[bare(s["name"])].append(s)
    for f in found_elsewhere:
        place = where(f["location"])
        found = known.get((bare(f["name"]), region(place)), []) if place else []
        # Entries without a location are mostly well-known companies from Wikipedia and Value Add VC.
        # Matching on name alone is safe only for a company large enough to be that one.
        if not found and sum(r[2] or 0 for r in f["rounds"]) >= 20_000_000:
            found = placeless.get(bare(f["name"]), [])
        # A company this large with a name nobody else has is the same one, even when sources disagree on
        # its home (Spotify: Luxembourg in Crunchbase, Stockholm in Tech.eu).
        if not found and sum(r[2] or 0 for r in f["rounds"]) >= 100_000_000:
            found = anywhere.get(bare(f["name"]), [])
        s = found[0] if len(found) == 1 else None
        # Same name and place but founded years apart: another company.
        year = f.get("incorporated") or founded(f)
        # A round on nearly the same day outweighs sources that disagree on the founding year.
        same_round = s and any(abs((as_day(r[0]) - as_day(k[0])).days) <= 7 for r in f["rounds"] for k in s["rounds"])
        if s and year and founded(s) and abs(year - founded(s)) > 3 and not same_round:
            s = None
        if not s:
            # An exit alone, with no funding round, is not enough to list a company as a startup.
            if f["rounds"]:
                details[f["id"]] = {k: v for k, v in f.items() if k != "incorporated"}
            continue
        # An exit tells what became of a startup whose fate was not known.
        # Y Combinator's status is kept up to date, so an exit matched only by name never overrules it.
        if f["status"] in ("acquired", "listed") and (s["status"] == "unknown" or
                                                      (s["status"] == "operating" and "yc" not in s["sources"])):
            # An exit dated before the startup was founded belongs to another company of that name.
            ends = [e for e in f["events"] if e[1] == f["status"] and int(e[0][:4]) >= (founded(s) or 0)]
            if ends:
                s["events"] = sorted(s.get("events", []) + ends, key=lambda e: e[0])
                s["status"], s["asOf"] = f["status"], f["asOf"]
        # The same raise is often reported by several sources. Keep the one already there.
        # After a stock listing, money raised is no longer startup funding.
        reported = [as_day(r[0]) for r in s["rounds"]]
        listed = min((e[0] for e in s.get("events", []) if e[1] == "listed"), default="9999")
        s["rounds"] = sorted(s["rounds"] + [r for r in f["rounds"]
                                            if r[0] < listed
                                            and all(abs((as_day(r[0]) - d).days) > 90 for d in reported)],
                            key=lambda r: r[0])
        s["sources"] = s["sources"] + [source] * (source not in s["sources"])
        # Fill gaps only: an older source's description or website may be out of date, but it is not replaced.
        for key in ("about", "website"):
            s[key] = s.get(key) or f.get(key) or ""
        if source == "sec":
            s.setdefault("filings", f["filings"])
            s["filed"] = max(s.get("filed", ""), f["filed"])


def as_day(text):
    return date.fromisoformat((text + "-01-01")[:10])


def same_company(a, b):
    """Guards against a web address passing from one company to another."""
    a, b = (re.sub(r"\W", "", fold(n)) for n in (a, b))
    return min(len(a), len(b)) > 2 and (a.startswith(b) or b.startswith(a))


def year_of(text):
    found = re.search(r"\d{4}", text or "")
    return int(found[0]) if found else None


def slug(name):
    """'Sequoia Capital' -> 'sequoia-capital'. The frontend makes the same slug to link investor pages."""
    plain = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")


def stage(label):
    """'Series B extension' -> ['b']: seed (s), Series A (a), B (b), C or later (c). Unclear labels -> []."""
    label = fold(label or "")
    if re.search(r"pre-series a|seed|angel", label):
        return ["s"]
    found = re.search(r"series ([a-z])(?![a-z])", label)
    if found:
        return [found[1] if found[1] in "ab" else "c"]
    return ["c"] if re.search(r"growth|late", label) else []


@cache
def listings():
    """Stock listings from Wikidata by website (import_wikidata.py), or none if it has not been run."""
    path = DATA / "listed.json.gz"
    return json.loads(gzip.decompress(path.read_bytes())) if path.exists() else []


# About 16 sectors in place of the 200 labels the sources use ("AI", "Artificial intelligence", "Ai"...).
# First match wins, so narrow sectors come before broad ones.
SECTORS = [
    ("Other technology", r"^(technology|deeptech)$"),
    ("AI", r"\bai\b|artificial intelligence|machine learning"),
    ("Health and biotech", r"health|medic|biotech|pharma|wellness|neuro|fitness|cosmetic|beauty"),
    ("Fintech", r"fin|insur|crypto|blockchain|nft|accounting|payment|bank"),
    ("Energy and climate", r"energy|clean|environment|battery|solar|climate"),
    ("Space and defense", r"space|defen[cs]e"),
    ("Security", r"secur|identity|password|vpn"),
    ("Robotics and hardware", r"robot|hardware|semiconductor|electronic|3d printing|wearable|nanotech|quantum|mobile devices"),
    ("Transport", r"transport|automotive|self-driving|electric vehicle|car sharing|logistic|supply chain"),
    ("Food and agriculture", r"food|agri|meal|restaurant|coffee|kitchen|aquaculture"),
    ("Media and gaming", r"gam|media|music|video|photo|news|advertis|marketing|social|messaging|design|content"),
    ("Real estate", r"real estate|proptech|property|construction|architecture|interior|vacation rental"),
    ("Education", r"educ"),
    ("Shopping and consumer", r"commerce|retail|consumer|fashion|jewel|furniture|sport|travel|hospitality|marketplace|"
                              r"local|pets|cannabis|membership"),
    ("Industry", r"manufactur|industr|printing"),
    ("Software", r"software|saas|cloud|enterprise|analytics|data|b2b|crm|developer|hosting|search|internet|webops|"
                 r"business|hr|workforce|human resource|productivity|collaborat|consulting|legal|intellectual|"
                 r"management|operating system|platform|mobile|telecom"),
]
# shortcut: the largest startups no source gives a sector, named by hand; replace with a sourced sector when one exists.
KNOWN = {"Anthropic": "AI", "xAI": "AI", "DeepSeek": "AI", "Thinking Machines": "AI", "Cursor": "AI", "Lambda": "AI",
         "Baseten": "AI", "G42": "AI", "Sierra": "AI", "Fal": "AI", "Fractile": "AI", "Physical Intelligence": "AI",
         "Flapping Airplanes": "AI", "Crusoe": "AI", "Firmus": "AI", "Modal Labs": "Software", "Waymo": "Transport",
         "Shein": "Shopping and consumer", "Saronic": "Space and defense", "Quantum Systems": "Space and defense",
         "Castelion": "Space and defense", "CesiumAstro": "Space and defense", "Hadrian": "Industry",
         "Re:Build": "Industry", "Oura": "Health and biotech", "Neko Health": "Health and biotech",
         "1KOMMA5°": "Energy and climate", "Valar Atomics": "Energy and climate",
         "Commonwealth Fusion Systems": "Energy and climate", "Base Power": "Energy and climate",
         "True Anomaly": "Space and defense", "Zoox": "Transport", "Keyfactor": "Security",
         "Multiverse Computing": "Robotics and hardware"}


def sector(s):
    if s["name"] in KNOWN:
        return KNOWN[s["name"]]
    label = (s["industry"] or "").lower()
    found = next((name for name, pattern in SECTORS if re.search(pattern, label)), None)
    name = s["name"]
    return found or ("AI" if re.search(r"\bAI\b", name) else "Robotics and hardware" if "Robot" in name else "Other")


# Legal endings shown as plain names: "Robotic Research OpCo, LLC" is Robotic Research.
ENDING = r"[,\s]+(inc|llc|ltd|corp|corporation|co|opco|l\.?p|plc|gmbh|holdings?|limited)\.?$"


def plain_name(name):
    short = name
    while re.search(ENDING, short, re.I):
        short = re.sub(ENDING, "", short, flags=re.I)
    return short if len(short) > 1 else name


def same_raise(a, b):
    return bool(a[2]) and a[2] == b[2] and all(re.match(r"\d{4}", r[0] or "") for r in (a, b)) \
        and abs((as_day(a[0]) - as_day(b[0])).days) <= 3


def merge_twins(details):
    """Drops a second record of one company: same name and the same raise within three days (Viktor and VIKTOR)."""
    by_name = defaultdict(list)
    for s in details.values():
        by_name[bare(s["name"])].append(s)
    for group in (g for g in by_name.values() if len(g) > 1):
        kept = []
        for s in sorted(group, key=lambda s: -len(s["rounds"])):
            twin = next((k for k in kept if any(same_raise(r, q) for r in s["rounds"] for q in k["rounds"])), None)
            if twin:
                twin["website"] = twin["website"] or s["website"]
                del details[s["id"]]
            else:
                kept.append(s)


def add_listings(details):
    """A stock listing on Wikidata tells what became of a startup no source gives a status for."""
    listed = {site: rest for site, *rest in listings()}
    for s in details.values():
        hit = s["status"] == "unknown" and listed.get(domain(s["website"]))
        # A listing dated before the startup was founded belongs to another company with that website.
        if hit and (not hit[1] or int(hit[1][:4]) >= (founded(s) or 0)):
            s["status"] = "listed"
            if hit[1]:
                event = [hit[1], "listed", f"Listed on {hit[0]}", None, hit[2]]
                s["events"] = sorted(s.get("events", []) + [event], key=lambda e: e[0])
            s["sources"] = s["sources"] + ["wikidata"] * ("wikidata" not in s["sources"])


# Short names for where a startup's newest round was found, shown under its amount in the list.
HOSTS = {"sec.gov": "SEC", "funding.tech.eu": "Tech.eu"}
DATASETS = {"yc": "Y Combinator", "crunchbase": "Crunchbase 2013", "valueaddvc": "Value Add VC", "wikipedia": "Wikipedia",
            "wikidata": "Wikidata", "submission": "A reader", "techeu": "Tech.eu", "sec": "SEC"}


# Placeholders sources write where a backer's name should be ("new investors", "undisclosed").
NOT_A_BACKER = r"(new|other|existing|several|various|undisclosed|unnamed|unknown|private|individual)?\s*(investors?|backers?|angels?|others?|undisclosed)?|n/?a"


def site_of(url):
    """'https://www.wikidata.org/entity/Q1' -> 'wikidata.org', the short name of where something was reported."""
    host = re.sub(r"^https?://(www\.)?", "", url or "").split("/")[0].lower()
    return HOSTS.get(host, host)


def origin(s):
    """The site behind the newest dated round ("SEC", "techcrunch.com"), else the dataset it came from."""
    dated = [r for r in s["rounds"] if r[0]]
    last = max(dated, key=lambda r: r[0]) if dated else []
    return site_of(last[3] if len(last) > 3 else None) or DATASETS.get((s.get("sources") or [""])[0], "")


def build(companies):
    """The short list the globe needs, and full details by id."""
    details, by_domain, by_name = {}, {}, {}
    for c in companies:
        site = c["website"] or ""
        s = details[f"yc-{c['id']}"] = {
            "id": f"yc-{c['id']}",
            "name": c["name"],
            "about": c["one_liner"] or "",
            "story": c.get("long_description") or "",
            "industry": c["industry"],
            "status": STATUS.get(c["status"], "operating"),
            "batch": c["batch"],
            "team": c["team_size"],
            "location": c["all_locations"] or "",
            "website": site,
            "page": f"https://www.ycombinator.com/companies/{c['slug']}",
            "rounds": [],
            "sources": ["yc"],
        }
        by_domain[urlparse(site).netloc.removeprefix("www.")] = s
        by_name[s["name"]] = s
    for f in funding():
        s = by_name.get(f.get("yc")) or by_domain.get(f["domain"] or None)
        if s and (f.get("yc") or same_company(s["name"], f["name"])):
            # Y Combinator's own record is current, so it wins. The other source adds the money.
            s["rounds"] = sorted(s["rounds"] + f["rounds"], key=lambda r: r[0])
            s["sources"] += [x for x in f["sources"] if x not in s["sources"]]
            s.update({k: f[k] for k in ("valuation", "events", "founders") if f.get(k)})
        else:
            details[f["id"]] = {k: v for k, v in f.items() if k not in ("domain", "yc")}

    add_found(details, techeu(), "techeu")  # before the SEC, whose filings repeat press reports
    add_found(details, sec(), "sec")
    sites = {}
    for s in details.values():
        sites.setdefault(domain(s["website"]), s)
    apply(details, approved(), lambda url: sites.get(domain(url)))
    for sid, check in website_checks().items():
        if sid in details:
            details[sid]["web"] = check
    add_listings(details)
    merge_twins(details)
    for s in details.values():
        s["industry"], s["name"], s["legal"] = sector(s), plain_name(s["name"]), s["name"]

    cities, startups, investors, by_city = {}, [], defaultdict(lambda: {"name": "", "rounds": []}), defaultdict(list)
    for s in details.values():
        for r in s["rounds"]:
            if len(r) > 4 and r[4]:
                r[4] = [b for b in r[4] if not re.fullmatch(NOT_A_BACKER, b.strip(), re.I)]
            for backer in (r[4] if len(r) > 4 and r[4] else []):
                if key := slug(backer):
                    investors[key]["name"] = investors[key]["name"] or backer
                    investors[key]["rounds"].append([s["id"], r[0], r[2], r[1]])
        # Company-supplied, so only let real web links through to an href.
        s["website"] = s["website"] if re.match(r"https?://", s["website"] or "", re.I) else None
        city = geocode(s["location"])
        if city:
            cities[city["id"]] = {k: city[k] for k in ("name", "country", "lat", "lng")}
            by_city[city["id"]].append(s["id"])
            s["city"], s["cityName"] = city["id"], city["name"]
        # Every round with its day ("2024-12" becomes "2024-12-01"), so the globe can show any time range.
        # Undisclosed amounts are 0: the round still counts as a startup raising money.
        today = time.strftime("%Y-%m-%d")
        rounds = sorted([(date + "-01-01")[:10], round(usd or 0), *stage(label)] for date, label, usd, *_ in s["rounds"]
                        if re.match(r"\d{4}", date or "") and date[:10] <= today)
        # A row, not an object: the field names would otherwise repeat 90,000 times. Order matches types.ts.
        # The sale or listing that set its status, if dated, for "recent exits".
        ended = [e for e in s.get("events", []) if e[1] == s["status"] and re.match(r"\d{4}", e[0] or "")]
        exit = [(ended[-1][0] + "-01-01")[:10], ended[-1][2], site_of(ended[-1][4] if len(ended[-1]) > 4 else None)] \
            if ended and s["status"] in ("acquired", "listed") else 0
        startups.append([s["id"], s["name"], s["industry"], s["status"], city and city["id"], rounds,
                         (s.get("valuation") or [0])[0], exit if exit and exit[0] <= today else 0,
                         origin(s), int(bool(s["website"]) and not logos.missing(s["website"]))])
    body = json.dumps({"startups": startups, "cities": cities}, ensure_ascii=False, separators=(",", ":")).encode()
    # Compressed once here rather than on every request.
    return {"list": gzip.compress(body, 9), "tag": f'"{zlib.crc32(body):x}"', "details": details,
            "investors": dict(investors), "cities": cities, "by_city": dict(by_city)}


def refresh():
    """Download the directory and replace the saved copy only once it parses."""
    with urllib.request.urlopen(SOURCE, timeout=60) as r:
        raw = r.read()
    result = build(json.loads(raw))
    tmp = COMPANIES.with_suffix(".tmp")
    tmp.write_bytes(raw)
    tmp.replace(COMPANIES)
    return result


_lock = threading.Lock()
_state = {"data": None, "expires": 0.0}


def load():
    with _lock:
        if time.time() < _state["expires"]:
            return _state["data"]
        age = time.time() - COMPANIES.stat().st_mtime if COMPANIES.exists() else None
        if age is not None and age < DAY:
            data, ttl = build(json.loads(COMPANIES.read_bytes())), DAY - age
        else:
            try:
                data, ttl = refresh(), DAY
            except Exception as e:
                # Source is down: keep serving the old copy and retry in an hour.
                print(f"Refresh failed: {e!r}")
                if age is None:
                    raise HTTPException(503, "Startup data could not be downloaded.") from e
                data, ttl = build(json.loads(COMPANIES.read_bytes())), 3600
        _state.update(data=data, expires=time.time() + ttl)
        return data


def forget():
    """Rebuild on the next request, so an approval shows up at once."""
    with _lock:
        _state["expires"] = 0


def stale(path, age):
    return not path.exists() or time.time() - path.stat().st_mtime > age


def run(*script, env=None):
    subprocess.run([sys.executable, *script], cwd=Path(__file__).parent, timeout=4 * 3600, check=True,
                   env=env and os.environ | env)


def keep_fresh():
    """Updates sources once they are out of date, then rebuilds. Each import keeps the old file if it fails."""
    while True:
        changed = False
        for name, age, steps in (
            ("techeu.json.gz", DAY, [("import_techeu.py",)]),
            ("listed.json.gz", 30 * DAY, [("import_wikidata.py",)]),
            ("sec.json.gz", 30 * DAY, [("download_sec.py",), ("import_sec.py",)] if os.environ.get("SEC_CONTACT_EMAIL") else []),
        ):
            if steps and stale(DATA / name, age):
                try:
                    for step in steps:
                        run(*step)
                    changed = True
                except Exception as e:
                    print(f"Updating {name} failed: {e!r}")
        try:
            run("check_websites.py")  # quick when nothing is due: it only visits sites not checked in 30 days
            changed = True
        except Exception as e:
            print(f"Website check failed: {e!r}")
        if changed:
            for source in (funding, sec, techeu, listings):
                source.cache_clear()
            forget()
        time.sleep(6 * 3600)


@asynccontextmanager
async def lifespan(_):
    if os.environ.get("REFRESH", "on") != "off":
        threading.Thread(target=keep_fresh, daemon=True).start()
    yield


app = FastAPI(title="Startup Globe", lifespan=lifespan)
app.add_middleware(GZipMiddleware, compresslevel=5)


@app.get("/api/startups")
def startups(request: Request):
    data = load()
    headers = {"ETag": data["tag"], "Cache-Control": "public, max-age=300", "Vary": "Accept-Encoding"}
    if request.headers.get("if-none-match") == data["tag"]:
        return Response(status_code=304, headers=headers)
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(data["list"], media_type="application/json", headers=headers | {"Content-Encoding": "gzip"})
    return Response(gzip.decompress(data["list"]), media_type="application/json", headers=headers)


@app.get("/api/logos/{startup_id}")
def logo(startup_id: str):
    found = load()["details"].get(startup_id)
    image = found and found.get("website") and logos.logo(found["website"])
    if not image:
        raise HTTPException(404, "No logo.", headers={"Cache-Control": "public, max-age=604800"})
    return Response(image[1], media_type=image[0], headers={
        "Cache-Control": "public, max-age=604800", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'"})


@app.get("/api/investors")
def investors(q: str = ""):
    """Up to 6 investors whose name contains the words typed, the busiest first."""
    words = slug(q).split("-")
    if not q.strip() or len(q) > 80:
        return []
    found = [(len({r[0] for r in v["rounds"]}), k, v["name"]) for k, v in load()["investors"].items()
             if all(w in k for w in words)]
    return [{"slug": k, "name": name, "startups": n} for n, k, name in sorted(found, reverse=True)[:6]]


@app.get("/api/investors/{key}")
def investor(key: str):
    data = load()
    found = data["investors"].get(key)
    if not found:
        raise HTTPException(404, "No investor with that name.")
    portfolio = defaultdict(list)
    for sid, day, usd, label in found["rounds"]:
        portfolio[sid].append([day, label, usd])
    startups = []
    for sid, rounds in portfolio.items():
        s = data["details"][sid]
        startups.append({"id": sid, "name": s["name"], "industry": s["industry"], "status": s["status"],
                         "location": s["location"], "rounds": sorted(rounds, key=lambda r: r[0], reverse=True)})
    startups.sort(key=lambda s: s["rounds"][0][0], reverse=True)
    return {"slug": key, "name": found["name"], "startups": startups}


@app.get("/api/cities/{city_id}")
def city(city_id: str):
    """One city: its totals, top startups, latest rounds, exits, investors and industries."""
    data = load()
    place, ids = data["cities"].get(city_id), data["by_city"].get(city_id)
    if not place:
        raise HTTPException(404, "No city with that id.")
    details = [data["details"][i] for i in ids]
    year_ago = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 365 * DAY))
    rounds = sorted(([r[0], r[1], r[2], r[4] if len(r) > 4 else [], s] for s in details for r in s["rounds"]
                     if re.match(r"\d{4}", r[0] or "")), key=lambda r: r[0], reverse=True)
    brief = lambda s: {"id": s["id"], "name": s["name"], "industry": s["industry"], "status": s["status"],
                       "about": s["about"][:200], "raised": sum(r[2] or 0 for r in s["rounds"])}
    exits = sorted(([e[0], e[2], s] for s in details for e in s.get("events", [])
                    if e[1] in ("acquired", "listed") and e[1] == s["status"]), key=lambda e: e[0], reverse=True)
    backers, industries = defaultdict(set), defaultdict(int)
    for day, _, _, names, s in rounds:
        for name in names or []:
            backers[name].add(s["id"])
    for s in details:
        if s["industry"] and s["industry"] != "Other":
            industries[s["industry"]] += 1
    return {
        "id": city_id, "name": place["name"], "country": place["country"], "startups": len(details),
        "raised": sum(r[2] or 0 for r in rounds), "raisedYear": sum(r[2] or 0 for r in rounds if r[0] >= year_ago),
        "exits": len(exits),
        "top": [brief(s) for s in sorted(details, key=lambda s: -sum(r[2] or 0 for r in s["rounds"]))[:15]],
        "latest": [{"day": d, "label": label, "usd": usd, "startup": brief(s)} for d, label, usd, _, s in rounds[:10]],
        "exited": [{"day": d, "text": text, "startup": brief(s)} for d, text, s in exits[:10]],
        "investors": [{"slug": slug(n), "name": n, "startups": len(v)}
                      for n, v in sorted(backers.items(), key=lambda b: -len(b[1]))[:10]],
        "industries": sorted(industries.items(), key=lambda i: -i[1])[:8],
    }


@app.get("/api/sitemap")
def sitemap():
    """Every page worth finding: all startups, and investors with more than one startup."""
    data = load()
    return {"startups": list(data["details"]), "cities": [[k, data["cities"][k]["name"]] for k, v in data["by_city"].items() if len(v) >= 3],
            "investors": [k for k, v in data["investors"].items() if len({r[0] for r in v["rounds"]}) > 1]}


@app.get("/api/startups/{startup_id}")
def startup(startup_id: str):
    found = load()["details"].get(startup_id)
    if not found:
        raise HTTPException(404, "No startup with that id.")
    return found


def address(request):
    # shortcut: trusts the address Next.js forwards; behind other proxies, use the one your proxy sets.
    return (request.headers.get("x-forwarded-for") or request.client.host).split(",")[0].strip()



@app.post("/api/submissions", status_code=201)
def submit(s: Submission, request: Request):
    if s.nickname:
        return {"ok": True}
    who = address(request)
    if too_many("submit", who, 5, 3600):
        raise HTTPException(429, "You've sent 5 in the last hour. Please try again later.")
    try:
        add(s)
    except OverflowError:
        raise HTTPException(503, "We have too many entries waiting for review. Please try again in a few days.")
    note("submit", who)
    return {"ok": True}


@app.post("/api/ideas", status_code=201)
def idea(i: Idea, request: Request):
    if i.nickname:
        return {"ok": True}
    who = address(request)
    if too_many("idea", who, 5, 3600):
        raise HTTPException(429, "You've sent 5 ideas in the last hour. Please try again later.")
    try:
        add_idea(i)
    except OverflowError:
        raise HTTPException(503, "We have more ideas than we can read right now. Please try again in a few days.")
    note("idea", who)
    return {"ok": True}


def admin(request: Request, authorization: str = Header("")):
    token = os.environ.get("ADMIN_TOKEN", "")
    if not token:
        raise HTTPException(503, "Reviews are off. Start the backend with ADMIN_TOKEN set.")
    who = address(request)
    # Guessing the password is slowed to 10 tries per 15 minutes per address.
    if too_many("login", who, 10, 900):
        raise HTTPException(429, "Too many wrong passwords. Try again in 15 minutes.")
    if len(token) < 16:
        raise HTTPException(503, "ADMIN_TOKEN is too short. Use at least 16 characters.")
    if not secrets.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
        note("login", who)
        raise HTTPException(401, "Wrong password.")


@app.get("/api/admin/submissions", dependencies=[Depends(admin)])
def pending(state: Literal["pending", "approved", "rejected"] = "pending"):
    return listing(state)


@app.get("/api/admin/ideas", dependencies=[Depends(admin)])
def read_ideas():
    return ideas()


@app.post("/api/admin/submissions/{submission_id}/{decision}", dependencies=[Depends(admin)])
def decide(submission_id: int, decision: Literal["approve", "reject"]):
    if not review(submission_id, "approved" if decision == "approve" else "rejected"):
        raise HTTPException(404, "No entry waiting with that number.")
    forget()
    return {"ok": True}

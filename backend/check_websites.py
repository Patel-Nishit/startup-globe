"""Visits each startup's website once and records what it finds, in data/app.db.

Run: python check_websites.py   (again later to recheck sites not checked for 30 days)

A working site does not prove the company is alive, and a dead one does not prove it closed,
so results are shown as hints next to the status and never change it.
"""
import gzip
import json
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from submissions import DB, connect

AGENT = "Mozilla/5.0 (compatible; startup-globe/1.0; website check)"
WORKERS = 32
SCHEMA = """CREATE TABLE IF NOT EXISTS website_checks (
    id TEXT PRIMARY KEY, url TEXT NOT NULL, checked REAL NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('works', 'moved', 'for_sale', 'gone', 'blocked')),
    detail TEXT  -- where it leads, or what went wrong
)"""
PARKED = re.compile(
    r"domain (name )?(is |may be )?for sale|buy this domain|this domain (is|has been) parked"
    r"|parked (free|domain)|sedoparking|hugedomains|dan\.com|afternic|bodis\.com|domain parking"
    r"|is available for purchase|make an offer on this domain", re.I)
# Where expired addresses are resold: arriving there means the old address is for sale.
MARKETS = {"brandbucket.com", "dropcatch.com", "sedo.com", "atom.com", "efty.com", "afternic.com", "dan.com",
           "hugedomains.com", "squadhelp.com", "buydomains.com", "undeveloped.com", "brandpa.com", "namecheap.com"}
SECOND_LEVEL = {"co", "com", "net", "org", "ac", "gov", "edu"}  # co.uk, com.au and the like


def site(url):
    """The registered name of a host: a.b.example.co.uk -> example.co.uk."""
    host = (re.match(r"https?://([^/:?#]+)", url, re.I) or [None, ""])[1].lower().removeprefix("www.")
    parts = host.split(".")
    keep = 3 if len(parts) > 2 and parts[-2] in SECOND_LEVEL else 2
    return ".".join(parts[-keep:])


def classify(url, status, final, page):
    """One result from what the visit returned: status code, address it ended at, start of the page."""
    if status in (400, 401, 403, 405, 406, 409, 429) or status == 503 and re.search(r"cloudflare|captcha", page, re.I):
        return "blocked", f"Answered {status}"
    if status >= 400:
        return "gone", f"Answered {status}"
    if PARKED.search(page) or site(final) in MARKETS:
        return "for_sale", site(final)
    if site(final) != site(url):
        return "moved", site(final)
    return "works", None


def attempt(url):
    """Result, detail, and the reason to try again if the failure may have been ours."""
    try:
        result, detail = visit(url, raw=True)
    except Exception as e:
        result, detail = "gone", str(e)
    passing = result == "gone" and bool(PASSING.search(str(detail)))
    return result, short(detail) if result == "gone" else detail, str(detail) if passing else None


def visit(url, raw=False):
    insecure = ssl._create_unverified_context()  # an expired certificate still means someone runs the site
    for context in (None, insecure):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "text/html,*/*"})
            with urllib.request.urlopen(request, timeout=12, context=context) as r:
                page = r.read(60_000).decode("utf-8", "replace")
                return classify(url, r.status, r.geturl(), page)
        except urllib.error.HTTPError as e:
            try:
                page = e.read(20_000).decode("utf-8", "replace") if e.fp else ""
            except Exception:  # the error page itself can stall
                page = ""
            return classify(url, e.code, e.geturl() or url, page)
        except urllib.error.URLError as e:
            if isinstance(e.reason, ssl.SSLError) and context is None:
                continue
            return "gone", e.reason if raw else short(e.reason)
        except Exception as e:  # timeouts, resets, malformed addresses: still one result per site
            return "gone", e if raw else short(e)
    return "gone", "No secure connection"


# Failures that say more about our own network than about the site. Such sites are tried again.
PASSING = re.compile(r"Temporary failure in name resolution|Network is unreachable|timed out", re.I)


def short(reason):
    text = str(reason)
    if "Name or service not known" in text or "nodename nor servname" in text or "No address" in text:
        return "Address no longer exists"
    if "timed out" in text:
        return "No answer within 12 seconds"
    if "refused" in text:
        return "Connection refused"
    return text[:120]


def todo():
    """Startups whose newest record is the 2013 snapshot, not checked in the last 30 days."""
    startups = json.loads(gzip.decompress((DB.parent / "funding.json.gz").read_bytes()))
    with connect() as db:
        db.execute(SCHEMA)
        recent = {r[0] for r in db.execute("SELECT id FROM website_checks WHERE checked > ?", [time.time() - 30 * 86400])}
    return [(s["id"], s["website"]) for s in startups
            if s.get("asOf") and re.match(r"https?://", s["website"] or "") and s["id"] not in recent]


if __name__ == "__main__":
    socket.setdefaulttimeout(15)
    jobs = todo()
    print(f"{len(jobs):,} websites to check", flush=True)
    done = 0
    with connect() as db:
        # Second and third passes go slower, so a busy network is not mistaken for a dead site.
        for workers, last in ((WORKERS, False), (8, False), (4, True)):
            again = []
            with ThreadPoolExecutor(workers) as pool:
                for (sid, url), (result, detail, why) in zip(jobs, pool.map(lambda job: attempt(job[1]), jobs)):
                    if why and not last:
                        again.append((sid, url))
                        continue
                    if why and "name resolution" in why:
                        continue  # never decided: left for the next run
                    db.execute("INSERT OR REPLACE INTO website_checks VALUES (?, ?, ?, ?, ?)",
                               [sid, url, time.time(), result, detail])
                    done += 1
                    if done % 500 == 0:
                        db.commit()
                        print(f"{done:,} checked", flush=True)
            db.commit()
            print(f"{len(again):,} to try again", flush=True)
            jobs = again
        print(dict(db.execute("SELECT result, count(*) FROM website_checks GROUP BY result").fetchall()))
    sys.exit(0)

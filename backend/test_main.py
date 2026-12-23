import gzip
"""Run: python test_main.py"""
import json
import tempfile
from pathlib import Path

from pydantic import ValidationError

import main
import submissions

submissions.DB = Path(tempfile.mkdtemp()) / "test.db"  # never the real one
main.sec = lambda: []  # tests bring their own filings
main.techeu = lambda: []
from import_funding import update_status, without_repeats
from main import build, geocode

assert geocode("San Francisco, CA, USA")["name"] == "San Francisco"
assert geocode("Portland, OR, USA")["lng"] < -120 < geocode("Portland, ME, USA")["lng"]
assert geocode("Cambridge, England, United Kingdom")["country"] == "United Kingdom"
assert geocode("Bengaluru, KA, India")["country"] == "India"
assert geocode("Remote; Paris, IDF, France")["name"] == "Paris"
assert geocode("Remote") is None and geocode("") is None

row = {"id": 1, "name": "A", "slug": "a", "one_liner": None, "industry": "B2B", "status": "Public",
       "batch": "Winter 2012", "team_size": None, "all_locations": "Remote", "launched_at": 5,
       "website": "javascript:alert(1)"}


def extra(**given):
    return {"id": "cb-1", "name": "Acme", "about": "", "industry": "Web", "status": "unknown", "location": "",
            "website": "http://acme.com", "domain": "acme.com", "sources": ["crunchbase"],
            "rounds": [["2011-05-01", "Venture", 5, None, ["A Fund"]], ["2011-09-01", "Venture", None, None]]} | given


def built(rows, extras):
    main.funding = lambda: extras
    out = build(rows)
    keys = ("id", "name", "industry", "status", "city", "rounds", "valuation", "exit", "source", "logo")
    return [dict(zip(keys, row)) for row in json.loads(gzip.decompress(out["list"]))["startups"]], out["details"]


[a], _ = built([row], [])
assert a["city"] is None and a["status"] == "listed" and a["rounds"] == []
assert main.origin({"rounds": [["2020-01-01", "A", 1, "https://www.sec.gov/x"], ["2021-01-01", "B", 1, "https://techcrunch.com/y"]],
                    "sources": ["sec"]}) == "techcrunch.com"
assert main.origin({"rounds": [["2020-01-01", "A", 1, None]], "sources": ["yc"]}) == "Y Combinator"
assert main.origin({"rounds": [], "sources": []}) == ""
acme = row | {"name": "Acme Inc", "website": "https://www.acme.com/"}
[a], details = built([acme], [extra()])  # same site and name: one startup, which gains the money
assert a["rounds"] == [["2011-05-01", 5], ["2011-09-01", 0]] and details["yc-1"]["sources"] == ["yc", "crunchbase"]
assert len(built([acme], [extra(name="Zenith")])[0]) == 2  # the address changed hands
assert len(built([row], [extra(website="", domain="")])[0]) == 2  # no site never means same site
assert built([row], [extra(website="javascript:alert(1)")])[1]["cb-1"]["website"] is None

filing = ["2026-07-20", "Round", 445, "https://www.sec.gov/x"]
press = ["2026-10-09", "Series D", 450, "https://news.example/x"]
assert without_repeats([filing, press]) == [press]
assert len(without_repeats([filing, ["2026-10-09", "Series D", 900, None]])) == 2

def after(status, **known):
    c = {"name": "Acme", "status": status, "asOf": 2013, "events": [], "sources": []}
    update_status(c, known)
    return c["status"]


nyse = {"l": "NYSE", "from": "2015-11-19T00:00:00Z", "c": "x"}
assert after("unknown", listed=[nyse]) == "listed"
assert after("unknown", listed=[nyse], acquired=[nyse | {"l": "B", "from": "2019-01-01"}]) == "acquired"
assert after("unknown", listed=[nyse], acquired=[nyse | {"l": "B", "from": "2014-01-01"}]) == "listed"
assert after("listed", listed=[nyse | {"to": "2020-01-01"}]) == "unknown"
assert after("unknown", closed=[{"from": "2018-01-01", "c": "x"}]) == "closed"
assert after("acquired", listed=[{"l": "NYSE", "c": "x"}], closed=[{"from": "2008-01-01", "c": "x"}]) == "acquired"
assert after("unknown", acquired=[nyse | {"l": "Acme Holdings"}]) == "unknown"

# SEC filings: joined only on an unambiguous name and state, and a raise is never counted twice.
filing = {"id": "sec-9", "name": "ACME, INC.", "location": "San Francisco, CA, USA", "incorporated": 2010,
          "status": "unknown", "asOf": 2026, "page": "", "filings": "https://sec.example", "filed": "2026-02-03", "sources": ["sec"], "about": "",
          "industry": "Technology", "website": "", "events": [],
          "rounds": [["2011-06-01", "Private round (Form D)", 7, "https://sec.gov/a", []],
                     ["2026-02-01", "Private round (Form D)", 9, "https://sec.gov/b", []]]}
main.sec = lambda: [filing]
sf = row | {"name": "Acme", "all_locations": "San Francisco, CA, USA", "website": "https://acme.com"}
_, details = built([sf], [extra()])
assert [r[2] for r in details["yc-1"]["rounds"]] == [5, None, 9], details["yc-1"]["rounds"]  # 2011 filing = press round
assert details["yc-1"]["status"] == "listed" and "sec-9" not in details  # YC's own status stays
assert "sec-9" in built([sf | {"all_locations": "Austin, TX, USA"}], [])[1]  # other state, other company
assert main.bare("Harvey AI Corp") == main.bare("Harvey") and main.bare("X.AI Corp.") == main.bare("xAI")
assert main.bare("Pivot Bio, Inc.") != main.bare("Pivot")
assert [main.stage(x) for x in ("Pre-Seed", "Angel or seed", "Series A (extension)", "Series B1", "Series C or later",
                                 "Series D+", "Growth/Late", "Funding round", "Private round (Form D)")] == \
    [["s"], ["s"], ["a"], ["b"], ["c"], ["c"], ["c"], [], []]

# Tech.eu: joins on name and country; a raise already reported is kept once.
berlin = extra(name="Kleiner GmbH", location="Berlin, Germany", rounds=[["2011-05-01", "Venture", 5, None, []]])
te = {"id": "te-1", "name": "Kleiner", "location": "Munich, Germany", "website": "", "about": "", "industry": "AI", "status": "unknown", "sources": ["techeu"],
      "rounds": [["2011-06-01", "Seed", 6, "https://funding.tech.eu/deals/a", []],
                 ["2020-01-01", "Series A", 8, "https://funding.tech.eu/deals/b", []]], "events": []}
main.techeu = lambda: [te]
assert main.bare("Kleiner GmbH") == "kleiner" and main.bare("AB InBev") == "abinbev"
_, d = built([], [berlin])
assert [r[2] for r in d["cb-1"]["rounds"]] == [5, 8] and "te-1" not in d and "techeu" in d["cb-1"]["sources"]
assert "te-1" in built([], [berlin | {"location": "Vienna, Austria"}])[1]  # other country, other company
te["events"] = [["2001", "founded", "Founded", None, None]]
assert "te-1" not in built([], [berlin | {"events": [["2010", "founded", "Founded", None, None]], "rounds": [["2011-06-03", "Venture", 5, None, []]]}])[1]  # same 2011 round
te["rounds"] = te["rounds"][1:]
assert "te-1" in built([], [berlin | {"events": [["2010", "founded", "Founded", None, None]]}])[1]  # years apart, no shared round
te["events"] = []
_, d = built([], [berlin | {"events": [["2015-03-01", "listed", "Listed", None, None]]}])
assert [r[2] for r in d["cb-1"]["rounds"]] == [5]  # the 2020 raise came after its listing
# An exit with no rounds says what became of a known startup, but never adds one of its own.
sold = {"id": "te-2", "name": "Kleiner", "location": "Germany", "status": "acquired", "asOf": 2019, "website": "",
        "about": "", "industry": "Other", "sources": ["techeu"], "rounds": [],
        "events": [["2019-04-01", "acquired", "Acquired by Big AG", None, "https://funding.tech.eu/x"]]}
main.techeu = lambda: [sold]
_, d = built([], [berlin])
assert d["cb-1"]["status"] == "acquired" and d["cb-1"]["events"][-1][2] == "Acquired by Big AG"
assert "te-2" not in built([], [berlin | {"name": "Other Name"}])[1]
_, d = built([row | {"name": "Kleiner", "status": "Active", "all_locations": "Berlin, Germany", "website": ""}], [])
assert d["yc-1"]["status"] == "operating"  # Y Combinator says active, so the exit does not overrule it
main.techeu = lambda: []
main.sec = lambda: []
print("ok")

# Submissions: applied only once approved.
good = {"name": "Zenith", "website": "https://zenith.io", "source": "https://news.example/zenith",
        "city": "Paris", "country": "France", "amount": 4e6, "day": "2026-03-02"}
for bad in ({"website": "javascript:alert(1)"}, {"country": "Atlantis"}, {"day": None}, {"status": "thriving"},
            {"email": "no-at-sign"}, {"day": "2999-01-01"}):
    try:
        submissions.Submission(**good | bad)
        raise AssertionError(bad)
    except ValidationError:
        pass
submissions.add(submissions.Submission(**good))
submissions.add(submissions.Submission(**good | {"startup_id": "yc-1", "status": "acquired", "happened": "Acquired by B",
                                                  "amount": None, "city": "", "country": ""}))
assert len(built([row], [])[0]) == 1  # nothing shows before approval
first, second = [r["id"] for r in sorted(submissions.listing("pending"), key=lambda r: r["id"])]
assert submissions.review(first, "approved") and submissions.review(second, "approved")
assert not submissions.review(first, "rejected")  # decided once
listed, details = built([row], [])
new = details[f"sub-{first}"]
assert new["rounds"][0][2] == 4000000 and new["location"] == "Paris, France" and new["sources"] == ["submission"]
assert details["yc-1"]["status"] == "acquired" and details["yc-1"]["events"][-1][2] == "Acquired by B"
assert next(s for s in listed if s["id"] == f"sub-{first}")["city"]  # placed on the globe
with submissions.connect() as db, db:
    db.execute("CREATE TABLE website_checks (id TEXT, url TEXT, checked REAL, result TEXT, detail TEXT)")
    db.execute("INSERT INTO website_checks VALUES ('yc-1', 'x', 1, 'moved', 'bigco.com')")
assert built([row], [])[1]["yc-1"]["web"]["detail"] == "bigco.com"
print("submissions ok")

from check_websites import classify, site

assert site("https://www.app.example.co.uk/x") == "example.co.uk" and site("http://a.b.io") == "b.io"
assert classify("http://a.io", 200, "https://www.a.io/home", "<title>A</title>") == ("works", None)
assert classify("http://a.io", 200, "https://bigco.com/a", "") == ("moved", "bigco.com")
assert classify("http://a.io", 200, "http://a.io", "This domain is for sale!")[0] == "for_sale"
assert classify("http://a.io", 404, "http://a.io", "")[0] == "gone"
assert classify("http://a.io", 403, "http://a.io", "")[0] == "blocked"
assert classify("http://a.io", 200, "https://www.brandbucket.com/a", "")[0] == "for_sale"
print("website check ok")

# Tech.eu exits: what each kind becomes.
import import_techeu
one = lambda kind, buyer="Big AG": import_techeu.exit_event(
    {"type": kind, "acquirors": buyer, "valueEur": 2, "date": "2020-01-01", "company": {"pageUrl": "u"}}, lambda day: 1.5)
assert one("acquisition") == ["2020-01-01", "acquired", "Acquired by Big AG", 3, "u"]
assert one("mergers")[2] == "Merged with Big AG" and one("ipo")[1:3] == ["listed", "Listed on the stock market"]
assert one("ico") is None and one(None) is None
print("exits ok")

# Investors: one page per backer, linked by the same slug the frontend makes.
assert main.slug("Sequoia Capital") == "sequoia-capital" and main.slug("Société Générale") == "societe-generale"
main.funding = lambda: [extra()]
out = build([])
assert out["investors"]["a-fund"] == {"name": "A Fund", "rounds": [["cb-1", "2011-05-01", 5, "Venture"]]}

# Limits survive a restart because they live in SQLite.
import submissions
assert not submissions.too_many("login", "1.2.3.4", 2, 60)
submissions.note("login", "1.2.3.4"), submissions.note("login", "1.2.3.4")
assert submissions.too_many("login", "1.2.3.4", 2, 60) and not submissions.too_many("login", "5.6.7.8", 2, 60)
print("investors and limits ok")
assert one("acquisition", "Facebook;Oculus VR ")[2] == "Acquired by Facebook, Oculus VR"
assert import_techeu.about({"x": {"description": "Short. "}}, "x") == "Short." and import_techeu.about({}, "x") == ""
long = "First sentence is here and runs on for quite a while to pass sixty. " + "word " * 60
assert import_techeu.about({"x": {"description": long}}, "x") == long.split(". ")[0] + "."

# Logos are only fetched from the public internet.
import logos
assert not logos.public("http://127.0.0.1/") and not logos.public("http://10.0.0.1/") and not logos.public("file:///etc/passwd")
assert not logos.public("http://169.254.169.254/latest/meta-data")
parser = logos.Icons(); parser.feed('<link rel="icon" href="/a.png" sizes="16x16"><link rel="apple-touch-icon" href="/b.png">')
assert sorted(parser.found, reverse=True)[0][1] == "/b.png"
print("logos ok")

# Exits reach the globe list with their day and text; cities list their startups.
rows, _ = built([], [extra(events=[["2015-06", "acquired", "Acquired by Big", None, ""]], status="acquired")])
assert next(r for r in rows if r["id"] == "cb-1")["exit"] == ["2015-06-01", "Acquired by Big", ""]
out = build([])
assert all(sid in out["details"] for ids in out["by_city"].values() for sid in ids)
print("exits on globe ok")

# Sectors, plain names, twin records and listings.
import main
assert main.sector({"name": "x", "industry": "Artificial intelligence"}) == "AI"
assert main.sector({"name": "Anthropic", "industry": "Other"}) == "AI"
assert main.sector({"name": "x", "industry": "Healthtech"}) == main.sector({"name": "x", "industry": "Medical"})
assert main.sector({"name": "x", "industry": "Unspecified"}) == "Other"
assert main.plain_name("Robotic Research OpCo, LLC") == "Robotic Research" and main.plain_name("Co") == "Co"
twins = {"a": {"id": "a", "name": "Viktor", "website": "", "rounds": [["2026-05-20", "A", 75, None]]},
         "b": {"id": "b", "name": "VIKTOR", "website": "v.ai", "rounds": [["2026-05-21", "A", 75, None]]},
         "c": {"id": "c", "name": "Viktor", "website": "", "rounds": [["2020-01-01", "A", 75, None]]}}
main.merge_twins(twins)
assert len(twins) == 2 and "c" in twins and "v.ai" in [s["website"] for s in twins.values()]
print("sectors and twins ok")

import re
assert re.fullmatch(main.NOT_A_BACKER, "new investors", re.I) and re.fullmatch(main.NOT_A_BACKER, "Undisclosed", re.I)
assert not re.fullmatch(main.NOT_A_BACKER, "Sequoia Capital", re.I) and not re.fullmatch(main.NOT_A_BACKER, "Angel Fund One", re.I)
assert main.site_of("https://www.wikidata.org/entity/Q1") == "wikidata.org" and main.site_of(None) == ""
print("backers and sites ok")

import os, pathlib, tempfile
env = pathlib.Path(tempfile.mktemp())
env.write_text("# note\nZZ_A=1\nZZ_B='two'\nZZ_C=\nPATH=nope\n")
main.read_env(env)
assert os.environ["ZZ_A"] == "1" and os.environ["ZZ_B"] == "two" and "ZZ_C" not in os.environ and os.environ["PATH"] != "nope"
from submissions import Idea
assert Idea(text=" more cities ").text == "more cities"
try:
    Idea(text="hello", email="bad")
    raise AssertionError("email not checked")
except ValueError:
    pass
print("env and ideas ok")

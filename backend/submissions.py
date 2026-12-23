"""Startups and corrections sent in by visitors, kept in SQLite until someone approves them."""
import re
import sqlite3
import time
from contextlib import closing
from datetime import date
from pathlib import Path

from pydantic import BaseModel, Field, field_validator, model_validator

DB = Path(__file__).parent / "data" / "app.db"
DAY = 86400
STATUSES = ("operating", "listed", "acquired", "closed")
URL = r"^https?://[^\s/$.?#][^\s]*$"
SCHEMA = """CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY,
    created REAL NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
    reviewed REAL,
    startup_id TEXT,  -- the startup being corrected; empty for a new one
    name TEXT NOT NULL, website TEXT NOT NULL, city TEXT, country TEXT, about TEXT,
    status TEXT, happened TEXT, amount REAL, day TEXT, source TEXT NOT NULL,
    email TEXT,  -- never shown on the site
    message TEXT
)"""


class Submission(BaseModel):
    startup_id: str | None = Field(None, max_length=80)
    name: str = Field(min_length=1, max_length=100)
    website: str = Field(max_length=200)
    city: str = Field("", max_length=80)
    country: str = Field("", max_length=80)
    about: str = Field("", max_length=200)
    status: str = ""
    happened: str = Field("", max_length=150)
    amount: float | None = Field(None, gt=0, lt=1e12)
    day: date | None = None
    source: str = Field(max_length=500)
    email: str = Field("", max_length=200)
    message: str = Field("", max_length=1000)
    nickname: str = ""  # left empty by people; bots fill every field

    @field_validator("*", mode="before")
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("website", "source")
    @classmethod
    def web_address(cls, value):
        if not re.match(URL, value, re.I):
            raise ValueError("Use a full web address, starting with https://")
        return value

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        if value and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", value):
            raise ValueError("That doesn't look like an email address.")
        return value

    @field_validator("status")
    @classmethod
    def known_status(cls, value):
        if value and value not in STATUSES:
            raise ValueError("Choose one of the listed statuses.")
        return value

    @field_validator("country")
    @classmethod
    def known_country(cls, value):
        from main import countries, fold  # main imports this module first

        if value and fold(value) not in countries():
            raise ValueError("We don't recognise that country. Use its English name, like Germany.")
        return value

    @field_validator("day")
    @classmethod
    def past(cls, value):
        if value and not date(1990, 1, 1) <= value <= date.today():
            raise ValueError("Use a date between 1990 and today.")
        return value

    @model_validator(mode="after")
    def dated_news(self):
        if (self.amount or self.happened) and not self.day:
            raise ValueError("Add the date of this news.")
        if self.city and not self.country:
            raise ValueError("Add the country too, so we can place the city.")
        return self


IDEAS = """CREATE TABLE IF NOT EXISTS ideas (
    id INTEGER PRIMARY KEY, created REAL NOT NULL, text TEXT NOT NULL,
    email TEXT  -- never shown on the site
)"""


class Idea(BaseModel):
    text: str = Field(min_length=3, max_length=2000)
    email: str = Field("", max_length=200)
    nickname: str = ""  # left empty by people; bots fill every field

    @field_validator("*", mode="before")
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        return Submission.email_address(value)


HITS = "CREATE TABLE IF NOT EXISTS hits (kind TEXT NOT NULL, who TEXT NOT NULL, at REAL NOT NULL)"


def connect():
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    db.execute(SCHEMA)
    db.execute(HITS)
    db.execute(IDEAS)
    return closing(db)


def too_many(kind, who, limit, seconds):
    """Whether this address already did this `limit` times in the last `seconds`. Kept in SQLite to survive restarts."""
    with connect() as db, db:
        db.execute("DELETE FROM hits WHERE at < ?", [time.time() - DAY])
        found = db.execute("SELECT count(*) FROM hits WHERE kind = ? AND who = ? AND at > ?",
                           [kind, who, time.time() - seconds]).fetchone()[0]
        return found >= limit


def note(kind, who):
    with connect() as db, db:
        db.execute("INSERT INTO hits VALUES (?, ?, ?)", [kind, who, time.time()])


def add(s: Submission):
    with connect() as db, db:
        if db.execute("SELECT count(*) FROM submissions WHERE state = 'pending'").fetchone()[0] >= 500:
            raise OverflowError
        fields = s.model_dump(exclude={"nickname"}) | {"day": s.day and s.day.isoformat(), "created": time.time()}
        names = ", ".join(fields)
        db.execute(f"INSERT INTO submissions ({names}) VALUES ({', '.join('?' * len(fields))})", list(fields.values()))


def add_idea(i: Idea):
    with connect() as db, db:
        # shortcut: ideas are never deleted from the site, past 5,000 new ones wait; add a "done" button when that nears.
        if db.execute("SELECT count(*) FROM ideas").fetchone()[0] >= 5000:
            raise OverflowError
        db.execute("INSERT INTO ideas (created, text, email) VALUES (?, ?, ?)", [time.time(), i.text, i.email])


def ideas():
    with connect() as db:
        return [dict(r) for r in db.execute("SELECT * FROM ideas ORDER BY created DESC LIMIT 300")]


def listing(state):
    with connect() as db:
        rows = db.execute("SELECT * FROM submissions WHERE state = ? ORDER BY created DESC LIMIT 200", [state])
        return [dict(r) for r in rows]


def review(submission_id, state):
    with connect() as db, db:
        done = db.execute("UPDATE submissions SET state = ?, reviewed = ? WHERE id = ? AND state = 'pending'",
                          [state, time.time(), submission_id])
        return done.rowcount == 1


def approved():
    with connect() as db:
        return [dict(r) for r in db.execute("SELECT * FROM submissions WHERE state = 'approved' ORDER BY reviewed")]


def apply(details, rows, find_domain):
    """Adds approved submissions to the startups, as new ones or as corrections of known ones."""
    labels = {"operating": "Still running", "listed": "Listed on a stock exchange", "acquired": "Acquired",
              "closed": "Closed"}
    for r in rows:
        s = details.get(r["startup_id"] or "") or find_domain(r["website"])
        if not s:
            s = details[f"sub-{r['id']}"] = {
                "id": f"sub-{r['id']}", "name": r["name"], "about": "", "industry": "Other", "status": "operating",
                "location": "", "website": "", "rounds": [], "events": [], "sources": [],
            }
        if r["status"]:
            s["status"] = r["status"]
            s.pop("asOf", None)
        if r["amount"]:
            s["rounds"] = sorted(s["rounds"] + [[r["day"], "Round", round(r["amount"]), r["source"], []]])
        if r["happened"] or r["status"]:
            event = [r["day"] or date.fromtimestamp(r["reviewed"]).isoformat(), r["status"] or "news",
                     r["happened"] or labels[r["status"]], None, r["source"]]
            s["events"] = sorted(s.get("events", []) + [event], key=lambda e: e[0])
        if r["city"]:
            s["location"] = f"{r['city']}, {r['country']}"
        s.update({k: r[k] for k in ("about", "website") if r[k]})
        s["sources"] = s["sources"] + ["submission"] * ("submission" not in s["sources"])


def domain(url):
    found = re.match(r"https?://(?:www\.)?([^/:?#]+)", url or "", re.I)
    return found and found[1].lower()


def website_checks():
    """Latest website check per startup id, written by check_websites.py."""
    with connect() as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name = 'website_checks'").fetchone():
            return {}
        rows = db.execute("SELECT id, result, detail, checked FROM website_checks")
        return {r["id"]: {"result": r["result"], "detail": r["detail"], "checked": r["checked"]} for r in rows}

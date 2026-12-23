# Startup Globe

A globe of funded startups: where they are, how much they raised, and which are listed, acquired or closed.
Each startup has its own page, `/startup/<id>`, with its history and where it is now.

Backend (Python 3.12, port 8000):

    cd backend
    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
    .venv/bin/uvicorn main:app --port 8000
    .venv/bin/python test_main.py   # checks

To review what visitors send through the form at `/submit`, start the backend with a password of your choice,
`ADMIN_TOKEN=your-long-password .venv/bin/uvicorn main:app --port 8000`, then open `/admin`.
Submissions are kept in `backend/data/app.db` (SQLite). They appear on the site only once approved.
Back that file up: it is the only data the site creates itself.

`.venv/bin/python check_websites.py` visits the website of each startup whose newest record is from 2013
(about 25,000, roughly an hour) and saves what it finds in the same file. Startup pages show the result as a hint.
Run it again any time: sites checked in the last 30 days are skipped. Restart the backend afterwards.

Frontend (Node 20.9+, port 3000):

    cd frontend
    npm install
    npm run dev

Set `BACKEND_URL` (before `npm run build` too) if the backend runs somewhere else.

## Settings

| Variable | Where | What it does |
|---|---|---|
| `ADMIN_TOKEN` | backend | Password for `/admin`, at least 16 characters. Ten wrong tries lock an address out for 15 minutes. |
| `REFRESH=off` | backend | Turns off the updater, which otherwise refreshes Tech.eu daily, website checks every 6 hours, and the SEC monthly. |
| `SEC_CONTACT_EMAIL` | backend | The SEC asks for a contact with each download. Without it the updater skips SEC data. |
| `NEXT_PUBLIC_GA_ID` | frontend | Google Analytics measurement ID (`G-…`), read at build time. Visitors are asked first; nothing loads unless they accept. |
| `SITE_URL` | frontend | The public address, used in the sitemap, `robots.txt` and share pictures. |

Search engines find pages through `/robots.txt`, which lists `/sitemap/0.xml` to `/sitemap/4.xml`.

## Data

Y Combinator's directory (https://github.com/yc-oss/api) is downloaded again once a day.
The other startups and all amounts are in `backend/data/funding.json.gz`. To rebuild that file, run
`.venv/bin/python import_funding.py`. Delete a file in `backend/data/raw` first to download it again.

European rounds come from the Tech.eu Funding Explorer, in `backend/data/techeu.json.gz`. To refresh them, run
`.venv/bin/python import_techeu.py` in `backend`: it fetches only rounds and exits newer than the last run.
Each run also reads the full record (description and website) of up to 1,500 more European companies, biggest raisers
first, at Tech.eu's limit of 600 an hour. Pass a number to read more: `import_techeu.py 5000`.
Logos are each startup's own site icon, fetched by the backend on first view and kept in `data/logos`.
An exit marks a startup acquired or listed only when its fate was not already known; an exit of a company
with no funding round on record never adds it to the globe. Delete
`data/raw/techeu-rounds.jsonl` to download everything again (about 10 minutes, within Tech.eu's rate limits).

US private rounds since 2008 come from SEC Form D filings, in `backend/data/sec.json.gz`. To refresh them each
quarter, in `backend`:

    SEC_CONTACT_EMAIL=you@example.com .venv/bin/python download_sec.py   # the SEC asks every client for a contact
    .venv/bin/python import_sec.py

Only young US companies in startup industries selling shares are kept; funds, property and very small raises are
not. A filing joins an existing startup only on the same name and state, and a raise already reported in the
press within 90 days is not counted again. A filing never changes a startup's status: listed companies file too.

| Source | Gives | Licence |
| --- | --- | --- |
| [Crunchbase 2013 Snapshot](https://www.crunchbase.com) © 2013 | Rounds, founders, investors and events worldwide up to December 2013 | CC BY 4.0 |
| [Value Add VC funding dataset](https://valueaddvc.com/statistics), snapshot 2026-11-10 | Rounds since 2018, mostly 2026 | CC BY 4.0 |
| [Wikipedia, List of unicorn startup companies](https://en.wikipedia.org/wiki/List_of_unicorn_startup_companies) | Valuations | CC BY-SA 4.0 |
| [Tech.eu Funding Explorer](https://funding.tech.eu) | European rounds 2010 to now, with investors, and exits (acquisitions, mergers, listings); each links its Tech.eu page | CC BY 4.0 |
| [ECB euro reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) | Euro to dollar on the day of each round | Free reuse with source |
| [SEC Form D data sets](https://www.sec.gov/data-research/sec-markets-data/form-d-data-sets) | US private rounds 2008 to now, as filed by the companies | Public domain |
| [Wikidata](https://www.wikidata.org) | Headquarters, and what became of companies after 2013 | CC0 |
| [GeoNames](https://www.geonames.org) | City positions | CC BY 4.0 |
| [Natural Earth](https://www.naturalearthdata.com) | Map (`frontend/public/earth.webp`) | Public domain |

Known limits: outside the US and Europe, amounts for 2014 to 2025 are mostly missing; Form D amounts are self-reported and
some companies never file; a status from the 2013 snapshot may be out of date,
and a few headquarters in `import_funding.py` (`PLACES`) were entered by hand.

"""Downloads the SEC's Form D data sets (US private fundraising) into data/raw/sec.

The SEC refuses automated downloads without a contact address, so you give yours:
    SEC_CONTACT_EMAIL=you@example.com python download_sec.py
It is sent to sec.gov only and is not saved.
"""
import os
import re
import sys
import time
import urllib.request

from main import DATA

PAGE = "https://www.sec.gov/data-research/sec-markets-data/form-d-data-sets"


def fetch(url, email):
    request = urllib.request.Request(url, headers={"User-Agent": f"startup-globe {email}"})
    with urllib.request.urlopen(request, timeout=90) as r:
        return r.read()


if __name__ == "__main__":
    email = os.environ.get("SEC_CONTACT_EMAIL") or sys.exit("Set SEC_CONTACT_EMAIL first.")
    folder = DATA / "raw" / "sec"
    folder.mkdir(parents=True, exist_ok=True)
    links = sorted(set(re.findall(r'href="(/[^"]+\.zip)"', fetch(PAGE, email).decode())))
    if not links:
        sys.exit("No data sets found: the SEC page may have changed.")
    for link in links:
        path = folder / link.rsplit("/", 1)[1]
        if not path.exists():
            content = fetch("https://www.sec.gov" + link, email)
            path.write_bytes(content)
            print(path.name, f"{len(content) / 1e6:.1f} MB")
            time.sleep(0.5)

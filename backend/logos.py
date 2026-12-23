"""Fetches a startup's site icon once and keeps it, so visitors' browsers never contact third-party sites."""
import hashlib
import ipaddress
import re
import socket
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

CACHE = Path(__file__).parent / "data" / "logos"
AGENT = {"User-Agent": "Mozilla/5.0 (compatible; startup-globe/1.0; logo)"}
# SVG is left out: opened directly it could run scripts on our site.
TYPES = {"image/png", "image/x-icon", "image/vnd.microsoft.icon", "image/jpeg", "image/webp", "image/gif"}
MAX = 200_000


def public(url):
    """Only http(s) addresses that resolve to the public internet, so a listed website can't reach our own network."""
    parts = urlparse(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return False
    try:
        found = socket.getaddrinfo(parts.hostname, parts.port or 443, proto=socket.IPPROTO_TCP)
    except OSError:
        return False
    # shortcut: the name is looked up again when connecting, so a host that changes its answer in between could
    # still reach a private address; pin the checked address in the connection if this runs next to private services.
    return all(ipaddress.ip_address(info[4][0]).is_global for info in found)


class Checked(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not public(newurl):
            raise urllib.error.URLError("redirect to a private address")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPEN = urllib.request.build_opener(Checked)


def fetch(url, limit):
    if not public(url):
        raise urllib.error.URLError("not a public address")
    with OPEN.open(urllib.request.Request(url, headers=AGENT), timeout=8) as r:
        return r.headers.get_content_type(), r.read(limit + 1), r.geturl()


class Icons(HTMLParser):
    def __init__(self):
        super().__init__()
        self.found = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        rel = (a.get("rel") or "").lower()
        if tag == "link" and "icon" in rel and a.get("href"):
            size = max((int(n) for n in re.findall(r"(\d+)x\d+", a.get("sizes") or "")), default=0)
            # Bigger is sharper, apple-touch icons are usually 180px, and a sized SVG is skipped later anyway.
            self.found.append((("apple" in rel) * 180 or size or 32, a["href"]))


def icon(website):
    """(content type, bytes) of the site's icon, or None. Tries the icons the home page names, then /favicon.ico."""
    kind, page, final = fetch(website, 300_000)
    names = Icons()
    names.feed(page[:300_000].decode("utf-8", "replace"))
    tries = [urljoin(final, href) for _, href in sorted(names.found, reverse=True)] + [urljoin(final, "/favicon.ico")]
    for url in tries[:4]:
        try:
            kind, body, _ = fetch(url, MAX)
        except Exception:
            continue
        if kind in TYPES and 100 < len(body) <= MAX:
            return kind, body
    return None


def cached(website):
    return CACHE / hashlib.sha256(website.encode()).hexdigest()[:32]


def missing(website):
    """True once a site was asked and had no icon, so the list can say so and the browser never asks."""
    path = cached(website)
    return path.exists() and path.stat().st_size == 0


def logo(website):
    """Cached icon for a website. A miss is cached too, as an empty file, so a site is only asked once."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = cached(website)
    if not path.exists():
        try:
            found = icon(website)
        except Exception:
            found = None  # shortcut: a site that was down once stays without a logo, delete data/logos to retry
        path.write_bytes(found[0].encode() + b"\n" + found[1] if found else b"")
    raw = path.read_bytes()
    if not raw:
        return None
    kind, body = raw.split(b"\n", 1)
    return kind.decode(), body

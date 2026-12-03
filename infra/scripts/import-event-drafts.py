#!/usr/bin/env python3
"""Import dated announcements as place DRAFTs via the existing admin API."""

import argparse
import getpass
import http.cookiejar
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import (
    HTTPRedirectHandler,
    HTTPCookieProcessor,
    Request,
    build_opener,
)

DATA = Path(__file__).resolve().parents[1] / "data" / "belgorod-events-2026-12.json"
ADMIN = "/api/v1/admin"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Do not forward credentials or CSRF tokens to redirects.


def validate_origin(origin):
    """Allow HTTPS or cleartext loopback only, without credentials or URL paths."""
    url = urlsplit(origin)
    if (
        not url.hostname
        or url.username
        or url.password
        or url.path not in ("", "/")
        or url.query
        or url.fragment
        or not (
            url.scheme == "https"
            or (
                url.scheme == "http"
                and url.hostname in ("localhost", "127.0.0.1", "::1")
            )
        )
    ):
        raise ValueError(
            "Specify an HTTPS origin or HTTP loopback origin, "
            "without paths or credentials."
        )
    return origin.rstrip("/")


class Api:
    def __init__(self, origin):
        self.origin = validate_origin(origin)
        self.opener = build_opener(
            NoRedirect(), HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        self.token = None

    def request(self, path, body=None):
        headers = {"Accept": "application/json"}
        payload = None
        if body is not None:
            if not self.token:
                raise ValueError("CSRF token is missing.")
            headers.update(
                {"Content-Type": "application/json", "X-CSRF-TOKEN": self.token}
            )
            payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
        try:
            with self.opener.open(
                Request(self.origin + path, data=payload, headers=headers), timeout=30
            ) as response:
                data = response.read()
                return json.loads(data) if data else None
        except HTTPError as exc:
            # Never include response bodies, passwords, cookies or tokens in logs.
            raise RuntimeError(
                f'{path.split("?")[0]}: HTTP {exc.code}; stopped, no automatic retry.'
            ) from None
        except URLError:
            raise RuntimeError(
                f'{path.split("?")[0]}: connection failed; stopped, no automatic retry.'
            ) from None

    def csrf(self):
        self.token = self.request(ADMIN + "/auth/csrf")["requestToken"]

    def login(self, username, password):
        self.csrf()
        user = self.request(
            ADMIN + "/auth/login", {"username": username, "password": password}
        )
        if "Editor" not in user["roles"]:
            raise ValueError("Editor role required.")
        self.csrf()  # Login changes the principal and antiforgery context.


def prepare(data, now):
    """Reject duplicate keys; exclude events which have already started."""
    events = data["events"]
    if len({event["slug"] for event in events}) != len(events):
        raise ValueError("Duplicate event slug in dataset.")
    return [
        event for event in events if datetime.fromisoformat(event["startsAt"]) > now
    ]


def existing(api, city_id, slug):
    for page in range(1, 1001):
        query = urlencode({"q": slug, "page": page, "page_size": 50})
        result = api.request(ADMIN + "/places?" + query)
        if any(
            item["slug"] == slug and item["cityId"] == city_id
            for item in result["items"]
        ):
            return True
        if page * result["pageSize"] >= result["total"]:
            return False
    raise RuntimeError("Too many search results; stopped without creating a duplicate.")


def import_drafts(api, city_slug, events, now=lambda: datetime.now(timezone.utc)):
    city = api.request("/api/v1/config")["city"]
    if city["slug"] != city_slug:
        raise ValueError("Target city does not match the dataset.")
    categories = {
        item["slug"]: item["id"] for item in api.request("/api/v1/categories")
    }
    tags = {item["slug"]: item["id"] for item in api.request("/api/v1/tags")}
    # Resolve all dictionaries before writing anything. Do not invent category IDs.
    candidates = [
        (
            event,
            dict(
                event["revision"],
                categoryId=categories[event["categorySlug"]],
                tagIds=[tags[tag] for tag in event["tagSlugs"]],
            ),
        )
        for event in events
    ]
    created = skipped = 0
    for event, revision in candidates:
        slug = event["slug"]
        if datetime.fromisoformat(event["startsAt"]) <= now():
            print(f"SKIP started: {slug}")
            skipped += 1
            continue
        if existing(api, city["id"], slug):
            print(f"SKIP existing: {slug}")
            skipped += 1
            continue
        item = api.request(
            ADMIN + "/places",
            {"cityId": city["id"], "slug": slug, "revision": revision},
        )
        if (
            item["latestRevisionStatus"] != "DRAFT"
            or item["publishedRevisionId"] is not None
        ):
            raise RuntimeError(
                f"Unexpected creation status for {slug}; inspect the admin panel."
            )
        print(f"CREATED DRAFT: {slug}")
        created += 1
    return created, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--origin", default="http://localhost:8080", help="CityVibe origin"
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Create missing drafts; default is offline preview",
    )
    parser.add_argument(
        "--username", help="Editor username (password is requested interactively)"
    )
    args = parser.parse_args()
    try:
        data = json.loads(DATA.read_text(encoding="utf-8"))
        events = prepare(data, datetime.now(timezone.utc))
        print(f'Upcoming announcements: {len(events)} / {len(data["events"])}')
        for event in events:
            print(f'{event["startsAt"]} | {event["revision"]["name"]}')
        if not args.apply or not events:
            return 0
        api = Api(args.origin)
        username = args.username or input("Editor username: ")
        api.login(username, getpass.getpass("Editor password: "))
        created, skipped = import_drafts(api, data["citySlug"], events)
        print(
            f"Created: {created}; skipped: {skipped}. No drafts submitted or published."
        )
        return 0
    except (ValueError, KeyError, RuntimeError, OSError) as exc:
        print(f"Import stopped: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())

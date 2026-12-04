#!/usr/bin/env python3
"""Create missing student places and collections as DRAFTs via the admin API.

Default: offline preview. --apply requires an Editor account; never publishes.
"""
import argparse
import getpass
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from importlib import import_module
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

# Reuse the audited event importer's cookie/CSRF/login and no-redirect client.
client = import_module("import-event-drafts")
Api, ADMIN = client.Api, client.ADMIN
DATA = Path(__file__).resolve().parents[1] / "data" / "belgorod-student-collections.json"


def https(url):
    u = urlsplit(url)
    return u.scheme == "https" and bool(u.hostname) and not u.username and not u.password


def fresh(value, now):
    stamp = datetime.fromisoformat(value)
    return stamp.tzinfo is not None and now - timedelta(days=30) < stamp <= now


def prepare(data, now):
    places, collections = data["places"], data["collections"]
    for rows in (places, collections):
        slugs = [r["slug"] for r in rows]
        if len(set(slugs)) != len(slugs) or not all(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", s) for s in slugs):
            raise ValueError("Invalid or duplicate slug.")
    known = {p["slug"] for p in places}
    for p in places:
        r = p["revision"]
        if not fresh(r["checkedAt"], now):
            raise ValueError(f'Stale place verification: {p["slug"]}; verify sources again.')
        if r["media"] != []:
            raise ValueError("Media module is disabled; bundled covers must not be sent to API.")
        if not https(r["websiteUrl"]) or not https(p["photo"]["sourcePage"]) or not https(p["photo"]["imageUrl"]):
            raise ValueError("Invalid source URL.")
        if not any(s["sourceType"] == "official" and https(s["sourceUrl"]) and fresh(s["checkedAt"], now) for s in r["sources"]):
            raise ValueError("Fresh official source required.")
        route = urlsplit(r["mapUrl"])
        q = parse_qs(route.query)
        points = q.get("rtext", [""])[0].split("~")
        if not (https(r["mapUrl"]) and route.hostname == "yandex.ru" and route.path == "/maps/" and q.get("mode") == ["routes"] and q.get("rtt") == ["pd"] and len(points) == 2 and points[0] != points[1]):
            raise ValueError("Walking route from stop to place required.")
        for point in points:
            lat, lon = map(float, point.split(","))
            if not (50.5 <= lat <= 50.7 and 36.4 <= lon <= 36.7):
                raise ValueError("Route endpoint is outside Belgorod.")
    for c in collections:
        slugs = c["placeSlugs"]
        if not slugs or len(slugs) != len(set(slugs)) or not set(slugs) <= known:
            raise ValueError("Invalid collection membership.")
        due = datetime.fromisoformat(c["reviewDueAt"])
        if due.tzinfo is None or not now < due <= now + timedelta(days=31):
            raise ValueError("Collection review date expired or invalid.")
    return places, collections


def find_item(api, resource, slug, city_id=None):
    for page in range(1, 1001):
        query = urlencode({"q": slug, "page": page, "page_size": 50})
        result = api.request(ADMIN + "/" + resource + "?" + query)
        for item in result["items"]:
            if item["slug"] == slug and (city_id is None or item["cityId"] == city_id):
                return item
        if page * result["pageSize"] >= result["total"]:
            return None
    raise RuntimeError("Too many search results; stopped without creating duplicates.")


def create_draft(api, resource, slug, body):
    item = api.request(ADMIN + "/" + resource, body)
    if item["latestRevisionStatus"] != "DRAFT" or item["publishedRevisionId"] is not None:
        raise RuntimeError(f"Unexpected creation status for {slug}; inspect the admin panel.")
    print(f"CREATED DRAFT: {slug}")
    return item


def import_drafts(api, city_slug, places, collections):
    city = api.request("/api/v1/config")["city"]
    if city["slug"] != city_slug:
        raise ValueError("Target city does not match the dataset.")
    categories = {x["slug"]: x["id"] for x in api.request("/api/v1/categories")}
    tags = {x["slug"]: x["id"] for x in api.request("/api/v1/tags")}
    candidates = [(p, dict(p["revision"], categoryId=categories[p["categorySlug"]],
                           tagIds=[tags[tag] for tag in p["tagSlugs"]])) for p in places]
    ids = {}
    created = skipped = 0
    for p, revision in candidates:
        slug = p["slug"]
        item = find_item(api, "places", slug, city["id"])
        if item is not None:
            # Do not silently link a collection to a renamed/unrelated place.
            old = api.request(ADMIN + "/place-revisions/" + item["latestRevisionId"])
            if old["name"] != revision["name"]:
                raise ValueError(f"Existing place name differs for {slug}; inspect manually.")
            print(f"SKIP existing: {slug}")
            skipped += 1
        else:
            item = create_draft(api, "places", slug, {"cityId": city["id"], "slug": slug, "revision": revision})
            created += 1
        ids[slug] = item["id"]
    for c in collections:
        slug = c["slug"]
        if find_item(api, "collections", slug) is not None:
            print(f"SKIP existing: {slug}")
            skipped += 1
            continue
        revision = {k: c[k] for k in ("title", "description", "reviewDueAt")}
        revision["items"] = [{"placeId": ids[s], "position": i} for i, s in enumerate(c["placeSlugs"])]
        create_draft(api, "collections", slug, {"slug": slug, "revision": revision})
        created += 1
    return created, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="http://localhost:8080")
    parser.add_argument("--username", help="Editor username (password is requested interactively)")
    parser.add_argument("--apply", action="store_true", help="Create missing drafts; default is offline preview")
    args = parser.parse_args()
    try:
        data = json.loads(DATA.read_text(encoding="utf-8"))
        places, collections = prepare(data, datetime.now(timezone.utc))
        print(f'Places: {len(places)}; collections: {len(collections)}')
        for p in places:
            print(f'{p["revision"]["name"]} | {p["nearestStop"]}')
        for c in collections:
            print(f'{c["title"]}: {len(c["placeSlugs"])} places')
        if not args.apply:
            return 0
        api = Api(args.origin)
        api.login(args.username or input("Editor username: "), getpass.getpass("Editor password: "))
        created, skipped = import_drafts(api, data["citySlug"], places, collections)
        print(f"Created: {created}; skipped: {skipped}. No drafts submitted or published.")
        return 0
    except (ValueError, KeyError, RuntimeError, OSError) as exc:
        print(f"Import stopped: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())

"""Offline regression tests for student collection imports."""
import copy
import importlib
import json
import unittest
from datetime import datetime
from urllib.parse import parse_qs, urlsplit

importer = importlib.import_module("import-student-collections")
DATA = json.loads(importer.DATA.read_text(encoding="utf-8"))
NOW = datetime.fromisoformat("2026-12-04T02:00:00+00:00")

class FakeApi:
    def __init__(self):
        self.places = {}
        self.collections = {}
        self.revisions = {}
        self.writes = []
        self.city_slug = DATA["citySlug"]

    def request(self, path, body=None):
        url = urlsplit(path)
        if body is None:
            if path == "/api/v1/config":
                return {"city": {"id": "belgorod-id", "slug": self.city_slug}}
            if path == "/api/v1/categories":
                return [{"slug": slug, "id": "cat-" + slug} for slug in {"culture", "creative"}]
            if path == "/api/v1/tags":
                return [{"slug": slug, "id": "tag-" + slug} for p in DATA["places"] for slug in p["tagSlugs"]]
            if url.path.startswith(importer.ADMIN + "/place-revisions/"):
                return self.revisions[url.path.split("/")[-1]]
            if url.path in {importer.ADMIN + "/places", importer.ADMIN + "/collections"}:
                rows = getattr(self, url.path.split("/")[-1])
                q = parse_qs(url.query)["q"][0]
                matches = [r for s, r in rows.items() if q in s]
                return {"items": matches, "total": len(matches), "pageSize": 50}
            raise AssertionError(path)
        self.writes.append((path, body))
        resource = url.path.split("/")[-1]
        assert resource in {"places", "collections"}, path
        slug = body["slug"]
        revision_id = "rev-" + slug
        r = {"slug": slug, "id": "id-" + slug, "latestRevisionId": revision_id,
             "latestRevisionStatus": "DRAFT", "publishedRevisionId": None}
        if resource == "places":
            r["cityId"] = body["cityId"]
        else:
            assert all(i["placeId"] in {p["id"] for p in self.places.values()} for i in body["revision"]["items"])
        getattr(self, resource)[slug] = r
        self.revisions[revision_id] = body["revision"]
        return r


class StudentCollectionsTests(unittest.TestCase):
    def test_create_places_before_collections_and_repeat_without_writes(self):
        places, collections = importer.prepare(DATA, NOW)
        api = FakeApi()
        self.assertEqual(importer.import_drafts(api, DATA["citySlug"], places, collections), (6, 0))
        self.assertEqual([p for p, _ in api.writes], [importer.ADMIN + "/places"] * 4 + [importer.ADMIN + "/collections"] * 2)
        for collection in collections:
            revision = api.revisions["rev-" + collection["slug"]]
            self.assertEqual(revision["items"], [{"placeId": "id-" + s, "position": i} for i, s in enumerate(collection["placeSlugs"])])
        for place in places:
            revision = api.revisions["rev-" + place["slug"]]
            self.assertEqual(revision["media"], [])
            self.assertEqual(revision["mapUrl"], place["revision"]["mapUrl"])
            self.assertEqual(revision["priceType"], "UNKNOWN")
        self.assertEqual(importer.import_drafts(api, DATA["citySlug"], places, collections), (0, 6))
        self.assertEqual(len(api.writes), 6)

    def test_renamed_place_stops_instead_of_wrong_link(self):
        places, collections = importer.prepare(DATA, NOW)
        api = FakeApi()
        importer.import_drafts(api, DATA["citySlug"], places, collections)
        api.revisions["rev-" + places[0]["slug"]]["name"] = "Unrelated"
        with self.assertRaisesRegex(ValueError, "name differs"):
            importer.import_drafts(api, DATA["citySlug"], places, collections)
        self.assertEqual(len(api.writes), 6)

    def test_wrong_city_and_unresolved_dictionary_stop_before_writes(self):
        places, collections = importer.prepare(DATA, NOW)
        api = FakeApi()
        api.city_slug = "other"
        with self.assertRaisesRegex(ValueError, "city"):
            importer.import_drafts(api, DATA["citySlug"], places, collections)
        api.city_slug = DATA["citySlug"]
        altered = copy.deepcopy(places)
        altered[0]["categorySlug"] = "nonexistent"
        with self.assertRaises(KeyError):
            importer.import_drafts(api, DATA["citySlug"], altered, collections)
        self.assertFalse(api.writes)

    def test_invalid_data_rejected_offline(self):
        changes = [
            lambda d: d["places"].append(d["places"][0]),
            lambda d: d["collections"][0]["placeSlugs"].append("missing"),
            lambda d: d["collections"][0]["placeSlugs"].append(d["collections"][0]["placeSlugs"][0]),
            lambda d: d["places"][0]["revision"].update(mapUrl="https://yandex.ru/maps/?text=Белгород"),
            lambda d: d["places"][0]["revision"].update(sources=[]),
            lambda d: d["places"][0]["revision"].update(media=[{"url": "https://example.com/image.jpg"}]),
            lambda d: d["places"][0]["revision"].update(checkedAt="2026-01-01T00:00:00Z"),
            lambda d: d["collections"][0].update(reviewDueAt="2026-12-01T00:00:00Z"),
        ]
        for change in changes:
            d = copy.deepcopy(DATA)
            change(d)
            with self.assertRaises(ValueError):
                importer.prepare(d, NOW)


if __name__ == "__main__":
    unittest.main()

"""Offline contract tests of the opt-in importer; no real DB or credentials."""
import importlib.util
import json
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import unittest
from urllib.parse import parse_qs, urlsplit

SPEC = importlib.util.spec_from_file_location('importer', Path(__file__).with_name('import-event-drafts.py'))
importer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(importer)
DATA = json.loads(importer.DATA.read_text(encoding='utf-8'))
NOW = datetime.fromisoformat('2026-12-04T00:00:00+03:00')


class ApiHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, body, status=200, cookies=None):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        if cookies:
            self.send_header('Set-Cookie', cookies)
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_GET(self):
        url = urlsplit(self.path)
        path = url.path
        if path == importer.ADMIN + '/auth/csrf':
            signed_in = 'session=test-session' in self.headers.get('Cookie', '')
            return self.reply({'requestToken': 'staff-token' if signed_in else 'anon-token'},
                              cookies='csrf=test-csrf; Path=/')
        if path == '/api/v1/config':
            return self.reply({'city': {'id': 'city-1', 'slug': 'belgorod'}, 'features': {'events': False}})
        if path == '/api/v1/categories':
            return self.reply([{'slug': slug, 'id': 'cat-' + slug} for slug in ['culture', 'entertainment', 'creative']])
        if path == '/api/v1/tags':
            return self.reply([{'slug': slug, 'id': 'tag-' + slug} for slug in sorted({tag for row in DATA['events'] for tag in row['tagSlugs']})])
        if path == importer.ADMIN + '/places':
            query = parse_qs(url.query)['q'][0]
            matches = [item for item in self.server.records if query in item['slug']]
            return self.reply({'items': matches, 'pageSize': 50, 'total': len(matches)})
        self.reply({}, 404)

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        cookie = self.headers.get('Cookie', '')
        token = self.headers.get('X-CSRF-TOKEN')
        if self.path == importer.ADMIN + '/auth/login':
            if 'csrf=test-csrf' not in cookie or token != 'anon-token':
                return self.reply({}, 403)
            return self.reply({'roles': ['Editor']}, cookies='session=test-session; Path=/')
        if self.path == importer.ADMIN + '/places':
            if 'session=test-session' not in cookie or token != 'staff-token':
                return self.reply({}, 403)
            if self.server.fail_write:
                return self.reply({}, 409)
            item = dict(data, latestRevisionStatus='DRAFT', publishedRevisionId=None)
            self.server.records.append(item)
            return self.reply(item, 201)
        self.reply({}, 404)


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), ApiHandler)
        self.server.records = []
        self.server.fail_write = False
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.api = importer.Api(f'http://127.0.0.1:{self.server.server_port}')

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def test_create_drafts_then_skip_duplicates(self):
        self.api.login('editor', 'fake-test-password')
        events = importer.prepare(DATA, NOW)
        self.assertEqual(importer.import_drafts(self.api, 'belgorod', events, lambda: NOW), (4, 0))
        self.assertEqual(importer.import_drafts(self.api, 'belgorod', events, lambda: NOW), (0, 4))
        self.assertEqual(len(self.server.records), 4)
        for item, event in zip(self.server.records, events):
            self.assertEqual(item['revision']['mapUrl'], event['revision']['mapUrl'])
            self.assertEqual(item['revision']['categoryId'], 'cat-' + event['categorySlug'])
            self.assertEqual(item['latestRevisionStatus'], 'DRAFT')
            self.assertIsNone(item['publishedRevisionId'])
            self.assertNotIn('startsAt', item['revision'])

    def test_skip_started(self):
        self.assertEqual(len(importer.prepare(DATA, datetime.fromisoformat('2026-12-06T10:00:00+03:00'))), 2)
        self.assertEqual(importer.prepare(DATA, datetime.fromisoformat('2026-12-12T18:00:00+03:00')), [])

    def test_http_failure_stops_writes(self):
        self.api.login('editor', 'fake-test-password')
        self.server.fail_write = True
        with self.assertRaisesRegex(RuntimeError, 'HTTP 409'):
            importer.import_drafts(self.api, 'belgorod', importer.prepare(DATA, NOW), lambda: NOW)
        self.assertEqual(self.server.records, [])

    def test_origin_security(self):
        for forbidden in ['http://example.com', 'https://user:pass@example.com', 'https://example.com/api', 'https://example.com/?q=x']:
            with self.assertRaises(ValueError):
                importer.validate_origin(forbidden)
        self.assertEqual(importer.validate_origin('https://example.com/'), 'https://example.com')

    def test_data_contract(self):
        self.assertEqual(len(DATA['events']), 4)
        self.assertEqual(len({event['revision']['mapUrl'] for event in DATA['events']}), 3)
        for event in DATA['events']:
            revision = event['revision']
            url = urlsplit(revision['mapUrl'])
            self.assertEqual(url.hostname, 'yandex.ru')
            self.assertEqual(parse_qs(url.query)['rtt'], ['pd'])
            self.assertEqual(len(parse_qs(url.query)['rtext'][0].split('~')), 2)
            self.assertFalse(revision['media'])
            self.assertLessEqual(len(revision['description']), 2000)
        self.assertEqual(DATA['events'][0]['revision']['sources'][0]['sourceType'], 'secondary')


if __name__ == '__main__':
    unittest.main()

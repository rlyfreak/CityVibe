import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { getAnnouncementPoster } from "../src/shared/ui/announcementPoster.ts";

const cases = [
  ["announcement-bgtu-open-day-2026-12-06", "День открытых дверей БГТУ — 6 декабря", "bgtu-open-day-2026-12-06.jpg"],
  ["announcement-chay-2026-12-12", "Фестиваль авторского «ЧАЙ» — 12 декабря", "chay-2026-12-12.webp"],
  ["announcement-aura-show-2026-12-12", "Аура Шоу: 100 лет музыки в кино — 12 декабря", "aura-show-2026-12-12.webp"],
];

test("all reviewed announcement posters are bundled images with HTTPS attribution", async () => {
  for (const [slug, name, file] of cases) {
    const poster = getAnnouncementPoster({ slug, name, media: [] });
    assert.ok(poster);
    assert.ok(poster.image.altText);
    assert.ok(poster.sourceLabel);
    assert.equal(new URL(poster.sourceUrl).protocol, "https:");
    assert.ok(poster.image.url.endsWith("/" + file));
    const buffer = await readFile(new URL(poster.image.url));
    assert.ok(buffer.length > 1000);
    if (file.endsWith(".jpg")) assert.equal(buffer.subarray(0, 3).toString("hex"), "ffd8ff");
    else {
      assert.equal(buffer.subarray(0, 4).toString(), "RIFF");
      assert.equal(buffer.subarray(8, 12).toString(), "WEBP");
    }
  }
});

test("do not show stale or unrelated posters or override API media", () => {
  for (const [slug, name] of cases) {
    assert.equal(getAnnouncementPoster({ slug, name: name + " (перенос)", media: [] }), undefined);
    assert.equal(getAnnouncementPoster({ slug: "demo-park", name, media: [] }), undefined);
    assert.equal(getAnnouncementPoster({ slug, name, media: [{ id: "api", url: "/media/123", altText: "API" }] }), undefined);
  }
  assert.equal(getAnnouncementPoster({ slug: "announcement-gotoparty-2026-12-05", name: "ГотоParty — 5 декабря", media: [] }), undefined);
});

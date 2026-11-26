-- Synthetic QA fixture; only the explicitly dedicated QA database may be populated.
-- Derived from CatalogDatabaseFixture.SeedSql. Dates are relative to the live clock.
BEGIN;
DO $guard$
BEGIN
    IF current_database() <> 'cityvibe_pr6_qa' THEN
        RAISE EXCEPTION 'Refusing to seed any database except cityvibe_pr6_qa';
    END IF;
    IF EXISTS (SELECT 1 FROM places) THEN
        RAISE EXCEPTION 'QA catalogue is not empty; refusing to overwrite or duplicate data';
    END IF;
END;
$guard$;

CREATE TEMP TABLE catalog_test_data
ON COMMIT DROP AS
SELECT *
FROM (VALUES
    ('test-gallery', 'A Gallery', 'culture',
     'FIXED', 50000, 50000, 40, 60,
     'ACTIVE', 'PUBLISHED', 1, true,
     'Галерея 100%_'),

    ('test-museum', 'B Museum', 'culture',
     'RANGE', 30000, 60000, 60, 90,
     'ACTIVE', 'PUBLISHED', 1, true,
     'Museum description'),

    ('test-park', 'C Park', 'outdoors',
     'FREE', 0, 0, 30, 120,
     'ACTIVE', 'PUBLISHED', 1, true,
     'Park description'),

    ('test-cafe', 'D Cafe', 'food',
     'FROM', 70000, NULL, 30, 90,
     'ACTIVE', 'PUBLISHED', 1, true,
     'Cafe description'),

    ('test-studio', 'E Studio', 'creative',
     'UNKNOWN', NULL, NULL, NULL, NULL,
     'ACTIVE', 'PUBLISHED', 1, true,
     'Studio description'),

    ('test-hidden', 'Hidden', 'culture',
     'FREE', 0, 0, 30, 60,
     'SUSPENDED', 'PUBLISHED', 1, true,
     'Hidden description'),

    ('test-archived', 'Archived', 'culture',
     'FREE', 0, 0, 30, 60,
     'ARCHIVED', 'PUBLISHED', 1, true,
     'Archived description'),

    ('test-draft', 'Draft', 'culture',
     'FREE', 0, 0, 30, 60,
     'ACTIVE', 'DRAFT', 1, true,
     'Draft description'),

    ('test-expired', 'Expired', 'culture',
     'FREE', 0, 0, 30, 60,
     'ACTIVE', 'PUBLISHED', 31, true,
     'Expired description'),

    ('test-no-source', 'No source', 'culture',
     'FREE', 0, 0, 30, 60,
     'ACTIVE', 'PUBLISHED', 1, false,
     'No source description'),

    ('test-incomplete', 'Incomplete', 'culture',
     'FREE', 0, 0, 30, 60,
     'ACTIVE', 'PUBLISHED', 1, true,
     NULL)

) AS data(
    slug, name, category_slug,
    price_type, price_min, price_max,
    duration_min, duration_max,
    entity_status, revision_status,
    age_days, has_source, description
);

INSERT INTO places (
    id, city_id, slug, status,
    created_at, row_version
)
SELECT
    gen_random_uuid(),
    c.id,
    d.slug,
    d.entity_status,
    CURRENT_TIMESTAMP,
    1
FROM catalog_test_data d
CROSS JOIN cities c
WHERE c.slug = 'belgorod';

INSERT INTO place_revisions (
    id, place_id, revision_no,
    name, description, category_id, address,
    price_type, price_min_kopecks, price_max_kopecks,
    duration_min_minutes, duration_max_minutes,
    opening_hours, map_url,
    checked_at, review_due_at,
    status, author_id, version
)
SELECT
    gen_random_uuid(),
    p.id,
    1,
    d.name,
    d.description,
    c.id,
    'Test address',
    d.price_type,
    d.price_min,
    d.price_max,
    d.duration_min,
    d.duration_max,
    '10:00-18:00',
    'https://example.com/map',
    CURRENT_TIMESTAMP
        - make_interval(days => d.age_days),
    CURRENT_TIMESTAMP
        + make_interval(days => 30 - d.age_days),
    d.revision_status,
    gen_random_uuid(),
    1
FROM catalog_test_data d
JOIN places p ON p.slug = d.slug
JOIN categories c ON c.slug = d.category_slug;

UPDATE places p
SET published_revision_id = r.id
FROM place_revisions r
WHERE r.place_id = p.id
  AND r.revision_no = 1;

INSERT INTO content_sources (
    id, revision_id, source_url,
    source_type, checked_at
)
SELECT
    gen_random_uuid(),
    r.id,
    'https://example.com/source/' || p.slug,
    'official',
    r.checked_at
FROM places p
JOIN place_revisions r ON r.place_id = p.id
JOIN catalog_test_data d ON d.slug = p.slug
WHERE d.has_source;

INSERT INTO place_revision_tags (
    revision_id, tag_id
)
SELECT r.id, t.id
FROM (VALUES
    ('test-gallery', 'quiet'),
    ('test-gallery', 'solo'),
    ('test-museum', 'art'),
    ('test-museum', 'solo'),
    ('test-park', 'quiet'),
    ('test-park', 'friends'),
    ('test-cafe', 'social'),
    ('test-cafe', 'with-friend'),
    ('test-studio', 'art'),
    ('test-studio', 'solo')
) AS data(place_slug, tag_slug)
JOIN places p ON p.slug = data.place_slug
JOIN place_revisions r ON r.place_id = p.id
JOIN tags t ON t.slug = data.tag_slug;

COMMIT;

/* ============================================================
   MOCK-БД. Публичный каталог = places.json backend (5 мест).
   Административные наборы читаются из fixtures; если их нет —
   достраиваются из публичных данных и служебного демо-набора.
   ============================================================ */
import type {
  EntityStatus,
  PriceType,
  RevisionStatus,
  Role,
  ContentSourceDto,
  RevisionMediaDto,
  CollectionItemDto,
  AuditLogDto,
} from "../types";
import { loadFixtures, type FixtureBundle } from "../fixtures";

export const SEED_VERSION = 8;
export const CITY_ID = "10000000-0000-0000-0000-000000000001";
export const RECHECK_DAYS = 30;
/* Служебные записи нужны только когда fixtures ревизий нет */
export const INCLUDE_ADMIN_DEMO = true;

export interface User {
  id: string;
  username: string;
  password: string;
  displayName: string;
  roles: Role[];
}
export interface Entity {
  id: string;
  cityId: string;
  slug: string;
  status: EntityStatus;
  publishedRevisionId: string | null;
  createdAt: string;
  version: number;
}
export interface BaseRev {
  id: string;
  entityId: string;
  revisionNo: number;
  status: RevisionStatus;
  authorId: string;
  version: number;
  submittedAt: string | null;
  updatedAt: string;
  checkedAt: string | null;
  reviewDueAt: string | null;
}
export interface PlaceRev extends BaseRev {
  name: string;
  description: string;
  categoryId: string;
  address: string;
  priceType: PriceType;
  priceMinKopecks: number | null;
  priceMaxKopecks: number | null;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  openingHours: string;
  websiteUrl: string;
  mapUrl: string;
  ageLabel: string;
  tagIds: string[];
  sources: ContentSourceDto[];
  media: RevisionMediaDto[];
}
export interface CollRev extends BaseRev {
  title: string;
  description: string;
  items: CollectionItemDto[];
  media: RevisionMediaDto[];
}
export interface MediaAsset {
  id: string;
  url: string;
  altText: string;
}

export interface Db {
  meta: { version: number; seededAt: number; source: "fixtures" | "seed" };
  users: User[];
  sessions: Record<string, { userId: string; createdAt: number }>;
  csrf: Record<string, number>;
  loginAttempts: Record<string, number[]>;
  reqTimes: number[];
  searchTimes: number[];
  city: { id: string; slug: string; name: string; isActive: boolean };
  categories: { id: string; slug: string; name: string }[];
  tags: {
    id: string;
    slug: string;
    name: string;
    kind: "interest" | "company";
  }[];
  places: Entity[];
  placeRevisions: PlaceRev[];
  collections: Entity[];
  collectionRevisions: CollRev[];
  media: MediaAsset[];
  audit: AuditLogDto[];
}

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
const iso = (d: Date) => d.toISOString();
export const dueFrom = (checkedAt: string | null) =>
  checkedAt
    ? iso(new Date(new Date(checkedAt).getTime() + RECHECK_DAYS * 86400_000))
    : null;
const at = (prefix: string, n: number) =>
  `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const versionOf = (etag: unknown) =>
  Number(String(etag ?? "1").replace(/"/g, "")) || 1;
const CHECKED = "2026-11-24T19:00:00Z";

function builtin() {
  const categories = [
    { id: at("50000000", 1), slug: "culture", name: "Культура" },
    { id: at("50000000", 2), slug: "food", name: "Кафе и рестораны" },
    { id: at("50000000", 3), slug: "entertainment", name: "Развлечения" },
    { id: at("50000000", 4), slug: "outdoors", name: "Парки и прогулки" },
    { id: at("50000000", 5), slug: "sport", name: "Активный отдых" },
    { id: at("50000000", 6), slug: "creative", name: "Творчество" },
  ];
  const tags = [
    {
      id: at("51000000", 1),
      slug: "quiet",
      name: "Спокойный отдых",
      kind: "interest" as const,
    },
    {
      id: at("51000000", 2),
      slug: "active",
      name: "Активный отдых",
      kind: "interest" as const,
    },
    {
      id: at("51000000", 3),
      slug: "art",
      name: "Искусство",
      kind: "interest" as const,
    },
    {
      id: at("51000000", 4),
      slug: "social",
      name: "Общение",
      kind: "interest" as const,
    },
    {
      id: at("51000000", 5),
      slug: "new-experiences",
      name: "Новые впечатления",
      kind: "interest" as const,
    },
    {
      id: at("51000000", 6),
      slug: "photography",
      name: "Фотография",
      kind: "interest" as const,
    },
    {
      id: at("51000000", 7),
      slug: "solo",
      name: "Один",
      kind: "company" as const,
    },
    {
      id: at("51000000", 8),
      slug: "with-friend",
      name: "С другом",
      kind: "company" as const,
    },
    {
      id: at("51000000", 9),
      slug: "couple",
      name: "Вдвоём",
      kind: "company" as const,
    },
    {
      id: at("51000000", 10),
      slug: "friends",
      name: "С друзьями",
      kind: "company" as const,
    },
    {
      id: at("51000000", 11),
      slug: "family",
      name: "С семьёй",
      kind: "company" as const,
    },
  ];
  const users: User[] = [
    {
      id: at("30000000", 1),
      username: "demo-editor",
      password: "demo-editor",
      displayName: "demo-editor",
      roles: ["Editor"],
    },
    {
      id: at("30000000", 2),
      username: "demo-admin",
      password: "demo-admin",
      displayName: "demo-admin",
      roles: ["Admin"],
    },
    {
      id: at("30000000", 3),
      username: "demo-moderator",
      password: "demo-moderator",
      displayName: "demo-moderator",
      roles: ["Moderator"],
    },
  ];
  const P = (
    n: number,
    slug: string,
    name: string,
    category: string,
    priceType: PriceType,
    min: number | null,
    max: number | null,
    dmin: number | null,
    dmax: number | null,
  ) => ({
    id: at("20000000", n),
    slug,
    name,
    category,
    address: `Демонстрационный адрес ${n}`,
    priceType,
    priceMinKopecks: min,
    priceMaxKopecks: max,
    durationMinMinutes: dmin,
    durationMaxMinutes: dmax,
    checkedAt: CHECKED,
    media: [],
  });
  const places = [
    P(
      1,
      "demo-gallery",
      "Демо-галерея",
      "culture",
      "FIXED",
      50000,
      50000,
      40,
      60,
    ),
    P(2, "demo-cafe", "Демо-кафе", "food", "FROM", 70000, null, 30, 90),
    P(3, "demo-museum", "Демо-музей", "culture", "RANGE", 30000, 60000, 60, 90),
    P(4, "demo-park", "Демо-парк", "outdoors", "FREE", 0, 0, 30, 120),
    P(
      5,
      "demo-studio",
      "Демо-студия",
      "creative",
      "UNKNOWN",
      null,
      null,
      null,
      null,
    ),
  ];
  const placeDetails = [
    {
      ...places[2],
      description:
        "Синтетическая карточка для разработки и тестирования CityVibe.",
      openingHours: "10:00-18:00",
      ageLabel: "6+",
      websiteUrl: null,
      mapUrl: "https://example.com/map",
      officialSourceUrl: "https://example.com/source",
      tags: [tags[0], tags[2], tags[7]],
    },
  ];
  const collections = [
    {
      id: at("90000000", 1),
      slug: "quiet-weekend",
      title: "Спокойные выходные",
      description: "Демонстрационная подборка для спокойного отдыха.",
      placeCount: 3,
    },
    {
      id: at("90000000", 2),
      slug: "creative-day",
      title: "Творческий день",
      description: "Демонстрационная подборка творческих мест.",
      placeCount: 2,
    },
  ];
  return { categories, tags, users, places, placeDetails, collections };
}

/* Fallback-набор для модерации, если fixtures ревизий не переданы */
const ADMIN_DEMO = [
  {
    n: 6,
    slug: "demo-draft",
    name: "Демо-черновик",
    cat: "creative",
    status: "ACTIVE" as EntityStatus,
    revs: ["DRAFT"] as RevisionStatus[],
    expired: false,
  },
  {
    n: 7,
    slug: "demo-review",
    name: "Демо-место на проверке",
    cat: "entertainment",
    status: "ACTIVE" as EntityStatus,
    revs: ["PENDING_REVIEW"] as RevisionStatus[],
    expired: false,
  },
  {
    n: 8,
    slug: "demo-hidden",
    name: "Демо-скрытое место",
    cat: "food",
    status: "SUSPENDED" as EntityStatus,
    revs: ["PUBLISHED", "APPROVED"] as RevisionStatus[],
    expired: false,
  },
  {
    n: 9,
    slug: "demo-expired",
    name: "Демо-просроченное место",
    cat: "culture",
    status: "ACTIVE" as EntityStatus,
    revs: ["PUBLISHED"] as RevisionStatus[],
    expired: true,
  },
  {
    n: 10,
    slug: "demo-needs-info",
    name: "Демо-место с замечаниями",
    cat: "sport",
    status: "ACTIVE" as EntityStatus,
    revs: ["NEEDS_INFO"] as RevisionStatus[],
    expired: false,
  },
];
const LOCAL_COMPOSITION: Record<string, string[]> = {
  "quiet-weekend": ["demo-gallery", "demo-museum", "demo-park"],
  "creative-day": ["demo-studio", "demo-gallery"],
};

export function mkAudit(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  revisionId: string | null,
  before: string | null,
  after: string | null,
  reason: string | null,
  when?: string,
): AuditLogDto {
  return {
    id: uid(),
    actorId,
    action,
    entityType,
    entityId,
    revisionId,
    beforeState: before,
    afterState: after,
    reason,
    timestamp: when ?? iso(new Date()),
    requestId: uid().slice(0, 8),
  };
}

function build(bundle: FixtureBundle): Db {
  const b = builtin();
  const fromFixtures = bundle.source === "fixtures";
  const categories = (fromFixtures ? bundle.categories! : b.categories).map(
    (c: any) => ({ id: c.id, slug: c.slug, name: c.name }),
  );
  const tags = (fromFixtures && bundle.tags?.length ? bundle.tags : b.tags).map(
    (t: any) => ({ id: t.id, slug: t.slug, name: t.name, kind: t.kind }),
  );

  const readRoles = (roles: any): Role[] => {
    const allowed: Role[] = ["Editor", "Moderator", "Admin"];
    const list: string[] = Array.isArray(roles) ? roles : [];
    const out = list.filter((r): r is Role => allowed.includes(r as Role));
    return out.length ? out : ["Editor"];
  };
  const users: User[] = (bundle.users?.length ? bundle.users : b.users).map(
    (u: any) => ({
      id: u.id,
      username: u.username,
      password: u.stagingPassword ?? u.password ?? u.username,
      displayName: u.displayName ?? u.username,
      roles: readRoles(u.roles),
    }),
  );

  const cityCfg = bundle.config?.city;
  const db: Db = {
    meta: {
      version: SEED_VERSION,
      seededAt: Date.now(),
      source: bundle.source,
    },
    users,
    sessions: {},
    csrf: {},
    loginAttempts: {},
    reqTimes: [],
    searchTimes: [],
    city: {
      id: cityCfg?.id ?? CITY_ID,
      slug: cityCfg?.slug ?? "belgorod",
      name: cityCfg?.name ?? "Белгород",
      isActive: true,
    },
    categories,
    tags,
    places: [],
    placeRevisions: [],
    collections: [],
    collectionRevisions: [],
    media: [],
    audit: [],
  };
  const catId = (v: string) =>
    categories.find((c) => c.slug === v || c.id === v)?.id ?? "";
  const tagId = (v: string) =>
    tags.find((t) => t.slug === v || t.id === v)?.id ?? "";
  const editorId =
    users.find((u) => u.roles.includes("Editor"))?.id ?? users[0].id;
  const modId =
    users.find((u) => u.roles.includes("Moderator"))?.id ?? editorId;
  const submitted = new Map(
    (bundle.moderationQueue ?? []).map((q: any) => [
      q.revisionId,
      q.submittedAt,
    ]),
  );

  /* ---------- Места ---------- */
  if (bundle.placeRevisions?.length) {
    bundle.placeRevisions.forEach((d: any) => {
      db.placeRevisions.push({
        id: d.id,
        entityId: d.placeId,
        revisionNo: d.revisionNo,
        status: d.status,
        authorId: d.authorId,
        version: 1,
        submittedAt:
          submitted.get(d.id) ??
          (d.status === "DRAFT" ? null : (d.checkedAt ?? null)),
        updatedAt: d.checkedAt ?? CHECKED,
        checkedAt: d.checkedAt ?? null,
        reviewDueAt: d.reviewDueAt ?? dueFrom(d.checkedAt ?? null),
        name: d.name ?? "",
        description: d.description ?? "",
        categoryId: d.categoryId ?? "",
        address: d.address ?? "",
        priceType: d.priceType ?? "UNKNOWN",
        priceMinKopecks: d.priceMinKopecks ?? null,
        priceMaxKopecks: d.priceMaxKopecks ?? null,
        durationMinMinutes: d.durationMinMinutes ?? null,
        durationMaxMinutes: d.durationMaxMinutes ?? null,
        openingHours: d.openingHours ?? "",
        websiteUrl: d.websiteUrl ?? "",
        mapUrl: d.mapUrl ?? "",
        ageLabel: d.ageLabel ?? "",
        tagIds: d.tagIds ?? [],
        sources: d.sources ?? [],
        media: d.media ?? [],
      });
    });
    const slugById = new Map<string, string>();
    (bundle.places ?? []).forEach((p: any) => slugById.set(p.id, p.slug));
    ADMIN_DEMO.forEach((a) => slugById.set(at("20000000", a.n), a.slug));
    const entities = bundle.adminPlaces?.length
      ? bundle.adminPlaces
      : [...new Set(db.placeRevisions.map((r) => r.entityId))].map((id) => ({
          id,
          cityId: db.city.id,
          slug: slugById.get(id),
          status: "ACTIVE",
          publishedRevisionId:
            db.placeRevisions.find(
              (r) => r.entityId === id && r.status === "PUBLISHED",
            )?.id ?? null,
          createdAt: CHECKED,
          etag: '"1"',
        }));
    entities.forEach((e: any) =>
      db.places.push({
        id: e.id,
        cityId: e.cityId ?? db.city.id,
        slug: e.slug ?? slugById.get(e.id) ?? "place-" + e.id.slice(-4),
        status: e.status ?? "ACTIVE",
        publishedRevisionId: e.publishedRevisionId ?? null,
        createdAt: e.createdAt ?? CHECKED,
        version: versionOf(e.etag),
      }),
    );
  } else {
    /* Fallback: публичные места + служебный демо-набор */
    const listItems = fromFixtures ? bundle.places! : b.places;
    const details = new Map(
      ((fromFixtures ? bundle.placeDetails : b.placeDetails) ?? []).map(
        (d: any) => [d.slug, d],
      ),
    );
    const seeds = listItems.map((item: any, i: number) => {
      const d: any = details.get(item.slug) ?? {};
      return {
        id: item.id ?? at("20000000", i + 1),
        slug: item.slug,
        name: item.name,
        categoryId: catId(item.category),
        address: item.address,
        description:
          d.description ??
          "Синтетическая карточка для разработки и тестирования CityVibe.",
        priceType: item.priceType as PriceType,
        min: item.priceMinKopecks ?? null,
        max: item.priceMaxKopecks ?? null,
        dmin: item.durationMinMinutes ?? null,
        dmax: item.durationMaxMinutes ?? null,
        hours: d.openingHours ?? "",
        age: d.ageLabel ?? "",
        website: d.websiteUrl ?? "",
        mapUrl: d.mapUrl ?? "",
        sourceUrl: d.officialSourceUrl ?? "https://example.com/source",
        tagIds: (d.tags ?? [])
          .map((t: any) => tagId(t.slug ?? t.id))
          .filter(Boolean),
        checkedAt: item.checkedAt ?? CHECKED,
        status: "ACTIVE" as EntityStatus,
        revs: [
          { id: at("40000000", i + 1), status: "PUBLISHED" as RevisionStatus },
        ],
      };
    });
    if (INCLUDE_ADMIN_DEMO)
      ADMIN_DEMO.forEach((a) =>
        seeds.push({
          id: at("20000000", a.n),
          slug: a.slug,
          name: a.name,
          categoryId: catId(a.cat),
          address: `Демонстрационный адрес ${a.n}`,
          description: "Служебная запись стенда для проверки модерации.",
          priceType: "RANGE" as PriceType,
          min: 20000,
          max: 60000,
          dmin: 45,
          dmax: 90,
          hours: "10:00-18:00",
          age: "6+",
          website: "",
          mapUrl: "",
          sourceUrl: "https://example.com/source",
          tagIds: [tagId("quiet")].filter(Boolean),
          checkedAt: a.expired ? "2026-10-01T09:00:00Z" : CHECKED,
          status: a.status,
          revs: a.revs.map((status, k) => ({
            id: at("40000000", a.n * 100 + k),
            status,
          })),
        }),
      );
    seeds.forEach((s) => {
      const entity: Entity = {
        id: s.id,
        cityId: db.city.id,
        slug: s.slug,
        status: s.status,
        publishedRevisionId: null,
        createdAt: s.checkedAt,
        version: 1,
      };
      s.revs.forEach((r, no) => {
        db.placeRevisions.push({
          id: r.id,
          entityId: s.id,
          revisionNo: no + 1,
          status: r.status,
          authorId: editorId,
          version: 1,
          submittedAt: r.status === "DRAFT" ? null : s.checkedAt,
          updatedAt: s.checkedAt,
          checkedAt: s.checkedAt,
          reviewDueAt: dueFrom(s.checkedAt),
          name: s.name,
          description: s.description,
          categoryId: s.categoryId,
          address: s.address,
          priceType: s.priceType,
          priceMinKopecks: s.min,
          priceMaxKopecks: s.max,
          durationMinMinutes: s.dmin,
          durationMaxMinutes: s.dmax,
          openingHours: s.hours,
          websiteUrl: s.website,
          mapUrl: s.mapUrl,
          ageLabel: s.age,
          tagIds: s.tagIds,
          media: [],
          sources: [
            {
              id: uid(),
              sourceUrl: s.sourceUrl,
              sourceType: "official",
              checkedAt: s.checkedAt,
              evidenceNote: "Демонстрационный источник",
            },
          ],
        });
        if (r.status === "PUBLISHED") entity.publishedRevisionId = r.id;
      });
      entity.version = entity.publishedRevisionId ? 2 : 1;
      db.places.push(entity);
    });
  }

  /* ---------- Подборки ---------- */
  if (bundle.collectionRevisions?.length) {
    bundle.collectionRevisions.forEach((d: any) => {
      /* В CollectionRevisionDto нет checkedAt — выводим его из reviewDueAt (§27) */
      const checkedAt = d.reviewDueAt
        ? iso(new Date(Date.parse(d.reviewDueAt) - RECHECK_DAYS * 86400_000))
        : CHECKED;
      db.collectionRevisions.push({
        id: d.id,
        entityId: d.collectionId,
        revisionNo: d.revisionNo,
        status: d.status,
        authorId: d.authorId,
        version: 1,
        submittedAt:
          submitted.get(d.id) ?? (d.status === "DRAFT" ? null : checkedAt),
        updatedAt: checkedAt,
        checkedAt,
        reviewDueAt: d.reviewDueAt ?? dueFrom(checkedAt),
        title: d.title ?? "",
        description: d.description ?? "",
        items: d.items ?? [],
        media: d.media ?? [],
      });
    });
    const entities = bundle.adminCollections?.length
      ? bundle.adminCollections
      : [...new Set(db.collectionRevisions.map((r) => r.entityId))].map(
          (id) => ({
            id,
            cityId: db.city.id,
            slug: "collection-" + id.slice(-4),
            status: "ACTIVE",
            publishedRevisionId:
              db.collectionRevisions.find(
                (r) => r.entityId === id && r.status === "PUBLISHED",
              )?.id ?? null,
            createdAt: CHECKED,
            etag: '"1"',
          }),
        );
    entities.forEach((e: any) =>
      db.collections.push({
        id: e.id,
        cityId: e.cityId ?? db.city.id,
        slug: e.slug,
        status: e.status ?? "ACTIVE",
        publishedRevisionId: e.publishedRevisionId ?? null,
        createdAt: e.createdAt ?? CHECKED,
        version: versionOf(e.etag),
      }),
    );
  } else {
    const collRecords =
      fromFixtures && bundle.collections?.length
        ? bundle.collections
        : b.collections;
    const collDetails = new Map(
      ((fromFixtures ? bundle.collectionDetails : []) ?? []).map((d: any) => [
        d.slug,
        d,
      ]),
    );
    collRecords.forEach((c: any, i: number) => {
      const detail: any = collDetails.get(c.slug);
      const placeIds: string[] =
        detail?.places?.map((p: any) => p.id) ??
        (LOCAL_COMPOSITION[c.slug] ?? [])
          .map((slug) => db.places.find((p) => p.slug === slug)?.id)
          .filter(Boolean);
      const revId = at("80000000", i + 1);
      const entityId = c.id ?? at("90000000", i + 1);
      db.collections.push({
        id: entityId,
        cityId: db.city.id,
        slug: c.slug,
        status: "ACTIVE",
        publishedRevisionId: revId,
        createdAt: CHECKED,
        version: 2,
      });
      db.collectionRevisions.push({
        id: revId,
        entityId,
        revisionNo: 1,
        status: "PUBLISHED",
        authorId: editorId,
        version: 1,
        submittedAt: CHECKED,
        updatedAt: CHECKED,
        checkedAt: CHECKED,
        reviewDueAt: dueFrom(CHECKED),
        title: c.title,
        description: c.description,
        items: placeIds.map((placeId, position) => ({ placeId, position })),
        media: [],
      });
    });
  }

  /* ---------- Аудит ---------- */
  if (bundle.audit?.length) {
    db.audit = bundle.audit.map((a: any) => ({
      id: a.id ?? uid(),
      actorId: a.actorId ?? null,
      action: a.action ?? "unknown",
      entityType: a.entityType ?? "place",
      entityId: a.entityId ?? "",
      revisionId: a.revisionId ?? null,
      beforeState: a.beforeState ?? null,
      afterState: a.afterState ?? null,
      reason: a.reason ?? null,
      timestamp: a.timestamp ?? CHECKED,
      requestId: a.requestId ?? uid().slice(0, 8),
    }));
  } else {
    db.placeRevisions.forEach((r) => {
      if (r.status === "PUBLISHED")
        db.audit.push(
          mkAudit(
            modId,
            "publish",
            "place",
            r.entityId,
            r.id,
            "APPROVED",
            "PUBLISHED",
            "Данные проверены",
            r.checkedAt ?? undefined,
          ),
        );
      if (r.status === "PENDING_REVIEW")
        db.audit.push(
          mkAudit(
            editorId,
            "submit",
            "place",
            r.entityId,
            r.id,
            "DRAFT",
            "PENDING_REVIEW",
            null,
            r.updatedAt,
          ),
        );
      if (r.status === "NEEDS_INFO")
        db.audit.push(
          mkAudit(
            modId,
            "needs-info",
            "place",
            r.entityId,
            r.id,
            "UNDER_REVIEW",
            "NEEDS_INFO",
            "Уточните цену и приложите официальный источник",
            r.updatedAt,
          ),
        );
      if (r.status === "APPROVED")
        db.audit.push(
          mkAudit(
            modId,
            "approve",
            "place",
            r.entityId,
            r.id,
            "UNDER_REVIEW",
            "APPROVED",
            "Повторная проверка завершена",
            r.updatedAt,
          ),
        );
    });
    db.places
      .filter((e) => e.status === "SUSPENDED")
      .forEach((e) =>
        db.audit.push(
          mkAudit(
            modId,
            "suspend",
            "place",
            e.id,
            e.publishedRevisionId,
            "ACTIVE",
            "SUSPENDED",
            "Источник требует перепроверки",
            e.createdAt,
          ),
        ),
      );
  }
  db.audit.sort((a, b2) => b2.timestamp.localeCompare(a.timestamp));

  /* Если стенд открыли позже срока проверки — сдвигаем даты, сохраняя интервалы */
  const newest = Math.max(
    ...db.placeRevisions.map((r) =>
      r.checkedAt ? Date.parse(r.checkedAt) : 0,
    ),
  );
  if (Date.now() - newest > RECHECK_DAYS * 86400_000) {
    const shift = Date.now() - newest - 2 * 86400_000;
    const move = (s: string | null) =>
      s ? iso(new Date(Date.parse(s) + shift)) : null;
    db.placeRevisions.forEach((r) => {
      r.checkedAt = move(r.checkedAt);
      r.reviewDueAt = dueFrom(r.checkedAt);
      r.sources.forEach((s) => {
        s.checkedAt = move(s.checkedAt)!;
      });
    });
    db.collectionRevisions.forEach((r) => {
      r.checkedAt = move(r.checkedAt);
      r.reviewDueAt = dueFrom(r.checkedAt);
    });
  }
  return db;
}

const KEY = "cityvibe.mock.db.v8";
let memory: Db | null = null;

export async function loadDb(): Promise<Db> {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db = JSON.parse(raw) as Db;
      if (
        db.meta.version === SEED_VERSION &&
        Date.now() - db.meta.seededAt < 20 * 86400_000
      ) {
        memory = db;
        return db;
      }
    }
  } catch {
    /* повреждённое хранилище — пересобираем */
  }
  memory = build(await loadFixtures());
  saveDb(memory);
  return memory;
}
/* Переполнение хранилища — не глотаем: сервер вернёт 413 */
export class QuotaError extends Error {}
export function saveDb(db: Db) {
  memory = db
  try { localStorage.setItem(KEY, JSON.stringify(db)) }
  catch { throw new QuotaError('storage full') }
}
export async function resetDb(): Promise<Db> {
  memory = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
  return loadDb();
}

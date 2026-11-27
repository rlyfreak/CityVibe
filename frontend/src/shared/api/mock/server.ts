/* ============================================================
   MOCK-СЕРВЕР CityVibe.
   Основание: docs/api/contract-v1.md + openapi.yaml.

   Гарантии:
   • ETag на GET/PUT ревизии, переходы, создание, suspend/restore,
     удаление; ревизия и объект имеют независимые версии.
   • If-Match обязателен на записях: нет заголовка → 428,
     устаревшее значение → 412, недопустимый переход → 409.
   • Ошибки — тело из problem-фикса, тот же HTTP-статус
     и Content-Type: application/problem+json.
   • Единая спецификация публичной видимости для каталога,
     карточек, подборок и медиа.
   • Роли: Editor — контент; Moderator — контент + очередь;
     Admin — всё, включая удаление и журнал.

   Бюджет (изменение по решению команды, см. docs/api/BUDGET-FILTER-CHANGE.md):
   budget_max означает «можно ли позволить себе поход», поэтому
   сравнивается с известной НИЖНЕЙ границей цены. Место 300–600 ₽
   попадает в подбор при бюджете 400 ₽. UNKNOWN не проходит.

   Владение датами проверки:
   • PlaceRevisionInput содержит checkedAt — его задаёт редактор.
   • CollectionRevisionDto содержит только reviewDueAt; дату проверки
     подборки назначает сервер и сохраняет при правках.
   ============================================================ */
import type { ApiProblem, RevisionStatus, Role } from "../types";
import { can } from "../permissions";
import { ERR } from "../types";
import { isFreshRevisionCheck, isFreshSourceCheck } from "../catalogFreshness";
import { getProblemTemplate, getProblemContentType } from "../fixtures";
import {
  loadDb,
  saveDb,
  resetDb,
  uid,
  mkAudit,
  dueFrom,
  QuotaError,
  RECHECK_DAYS,
  type Db,
  type Entity,
  type BaseRev,
  type PlaceRev,
  type CollRev,
  type User,
} from "./db";

export interface MockReq {
  method: string;
  path: string;
  query: URLSearchParams;
  body?: any;
  headers: Record<string, string>;
  signal?: AbortSignal;
}
export interface MockRes {
  status: number;
  body: any;
  headers?: Record<string, string>;
}

/* ---------- Полномочия ---------- */
const CONTENT_ROLES: Role[] = ["Editor", "Moderator", "Admin"];
const QUEUE_ROLES: Role[] = ["Moderator"];
const AUDIT_ROLES: Role[] = ["Moderator", "Admin"];
const DELETE_ROLES: Role[] = ["Admin"];

const JSON_CT = { "Content-Type": "application/json" };
const NO_STORE = { "Cache-Control": "no-store" };
const ok = (body: any, extra?: Record<string, string>): MockRes => ({
  status: 200,
  body,
  headers: { ...JSON_CT, ...NO_STORE, ...(extra ?? {}) },
});
const created = (body: any, extra?: Record<string, string>): MockRes => ({
  status: 201,
  body,
  headers: { ...JSON_CT, ...NO_STORE, ...(extra ?? {}) },
});

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted)
      return reject(new DOMException("Aborted", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

/* ---------- Ошибки ---------- */
function problemBody(
  status: number,
  code?: string,
  title?: string,
  errors?: Record<string, string[]>,
): ApiProblem {
  const tpl = getProblemTemplate(status);
  return {
    type: tpl?.type ?? "about:blank",
    title: title ?? tpl?.title ?? "Ошибка запроса",
    status,
    code: code ?? tpl?.code ?? ERR.INTERNAL,
    traceId: tpl?.traceId ?? uid().slice(0, 8),
    ...(errors ? { errors } : {}),
  };
}
function problemRes(
  status: number,
  code?: string,
  title?: string,
  errors?: Record<string, string[]>,
  extra?: Record<string, string>,
): MockRes {
  return {
    status,
    body: problemBody(status, code, title, errors),
    headers: {
      "Content-Type": getProblemContentType(status),
      ...NO_STORE,
      ...(extra ?? {}),
    },
  };
}
class HttpError extends Error {
  constructor(public res: MockRes) {
    super();
  }
}

/* Тип обязан быть аннотирован на константе, а не на стрелке:
   только тогда TypeScript сужает типы после вызова never-функции.
   Без этого `if (!rev) fail(404)` не сужает rev → лавина TS18048/TS2345. */
type FailFn = (
  status: number,
  code?: string,
  title?: string,
  errors?: Record<string, string[]>,
) => never;

const fail: FailFn = (status, code, title, errors) => {
  throw new HttpError(problemRes(status, code, title, errors));
};

/* ---------- Cookie-сессия ---------- */
let nodeCookie = "";
const SESSION_COOKIE = "cityvibe_session";
const readCookie = (name: string): string | null => {
  const jar = typeof document !== "undefined" ? document.cookie : nodeCookie;
  const hit = jar.split("; ").find((c) => c.startsWith(name + "="));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
};
const writeCookie = (name: string, value: string | null) => {
  const part =
    value == null
      ? `${name}=; Max-Age=0; path=/`
      : `${name}=${encodeURIComponent(value)}; path=/; SameSite=Lax`;
  if (typeof document !== "undefined") document.cookie = part;
  else nodeCookie = value == null ? "" : `${name}=${value}`;
};

function currentUser(db: Db, req: MockReq): User | null {
  const sid = readCookie(SESSION_COOKIE);
  const session = sid ? db.sessions[sid] : undefined;
  return session
    ? (db.users.find((u) => u.id === session.userId) ?? null)
    : null;
}
function requireUser(db: Db, req: MockReq): User {
  const user = currentUser(db, req);
  if (!user) fail(401);
  return user;
}
function requireRole(user: User, ...roles: Role[]) {
  if (!user.roles.some((r) => roles.includes(r))) fail(403);
}
const csrfKey = (token: string) => `${readCookie(SESSION_COOKIE) ?? "anonymous"}:${token}`;

function requireCsrf(db: Db, req: MockReq) {
  const token = req.headers["x-csrf-token"];
  const expires = token ? db.csrf[csrfKey(token)] : undefined;
  if (!expires || expires < Date.now())
    fail(403, ERR.CSRF, "CSRF-токен недействителен, получите новый");
  return csrfKey(token);
}

/* ---------- ETag / If-Match ---------- */
const etag = ({ id, version }: { id: string; version: number }) => `"${id}:${version}"`;
function checkIfMatch(req: MockReq, resource: { id: string; version: number }) {
  const header = req.headers["if-match"];
  if (header === undefined) fail(428);
  if (header.trim() !== etag(resource)) fail(412);
}

/* ---------- Публичная видимость ---------- */
function visibleRev(db: Db, e: Entity, revisions: BaseRev[]): BaseRev | null {
  if (e.status !== "ACTIVE" || !db.city.isActive) return null;
  const rev = revisions.find(
    (r) => r.id === e.publishedRevisionId && r.entityId === e.id,
  );
  if (!rev || rev.status !== "PUBLISHED") return null;
  if (rev.reviewDueAt && new Date(rev.reviewDueAt) <= new Date()) return null;
  return rev;
}
const placeVisible = (db: Db, e: Entity): PlaceRev | null => {
  const rev = visibleRev(db, e, db.placeRevisions) as PlaceRev | null;
  if (!rev) return null;
  if (
    !rev.name ||
    !rev.address ||
    !rev.categoryId ||
    !rev.checkedAt ||
    !rev.sources.length
  )
    return null;
  return rev;
};
const catSlug = (db: Db, id: string) =>
  db.categories.find((c) => c.id === id)?.slug ?? "";

function placeListItem(db: Db, e: Entity, r: PlaceRev) {
  return {
    id: e.id,
    slug: e.slug,
    name: r.name,
    category: catSlug(db, r.categoryId),
    address: r.address,
    priceType: r.priceType,
    priceMinKopecks: r.priceMinKopecks,
    priceMaxKopecks: r.priceMaxKopecks,
    durationMinMinutes: r.durationMinMinutes,
    durationMaxMinutes: r.durationMaxMinutes,
    checkedAt: r.checkedAt,
    media: r.media
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((link) => db.media.find((a) => a.id === link.mediaId))
      .filter(Boolean)
      .map((asset) => ({
        id: asset!.id,
        url: asset!.url,
        altText: asset!.altText,
      })),
  };
}
function placeDetails(db: Db, e: Entity, r: PlaceRev) {
  return {
    ...placeListItem(db, e, r),
    description: r.description,
    openingHours: r.openingHours || null,
    tags: r.tagIds
      .map((id) => db.tags.find((t) => t.id === id))
      .filter(Boolean)
      .map((t) => ({ id: t!.id, slug: t!.slug, name: t!.name, kind: t!.kind })),
    ageLabel: r.ageLabel || null,
    officialSourceUrl: r.sources[0]?.sourceUrl ?? "",
    websiteUrl: r.websiteUrl || null,
    mapUrl:
      r.mapUrl ||
      `https://yandex.ru/maps/?rtext=~${encodeURIComponent(r.address)}&rtt=auto`,
  };
}
function collectionCover(db: Db, r: CollRev) {
  const link = r.media?.[0];
  if (!link) return null;
  const asset = db.media.find((a) => a.id === link.mediaId);
  return asset
    ? { id: asset.id, url: asset.url, altText: link.altText || asset.altText }
    : null;
}
function mediaIsPublic(db: Db, mediaId: string): boolean {
  for (const e of db.places) {
    const rev = placeVisible(db, e);
    if (rev?.media.some((m) => m.mediaId === mediaId)) return true;
  }
  for (const e of db.collections) {
    const rev = visibleRev(db, e, db.collectionRevisions) as CollRev | null;
    if (!rev) continue;
    const anyVisible = rev.items.some((item) => {
      const place = db.places.find((p) => p.id === item.placeId);
      return place ? !!placeVisible(db, place) : false;
    });
    if (anyVisible && rev.media?.some((m) => m.mediaId === mediaId))
      return true;
  }
  return false;
}

/* ---------- Фильтры каталога ---------- */
function matchPlace(db: Db, r: PlaceRev, q: URLSearchParams): boolean {
  const budget = q.get("budget_max");
  const duration = q.get("duration_max");
  const text = (q.get("q") ?? "").trim().slice(0, 100);

  if (budget != null) {
    const rub = Number(budget);
    if (!Number.isInteger(rub) || rub < 0 || rub > 1_000_000) {
      fail(400, ERR.VALIDATION, undefined, {
        budget_max: ["Budget must be between 0 and 1000000."],
      });
    }
    const kop = rub * 100;
    /* Сравниваем с известной нижней границей: место 300–600 ₽
       доступно при бюджете 400 ₽. UNKNOWN не проходит — цены нет. */
    const lower = r.priceType === "FREE" ? 0 : r.priceMinKopecks;
    if (lower == null || lower > kop) return false;
  }

  if (duration != null) {
    const value = Number(duration);
    if (!Number.isInteger(value) || value < 1 || value > 1440) {
      fail(400, ERR.VALIDATION, undefined, {
        duration_max: ["Duration must be between 1 and 1440."],
      });
    }
    if (r.durationMaxMinutes == null || r.durationMaxMinutes > value)
      return false;
  }

  const categories = q.getAll("category");
  const company = q.getAll("company");
  const interest = q.getAll("interest");
  if (categories.length && !categories.includes(catSlug(db, r.categoryId)))
    return false;
  const slugs = r.tagIds.map(
    (id) => db.tags.find((t) => t.id === id)?.slug ?? "",
  );
  if (company.length && !company.some((c) => slugs.includes(c))) return false;
  if (interest.length && !interest.some((i) => slugs.includes(i))) return false;

  if (text) {
    const needle = text.toLowerCase();
    if (
      !r.name.toLowerCase().includes(needle) &&
      !r.description.toLowerCase().includes(needle)
    )
      return false;
  }
  return true;
}
function paginate<T>(items: T[], q: URLSearchParams) {
  const page = q.get("page") != null ? Number(q.get("page")) : 1;
  const size = q.get("page_size") != null ? Number(q.get("page_size")) : 20;
  if (!Number.isInteger(page) || page < 1 || page > 1000)
    fail(400, ERR.VALIDATION, undefined, { page: ["Invalid value"] });
  if (!Number.isInteger(size) || size < 1 || size > 50)
    fail(400, ERR.VALIDATION, undefined, { page_size: ["Invalid value"] });
  return {
    items: items.slice((page - 1) * size, page * size),
    page,
    pageSize: size,
    total: items.length,
  };
}

/* ---------- Валидация ---------- */
const placeDraftFields = [
  "name", "description", "categoryId", "address", "priceType",
  "priceMinKopecks", "priceMaxKopecks", "durationMinMinutes", "durationMaxMinutes",
  "openingHours", "websiteUrl", "mapUrl", "ageLabel", "checkedAt", "tagIds", "sources", "media",
];
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isHttps = (value: unknown) =>
  typeof value === "string" && /^https:\/\/[^/\s\\]/.test(value) &&
  !/[\s\\]/.test(value) && URL.canParse(value);
const isTimestamp = (value: unknown) =>
  typeof value === "string" && /T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(Date.parse(value));

function validatePlaceDraft(body: unknown, db: Db, full = false) {
  if (!isObject(body)) fail(400);
  const errors: Record<string, string[]> = {};
  const invalid = (key: string) => { errors[key] = ["Некорректное значение"]; };
  for (const key of Object.keys(body)) if (!placeDraftFields.includes(key)) invalid(key);
  if (full) for (const key of placeDraftFields) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) invalid(key);
  }

  const validText = (value: unknown, max: number): value is string =>
    typeof value === "string" && !value.includes("\0") && Array.from(value).length <= max;
  if (!validText(body.name, 150) || !body.name.length) invalid("name");
  for (const [key, max] of Object.entries({ description: 2000, address: 300, openingHours: 500, ageLabel: 10 })) {
    if (body[key] != null && !validText(body[key], max)) invalid(key);
  }
  if (body.categoryId != null && !db.categories.some(category => category.id === body.categoryId))
    invalid("categoryId");
  for (const key of ["websiteUrl", "mapUrl"]) {
    if (body[key] != null && !isHttps(body[key])) invalid(key);
  }
  if (body.checkedAt != null && !isTimestamp(body.checkedAt)) invalid("checkedAt");

  const type = body.priceType === undefined ? "UNKNOWN" : body.priceType;
  const min = body.priceMinKopecks ?? null;
  const max = body.priceMaxKopecks ?? null;
  const money = (value: unknown) => value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  if (!money(min) || !money(max) || !(
    (type === "FREE" && min === 0 && max === 0) ||
    (type === "FIXED" && min !== null && min === max) ||
    (type === "RANGE" && typeof min === "number" && typeof max === "number" && min <= max) ||
    (type === "FROM" && min !== null && max === null) ||
    (type === "UNKNOWN" && min === null && max === null)
  )) invalid("priceType");

  const dmin = body.durationMinMinutes;
  const dmax = body.durationMaxMinutes;
  if ((dmin != null || dmax != null) &&
      !(typeof dmin === "number" && typeof dmax === "number" &&
        Number.isInteger(dmin) && Number.isInteger(dmax) && dmin > 0 && dmin <= dmax && dmax <= 2147483647))
    invalid("durationMinMinutes");

  const tagIds = body.tagIds;
  if (tagIds !== undefined && (!Array.isArray(tagIds) || new Set(tagIds).size !== tagIds.length ||
    tagIds.some(id => !db.tags.some(tag => tag.id === id)))) invalid("tagIds");
  const sources = body.sources;
  if (sources !== undefined && !Array.isArray(sources)) invalid("sources");
  if (Array.isArray(sources)) sources.forEach((source: unknown, index) => {
    const fields = ["sourceUrl", "sourceType", "checkedAt", "evidenceNote"];
    if (!isObject(source) || Object.keys(source).some(key => !fields.includes(key)) ||
        !isHttps(source.sourceUrl) || !validText(source.sourceType, 50) || !isTimestamp(source.checkedAt) ||
        (source.evidenceNote != null && !validText(source.evidenceNote, 2000))) invalid(`sources[${index}]`);
  });
  const media = body.media;
  if (media !== undefined && (!Array.isArray(media) || media.length)) invalid("media");

  if (Object.keys(errors).length) fail(400, ERR.VALIDATION, undefined, errors);
}
function validatePlaceForSubmit(r: PlaceRev) {
  const errors: Record<string, string[]> = {};
  if (!r.name?.trim()) errors.name = ["Обязательное поле"];
  if (!r.address?.trim()) errors.address = ["Обязательное поле"];
  if (!r.description?.trim()) errors.description = ["Обязательное поле"];
  if (!r.categoryId) errors.categoryId = ["Выберите категорию"];
  if (!isHttps(r.mapUrl)) errors.mapUrl = ["Укажите корректную HTTPS-ссылку для отправки"];
  if (!r.priceType) errors.priceType = ["Укажите тип цены"];
  const now = Date.now();
  if (!isFreshRevisionCheck(r.checkedAt, now))
    errors.checkedAt = ["Укажите актуальную дату проверки места"];
  const officialSources = r.sources.filter(source =>
    source.sourceType === "official" && isHttps(source.sourceUrl));
  if (!officialSources.length) errors.sources = ["Нужен официальный HTTPS-источник"];
  else if (!officialSources.some(source => isFreshSourceCheck(source.checkedAt, now)))
    errors["sources[0].checkedAt"] = ["Укажите актуальную дату проверки официального источника"];
  if (Object.keys(errors).length)
    fail(
      400,
      ERR.VALIDATION,
      "Перед отправкой заполните обязательные данные",
      errors,
    );
}
function validateCollectionDraft(b: any) {
  const errors: Record<string, string[]> = {};
  if (typeof b.title === "string" && b.title.length > 150)
    errors.title = ["Максимум 150 символов"];
  if (typeof b.description === "string" && b.description.length > 1000)
    errors.description = ["Максимум 1000 символов"];
  if (b.items != null && !Array.isArray(b.items))
    errors.items = ["Ожидается массив"];
  if (Array.isArray(b.items)) {
    const ids = b.items.map((x: any) => x?.placeId);
    if (ids.some((x: any) => typeof x !== "string" || !x))
      errors.items = ["Каждый элемент требует placeId"];
    else if (new Set(ids).size !== ids.length)
      errors.items = ["Места не должны повторяться"];
    const positions = b.items
      .map((x: any) => x?.position)
      .filter((p: any) => p != null);
    if (positions.some((p: any) => !Number.isInteger(p) || p < 0))
      errors.items = ["position — целое ≥ 0"];
    else if (new Set(positions).size !== positions.length)
      errors.items = ["Позиции должны быть уникальны"];
  }
  if (Array.isArray(b.media) && b.media.length > 1)
    errors.media = ["У подборки одна обложка"];
  if (Object.keys(errors).length) fail(400, ERR.VALIDATION, undefined, errors);
}
function validateCollectionForSubmit(r: CollRev) {
  const errors: Record<string, string[]> = {};
  if (!r.title?.trim()) errors.title = ["Обязательное поле"];
  if (!r.description?.trim()) errors.description = ["Обязательное поле"];
  if (!r.reviewDueAt) errors.reviewDueAt = ["Не рассчитан срок проверки"];
  if (Object.keys(errors).length)
    fail(
      400,
      ERR.VALIDATION,
      "Перед отправкой заполните обязательные данные",
      errors,
    );
}

/* ---------- Виды сущностей ---------- */
const KINDS = {
  place: {
    entities: (db: Db) => db.places,
    revisions: (db: Db) => db.placeRevisions as BaseRev[],
    title: (r: BaseRev) => (r as PlaceRev).name || "Без названия",
    validateSubmit: (r: BaseRev) => validatePlaceForSubmit(r as PlaceRev),
    resolveCheckedAt: (body: any, _existing: BaseRev | null) =>
      body?.checkedAt || null,
    dto: (_db: Db, r: BaseRev) => {
      const p = r as PlaceRev;
      return {
        id: p.id,
        placeId: p.entityId,
        revisionNo: p.revisionNo,
        status: p.status,
        authorId: p.authorId,
        name: p.name,
        description: p.description || null,
        categoryId: p.categoryId || null,
        address: p.address || null,
        priceType: p.priceType,
        priceMinKopecks: p.priceMinKopecks,
        priceMaxKopecks: p.priceMaxKopecks,
        durationMinMinutes: p.durationMinMinutes,
        durationMaxMinutes: p.durationMaxMinutes,
        openingHours: p.openingHours || null,
        websiteUrl: p.websiteUrl || null,
        mapUrl: p.mapUrl || null,
        ageLabel: p.ageLabel || null,
        checkedAt: p.checkedAt,
        reviewDueAt: p.reviewDueAt,
        tagIds: p.tagIds,
        sources: p.sources,
        media: p.media,
      };
    },
    apply: (r: BaseRev, b: any) => {
      const p = r as PlaceRev;
      Object.assign(p, {
        name: b.name ?? "",
        description: b.description ?? "",
        categoryId: b.categoryId ?? "",
        address: b.address ?? "",
        priceType: b.priceType ?? "UNKNOWN",
        priceMinKopecks: b.priceMinKopecks ?? null,
        priceMaxKopecks: b.priceMaxKopecks ?? null,
        durationMinMinutes: b.durationMinMinutes ?? null,
        durationMaxMinutes: b.durationMaxMinutes ?? null,
        openingHours: b.openingHours ?? "",
        websiteUrl: b.websiteUrl ?? "",
        mapUrl: b.mapUrl ?? "",
        ageLabel: b.ageLabel ?? "",
        tagIds: b.tagIds ?? [],
        media: (b.media ?? [])
          .slice(0, 6)
          .map((m: any, i: number) => ({
            mediaId: m.mediaId,
            sortOrder: m.sortOrder ?? i,
            altText: m.altText ?? "",
          })),
        sources: (b.sources ?? []).map((s: any) => ({
          id: uid(),
          sourceUrl: s.sourceUrl ?? "",
          sourceType: s.sourceType ?? "official",
          checkedAt: s.checkedAt ?? b.checkedAt ?? "",
          evidenceNote: s.evidenceNote ?? null,
        })),
      });
    },
    blank: (): Omit<PlaceRev, keyof BaseRev> => ({
      name: "",
      description: "",
      categoryId: "",
      address: "",
      priceType: "UNKNOWN",
      priceMinKopecks: null,
      priceMaxKopecks: null,
      durationMinMinutes: null,
      durationMaxMinutes: null,
      openingHours: "",
      websiteUrl: "",
      mapUrl: "",
      ageLabel: "",
      tagIds: [],
      sources: [],
      media: [],
    }),
  },
  collection: {
    entities: (db: Db) => db.collections,
    revisions: (db: Db) => db.collectionRevisions as BaseRev[],
    title: (r: BaseRev) => (r as CollRev).title || "Без названия",
    validateSubmit: (r: BaseRev) => validateCollectionForSubmit(r as CollRev),
    resolveCheckedAt: (_body: any, existing: BaseRev | null) =>
      existing?.checkedAt ?? new Date().toISOString(),
    dto: (_db: Db, r: BaseRev) => {
      const c = r as CollRev;
      return {
        id: c.id,
        collectionId: c.entityId,
        revisionNo: c.revisionNo,
        status: c.status,
        authorId: c.authorId,
        title: c.title,
        description: c.description,
        reviewDueAt: c.reviewDueAt,
        items: c.items,
        media: c.media ?? [],
      };
    },
    apply: (r: BaseRev, b: any) => {
      const c = r as CollRev;
      Object.assign(c, {
        title: b.title ?? "",
        description: b.description ?? "",
        items: (b.items ?? []).map((x: any, i: number) => ({
          placeId: x.placeId,
          position: x.position ?? i,
        })),
        media: (b.media ?? [])
          .slice(0, 1)
          .map((m: any) => ({
            mediaId: m.mediaId,
            sortOrder: 0,
            altText: m.altText ?? "",
          })),
      });
    },
    blank: (): Omit<CollRev, keyof BaseRev> => ({
      title: "",
      description: "",
      items: [],
      media: [],
    }),
  },
};
type KindName = keyof typeof KINDS;

const adminEntityDto = (e: Entity, revisions: BaseRev[]) => {
  const latest = [...revisions]
    .filter((r) => r.entityId === e.id)
    .sort((a, b) => b.revisionNo - a.revisionNo)[0];
  return {
    id: e.id,
    cityId: e.cityId,
    slug: e.slug,
    status: e.status,
    publishedRevisionId: e.publishedRevisionId,
    latestRevisionId: latest?.id ?? null,
    latestRevisionStatus: latest?.status ?? null,
    createdAt: e.createdAt,
    etag: etag(e),
  };
};

/* ---------- Переходы модерации ---------- */
const ACTIONS: Record<
  string,
  {
    from: RevisionStatus;
    to: RevisionStatus;
    self?: boolean;
    reason?: boolean;
    publish?: boolean;
  }
> = {
  submit: { from: "DRAFT", to: "PENDING_REVIEW", self: true },
  take: { from: "PENDING_REVIEW", to: "UNDER_REVIEW" },
  approve: { from: "UNDER_REVIEW", to: "APPROVED", reason: true },
  reject: { from: "UNDER_REVIEW", to: "REJECTED", reason: true },
  "needs-info": { from: "UNDER_REVIEW", to: "NEEDS_INFO", reason: true },
  publish: { from: "APPROVED", to: "PUBLISHED", reason: true, publish: true },
};
const freshnessOk = (r: BaseRev) =>
  !!r.checkedAt &&
  Date.now() - Date.parse(r.checkedAt) <= RECHECK_DAYS * 86400_000;

function publishRevision(
  db: Db,
  kind: KindName,
  e: Entity,
  r: BaseRev,
  user: User,
  action: string,
  reason: string,
) {
  const revisions = KINDS[kind].revisions(db);
  const previous = revisions.find((x) => x.id === e.publishedRevisionId);
  if (previous && previous.id !== r.id) {
    previous.status = "SUPERSEDED";
    previous.version++;
  }
  const before = r.status;
  r.status = "PUBLISHED";
  r.version++;
  e.publishedRevisionId = r.id;
  e.version++;
  db.audit.unshift(
    mkAudit(user.id, action, kind, e.id, r.id, before, "PUBLISHED", reason),
  );
}

/* ============================================================
   Роутер
   ============================================================ */
export async function handleMock(req: MockReq): Promise<MockRes> {
  await delay(90 + Math.random() * 160, req.signal);
  const db = await loadDb();

  const now = Date.now();
  db.reqTimes = db.reqTimes.filter((x) => now - x < 60_000);
  if (db.reqTimes.length >= 120)
    return problemRes(429, ERR.RATE, "Rate limit exceeded", undefined, {
      "Retry-After": "60",
    });
  db.reqTimes.push(now);

  try {
    const seg = req.path.split("/").filter(Boolean);
    const method = req.method;
    const q = req.query;

    /* ================= Публичная часть ================= */
    if (method === "GET" && seg[0] === "config") {
      return ok({
        city: { id: db.city.id, slug: db.city.slug, name: db.city.name },
        features: { events: false },
      });
    }
    if (method === "GET" && seg[0] === "categories") return ok(db.categories);
    if (method === "GET" && seg[0] === "tags") return ok(db.tags);

    if (method === "GET" && seg[0] === "places" && !seg[1]) {
      db.searchTimes = db.searchTimes.filter((x) => now - x < 60_000);
      if (db.searchTimes.length >= 60)
        return problemRes(429, ERR.RATE, "Rate limit exceeded", undefined, {
          "Retry-After": "30",
        });
      db.searchTimes.push(now);

      const sort = q.get("sort") ?? "name_asc";
      if (!["name_asc", "price_asc"].includes(sort))
        fail(400, ERR.VALIDATION, undefined, { sort: ["Invalid value"] });

      const rows = db.places
        .map((e) => ({ e, r: placeVisible(db, e) }))
        .filter(
          (x): x is { e: Entity; r: PlaceRev } =>
            !!x.r && matchPlace(db, x.r, q),
        );

      rows.sort((a, b) => {
        if (sort === "price_asc") {
          const key = (r: PlaceRev) =>
            ["FREE", "FIXED", "RANGE"].includes(r.priceType) &&
            r.priceMaxKopecks != null
              ? r.priceMaxKopecks
              : Infinity;
          if (key(a.r) !== key(b.r)) return key(a.r) - key(b.r);
        }
        return (
          a.r.name.localeCompare(b.r.name, "ru") || a.e.id.localeCompare(b.e.id)
        );
      });

      const page = paginate(rows, q);
      return ok({
        ...page,
        items: page.items.map((x) => placeListItem(db, x.e, x.r)),
      });
    }

    if (method === "GET" && seg[0] === "places" && seg[1]) {
      const entity = db.places.find((x) => x.slug === seg[1]);
      const rev = entity ? placeVisible(db, entity) : null;
      if (!entity || !rev) fail(404, ERR.NOT_FOUND, "Объект недоступен");
      return ok(placeDetails(db, entity, rev));
    }

    if (method === "GET" && seg[0] === "collections") {
      const visible = db.collections
        .map((e) => {
          const rev = visibleRev(
            db,
            e,
            db.collectionRevisions,
          ) as CollRev | null;
          if (!rev) return null;
          const places = rev.items
            .slice()
            .sort((a, b) => a.position - b.position)
            .map((item) => db.places.find((p) => p.id === item.placeId))
            .map((place) => {
              const pr = place ? placeVisible(db, place) : null;
              return place && pr ? { e: place, r: pr } : null;
            })
            .filter(Boolean) as { e: Entity; r: PlaceRev }[];
          if (!places.length) return null;
          return { e, r: rev, places };
        })
        .filter(Boolean) as {
        e: Entity;
        r: CollRev;
        places: { e: Entity; r: PlaceRev }[];
      }[];

      if (!seg[1]) {
        return ok(
          visible.map((x) => ({
            id: x.e.id,
            slug: x.e.slug,
            title: x.r.title,
            description: x.r.description,
            placeCount: x.places.length,
            cover: collectionCover(db, x.r),
          })),
        );
      }
      const found =
        visible.find((x) => x.e.slug === seg[1]) ??
        fail(404, ERR.NOT_FOUND, "Объект недоступен");
      return ok({
        id: found.e.id,
        slug: found.e.slug,
        title: found.r.title,
        description: found.r.description,
        placeCount: found.places.length,
        cover: collectionCover(db, found.r),
        places: found.places.map((x) => placeListItem(db, x.e, x.r)),
      });
    }

    if (method === "GET" && seg[0] === "media" && seg[1]) {
      const asset = db.media.find((a) => a.id === seg[1]);
      if (!asset || !mediaIsPublic(db, asset.id))
        fail(404, ERR.NOT_FOUND, "Объект недоступен");
      const mime = /^data:([^;]+);/.exec(asset.url)?.[1] ?? "image/jpeg";
      return {
        status: 200,
        body: asset.url,
        headers: { "Content-Type": mime, ...NO_STORE },
      };
    }

    /* ================= Авторизация ================= */
    if (seg[0] === "admin" && seg[1] === "auth") {
      if (method === "GET" && seg[2] === "csrf") {
        const token = uid();
        db.csrf[csrfKey(token)] = Date.now() + 12 * 3600_000;
        saveDb(db);
        return ok({ requestToken: token });
      }
      if (method === "POST" && seg[2] === "login") {
        const csrf = requireCsrf(db, req);
        const { username, password } = req.body ?? {};
        const key = String(username ?? "");
        const attempts = (db.loginAttempts[key] ?? []).filter(
          (x) => Date.now() - x < 60_000,
        );
        if (attempts.length >= 5) {
          saveDb(db);
          return problemRes(429, ERR.RATE, "Rate limit exceeded", undefined, {
            "Retry-After": "60",
          });
        }
        attempts.push(Date.now());
        db.loginAttempts[key] = attempts;
        const user = db.users.find(
          (u) => u.username === key && u.password === password,
        );
        if (!user) {
          saveDb(db);
          fail(401, ERR.AUTH, "Неверный логин или пароль");
        }

        const sid = uid();
        db.sessions[sid] = { userId: user.id, createdAt: Date.now() };
        delete db.csrf[csrf];
        writeCookie(SESSION_COOKIE, sid);
        db.audit.unshift(
          mkAudit(
            user.id,
            "login",
            "session",
            user.id,
            null,
            null,
            "ACTIVE",
            null,
          ),
        );
        saveDb(db);
        return ok({ id: user.id, username: user.username, roles: user.roles });
      }
      if (method === "POST" && seg[2] === "logout") {
        const user = requireUser(db, req);
        const csrf = requireCsrf(db, req);
        const sid = readCookie(SESSION_COOKIE);
        if (sid) delete db.sessions[sid];
        delete db.csrf[csrf];
        writeCookie(SESSION_COOKIE, null);
        db.audit.unshift(
          mkAudit(
            user.id,
            "logout",
            "session",
            user.id,
            null,
            "ACTIVE",
            null,
            null,
          ),
        );
        saveDb(db);
        return { status: 204, body: null, headers: NO_STORE };
      }
      if (method === "GET" && seg[2] === "me") {
        const user = requireUser(db, req);
        return ok({ id: user.id, username: user.username, roles: user.roles });
      }
    }

    /* ================= Изображения команды ================= */
    if (seg[0] === "admin" && seg[1] === "media") {
      const user = requireUser(db, req);
      requireRole(user, ...CONTENT_ROLES);
      if (method === "GET" && !seg[2]) return ok(db.media);
      if (method === "POST" && !seg[2]) {
        requireCsrf(db, req);
        const body = req.body ?? {};
        const mime = String(body.mime ?? "");
        if (!["image/jpeg", "image/png", "image/webp"].includes(mime))
          fail(415, ERR.MEDIA_TYPE, "Unsupported media type");
        const url = String(body.dataUrl ?? "");
        if (!url.startsWith(`data:${mime};base64,`))
          fail(400, ERR.VALIDATION, undefined, {
            file: ["Некорректные данные изображения"],
          });
        if (url.length > 900_000)
          fail(413, ERR.TOO_LARGE, "Изображение слишком большое");

        const asset = {
          id: uid(),
          url,
          altText: String(body.altText ?? "").slice(0, 200),
        };
        const entry = mkAudit(
          user.id,
          "media-upload",
          "media",
          asset.id,
          null,
          null,
          "ACTIVE",
          null,
        );
        db.media.push(asset);
        db.audit.unshift(entry);
        try {
          saveDb(db);
        } catch (err) {
          db.media.pop();
          db.audit.shift();
          if (err instanceof QuotaError)
            fail(
              413,
              ERR.TOO_LARGE,
              "Хранилище заполнено. Удалите ненужные изображения.",
            );
          throw err;
        }
        return created(asset);
      }
    }

    /* ================= Админский каталог ================= */
    const pluralKind: Record<string, KindName> = {
      places: "place",
      collections: "collection",
    };
    const revisionKind: Record<string, KindName> = {
      "place-revisions": "place",
      "collection-revisions": "collection",
    };

    if (seg[0] === "admin" && pluralKind[seg[1]]) {
      const kind = pluralKind[seg[1]];
      const K = KINDS[kind];

      if (method === "GET" && !seg[2]) {
        requireUser(db, req);
        const status = q.get("status");
        const text = (q.get("q") ?? "").trim().toLowerCase();
        let rows = K.entities(db).map((e) =>
          adminEntityDto(e, K.revisions(db)),
        );
        if (status) {
          if (!["ACTIVE", "SUSPENDED", "ARCHIVED"].includes(status))
            fail(400, ERR.VALIDATION, undefined, { status: ["Invalid value"] });
          rows = rows.filter((r) => r.status === status);
        } else {
          rows = rows.filter((r) => r.status !== "ARCHIVED");
        }
        if (text) {
          rows = rows.filter((r) => {
            const rev = K.revisions(db).find(
              (x) => x.id === r.latestRevisionId,
            );
            const title = rev ? K.title(rev) : "";
            return (
              r.slug.toLowerCase().includes(text) ||
              title.toLowerCase().includes(text)
            );
          });
        }
        rows.sort(
          (a, b) =>
            (b.createdAt ?? "").localeCompare(a.createdAt ?? "") ||
            a.id.localeCompare(b.id),
        );
        return ok(paginate(rows, q));
      }

      if (method === "POST" && !seg[2]) {
        const user = requireUser(db, req);
        requireRole(user, "Editor");
        requireCsrf(db, req);
        const body = req.body ?? {};
        if (kind === "place") {
          if (Object.keys(body).some(key => !["cityId", "slug", "revision"].includes(key)) ||
              body.cityId !== db.city.id || typeof body.slug !== "string" || body.slug.length > 100 ||
              !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.slug)) fail(400);
          validatePlaceDraft(body.revision, db);
        }
        const errors: Record<string, string[]> = {};
        if (kind === "collection" && !/^[a-z0-9-]{3,60}$/.test(body.slug ?? ""))
          errors.slug = ["3–60 символов: a-z, 0-9, дефис"];
        else if (
          K.entities(db).some(
            (e) =>
              e.slug === body.slug && e.cityId === (body.cityId ?? db.city.id),
          )
        )
          errors.slug = ["Slug уже занят"];
        if (Object.keys(errors).length)
          fail(409, ERR.SLUG, "Slug conflict", errors);
        if (kind === "collection") validateCollectionDraft(body.revision ?? {});

        const timestamp = new Date().toISOString();
        const entity: Entity = {
          id: uid(),
          cityId: body.cityId ?? db.city.id,
          slug: body.slug,
          status: "ACTIVE",
          publishedRevisionId: null,
          createdAt: timestamp,
          version: 1,
        };
        const checkedAt = K.resolveCheckedAt(body.revision ?? {}, null);
        const rev = {
          id: uid(),
          entityId: entity.id,
          revisionNo: 1,
          status: "DRAFT",
          authorId: user.id,
          version: 1,
          submittedAt: null,
          updatedAt: timestamp,
          checkedAt,
          reviewDueAt: dueFrom(checkedAt),
          ...K.blank(),
        } as BaseRev;
        K.apply(rev, body.revision ?? {});
        K.entities(db).push(entity);
        K.revisions(db).push(rev);
        db.audit.unshift(
          mkAudit(
            user.id,
            "create",
            kind,
            entity.id,
            rev.id,
            null,
            "DRAFT",
            null,
          ),
        );
        saveDb(db);
        const location = `/api/v1/admin/${kind}-revisions/${rev.id}`;
        return created(adminEntityDto(entity, [rev]), { Location: location });
      }

      if (method === "POST" && seg[3] === "revisions") {
        const user = requireUser(db, req);
        requireRole(user, "Editor");
        requireCsrf(db, req);
        const entity =
          K.entities(db).find((x) => x.id === seg[2]) ??
          fail(404, ERR.NOT_FOUND, "Объект недоступен");
        checkIfMatch(req, entity);
        if (kind === "place" && (!isObject(req.body) || Object.keys(req.body).length !== 1)) fail(400);
        const revisions = K.revisions(db).filter(
          (r) => r.entityId === entity.id,
        );
        const base =
          revisions.find((r) => r.id === req.body?.baseRevisionId) ??
          fail(400, ERR.VALIDATION, undefined, {
            baseRevisionId: ["Укажите базовую ревизию этого объекта"],
          });

        const {
          id: _id,
          entityId: _eid,
          revisionNo: _no,
          status: _st,
          authorId: _a,
          version: _v,
          submittedAt: _s,
          updatedAt: _u,
          ...fields
        } = base as any;
        const timestamp = new Date().toISOString();
        const rev = {
          ...JSON.parse(JSON.stringify(fields)),
          id: uid(),
          entityId: entity.id,
          revisionNo: Math.max(...revisions.map((x) => x.revisionNo)) + 1,
          status: "DRAFT",
          authorId: user.id,
          version: 1,
          submittedAt: null,
          updatedAt: timestamp,
        } as BaseRev;
        if (kind === "collection") {
          rev.checkedAt = timestamp;
          rev.reviewDueAt = dueFrom(timestamp);
        } else {
          const place = rev as PlaceRev;
          place.sources = place.sources.map(source => ({ ...source, id: uid() }));
          place.media = [];
          place.reviewDueAt = dueFrom(place.checkedAt);
        }
        K.revisions(db).push(rev);
        entity.version++;
        db.audit.unshift(
          mkAudit(
            user.id,
            "new-revision",
            kind,
            entity.id,
            rev.id,
            base.status,
            "DRAFT",
            null,
          ),
        );
        saveDb(db);
        return created(K.dto(db, rev), {
          ETag: etag(rev),
          Location: `/api/v1/admin/${kind}-revisions/${rev.id}`,
        });
      }

      if (method === "POST" && (seg[3] === "suspend" || seg[3] === "restore")) {
        const user = requireUser(db, req);
        if (!(seg[3] === "suspend" ? can.suspend(user) : can.restore(user))) fail(403);
        requireCsrf(db, req);
        const entity =
          K.entities(db).find((x) => x.id === seg[2]) ??
          fail(404, ERR.NOT_FOUND, "Объект недоступен");
        checkIfMatch(req, entity);
        const reason = (req.body?.reason ?? "").trim();
        if (!reason)
          fail(400, ERR.VALIDATION, undefined, {
            reason: ["Обязательное поле"],
          });
        const revisions = K.revisions(db);

        if (seg[3] === "suspend") {
          if (entity.status !== "ACTIVE") fail(409);
          entity.status = "SUSPENDED";
          entity.version++;
          db.audit.unshift(
            mkAudit(
              user.id,
              "suspend",
              kind,
              entity.id,
              entity.publishedRevisionId,
              "ACTIVE",
              "SUSPENDED",
              reason,
            ),
          );
        } else {
          if (entity.status !== "SUSPENDED") fail(409);
          const target = revisions.find(
            (r) => r.id === req.body?.revisionId && r.entityId === entity.id,
          );
          if (!target)
            fail(400, ERR.VALIDATION, undefined, {
              revisionId: ["Укажите одобренную ревизию этого объекта"],
            });
          if (target.status !== "APPROVED") fail(409);
          if (!can.restore(user, target.authorId))
            fail(403);
          if (!freshnessOk(target))
            fail(
              409,
              ERR.TRANSITION,
              "Проверка данных просрочена — нужна новая ревизия",
            );
          publishRevision(db, kind, entity, target, user, "restore", reason);
          entity.status = "ACTIVE";
        }
        saveDb(db);
        return ok(adminEntityDto(entity, revisions), {
          ETag: etag(entity),
        });
      }

      if (
        method === "DELETE" ||
        (method === "POST" && seg[3] === "unarchive")
      ) {
        const user = requireUser(db, req);
        requireRole(user, ...DELETE_ROLES);
        requireCsrf(db, req);
        const entity =
          K.entities(db).find((x) => x.id === seg[2]) ??
          fail(404, ERR.NOT_FOUND, "Объект недоступен");
        checkIfMatch(req, entity);
        const reason = (req.body?.reason ?? "").trim();
        if (!reason)
          fail(400, ERR.VALIDATION, undefined, {
            reason: ["Обязательное поле"],
          });

        const toArchive = method === "DELETE";
        if (toArchive && entity.status === "ARCHIVED") fail(409);
        if (!toArchive && entity.status !== "ARCHIVED") fail(409);
        const before = entity.status;
        entity.status = toArchive ? "ARCHIVED" : "ACTIVE";
        entity.version++;
        db.audit.unshift(
          mkAudit(
            user.id,
            toArchive ? "archive" : "unarchive",
            kind,
            entity.id,
            entity.publishedRevisionId,
            before,
            entity.status,
            reason,
          ),
        );
        saveDb(db);
        return ok(adminEntityDto(entity, K.revisions(db)), {
          ETag: etag(entity),
        });
      }
    }

    /* ================= Ревизии ================= */
    if (seg[0] === "admin" && revisionKind[seg[1]]) {
      const kind = revisionKind[seg[1]];
      const K = KINDS[kind];
      const rev = K.revisions(db).find((x) => x.id === seg[2]);

      if (method === "GET" && seg[2] && !seg[3]) {
        requireUser(db, req);
        if (!rev) fail(404, ERR.NOT_FOUND, "Объект недоступен");
        return ok(K.dto(db, rev), { ETag: etag(rev) });
      }

      if (method === "PUT" && seg[2] && !seg[3]) {
        const user = requireUser(db, req);
        requireRole(user, "Editor");
        requireCsrf(db, req);
        if (!rev) fail(404, ERR.NOT_FOUND, "Объект недоступен");
        if (!can.editDraft(user, rev.authorId)) fail(403);
        checkIfMatch(req, rev);
        if (rev.status !== "DRAFT") fail(409);
        if (kind === "place") validatePlaceDraft(req.body, db, true);
        else validateCollectionDraft(req.body ?? {});
        K.apply(rev, req.body ?? {});
        rev.checkedAt = K.resolveCheckedAt(req.body ?? {}, rev);
        rev.reviewDueAt = dueFrom(rev.checkedAt);
        rev.version++;
        rev.updatedAt = new Date().toISOString();
        db.audit.unshift(
          mkAudit(
            user.id,
            "update",
            kind,
            rev.entityId,
            rev.id,
            "DRAFT",
            "DRAFT",
            null,
          ),
        );
        saveDb(db);
        return ok(K.dto(db, rev), { ETag: etag(rev) });
      }

      if (method === "POST" && seg[3]) {
        const user = requireUser(db, req);
        const action = seg[3];
        const rule = ACTIONS[action] ??
          fail(400, ERR.VALIDATION, undefined, { action: ["Unknown action"] });
        requireRole(user, rule.self ? "Editor" : "Moderator");
        requireCsrf(db, req);
        if (!rev) fail(404, ERR.NOT_FOUND, "Объект недоступен");
        if (rule.self && !can.submit(user, rev.authorId)) fail(403);
        if ((action === "approve" || action === "publish") && rev.authorId === user.id) fail(403);
        checkIfMatch(req, rev);
        if (rev.status !== rule.from) fail(409);

        const reason = (req.body?.reason ?? "").trim();
        if (rule.reason && !reason)
          fail(400, ERR.VALIDATION, undefined, {
            reason: ["Требуется непустая причина решения"],
          });
        const entity = K.entities(db).find((x) => x.id === rev.entityId)!;

        if (seg[3] === "submit") K.validateSubmit(rev);
        if (rule.publish) {
          if (!freshnessOk(rev))
            fail(
              409,
              ERR.TRANSITION,
              "Проверка данных просрочена — нужна новая ревизия",
            );
          publishRevision(db, kind, entity, rev, user, "publish", reason);
        } else {
          const before = rev.status;
          rev.status = rule.to;
          rev.version++;
          if (seg[3] === "submit") rev.submittedAt = new Date().toISOString();
          db.audit.unshift(
            mkAudit(
              user.id,
              seg[3],
              kind,
              entity.id,
              rev.id,
              before,
              rule.to,
              reason || null,
            ),
          );
        }
        rev.updatedAt = new Date().toISOString();
        saveDb(db);
        return ok(K.dto(db, rev), { ETag: etag(rev) });
      }
    }

    /* ================= Очередь модерации ================= */
    if (
      method === "GET" &&
      seg[0] === "admin" &&
      seg[1] === "moderation" &&
      seg[2] === "queue"
    ) {
      const user = requireUser(db, req);
      requireRole(user, ...QUEUE_ROLES);
      const entityType = q.get("entity_type");
      const status = q.get("status");
      const collect = (kind: KindName) =>
        KINDS[kind]
          .revisions(db)
          .filter((r) =>
            ["PENDING_REVIEW", "UNDER_REVIEW", "APPROVED"].includes(r.status),
          )
          .filter((r) => !status || r.status === status)
          .map((r) => {
            const entity = KINDS[kind]
              .entities(db)
              .find((x) => x.id === r.entityId)!;
            return {
              entityType: kind,
              entityId: entity.id,
              revisionId: r.id,
              revisionNo: r.revisionNo,
              title: KINDS[kind].title(r),
              status: r.status,
              authorId: r.authorId,
              submittedAt: r.submittedAt ?? r.updatedAt,
            };
          });
      const rows = [...collect("place"), ...collect("collection")]
        .filter((x) => !entityType || x.entityType === entityType)
        .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
      return ok(paginate(rows, q));
    }

    /* ================= Журнал аудита ================= */
    if (method === "GET" && seg[0] === "admin" && seg[1] === "audit") {
      const user = requireUser(db, req);
      requireRole(user, ...AUDIT_ROLES);
      let rows = db.audit;
      const filters = [
        ["entity_type", "entityType"],
        ["entity_id", "entityId"],
        ["actor_id", "actorId"],
        ["action", "action"],
      ] as const;
      for (const [param, field] of filters) {
        const value = q.get(param);
        if (value) rows = rows.filter((r) => (r as any)[field] === value);
      }
      return ok(paginate(rows, q));
    }

    /* ================= Сброс каталога ================= */
    if (
      method === "POST" &&
      seg[0] === "admin" &&
      seg[1] === "dev" &&
      seg[2] === "reset"
    ) {
      const user = requireUser(db, req);
      requireRole(user, ...AUDIT_ROLES);
      requireCsrf(db, req);
      const sid = readCookie(SESSION_COOKIE);
      if (sid) delete db.sessions[sid];
      writeCookie(SESSION_COOKIE, null);
      await resetDb();
      return ok({ ok: true });
    }

    fail(404, ERR.NOT_FOUND, "Объект недоступен");
  } catch (error) {
    if (error instanceof HttpError) return error.res;
    if (error instanceof QuotaError)
      return problemRes(
        413,
        ERR.TOO_LARGE,
        "Хранилище заполнено. Удалите ненужные изображения.",
      );
    throw error;
  }
}

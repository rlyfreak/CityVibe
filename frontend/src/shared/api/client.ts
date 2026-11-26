/* ============================================================
   Клиент API CityVibe.
   Основание: docs/api/contract-v1.md (§14, §16, §25, §30).

   Правила, которые здесь соблюдаются:
   • Единый origin, базовый путь /api/v1, credentials: 'include'.
   • Авторизация — cookie cityvibe_session. Токенов авторизации
     в localStorage/sessionStorage нет.
   • CSRF — заголовок X-CSRF-TOKEN, значение живёт только в памяти
     вкладки и обновляется после login/logout.
   • ETag хранится и отправляется как непрозрачная строка с кавычками.
     Ревизия и объект имеют разные версии — вызывающий код передаёт
     нужный ETag явно.
   • Ошибки разбираются по стабильному code, а не по тексту.
   • Повтор запроса выполняется только при недействительном CSRF
     (сервер отклоняет такой запрос до побочных эффектов).

   Режимы: VITE_API_MODE=live — реальный backend (в dev запросы /api
   проксируются на localhost:5100); иначе — mock-сервер на fixtures.
   ============================================================ */
import type {
  ConfigDto,
  CategoryDto,
  TagDto,
  MediaDto,
  PlaceListItemDto,
  PlaceDetailsDto,
  PagedResponse,
  CollectionListItemDto,
  CollectionDetailsDto,
  ApiProblem,
  CurrentUserDto,
  AdminPlaceDto,
  AdminCollectionDto,
  PlaceRevisionDto,
  CollectionRevisionDto,
  PlaceRevisionInput,
  CollectionRevisionInput,
  CreatePlaceRequest,
  CreateCollectionRequest,
  ModerationQueueItemDto,
  AuditLogDto,
  RestoreRequest,
} from "./types";
import { ERR } from "./types";
import { handleMock } from "./mock/server";

const BASE = "/api/v1";

/* Mock включён по умолчанию: fixtures лежат в public/fixtures */
export const USE_MOCKS = (import.meta.env.VITE_API_MODE ?? "mock") !== "live";

/* ============================================================
   Ошибка API
   ============================================================ */
export class ApiError extends Error {
  status: number;
  code: string;
  problem: ApiProblem;
  contentType: string | null;

  constructor(problem: ApiProblem, contentType: string | null = null) {
    super(problem.title);
    this.name = "ApiError";
    this.status = problem.status;
    this.code = problem.code;
    this.problem = problem;
    this.contentType = contentType;
  }

  /* Ветвление по стабильным кодам §30 */
  is(...codes: string[]) {
    return codes.includes(this.code);
  }

  /* errors в контракте — Record<string, string[]>; форме нужна одна строка */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    Object.entries(this.problem.errors ?? {}).forEach(([field, messages]) => {
      out[field] = Array.isArray(messages)
        ? messages.join("; ")
        : String(messages);
    });
    return out;
  }

  /* Заголовок + первая ошибка поля: тост не остаётся пустым «Validation failed» */
  get userMessage(): string {
    const first = Object.values(this.fieldErrors())[0];
    return first ? `${this.problem.title}: ${first}` : this.problem.title;
  }
}

/* ============================================================
   CSRF-токен: только память вкладки (§16)
   ============================================================ */
let requestToken: string | null = null;

export const clearCsrf = () => {
  requestToken = null;
};

async function ensureCsrf(): Promise<string> {
  if (!requestToken) {
    const res = await raw<{ requestToken: string }>("/admin/auth/csrf");
    requestToken = res.data.requestToken;
  }
  return requestToken;
}

/* ============================================================
   Низкоуровневый вызов
   ============================================================ */
interface CallOpts {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/* Возвращает данные и ETag. ETag нужен формам и действиям с объектом. */
async function raw<T>(
  path: string,
  opts: CallOpts = {},
): Promise<{ data: T; etag: string | null }> {
  /* Имена заголовков приводим к нижнему регистру — так их читает mock */
  const headers: Record<string, string> = {};
  Object.entries(opts.headers ?? {}).forEach(([key, value]) => {
    headers[key.toLowerCase()] = value;
  });
  if (opts.body != null) headers["content-type"] = "application/json";

  if (USE_MOCKS) {
    const [purePath, queryString] = path.split("?");
    const res = await handleMock({
      method: opts.method ?? "GET",
      path: purePath,
      query: new URLSearchParams(queryString ?? ""),
      body: opts.body,
      headers,
      signal: opts.signal,
    });
    const contentType =
      res.headers?.["Content-Type"] ?? res.headers?.["content-type"] ?? null;
    if (res.status === 204)
      return { data: undefined as T, etag: res.headers?.["ETag"] ?? null };
    if (res.status === 401) requestToken = null;
    if (res.status >= 400)
      throw new ApiError(res.body as ApiProblem, contentType);
    return { data: res.body as T, etag: res.headers?.["ETag"] ?? null };
  }

  const res = await fetch(BASE + path, {
    method: opts.method ?? "GET",
    credentials: "include",
    headers,
    body: opts.body != null ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
  const contentType = res.headers.get("Content-Type");
  if (res.status === 204)
    return { data: undefined as T, etag: res.headers.get("ETag") };

  const isApiContent =
    !!contentType &&
    (contentType.includes("application/json") ||
      contentType.includes("application/problem+json"));

  const body = isApiContent ? await res.json().catch(() => null) : null;

  if (res.status === 401) requestToken = null;

  /* Ответ не от API: прокси не настроен, backend лежит или путь неверный.
     Не подменяем это кодом SERVICE_UNAVAILABLE — причина другая. */
  if (!isApiContent) {
    throw new ApiError(
      {
        type: "about:blank",
        title: `API не отвечает по адресу ${BASE}${path.split("?")[0]} (${res.status}). Проверьте прокси /api в vite.config.ts и что backend запущен.`,
        status: res.status,
        code: "TRANSPORT_ERROR",
        traceId: "",
      },
      contentType,
    );
  }

  if (!res.ok) {
    throw new ApiError(
      (body ?? {
        type: "about:blank",
        title: "Сервис недоступен",
        status: res.status,
        code: ERR.UNAVAILABLE,
        traceId: "",
      }) as ApiProblem,
      contentType,
    );
  }
  return { data: body as T, etag: res.headers.get("ETag") };
}

const get = <T>(path: string, signal?: AbortSignal) =>
  raw<T>(path, { signal }).then((r) => r.data);

/* Изменяющий запрос: CSRF + один повтор при недействительном токене.
   Сервер отклоняет такой запрос до побочных эффектов, поэтому повтор безопасен.
   If-Match передаётся без преобразований. */
async function mutate<T>(
  path: string,
  method: "POST" | "PUT" | "DELETE",
  body?: unknown,
  ifMatch?: string,
): Promise<{ data: T; etag: string | null }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await ensureCsrf();
    try {
      return await raw<T>(path, {
        method,
        body,
        headers: {
          "X-CSRF-TOKEN": token,
          ...(ifMatch ? { "If-Match": ifMatch } : {}),
        },
      });
    } catch (error) {
      if (error instanceof ApiError && error.is(ERR.CSRF) && attempt === 0) {
        requestToken = null;
        continue;
      }
      throw error;
    }
  }
  throw new ApiError({
    type: "about:blank",
    title: "CSRF",
    status: 403,
    code: ERR.CSRF,
    traceId: "",
  });
}

/* ============================================================
  Endpoints
   ============================================================ */
export const api = {
  /* ---------- Публичная часть ---------- */
  config: (signal?: AbortSignal) => get<ConfigDto>("/config", signal),
  categories: (signal?: AbortSignal) =>
    get<CategoryDto[]>("/categories", signal),
  tags: (signal?: AbortSignal) => get<TagDto[]>("/tags", signal),
  places: (params: URLSearchParams, signal?: AbortSignal) =>
    get<PagedResponse<PlaceListItemDto>>(`/places?${params}`, signal),
  place: (slug: string, signal?: AbortSignal) =>
    get<PlaceDetailsDto>(`/places/${slug}`, signal),
  collections: (signal?: AbortSignal) =>
    get<CollectionListItemDto[]>("/collections", signal),
  collection: (slug: string, signal?: AbortSignal) =>
    get<CollectionDetailsDto>(`/collections/${slug}`, signal),

  /* ---------- Сессия ---------- */
  me: (signal?: AbortSignal) => get<CurrentUserDto>("/admin/auth/me", signal),

  login: async (username: string, password: string) => {
    requestToken = null; // перед входом токен всегда свежий
    const user = (
      await mutate<CurrentUserDto>("/admin/auth/login", "POST", {
        username,
        password,
      })
    ).data;
    requestToken = null; // §16: после login токен получаем заново
    await ensureCsrf();
    return user;
  },

  logout: async () => {
    try {
      await mutate<void>("/admin/auth/logout", "POST");
    } finally {
      requestToken = null;
      await ensureCsrf().catch(() => {
        /* без сессии токен не критичен */
      });
    }
  },

  /* ---------- Админский каталог ---------- */
  adminList: (
    kind: "places" | "collections",
    params: URLSearchParams,
    signal?: AbortSignal,
  ) => get<PagedResponse<AdminPlaceDto>>(`/admin/${kind}?${params}`, signal),

  createPlace: (body: CreatePlaceRequest) =>
    mutate<PlaceRevisionDto>("/admin/places", "POST", body),
  createCollection: (body: CreateCollectionRequest) =>
    mutate<CollectionRevisionDto>("/admin/collections", "POST", body),

  /* Новая ревизия: baseRevisionId + If-Match самого объекта (§33) */
  newRevision: (
    kind: "places" | "collections",
    entityId: string,
    baseRevisionId: string,
    objectEtag: string,
  ) =>
    mutate<PlaceRevisionDto | CollectionRevisionDto>(
      `/admin/${kind}/${entityId}/revisions`,
      "POST",
      { baseRevisionId },
      objectEtag,
    ),

  /* ---------- Ревизии ---------- */
  getPlaceRevision: (id: string, signal?: AbortSignal) =>
    raw<PlaceRevisionDto>(`/admin/place-revisions/${id}`, { signal }),
  getCollectionRevision: (id: string, signal?: AbortSignal) =>
    raw<CollectionRevisionDto>(`/admin/collection-revisions/${id}`, { signal }),

  putPlaceRevision: (id: string, body: PlaceRevisionInput, ifMatch: string) =>
    mutate<PlaceRevisionDto>(
      `/admin/place-revisions/${id}`,
      "PUT",
      body,
      ifMatch,
    ),
  putCollectionRevision: (
    id: string,
    body: CollectionRevisionInput,
    ifMatch: string,
  ) =>
    mutate<CollectionRevisionDto>(
      `/admin/collection-revisions/${id}`,
      "PUT",
      body,
      ifMatch,
    ),

  /* Переходы: submit, take, approve, reject, needs-info, publish */
  transition: (
    kind: "place-revisions" | "collection-revisions",
    id: string,
    action: string,
    ifMatch: string,
    reason?: string,
  ) =>
    mutate<PlaceRevisionDto | CollectionRevisionDto>(
      `/admin/${kind}/${id}/${action}`,
      "POST",
      reason ? { reason } : {},
      ifMatch,
    ),

  /* ---------- Состояние объекта: ETag объекта, не ревизии ---------- */
  suspend: (
    kind: "places" | "collections",
    id: string,
    objectEtag: string,
    reason: string,
  ) =>
    mutate<AdminPlaceDto>(
      `/admin/${kind}/${id}/suspend`,
      "POST",
      { reason },
      objectEtag,
    ),

  restore: (
    kind: "places" | "collections",
    id: string,
    objectEtag: string,
    body: RestoreRequest,
  ) =>
    mutate<AdminPlaceDto>(
      `/admin/${kind}/${id}/restore`,
      "POST",
      body,
      objectEtag,
    ),

  /* Удаление в архив и возврат из архива — только Admin */
  removeEntity: (
    kind: "places" | "collections",
    id: string,
    objectEtag: string,
    reason: string,
  ) =>
    mutate<AdminPlaceDto>(
      `/admin/${kind}/${id}`,
      "DELETE",
      { reason },
      objectEtag,
    ),
  unarchiveEntity: (
    kind: "places" | "collections",
    id: string,
    objectEtag: string,
    reason: string,
  ) =>
    mutate<AdminPlaceDto>(
      `/admin/${kind}/${id}/unarchive`,
      "POST",
      { reason },
      objectEtag,
    ),

  /* ---------- Изображения ---------- */
  adminMedia: (signal?: AbortSignal) => get<MediaDto[]>("/admin/media", signal),
  uploadMedia: (body: { mime: string; dataUrl: string; altText: string }) =>
    mutate<MediaDto>("/admin/media", "POST", body),

  /* ---------- Очередь и журнал ---------- */
  queue: (params: URLSearchParams, signal?: AbortSignal) =>
    get<PagedResponse<ModerationQueueItemDto>>(
      `/admin/moderation/queue?${params}`,
      signal,
    ),
  audit: (params: URLSearchParams, signal?: AbortSignal) =>
    get<PagedResponse<AuditLogDto>>(`/admin/audit?${params}`, signal),

  /* ---------- Служебное ---------- */
  resetDemo: () => mutate<{ ok: boolean }>("/admin/dev/reset", "POST"),
};

export type { AdminCollectionDto };

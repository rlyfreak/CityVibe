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
   • Изменяющие запросы отправляются один раз.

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
export const ADMIN_SESSION_EXPIRED = "cityvibe:admin-session-expired";

/* ============================================================
   Ошибка API
   ============================================================ */
export class ApiError extends Error {
  status: number;
  code: string;
  problem: ApiProblem;
  contentType: string | null;

  constructor(problem: ApiProblem, contentType: string | null = null, readonly retryAfter: string | null = null) {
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
    if (this.is(ERR.AUTH)) return "Сессия истекла. Войдите заново.";
    if (this.is(ERR.ACCESS)) return "Недостаточно прав для этого действия.";
    if (this.is(ERR.CSRF)) return "Проверка CSRF не прошла. Повторите действие вручную.";
    if (this.is(ERR.SLUG)) return "Этот адрес уже используется.";
    if (this.is(ERR.TRANSITION)) return "Действие недоступно в текущем статусе.";
    if (this.is(ERR.VERSION, ERR.PRECONDITION)) return "Обновите данные с сервера перед сохранением.";
    if (this.is(ERR.RATE)) {
      const seconds = this.retryAfter && /^\d+$/.test(this.retryAfter)
        ? Number(this.retryAfter)
        : this.retryAfter && Math.max(0, Math.ceil((Date.parse(this.retryAfter) - Date.now()) / 1000));
      return seconds && Number.isFinite(seconds)
        ? `Слишком много запросов. Повторите через ${seconds} сек.`
        : "Слишком много запросов. Подождите перед повтором.";
    }
    const first = Object.values(this.fieldErrors())[0];
    return first ? `${this.problem.title}: ${first}` : this.problem.title;
  }
}

/* ============================================================
   CSRF-токен: только память вкладки (§16)
   ============================================================ */
let requestToken: string | null = null;
let pendingToken: Promise<string> | null = null;

export const clearCsrf = () => {
  requestToken = null;
  pendingToken = null;
};

async function ensureCsrf(): Promise<string> {
  if (requestToken) return requestToken;
  if (pendingToken) return pendingToken;
  const pending = raw<{ requestToken: string }>("/admin/auth/csrf")
    .then(res => res.data.requestToken);
  pendingToken = pending;
  try {
    const token = await pending;
    if (pendingToken === pending) requestToken = token;
    return token;
  } finally {
    if (pendingToken === pending) pendingToken = null;
  }
}

function onUnauthorized(path: string) {
  clearCsrf();
  if (path.startsWith("/admin/") && path !== "/admin/auth/login" && path !== "/admin/auth/me")
    globalThis.window?.dispatchEvent(new Event(ADMIN_SESSION_EXPIRED));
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
    if (res.status === 401) onUnauthorized(path);
    if (res.status >= 400)
      throw new ApiError(res.body as ApiProblem, contentType, res.headers?.["Retry-After"] ?? null);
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

  if (res.status === 401) onUnauthorized(path);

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
      res.headers.get("Retry-After"),
    );
  }
  return { data: body as T, etag: res.headers.get("ETag") };
}

const get = <T>(path: string, signal?: AbortSignal) =>
  raw<T>(path, { signal }).then((r) => r.data);

/* CSRF и If-Match передаются без преобразований. */
async function mutate<T>(
  path: string,
  method: "POST" | "PUT" | "DELETE",
  body?: unknown,
  ifMatch?: string,
): Promise<{ data: T; etag: string | null }> {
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
    if (error instanceof ApiError && error.is(ERR.CSRF)) clearCsrf();
    throw error;
  }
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
    clearCsrf();
    const user = (
      await mutate<CurrentUserDto>("/admin/auth/login", "POST", {
        username,
        password,
      })
    ).data;
    clearCsrf(); // Следующая запись получит токен уже для новой сессии.
    return user;
  },

  logout: async () => {
    try {
      await mutate<void>("/admin/auth/logout", "POST");
    } finally {
      clearCsrf();
    }
  },

  /* ---------- Админский каталог ---------- */
  adminList: (
    kind: "places" | "collections",
    params: URLSearchParams,
    signal?: AbortSignal,
  ) => get<PagedResponse<AdminCollectionDto>>(`/admin/${kind}?${params}`, signal),

  createPlace: (body: CreatePlaceRequest) =>
    mutate<AdminPlaceDto>("/admin/places", "POST", body),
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

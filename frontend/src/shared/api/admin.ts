/* ============================================================
   Слой админки CityVibe.
   Основание: docs/api/contract-v1.md (§16–29, §33).

   Здесь собрано всё, что нужно панели:
   • полномочия ролей (сервер остаётся источником истины);
   • доступ к объекту и его ETag (в контракте нет GET /admin/places/{id});
   • контроллер ревизии: загрузка, сохранение, переходы, конфликты;
   • оптимистичные действия с объектом и откат при ошибке;
   • имена участников и названия объектов для человеческого интерфейса;
   • библиотека изображений.

   Компоненты не обращаются к API напрямую — только через эти хуки,
   поэтому mock и реальный backend взаимозаменяемы.
   ============================================================ */
import { useState } from "react";
import {
  useMutation,
  useQuery,
  useQueries,
  useQueryClient,
  keepPreviousData,
  type QueryClient,
} from "@tanstack/react-query";
import { api, ApiError, USE_MOCKS } from "./client";
import { retryRule } from "./queries";
import { loadFixtures, getActorDirectory, type ActorInfo } from "./fixtures";
import {
  ERR,
  type EntityKind,
  type Role,
  type CurrentUserDto,
  type AdminPlaceDto,
  type PlaceRevisionDto,
  type CollectionRevisionDto,
  type PagedResponse,
  type PlaceRevisionInput,
  type CollectionRevisionInput,
} from "./types";

/* Пути контракта: ревизии и объекты называются по-разному */
export const REV_PATH = {
  place: "place-revisions",
  collection: "collection-revisions",
} as const;
export const ENT_PATH = { place: "places", collection: "collections" } as const;

export type AnyRevision = PlaceRevisionDto | CollectionRevisionDto;
export type { ActorInfo };

/* ============================================================
   Полномочия
   Editor    — контент: создание, правка, отправка, проверка,
               публикация, скрытие и возврат. Без очереди и журнала.
   Moderator — то же плюс очередь модерации.
   Admin     — всё, включая удаление и журнал.
   ============================================================ */

/* Запрет самоодобрения из §17. Выключён: один участник должен иметь
   возможность довести карточку до публикации. Включается вместе с
   одноимённым флагом mock-сервера. */
export const ENFORCE_AUTHOR_SEPARATION = false;

export const hasRole = (user: CurrentUserDto | undefined, ...roles: Role[]) =>
  !!user && user.roles.some((role) => roles.includes(role));

export const can = {
  author: (u?: CurrentUserDto) => hasRole(u, "Editor", "Moderator", "Admin"),
  review: (u?: CurrentUserDto) => hasRole(u, "Editor", "Moderator", "Admin"),
  queue: (u?: CurrentUserDto) => hasRole(u, "Moderator", "Admin"),
  suspend: (u?: CurrentUserDto) => hasRole(u, "Editor", "Moderator", "Admin"),
  restore: (u?: CurrentUserDto) => hasRole(u, "Editor", "Moderator", "Admin"),
  remove: (u?: CurrentUserDto) => hasRole(u, "Admin"),
  audit: (u?: CurrentUserDto) => hasRole(u, "Admin"),
  reset: (u?: CurrentUserDto) => hasRole(u, "Admin"),
  /* Свой черновик правит автор; модератор и админ — любой черновик */
  editDraft: (u?: CurrentUserDto, authorId?: string | null) =>
    hasRole(u, "Moderator", "Admin") ||
    (hasRole(u, "Editor") && !!u && !!authorId && u.id === authorId),
};

/* ============================================================
   Инвалидация кэша
   После мутации обновляем списки панели и публичную выдачу.
   Ревизии сбрасываем целиком: публикация меняет сразу две версии
   (новая PUBLISHED, прежняя SUPERSEDED), а её id ответ не содержит.
   ============================================================ */
export function invalidateAfter(
  qc: QueryClient,
  revisionIds: (string | null | undefined)[] = [],
) {
  const lists = [
    ["admin", "places"],
    ["admin", "collections"],
    ["admin", "queue"],
    ["admin", "audit"],
    ["places"],
    ["place"],
    ["collections"],
    ["collection"],
  ];
  lists.forEach((queryKey) => qc.invalidateQueries({ queryKey }));
  if (revisionIds.filter(Boolean).length)
    qc.invalidateQueries({ queryKey: ["rev"] });
}

/* ============================================================
   Сессия и списки
   ============================================================ */
export const useMe = () =>
  useQuery({
    queryKey: ["admin", "me"],
    queryFn: ({ signal }) => api.me(signal),
    retry: retryRule,
    staleTime: 30_000,
  });

export function useAdminList(kind: EntityKind, params: URLSearchParams) {
  return useQuery({
    queryKey: ["admin", ENT_PATH[kind], params.toString()],
    queryFn: ({ signal }) => api.adminList(ENT_PATH[kind], params, signal),
    placeholderData: keepPreviousData, // страница не мигает при смене фильтров
    retry: retryRule,
    staleTime: 15_000,
  });
}

/* В контракте нет одиночного GET объекта, а его ETag нужен для
   suspend / restore / новой ревизии / удаления. Ищем постранично. */
export function useAdminEntity(kind: EntityKind, id: string | undefined) {
  return useQuery({
    queryKey: ["admin", ENT_PATH[kind], "entity", id ?? "none"],
    enabled: !!id,
    staleTime: 30_000,
    retry: retryRule,
    queryFn: async ({ signal }): Promise<AdminPlaceDto | null> => {
      for (let page = 1; page <= 5; page++) {
        const res = await api.adminList(
          ENT_PATH[kind],
          new URLSearchParams({ page: String(page), page_size: "50" }),
          signal,
        );
        const hit = res.items.find((item) => item.id === id);
        if (hit) return hit;
        if (page * res.pageSize >= res.total) break;
      }
      return null;
    },
  });
}

/* ============================================================
   Ревизии
   ============================================================ */

/* Один запрос ревизии: пара { data, etag }.
   Кэш общий для таблицы, панели деталей, журнала и редактора. */
export function revisionQuery(kind: EntityKind, id: string | null) {
  return {
    queryKey: ["rev", id ?? "none"],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      kind === "place"
        ? api.getPlaceRevision(id!, signal)
        : api.getCollectionRevision(id!, signal),
    enabled: !!id,
    staleTime: 5 * 60_000,
    retry: retryRule,
  };
}

/* AdminPlaceDto не содержит названия и автора — добираем ревизии.
   Запросы идут параллельно и переиспользуют общий кэш. */
export function useHydratedRows(kind: EntityKind, rows: AdminPlaceDto[]) {
  const results = useQueries({
    queries: rows.map((row) => revisionQuery(kind, row.latestRevisionId)),
  });
  return rows.map((row, i) => {
    const result = results[i];
    const rev = result?.data?.data as AnyRevision | undefined;
    const title = rev
      ? ("name" in rev ? rev.name : rev.title) || "Без названия"
      : "…";
    return {
      row,
      rev,
      etag: result?.data?.etag ?? null,
      title,
      loading: !!result?.isPending,
    };
  });
}

/* Названия объектов для журнала: в AuditLogDto только UUID */
export function useRevisionTitles(
  rows: { entityType: string; revisionId: string | null }[],
): Record<string, string> {
  const targets = Array.from(
    new Map(
      rows
        .filter(
          (r) =>
            r.revisionId &&
            (r.entityType === "place" || r.entityType === "collection"),
        )
        .map((r) => [r.revisionId as string, r.entityType as EntityKind]),
    ).entries(),
  );
  const results = useQueries({
    queries: targets.map(([id, kind]) => revisionQuery(kind, id)),
  });
  const titles: Record<string, string> = {};
  targets.forEach(([id], i) => {
    const rev = results[i]?.data?.data as AnyRevision | undefined;
    if (!rev) return;
    const title = "name" in rev ? rev.name : rev.title;
    if (title) titles[id] = title;
  });
  return titles;
}

/* Контроллер одной ревизии.
   save возвращает { data, etag } — новый ETag обязательно передаётся
   в следующий переход, иначе связка «сохранить и отправить» даст 412. */
export function useRevision(kind: EntityKind, id: string) {
  const qc = useQueryClient();
  const query = useQuery(revisionQuery(kind, id || null));
  const rev = query.data?.data as AnyRevision | undefined;
  const etag = query.data?.etag ?? null;

  /* '' | 'stale' (412/428) | 'immutable' (409) | 'access' (403) */
  const [conflict, setConflict] = useState<
    "" | "stale" | "immutable" | "access"
  >("");

  const onError = (error: unknown) => {
    if (!(error instanceof ApiError)) return;
    if (error.is(ERR.VERSION, ERR.PRECONDITION)) setConflict("stale");
    else if (error.is(ERR.TRANSITION)) setConflict("immutable");
    else if (error.is(ERR.ACCESS)) setConflict("access");
  };

  const apply = (result: { data: AnyRevision; etag: string | null }) => {
    qc.setQueryData(["rev", id], result);
    setConflict("");
    invalidateAfter(qc, [id]);
  };

  const save = useMutation({
    mutationFn: (body: PlaceRevisionInput | CollectionRevisionInput) =>
      kind === "place"
        ? api.putPlaceRevision(id, body as PlaceRevisionInput, etag!)
        : api.putCollectionRevision(id, body as CollectionRevisionInput, etag!),
    onSuccess: apply,
    onError,
  });

  const act = useMutation({
    mutationFn: (v: { action: string; reason?: string; etag?: string }) =>
      api.transition(REV_PATH[kind], id, v.action, v.etag ?? etag!, v.reason),
    onSuccess: apply,
    onError,
  });

  return {
    rev,
    etag,
    query,
    conflict,
    setConflict,
    save,
    act,
    reload: () => {
      setConflict("");
      return query.refetch();
    },
    busy: save.isPending || act.isPending,
  };
}

/* Новая ревизия из базовой: нужен ETag самого объекта (§33) */
export function useNewRevision(kind: EntityKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      entityId: string;
      baseRevisionId: string;
      etag: string;
    }) => api.newRevision(ENT_PATH[kind], v.entityId, v.baseRevisionId, v.etag),
    onSuccess: (result) => {
      qc.setQueryData(["rev", result.data.id], result);
      invalidateAfter(qc, [result.data.id]);
    },
  });
}

/* ============================================================
   Действия с объектом: оптимистично меняем строку, откат при ошибке
   ============================================================ */

/* Скрытие и восстановление публикации */
export function useEntityAction(kind: EntityKind) {
  const qc = useQueryClient();
  const key = ["admin", ENT_PATH[kind]];
  return useMutation({
    mutationFn: (v: {
      id: string;
      action: "suspend" | "restore";
      etag: string;
      reason: string;
      revisionId?: string;
    }) =>
      v.action === "suspend"
        ? api.suspend(ENT_PATH[kind], v.id, v.etag, v.reason)
        : api.restore(ENT_PATH[kind], v.id, v.etag, {
            revisionId: v.revisionId!,
            reason: v.reason,
          }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueriesData({ queryKey: key });
      qc.setQueriesData<PagedResponse<AdminPlaceDto>>(
        { queryKey: key },
        (old) =>
          old && {
            ...old,
            items: old.items.map((row) =>
              row.id === v.id
                ? {
                    ...row,
                    status: v.action === "suspend" ? "SUSPENDED" : "ACTIVE",
                  }
                : row,
            ),
          },
      );
      return { prev };
    },
    onError: (_error, _vars, ctx) => {
      ctx?.prev.forEach(([k, data]) => qc.setQueryData(k, data));
    },
    onSuccess: (result, vars) =>
      invalidateAfter(qc, [result.data.latestRevisionId, vars.revisionId]),
  });
}

/* Удаление в архив и возврат из архива — только Admin */
export function useRemoveEntity(kind: EntityKind) {
  const qc = useQueryClient();
  const key = ["admin", ENT_PATH[kind]];
  return useMutation({
    mutationFn: (v: {
      id: string;
      action: "archive" | "unarchive";
      etag: string;
      reason: string;
    }) =>
      v.action === "archive"
        ? api.removeEntity(ENT_PATH[kind], v.id, v.etag, v.reason)
        : api.unarchiveEntity(ENT_PATH[kind], v.id, v.etag, v.reason),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueriesData({ queryKey: key });
      qc.setQueriesData<PagedResponse<AdminPlaceDto>>(
        { queryKey: key },
        (old) =>
          old && {
            ...old,
            items: old.items.map((row) =>
              row.id === v.id
                ? {
                    ...row,
                    status: v.action === "archive" ? "ARCHIVED" : "ACTIVE",
                  }
                : row,
            ),
          },
      );
      return { prev };
    },
    onError: (_error, _vars, ctx) => {
      ctx?.prev.forEach(([k, data]) => qc.setQueryData(k, data));
    },
    onSuccess: (result) => invalidateAfter(qc, [result.data.latestRevisionId]),
  });
}

/* ============================================================
   Очередь и журнал
   Разделы выключаются сами, если роль не та — лишних 403 нет.
   ============================================================ */
export function useQueue(params: URLSearchParams) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["admin", "queue", params.toString()],
    queryFn: ({ signal }) => api.queue(params, signal),
    enabled: can.queue(me),
    placeholderData: keepPreviousData,
    retry: retryRule,
    staleTime: 10_000,
  });
}

export function useAudit(params: URLSearchParams) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["admin", "audit", params.toString()],
    queryFn: ({ signal }) => api.audit(params, signal),
    enabled: can.audit(me),
    placeholderData: keepPreviousData,
    retry: retryRule,
  });
}

/* ============================================================
   Участники
   В контракте нет GET /admin/users, поэтому имена берём из fixtures
   и только в mock-режиме. На реальном API нужен endpoint или actorName.
   ============================================================ */
export const useActors = () =>
  useQuery({
    queryKey: ["admin", "actors"],
    queryFn: async (): Promise<Record<string, ActorInfo>> => {
      if (!USE_MOCKS) return {};
      await loadFixtures();
      return getActorDirectory();
    },
    staleTime: Infinity,
  });

export const useDemoAccounts = () =>
  useQuery({
    queryKey: ["admin", "demo-accounts"],
    queryFn: async (): Promise<ActorInfo[]> => {
      if (!USE_MOCKS) return [];
      await loadFixtures();
      return Object.values(getActorDirectory());
    },
    staleTime: Infinity,
  });

/* Имя участника. Без справочника не выдаём UUID за имя. */
export function actorLabel(
  actors: Record<string, ActorInfo> | undefined,
  id?: string | null,
): string {
  if (!id) return "—";
  return actors?.[id]?.username ?? `Участник ${id.slice(0, 8)}`;
}

/* ============================================================
   Изображения
   URL картинок не входят в DTO ревизии — редактор берёт их из библиотеки.
   ============================================================ */
export const useMediaLibrary = () =>
  useQuery({
    queryKey: ["admin", "media"],
    queryFn: ({ signal }) => api.adminMedia(signal),
    staleTime: 60_000,
    retry: retryRule,
  });

export function useUploadMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { mime: string; dataUrl: string; altText: string }) =>
      api.uploadMedia(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "media"] }),
  });
}

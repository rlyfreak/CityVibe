/* ============================================================
   Список мест.
   Поиск и фильтр статуса — на сервере, сортировка и «виды» — на клиенте.
   Названия и авторы приходят из ревизий (AdminCatalogItem их не содержит),
   имена участников — из справочника useActors.
   ETag показываем только в «Подробностях»: это техническая версия,
   а не информация для редактора.
   ============================================================ */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, USE_MOCKS } from "../../shared/api/client";
import {
  useMe,
  useAdminList,
  useHydratedRows,
  useEntityAction,
  useRemoveEntity,
  useNewRevision,
  useRevision,
  useActors,
  actorLabel,
  can,
} from "../../shared/api/admin";
import { useCategories } from "../../shared/api/queries";
import { revLabel } from "../../shared/admin-language";
import {
  fmtDate,
  fmtWhen,
  fmtPrice,
  fmtDuration,
  catMeta,
} from "../../shared/lib";
import { Icon } from "../../shared/ui/icons";
import {
  EntityBadge,
  RevBadge,
  Drawer,
  ReasonModal,
  Modal,
} from "../../shared/ui/adminBits";
import {
  EmptyState,
  ErrorCard,
  Field,
  Pagination,
  PlaceSkeleton,
  Spinner,
} from "../../shared/ui/bits";
import { useToast } from "../../shared/ui/Toasts";
import type { AdminCatalogItem, PlaceRevisionDto } from "../../shared/api/types";

type View = {
  q: string;
  status: "" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";
  sort: "created" | "title" | "status";
  dir: "asc" | "desc";
};
const EMPTY: View = { q: "", status: "", sort: "created", dir: "desc" };
const BUILTIN = [
  { id: "all", name: "Все", view: EMPTY },
  {
    id: "active",
    name: "Активные",
    view: { ...EMPTY, status: "ACTIVE" as const },
  },
  {
    id: "hidden",
    name: "Скрытые",
    view: { ...EMPTY, status: "SUSPENDED" as const },
  },
  {
    id: "archived",
    name: "В архиве",
    view: { ...EMPTY, status: "ARCHIVED" as const },
  },
];
const VIEWS_KEY = "cv.admin.views.places.v2";
/* Для модалки держим и объект, и его название — чтобы не показывать UUID */
type ActionTarget = {
  row: AdminCatalogItem;
  title: string;
  kind: "suspend" | "restore" | "archive" | "unarchive";
};

export default function PlacesAdmin() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [sp] = useSearchParams();
  const { data: me } = useMe();
  const { data: actors } = useActors();
  const [view, setView] = useState<View>({ ...EMPTY, q: sp.get("q") ?? "" });
  const [debouncedQ, setDebouncedQ] = useState(view.q);
  const [page, setPage] = useState(1);
  const [saved, setSaved] = useState<
    { id: string; name: string; view: View }[]
  >(() => {
    try {
      return JSON.parse(localStorage.getItem(VIEWS_KEY) ?? "[]");
    } catch {
      return [];
    }
  });
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [action, setAction] = useState<ActionTarget | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(view.q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [view.q]);
  useEffect(() => {
    localStorage.setItem(VIEWS_KEY, JSON.stringify(saved));
  }, [saved]);

  const params = new URLSearchParams({ page: String(page), page_size: "20" });
  if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
  if (view.status) params.set("status", view.status);
  const { data, isPending, error, refetch, isFetching } = useAdminList(
    "place",
    params,
  );
  const rows = useMemo(() => data?.items ?? [], [data]);
  const hydrated = useHydratedRows("place", rows);
  const entityAction = useEntityAction("place");
  const removeAction = useRemoveEntity("place");
  const newRev = useNewRevision("place");

  const sorted = useMemo(() => {
    const dir = view.dir === "asc" ? 1 : -1;
    return [...hydrated].sort((a, b) => {
      if (view.sort === "title")
        return a.title.localeCompare(b.title, "ru") * dir;
      if (view.sort === "status")
        return (
          (a.row.latestRevisionStatus ?? "").localeCompare(
            b.row.latestRevisionStatus ?? "",
          ) * dir
        );
      return (a.row.createdAt ?? "").localeCompare(b.row.createdAt ?? "") * dir;
    });
  }, [hydrated, view.sort, view.dir]);

  const stats = useMemo(
    () => ({
      total: data?.total ?? 0,
      published: rows.filter(
        (r) => r.publishedRevisionId && r.status === "ACTIVE",
      ).length,
      queue: rows.filter((r) =>
        ["PENDING_REVIEW", "UNDER_REVIEW", "APPROVED"].includes(
          r.latestRevisionStatus ?? "",
        ),
      ).length,
      drafts: rows.filter((r) =>
        ["DRAFT", "NEEDS_INFO", "REJECTED"].includes(
          r.latestRevisionStatus ?? "",
        ),
      ).length,
      hidden: rows.filter((r) => r.status !== "ACTIVE").length,
    }),
    [rows, data],
  );

  const patch = (p: Partial<View>) => {
    setView((v) => ({ ...v, ...p }));
    setSelected(new Set());
  };
  const allSelected =
    sorted.length > 0 && sorted.every((h) => selected.has(h.row.id));
  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(sorted.map((h) => h.row.id)));
  const toggleOne = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const runAction = async (target: ActionTarget, reason: string) => {
    const { row, kind } = target;
    try {
      if (kind === "archive" || kind === "unarchive") {
        await removeAction.mutateAsync({
          id: row.id,
          action: kind,
          etag: row.etag,
          reason,
        });
        toast.push(
          "success",
          kind === "archive" ? "Место удалено" : "Место возвращено",
        );
      } else {
        await entityAction.mutateAsync({
          id: row.id,
          action: kind,
          etag: row.etag,
          reason,
          revisionId:
            kind === "restore"
              ? (row.latestRevisionId ?? undefined)
              : undefined,
        });
        toast.push(
          "success",
          kind === "suspend" ? "Место скрыто" : "Место снова в каталоге",
        );
      }
    } catch (e) {
      toast.push(
        "error",
        "Не получилось",
        e instanceof ApiError ? e.userMessage : undefined,
      );
      refetch();
    } finally {
      setAction(null);
    }
  };

  const bulkSuspend = async (reason: string) => {
    setBulkBusy(true);
    const targets = rows.filter(
      (r) => selected.has(r.id) && r.status === "ACTIVE",
    );
    let ok = 0,
      fail = 0;
    for (const row of targets) {
      try {
        await entityAction.mutateAsync({
          id: row.id,
          action: "suspend",
          etag: row.etag,
          reason,
        });
        ok++;
      } catch {
        fail++;
      }
    }
    setBulkBusy(false);
    setBulkOpen(false);
    setSelected(new Set());
    toast.push(
      fail ? "error" : "success",
      `Скрыто: ${ok}${fail ? `, не удалось: ${fail}` : ""}`,
    );
  };

  const createRevision = async (row: AdminCatalogItem) => {
    if (!row.latestRevisionId) {
      toast.push("error", "Нет базовой версии");
      return;
    }
    try {
      const r = await newRev.mutateAsync({
        entityId: row.id,
        baseRevisionId: row.latestRevisionId,
        etag: row.etag,
      });
      toast.push("success", "Новая версия создана");
      nav(`/admin/revisions/place/${r.data.id}`);
    } catch (e) {
      toast.push(
        "error",
        "Не получилось",
        e instanceof ApiError ? e.userMessage : undefined,
      );
      refetch();
    }
  };

  const activeView = [...BUILTIN, ...saved].find(
    (v) => JSON.stringify(v.view) === JSON.stringify(view),
  )?.id;

  return (
    <>
      <div className="adm-head">
        <div className="grow">
          <h1>Места</h1>
          <p>
            {data ? `${rows.length} на странице из ${data.total}` : "Загрузка…"}
          </p>
        </div>
        {isFetching && <Spinner size={16} />}
        {can.author(me) && (
          <Link to="/admin/places/new" className="btn btn-primary">
            <Icon name="plus" size={16} /> Новое место
          </Link>
        )}
      </div>

      <div className="adm-stats">
        {[
          { n: stats.total, l: "Всего объектов", c: "var(--ink)" },
          { n: stats.published, l: "Опубликовано", c: "var(--success)" },
          { n: stats.queue, l: "На проверке", c: "var(--info)" },
          { n: stats.drafts, l: "Черновики", c: "var(--warning)" },
          { n: stats.hidden, l: "Скрыто", c: "var(--danger)" },
        ].map((s) => (
          <div className="card adm-stat" key={s.l}>
            <i style={{ background: s.c }} />
            <b className="tabular">{s.n}</b>
            <span>{s.l}</span>
          </div>
        ))}
      </div>
      <p className="adm-note">
        Показатели, кроме общего числа, считаем по текущей странице.
      </p>

      <div className="adm-views">
        <span className="overline" style={{ marginRight: 4 }}>
          Виды
        </span>
        {[...BUILTIN, ...saved].map((v) => (
          <span
            className="adm-view"
            key={v.id}
            aria-pressed={activeView === v.id}
            role="button"
            tabIndex={0}
            onClick={() => {
              setView(v.view);
              setPage(1);
              setSelected(new Set());
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setView(v.view);
                setPage(1);
              }
            }}
          >
            {v.name}
            {saved.some((s) => s.id === v.id) && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setSaved((s) => s.filter((x) => x.id !== v.id));
                }}
                aria-label={`Удалить вид ${v.name}`}
              >
                <Icon name="x" size={12} />
              </button>
            )}
          </span>
        ))}
        <button
          className="adm-view"
          onClick={() => {
            setViewName("");
            setSaveOpen(true);
          }}
        >
          <Icon name="plus" size={13} /> Сохранить вид
        </button>
      </div>

      <div className="adm-toolbar">
        <div className="searchbar grow">
          <Icon name="search" size={18} />
          <input
            className="input"
            type="search"
            placeholder="Поиск по названию…"
            value={view.q}
            onChange={(e) => patch({ q: e.target.value })}
            aria-label="Поиск мест"
          />
        </div>
        <select
          className="input"
          value={view.status}
          onChange={(e) => {
            patch({ status: e.target.value as View["status"] });
            setPage(1);
          }}
          aria-label="Статус"
        >
          <option value="">Любой статус</option>
          <option value="ACTIVE">Активные</option>
          <option value="SUSPENDED">Скрытые</option>
          <option value="ARCHIVED">В архиве</option>
        </select>
        <select
          className="input"
          value={view.sort}
          onChange={(e) => patch({ sort: e.target.value as View["sort"] })}
          aria-label="Сортировка"
        >
          <option value="created">По дате создания</option>
          <option value="title">По названию</option>
          <option value="status">По статусу версии</option>
        </select>
        <button
          className="adm-icon-btn"
          onClick={() => patch({ dir: view.dir === "asc" ? "desc" : "asc" })}
          aria-label={view.dir === "asc" ? "По возрастанию" : "По убыванию"}
        >
          <Icon
            name={view.dir === "asc" ? "chevron-up" : "chevron-down"}
            size={16}
          />
        </button>
      </div>

      {selected.size > 0 && USE_MOCKS && can.suspend(me) && (
        <div className="adm-bulk">
          <b>Выбрано: {selected.size}</b>
          <span className="grow" />
          <button
            className="btn btn-danger adm-btn-sm"
            onClick={() => setBulkOpen(true)}
          >
            <Icon name="eye-off" size={15} /> Скрыть выбранные
          </button>
          <button
            className="btn btn-chalk adm-btn-sm"
            onClick={() => setSelected(new Set())}
          >
            Снять выделение
          </button>
        </div>
      )}

      {isPending ? (
        <div className="results-list">
          {[1, 2, 3].map((i) => (
            <PlaceSkeleton key={i} />
          ))}
        </div>
      ) : error ? (
        <ErrorCard error={error} onRetry={() => refetch()} />
      ) : sorted.length === 0 ? (
        <EmptyState
          icon="grid"
          title="Ничего не найдено"
          text="Измените поиск или сбросьте фильтры."
        >
          <button
            className="btn btn-ghost"
            onClick={() => {
              setView(EMPTY);
              setPage(1);
            }}
          >
            Сбросить
          </button>
        </EmptyState>
      ) : (
        <div className="card adm-table" role="table" aria-label="Места">
          <div className="adm-row head" role="row">
            <span role="columnheader">
              {USE_MOCKS && can.suspend(me) && (
                <input
                  className="adm-check"
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  aria-label="Выбрать все"
                />
              )}
            </span>
            <span role="columnheader">Место</span>
            <span role="columnheader">Объект</span>
            <span role="columnheader">Версия и автор</span>
            <span role="columnheader" className="adm-col-created">
              Создано
            </span>
            <span role="columnheader">Действия</span>
          </div>
          {sorted.map(({ row, rev, title, loading }) => (
            <div
              className={`adm-row item${selected.has(row.id) ? " sel" : ""}`}
              role="row"
              key={row.id}
            >
              <span className="adm-cell" role="cell">
                {USE_MOCKS && can.suspend(me) && (
                  <input
                    className="adm-check"
                    type="checkbox"
                    checked={selected.has(row.id)}
                    onChange={() => toggleOne(row.id)}
                    aria-label={`Выбрать ${title}`}
                  />
                )}
              </span>
              <span className="adm-cell" role="cell" data-label="Место">
                <button
                  className="adm-title-btn"
                  onClick={() => setDrawerId(row.latestRevisionId)}
                >
                  <b>{loading ? "…" : title}</b>
                  <span className="slug">/{row.slug}</span>
                </button>
              </span>
              <span className="adm-cell" role="cell" data-label="Объект">
                <EntityBadge status={row.status} />
              </span>
              <span
                className="adm-cell adm-column"
                role="cell"
                data-label="Версия и автор"
              >
                <RevBadge status={row.latestRevisionStatus} />
                <span className="slug">
                  {rev && "revisionNo" in rev
                    ? `Версия №${rev.revisionNo}`
                    : "Версия"}{" "}
                  · {actorLabel(actors, rev?.authorId)}
                </span>
              </span>
              <span
                className="adm-cell adm-col-created"
                role="cell"
                data-label="Создано"
              >
                {fmtWhen(row.createdAt)}
              </span>
              <span className="adm-cell adm-actions" role="cell">
                {row.latestRevisionId && (
                  <Link
                    className="btn btn-ghost adm-btn-sm"
                    to={`/admin/revisions/place/${row.latestRevisionId}`}
                  >
                    <Icon name="edit" size={15} /> Открыть
                  </Link>
                )}
                {can.author(me) && row.latestRevisionId && (
                    <button
                      className="adm-icon-btn"
                      title="Новая версия"
                      aria-label={`Новая версия: ${title}`}
                      onClick={() => createRevision(row)}
                      disabled={newRev.isPending}
                    >
                      <Icon name="copy" size={15} />
                    </button>
                  )}
                {USE_MOCKS && can.suspend(me) && row.status === "ACTIVE" && (
                  <button
                    className="adm-icon-btn"
                    title="Скрыть"
                    aria-label={`Скрыть: ${title}`}
                    onClick={() => setAction({ row, title, kind: "suspend" })}
                  >
                    <Icon name="eye-off" size={15} />
                  </button>
                )}
                {USE_MOCKS && rev && can.restore(me, rev.authorId) && row.status === "SUSPENDED" && (
                  <button
                    className="adm-icon-btn"
                    title={
                      row.latestRevisionStatus !== "APPROVED"
                        ? "Сначала нужна одобренная версия"
                        : "Вернуть в каталог"
                    }
                    aria-label={`Вернуть: ${title}`}
                    disabled={row.latestRevisionStatus !== "APPROVED"}
                    onClick={() => setAction({ row, title, kind: "restore" })}
                  >
                    <Icon name="restore" size={15} />
                  </button>
                )}
                {USE_MOCKS && can.remove(me) && row.status !== "ARCHIVED" && (
                  <button
                    className="adm-icon-btn"
                    title="Удалить"
                    aria-label={`Удалить: ${title}`}
                    onClick={() => setAction({ row, title, kind: "archive" })}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                )}
                {USE_MOCKS && can.remove(me) && row.status === "ARCHIVED" && (
                  <button
                    className="adm-icon-btn"
                    title="Восстановить из архива"
                    aria-label={`Восстановить: ${title}`}
                    onClick={() => setAction({ row, title, kind: "unarchive" })}
                  >
                    <Icon name="archive" size={15} />
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {data && (
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          onPage={setPage}
        />
      )}

      <PlaceDrawer revisionId={drawerId} onClose={() => setDrawerId(null)} />

      {/* Подсказка говорит названиями и человеческими статусами */}
      <ReasonModal
        open={!!action}
        required
        danger={action?.kind === "suspend" || action?.kind === "archive"}
        title={
          {
            suspend: `Скрыть «${action?.title}»`,
            restore: `Вернуть «${action?.title}»`,
            archive: `Удалить «${action?.title}»`,
            unarchive: `Восстановить «${action?.title}»`,
          }[action?.kind ?? "suspend"]
        }
        hint={
          {
            suspend: "Место исчезнет из каталога, подборок и по прямой ссылке.",
            restore: "Опубликуем одобренную версию и снова покажем место.",
            archive:
              "Место уйдёт в архив: исчезнет из каталога и подборок. Его можно восстановить.",
            unarchive:
              "Место вернётся из архива. Видимость зависит от опубликованной версии.",
          }[action?.kind ?? "suspend"]
        }
        confirmLabel={
          {
            suspend: "Скрыть",
            restore: "Вернуть",
            archive: "Удалить",
            unarchive: "Восстановить",
          }[action?.kind ?? "suspend"]
        }
        busy={entityAction.isPending || removeAction.isPending}
        extra={
          action?.kind === "restore" ? (
            <div className="adm-banner info" style={{ marginBottom: 12 }}>
              <Icon name="info" size={18} />
              <div>
                <b>Версия: {revLabel(action.row.latestRevisionStatus)}</b>
                <p className="small">
                  Проверка данных должна быть не старше 30 дней.
                </p>
              </div>
            </div>
          ) : undefined
        }
        onCancel={() => setAction(null)}
        onConfirm={(reason) => action && runAction(action, reason)}
      />

      <ReasonModal
        open={bulkOpen}
        required
        danger
        title={`Скрыть выбранные (${selected.size})`}
        hint="Одна причина на все выбранные места."
        confirmLabel="Скрыть"
        busy={bulkBusy}
        onCancel={() => setBulkOpen(false)}
        onConfirm={bulkSuspend}
      />

      <Modal
        open={saveOpen}
        title="Сохранить вид"
        onClose={() => setSaveOpen(false)}
      >
        <Field
          label="Название"
          hint="Сохранится в этом браузере: поиск, статус и сортировка."
        >
          <input
            className="input"
            value={viewName}
            onChange={(e) => setViewName(e.target.value)}
            maxLength={40}
            placeholder="Например: Скрытые кафе"
          />
        </Field>
        <div
          className="row"
          style={{ justifyContent: "flex-end", marginTop: 14 }}
        >
          <button className="btn btn-ghost" onClick={() => setSaveOpen(false)}>
            Отмена
          </button>
          <button
            className="btn btn-solid"
            disabled={viewName.trim().length < 2}
            onClick={() => {
              setSaved((s) => [
                ...s,
                { id: "v" + Date.now(), name: viewName.trim(), view },
              ]);
              setSaveOpen(false);
              toast.push("success", "Вид сохранён");
            }}
          >
            Сохранить
          </button>
        </div>
      </Modal>
    </>
  );
}

/* Панель деталей: короткая сводка + технические данные под спойлером */
function PlaceDrawer({
  revisionId,
  onClose,
}: {
  revisionId: string | null;
  onClose: () => void;
}) {
  const { data: cats } = useCategories();
  const { data: actors } = useActors();
  const { rev, etag, query } = useRevision("place", revisionId ?? "");
  const r = rev as PlaceRevisionDto | undefined;
  const expired = r?.reviewDueAt
    ? new Date(r.reviewDueAt).getTime() < Date.now()
    : false;
  const category = cats?.find((c) => c.id === r?.categoryId);
  return (
    <Drawer
      open={!!revisionId}
      title={r?.name || "Версия места"}
      onClose={onClose}
    >
      {query.isPending ? (
        <div className="row">
          <Spinner /> <span className="muted small">Загружаем…</span>
        </div>
      ) : !r ? (
        <p className="small muted">Версия недоступна.</p>
      ) : (
        <>
          <div className="row wrap">
            <RevBadge status={r.status} />
            <span className="badge badge-neutral">Версия №{r.revisionNo}</span>
          </div>
          {expired && (
            <div className="adm-banner warn">
              <Icon name="alert" size={18} />
              <div>
                <b>Проверка просрочена</b>
                <p className="small">Место скрыто, пока данные не обновят.</p>
              </div>
            </div>
          )}
          <div className="adm-kv">
            <span>Категория</span>
            <b style={{ color: catMeta(category?.slug ?? "").deep }}>
              {category?.name ?? "—"}
            </b>
          </div>
          <div className="adm-kv">
            <span>Адрес</span>
            <b>{r.address || "—"}</b>
          </div>
          <div className="adm-kv">
            <span>Цена на человека</span>
            <b className="tabular">{fmtPrice(r)}</b>
          </div>
          <div className="adm-kv">
            <span>Время в месте</span>
            <b className="tabular">
              {fmtDuration(r.durationMinMinutes, r.durationMaxMinutes)}
            </b>
          </div>
          <div className="adm-kv">
            <span>Проверено</span>
            <b className="tabular">
              {fmtDate(r.checkedAt)} · до {fmtDate(r.reviewDueAt)}
            </b>
          </div>
          <div className="adm-kv">
            <span>Автор</span>
            <b>{actorLabel(actors, r.authorId)}</b>
          </div>
          {r.sources.map((s) => (
            <div className="adm-kv" key={s.id}>
              <span>Источник</span>
              {/* Внешняя ссылка: не передаём Referer (ТЗ §12) */}
              <a
                href={s.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="row"
                style={{ fontSize: 14, fontWeight: 600 }}
              >
                Открыть источник <Icon name="external" size={13} />
              </a>
            </div>
          ))}
          <Link
            className="btn btn-solid btn-block"
            to={`/admin/revisions/place/${r.id}`}
          >
            <Icon name="edit" size={16} /> Открыть версию
          </Link>
          <details className="adm-tech">
            <summary>
              <Icon name="info" size={14} /> Подробности
            </summary>
            <dl>
              <dt>Версия объекта (ETag)</dt>
              <dd>{etag ?? "—"}</dd>
              <dt>Идентификатор версии</dt>
              <dd>{r.id}</dd>
              <dt>Идентификатор места</dt>
              <dd>{r.placeId}</dd>
            </dl>
          </details>
        </>
      )}
    </Drawer>
  );
}

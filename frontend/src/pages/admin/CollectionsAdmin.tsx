/* Подборки: список и редактор. items = {placeId, position} (§27). */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, USE_MOCKS } from "../../shared/api/client";
import {
  useMe,
  useAdminList,
  useHydratedRows,
  useEntityAction,
  useRemoveEntity,
  useNewRevision,
  useRevision,
  useAdminEntity,
  useActors,
  actorLabel,
  can,
  invalidateAfter,
} from "../../shared/api/admin";
import { MediaManager } from "../../shared/ui/MediaManager";
import { fmtDate, fmtDateTime, plural, shortId } from "../../shared/lib";
import { Icon } from "../../shared/ui/icons";
import {
  EntityBadge,
  RevBadge,
  ConflictBanner,
  DecisionButtons,
  ReasonModal,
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
import type {
  AdminCollectionDto,
  CollectionRevisionDto,
  CollectionRevisionInput,
  CollectionItemDto,
} from "../../shared/api/types";

export function CollectionsAdmin() {
  const nav = useNavigate();
  const toast = useToast();
  const { data: me } = useMe();
  const { data: actors } = useActors();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [action, setAction] = useState<{
    row: AdminCollectionDto;
    title: string;
    kind: "suspend" | "restore" | "archive" | "unarchive";
  } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ page: String(page), page_size: "20" });
  if (debounced.trim()) params.set("q", debounced.trim());
  const { data, isPending, error, refetch } = useAdminList(
    "collection",
    params,
  );
  const rows = useMemo(() => data?.items ?? [], [data]);
  const hydrated = useHydratedRows("collection", rows);
  const entityAction = useEntityAction("collection");
  const removeAction = useRemoveEntity("collection");
  const newRev = useNewRevision("collection");

  const run = async (
    target: {
      row: AdminCollectionDto;
      kind: "suspend" | "restore" | "archive" | "unarchive";
    },
    reason: string,
  ) => {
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
          kind === "archive" ? "Подборка удалена" : "Подборка возвращена",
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
          kind === "suspend" ? "Подборка скрыта" : "Подборка снова в каталоге",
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

  return (
    <>
      <div className="adm-head">
        <div className="grow">
          <h1>Подборки</h1>
          <p>
            Пустая подборка скрывается автоматически: считаются только видимые
            места.
          </p>
        </div>
        {can.author(me) && (
          <Link to="/admin/collections/new" className="btn btn-primary">
            <Icon name="plus" size={16} /> Новая подборка
          </Link>
        )}
      </div>
      <div className="adm-toolbar">
        <div className="searchbar grow">
          <Icon name="search" size={18} />
          <input
            className="input"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Поиск по названию или slug…"
            aria-label="Поиск подборок"
          />
        </div>
      </div>
      {isPending ? (
        <div className="results-list">
          {[1, 2].map((i) => (
            <PlaceSkeleton key={i} />
          ))}
        </div>
      ) : error ? (
        <ErrorCard error={error} onRetry={() => refetch()} />
      ) : !hydrated.length ? (
        <EmptyState
          icon="layers"
          title="Подборок нет"
          text="Создайте первую подборку и отправьте её на модерацию."
        />
      ) : (
        <div className="adm-queue">
          {hydrated.map(({ row, rev, title }) => (
            <article className="card adm-qcard" key={row.id}>
              <div className="adm-qcard-head">
                <b className="grow">{title}</b>
                <EntityBadge status={row.status} />
                <RevBadge status={row.latestRevisionStatus} />
              </div>
              <div className="adm-qmeta">
                <span>/{row.slug}</span>
                <span>
                  {rev && "revisionNo" in rev
                    ? `Версия №${rev.revisionNo}`
                    : "Версия"}{" "}
                  · {actorLabel(actors, rev?.authorId)}
                </span>
              </div>
              <div className="row wrap">
                {row.latestRevisionId && (
                  <Link
                    className="btn btn-ghost adm-btn-sm"
                    to={`/admin/revisions/collection/${row.latestRevisionId}`}
                  >
                    <Icon name="edit" size={15} /> Открыть
                  </Link>
                )}
                {can.author(me) &&
                  row.latestRevisionId &&
                  row.latestRevisionStatus !== "DRAFT" && (
                    <button
                      className="btn btn-ghost adm-btn-sm"
                      disabled={newRev.isPending}
                      onClick={async () => {
                        try {
                          const r = await newRev.mutateAsync({
                            entityId: row.id,
                            baseRevisionId: row.latestRevisionId!,
                            etag: row.etag,
                          });
                          nav(`/admin/revisions/collection/${r.data.id}`);
                        } catch (e) {
                          toast.push(
                            "error",
                            "Не удалось создать ревизию",
                            e instanceof ApiError ? e.problem.title : undefined,
                          );
                        }
                      }}
                    >
                      <Icon name="copy" size={15} /> Новая ревизия
                    </button>
                  )}
                <span className="grow" />
                {can.suspend(me) && row.status === "ACTIVE" && (
                  <button
                    className="adm-icon-btn"
                    title="Скрыть"
                    aria-label={`Скрыть: ${title}`}
                    onClick={() => setAction({ row, title, kind: "suspend" })}
                  >
                    <Icon name="eye-off" size={15} />
                  </button>
                )}
                {can.restore(me, rev?.authorId) && rev && row.status === "SUSPENDED" && (
                  <button
                    className="adm-icon-btn"
                    title="Вернуть"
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
                    title="Восстановить"
                    aria-label={`Восстановить: ${title}`}
                    onClick={() => setAction({ row, title, kind: "unarchive" })}
                  >
                    <Icon name="archive" size={15} />
                  </button>
                )}
              </div>
            </article>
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
      <ReasonModal
        open={!!action}
        required
        danger={action?.kind === "suspend" || action?.kind === "archive"}
        title={
          {
            suspend: "Скрыть подборку",
            restore: "Вернуть подборку",
            archive: "Удалить подборку",
            unarchive: "Восстановить подборку",
          }[action?.kind ?? "suspend"]
        }
        hint={
          action?.kind === "archive"
            ? "Подборка уйдёт в архив и исчезнет с сайта. Её можно восстановить."
            : "Причина попадёт в журнал."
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
        onCancel={() => setAction(null)}
        onConfirm={(reason) => action && run(action, reason)}
      />
    </>
  );
}

const emptyColl = (): CollectionRevisionInput & { slug: string } => ({
  slug: "",
  title: "",
  description: "",
  reviewDueAt: null,
  items: [],
  media: [],
});

export function CollectionEditor({ create = false }: { create?: boolean }) {
  const { revId = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const r = useRevision("collection", create ? "" : revId);
  const newRev = useNewRevision("collection");
  const entityAction = useEntityAction("collection");
  const rev = r.rev as CollectionRevisionDto | undefined;
  const entity = useAdminEntity("collection", rev?.collectionId);
  const { data: places } = useAdminList(
    "place",
    new URLSearchParams({ page_size: "50" }),
  );
  const placeRows = useMemo(() => places?.items ?? [], [places]);
  const placeHydrated = useHydratedRows("place", placeRows);

  const [form, setForm] = useState(emptyColl());
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [addId, setAddId] = useState("");
  const [restoreOpen, setRestoreOpen] = useState(false);

  const [snapshot, setSnapshot] = useState<{ id: string; etag: string | null }>();
  useEffect(() => {
    if (!rev || (dirty && snapshot?.id === rev.id)) return;
    setForm({
      slug: entity.data?.slug ?? "",
      title: rev.title ?? "",
      description: rev.description ?? "",
      reviewDueAt: rev.reviewDueAt,
      items: [...rev.items].sort((a, b) => a.position - b.position),
      media: rev.media ?? [],
    });
    setSnapshot({ id: rev.id, etag: r.etag });
    setDirty(false);
  }, [rev, r.etag, entity.data?.slug, dirty, snapshot?.id]);

  const byId = useMemo(
    () => new Map(placeHydrated.map((h) => [h.row.id, h])),
    [placeHydrated],
  );
  const isAuthor = !!rev && !!me && rev.authorId === me.id;
  const canEdit =
    create ? can.author(me) : rev?.status === "DRAFT" && can.editDraft(me, rev.authorId);
  const readOnly = !canEdit;
  const set = (p: Partial<CollectionRevisionInput & { slug: string }>) => {
    setForm((f) => ({ ...f, ...p }));
    setDirty(true);
  };
  const reindex = (items: CollectionItemDto[]) =>
    items.map((x, i) => ({ placeId: x.placeId, position: i }));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= form.items.length || from === to) return;
    const next = [...form.items];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    set({ items: reindex(next) });
  };
  const removeAt = (i: number) => {
    const removed = form.items[i];
    set({ items: reindex(form.items.filter((_, idx) => idx !== i)) });
    toast.push(
      "info",
      "Место убрано из подборки",
      byId.get(removed.placeId)?.title,
      {
        label: "Вернуть",
        run: () =>
          setForm((f) => {
            const back = [...f.items];
            back.splice(Math.min(i, back.length), 0, removed);
            return { ...f, items: reindex(back) };
          }),
      },
    );
  };
  const available = placeRows.filter(
    (p) => !form.items.some((i) => i.placeId === p.id),
  );
  const visibleCount = form.items.filter((i) => {
    const h = byId.get(i.placeId);
    return h && h.row.status === "ACTIVE" && h.row.publishedRevisionId;
  }).length;

  const save = async (): Promise<{
    data: CollectionRevisionDto;
    etag: string | null;
  } | null> => {
    const e: Record<string, string> = {};
    const slug = form.slug.trim();
    const slugPattern = USE_MOCKS ? /^[a-z0-9-]{3,60}$/ : /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    if (create && (slug.length > 100 || !slugPattern.test(slug)))
      e.slug = "Используйте латиницу, цифры и одиночные дефисы между словами";
    if (!form.title.trim()) e.title = "Введите заголовок";
    else if (form.title.length > 150) e.title = "До 150 символов";
    const descriptionMax = USE_MOCKS ? 1000 : 2000;
    if (form.description.length > descriptionMax) e.description = `До ${descriptionMax} символов`;
    setErrors(e);
    if (Object.keys(e).length) {
      toast.push("error", "Проверьте поля формы");
      return null;
    }
    const body: CollectionRevisionInput = {
      title: form.title.trim(),
      description: form.description.trim(),
      reviewDueAt: form.reviewDueAt,
      items: reindex(form.items),
      ...(USE_MOCKS ? { media: form.media?.slice(0, 1) ?? [] } : {}),
    };
    try {
      if (create) {
        setCreating(true);
        const res = await api.createCollection({
          slug,
          revision: body,
        });
        const revisionId = res.data.latestRevisionId;
        invalidateAfter(qc, revisionId ? [revisionId] : []);
        toast.push("success", "Подборка создана");
        nav(revisionId ? `/admin/revisions/collection/${revisionId}` : "/admin/collections", { replace: true });
        return null;
      }
      const res = await r.save.mutateAsync({ body, etag: snapshot?.etag ?? null });
      setDirty(false);
      toast.push("success", "Черновик сохранён", `Новый ETag ${res.etag}`);
      return { data: res.data as CollectionRevisionDto, etag: res.etag };
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        toast.push("error", err.problem.title);
      } else toast.push("error", "Не удалось сохранить");
      return null;
    } finally {
      setCreating(false);
    }
  };
  const submit = async () => {
    if (!form.title.trim() || !form.description.trim()) {
      toast.push("error", "Заполните заголовок и описание");
      return;
    }
    const saved = dirty ? await save() : null;
    if (dirty && !saved) return;
    try {
      await r.act.mutateAsync({
        action: "submit",
        etag: saved?.etag ?? snapshot?.etag ?? null,
      });
      toast.push("success", "Отправлено на модерацию");
    } catch (e) {
      toast.push("error", e instanceof ApiError ? e.problem.title : "Ошибка");
    }
  };
  const createRevision = async () => {
    if (!rev || !entity.data) {
      toast.push("error", "Объект ещё не загружен");
      return;
    }
    try {
      const res = await newRev.mutateAsync({
        entityId: rev.collectionId,
        baseRevisionId: rev.id,
        etag: entity.data.etag,
      });
      nav(`/admin/revisions/collection/${res.data.id}`);
    } catch (e) {
      toast.push("error", e instanceof ApiError ? e.problem.title : "Ошибка");
    }
  };

  if (!create && r.query.isPending)
    return (
      <div className="row">
        <Spinner /> <span className="muted">Загружаем подборку…</span>
      </div>
    );
  if (!create && r.query.error)
    return <ErrorCard error={r.query.error} onRetry={() => r.reload()} />;
  const busy = r.busy || creating;
  const canRestore =
    can.restore(me, rev?.authorId) &&
    entity.data?.status === "SUSPENDED" &&
    rev?.status === "APPROVED";

  return (
    <>
      <Link to="/admin/collections" className="backlink">
        <Icon name="chevron-left" size={16} /> К подборкам
      </Link>
      <div className="adm-head">
        <div className="grow">
          <h1>
            {create ? "Новая подборка" : form.title || "Ревизия подборки"}
          </h1>
          <p>
            {create
              ? "Черновик не виден публично до публикации."
              : `/${entity.data?.slug ?? "…"} · ревизия №${rev?.revisionNo} · ETag ${r.etag ?? "—"}`}
          </p>
        </div>
        <div className="row wrap">
          {entity.data && <EntityBadge status={entity.data.status} />}
          {rev && <RevBadge status={rev.status} />}
        </div>
      </div>
      <ConflictBanner
        kind={r.conflict}
        onReload={async () => { if ((await r.reload()).isSuccess) setDirty(false); }}
        onNewVersion={can.author(me) ? createRevision : undefined}
      />
      {readOnly && !create && (
        <div className="adm-banner info">
          <Icon name="info" size={18} />
          <div>
            <b>Режим просмотра</b>
            <p className="small">
              Черновик правит только его автор с ролью Editor.
            </p>
          </div>
        </div>
      )}

      <div className="adm-form">
        <div className="adm-form-main">
          <section className="card adm-block">
            <h3>Описание</h3>
            {create && (
              <Field label="Slug" error={errors.slug}>
                <input
                  className="input"
                  value={form.slug}
                  onChange={(e) => set({ slug: e.target.value.toLowerCase() })}
                  maxLength={USE_MOCKS ? 60 : 100}
                  placeholder="quiet-weekend"
                />
              </Field>
            )}
            <Field label="Заголовок" error={errors.title}>
              <input
                className="input"
                value={form.title}
                onChange={(e) => set({ title: e.target.value })}
                maxLength={150}
                disabled={readOnly}
              />
            </Field>
            <Field label="Короткое описание" error={errors.description}>
              <textarea
                className="input"
                value={form.description}
                onChange={(e) => set({ description: e.target.value })}
                maxLength={USE_MOCKS ? 1000 : 2000}
                disabled={readOnly}
              />
            </Field>
            {!USE_MOCKS && (
              <Field label="Проверить до (UTC)" error={errors.reviewDueAt}>
                <input
                  className="input"
                  type="datetime-local"
                  value={form.reviewDueAt?.slice(0, 16) ?? ""}
                  onChange={(e) => set({ reviewDueAt: e.target.value ? `${e.target.value}:00Z` : null })}
                  disabled={readOnly}
                />
              </Field>
            )}
          </section>
          {USE_MOCKS && (
            <MediaManager
              value={form.media ?? []}
              onChange={(media) => set({ media: media.slice(0, 1) })}
              max={1}
              disabled={readOnly}
              title="Обложка"
              hint="Одно изображение для списка подборок и её страницы."
            />
          )}
          <section className="card adm-block">
            <h3>
              Состав и порядок · {form.items.length}{" "}
              {plural(form.items.length, ["место", "места", "мест"])}
            </h3>
            <p className="small muted">
              Перетащите за ручку или используйте стрелки. Публично показываются
              только видимые места: сейчас их {visibleCount}.
            </p>
            <div className="adm-order">
              {form.items.map((item, i) => {
                const h = byId.get(item.placeId);
                const hidden =
                  !h || h.row.status !== "ACTIVE" || !h.row.publishedRevisionId;
                return (
                  <div
                    key={item.placeId}
                    className={`adm-drag${overIdx === i ? " over" : ""}${dragIdx === i ? " dragging" : ""}`}
                    draggable={!readOnly}
                    onDragStart={() => setDragIdx(i)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOverIdx(i);
                    }}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIdx != null) move(dragIdx, i);
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                  >
                    <span className="adm-drag-handle" aria-hidden="true">
                      <Icon name="drag" size={16} />
                    </span>
                    <span className="badge badge-neutral tabular">{i + 1}</span>
                    <b>{h?.title ?? "Место недоступно"}</b>
                    {hidden && (
                      <span className="badge badge-warn">
                        не попадёт в выдачу
                      </span>
                    )}
                    <button
                      className="adm-icon-btn"
                      disabled={readOnly || i === 0}
                      onClick={() => move(i, i - 1)}
                      aria-label="Выше"
                    >
                      <Icon name="chevron-up" size={14} />
                    </button>
                    <button
                      className="adm-icon-btn"
                      disabled={readOnly || i === form.items.length - 1}
                      onClick={() => move(i, i + 1)}
                      aria-label="Ниже"
                    >
                      <Icon name="chevron-down" size={14} />
                    </button>
                    <button
                      className="adm-icon-btn"
                      disabled={readOnly}
                      onClick={() => removeAt(i)}
                      aria-label="Убрать из подборки"
                    >
                      <Icon name="x" size={14} />
                    </button>
                  </div>
                );
              })}
              {form.items.length === 0 && (
                <p className="small muted">Пока пусто — добавьте места ниже.</p>
              )}
            </div>
            {!readOnly && (
              <div className="row wrap">
                <select
                  className="input grow"
                  value={addId}
                  onChange={(e) => setAddId(e.target.value)}
                  aria-label="Место для добавления"
                >
                  <option value="">— выберите место —</option>
                  {available.map((p) => (
                    <option key={p.id} value={p.id}>
                      {byId.get(p.id)?.title ?? p.slug}
                      {p.publishedRevisionId ? "" : " (не опубликовано)"}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-ghost"
                  disabled={!addId}
                  onClick={() => {
                    set({
                      items: reindex([
                        ...form.items,
                        { placeId: addId, position: form.items.length },
                      ]),
                    });
                    setAddId("");
                  }}
                >
                  <Icon name="plus" size={16} /> Добавить
                </button>
              </div>
            )}
          </section>
        </div>
        <aside className="adm-form-side">
          <div className="card adm-block">
            <h3>Публикация</h3>
            {rev && (
              <div className="adm-kv">
                <span>Проверка действительна до</span>
                <b className="tabular">{fmtDate(rev.reviewDueAt)}</b>
              </div>
            )}
            {rev && (
              <DecisionButtons
                status={rev.status}
                user={me}
                isAuthor={isAuthor}
                busy={busy}
                onAction={async (action, reason) => {
                  if (action === "submit") return submit();
                  try {
                    await r.act.mutateAsync({ action, reason, etag: snapshot?.etag ?? null });
                    toast.push("success", "Решение применено");
                  } catch (e) {
                    toast.push(
                      "error",
                      e instanceof ApiError ? e.problem.title : "Ошибка",
                    );
                  }
                }}
              />
            )}
            {can.author(me) && rev && rev.status !== "DRAFT" && (
              <button
                className="btn btn-solid btn-block"
                onClick={createRevision}
                disabled={newRev.isPending || !entity.data}
              >
                <Icon name="copy" size={16} /> Новая ревизия из этой
              </button>
            )}
            {canRestore && (
              <button
                className="btn btn-clay btn-block"
                onClick={() => setRestoreOpen(true)}
              >
                <Icon name="restore" size={16} /> Восстановить публикацию
              </button>
            )}
            {rev?.status === "PUBLISHED" &&
              entity.data?.status === "ACTIVE" &&
              visibleCount > 0 && (
                <Link
                  className="btn btn-ghost btn-block"
                  to={`/collections/${entity.data.slug}`}
                >
                  <Icon name="external" size={15} /> Открыть на сайте
                </Link>
              )}
          </div>
          <div className="adm-save-bar">
            {dirty && (
              <span className="adm-dirty">Есть несохранённые правки</span>
            )}
            <span className="grow" />
            <button
              className="btn btn-primary"
              onClick={save}
              disabled={
                readOnly || busy || (!dirty && !create)
              }
            >
              {busy ? <Spinner size={16} /> : <Icon name="save" size={16} />}
              {create ? "Создать" : "Сохранить"}
            </button>
          </div>
        </aside>
      </div>

      <ReasonModal
        open={restoreOpen}
        required
        title="Восстановить подборку"
        hint="Публикуется эта одобренная ревизия, объект возвращается в ACTIVE одной транзакцией."
        confirmLabel="Восстановить"
        busy={entityAction.isPending}
        onCancel={() => setRestoreOpen(false)}
        onConfirm={async (reason) => {
          if (!rev || !entity.data) return;
          try {
            await entityAction.mutateAsync({
              id: rev.collectionId,
              action: "restore",
              etag: entity.data.etag,
              reason,
              revisionId: rev.id,
            });
            toast.push("success", "Подборка восстановлена");
            setRestoreOpen(false);
            r.reload();
            entity.refetch();
          } catch (e) {
            toast.push(
              "error",
              "Не удалось восстановить",
              e instanceof ApiError ? e.problem.title : undefined,
            );
          }
        }}
      />
    </>
  );
}

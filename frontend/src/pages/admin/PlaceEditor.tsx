/* Редактор ревизии места: создание, правка черновика, отправка,
   новая ревизия из базовой, восстановление скрытого объекта. */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../shared/api/client";
import {
  useMe,
  useRevision,
  useNewRevision,
  useEntityAction,
  useAdminEntity,
  useActors,
  actorLabel,
  can,
  invalidateAfter,
  revisionQuery,
  requireRevisionEtag,
} from "../../shared/api/admin";
import { useCategories, useTags, useConfig } from "../../shared/api/queries";
import {
  kopToRub,
  rubToKop,
  fmtDate,
  TAG_ICON,

} from "../../shared/lib";
import { Icon } from "../../shared/ui/icons";
import {
  RevBadge,
  EntityBadge,
  ConflictBanner,
  DecisionButtons,
  ReasonModal,
} from "../../shared/ui/adminBits";
import { Field, ErrorCard, Spinner } from "../../shared/ui/bits";
import { useToast } from "../../shared/ui/Toasts";
import type {
  PlaceRevisionDto,

  PriceType,
} from "../../shared/api/types";
import { dateInputUtc, emptySource, missingForSubmit, placeForm, placePayload, validateDraft, type PlaceForm } from "./placeForm";

export default function PlaceEditor({ create = false }: { create?: boolean }) {
  const { revId = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const { data: actors } = useActors();
  const { data: config } = useConfig();
  const { data: cats } = useCategories();
  const { data: tags } = useTags();
  const r = useRevision("place", create ? "" : revId);
  const newRev = useNewRevision("place");
  const entityAction = useEntityAction("place");
  const rev = r.rev as PlaceRevisionDto | undefined;
  /* Объект и его ETag берём из API, а не из кэша списка — работает и по прямой ссылке */
  const entity = useAdminEntity("place", rev?.placeId);

  const [form, setForm] = useState(placeForm);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const [snapshot, setSnapshot] = useState<{ id: string; etag: string | null }>();
  useEffect(() => {
    if (!rev || (dirty && snapshot?.id === rev.id)) return;
    setForm(placeForm(rev));
    setSnapshot({ id: rev.id, etag: r.etag });
    setDirty(false);
  }, [rev, r.etag, dirty, snapshot?.id]);

  const reload = async () => {
    const result = await r.reload();
    if (result.isSuccess) setDirty(false);
  };
  const isAuthor = !!rev && !!me && rev.authorId === me.id;
  const canEdit = create
    ? can.author(me)
    : rev?.status === "DRAFT" && can.editDraft(me, rev?.authorId);
  const readOnly = !canEdit;
  const busy = r.busy || creating || newRev.isPending;
  const set = (p: Partial<PlaceForm>) => {
    if (readOnly || busy) return;
    setForm((f) => ({ ...f, ...p }));
    setDirty(true);
  };
  const setSource = (p: Partial<PlaceForm["sources"][0]>) =>
    set({ sources: [{ ...(form.sources[0] ?? emptySource()), ...p }, ...form.sources.slice(1)] });

  const setPriceType = (t: PriceType) => {
    if (t === "FREE")
      set({ priceType: t, priceMinKopecks: 0, priceMaxKopecks: 0 });
    else if (t === "UNKNOWN")
      set({ priceType: t, priceMinKopecks: null, priceMaxKopecks: null });
    else if (t === "FROM")
      set({
        priceType: t,
        priceMinKopecks: form.priceMinKopecks ?? 0,
        priceMaxKopecks: null,
      });
    else if (t === "FIXED") {
      const v = form.priceMinKopecks ?? 0;
      set({ priceType: t, priceMinKopecks: v, priceMaxKopecks: v });
    } else
      set({
        priceType: t,
        priceMinKopecks: form.priceMinKopecks ?? 0,
        priceMaxKopecks: form.priceMaxKopecks ?? form.priceMinKopecks ?? 0,
      });
  };
  const setMinRub = (v: number | null) =>
    set({
      priceMinKopecks: v === null ? null : rubToKop(v),
      ...(form.priceType === "FIXED" ? { priceMaxKopecks: v === null ? null : rubToKop(v) } : {}),
    });
  const toggleTag = (id: string) =>
    set({
      tagIds: form.tagIds.includes(id)
        ? form.tagIds.filter((x) => x !== id)
        : [...form.tagIds, id],
    });

  const handleError = (e: unknown) => {
    if (e instanceof ApiError) {
      setErrors(e.fieldErrors());
      toast.push("error", e.userMessage);
    } else toast.push("error", "Не удалось сохранить");
  };

  /* Возвращаем и данные, и свежий ETag — иначе следующий переход получит 412 */
  const save = async (): Promise<{
    data: PlaceRevisionDto;
    etag: string | null;
  } | null> => {
    if (!canEdit || busy || (create && !config)) return null;
    const errs = validateDraft(form, create);
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.push("error", "Проверьте поля формы");
      return null;
    }
    try {
      if (create) {
        setCreating(true);
        if (!config) return null;
        const { data: place } = await api.createPlace({
          cityId: config.city.id,
          slug: form.slug.trim(),
          revision: placePayload(form),
        });
        invalidateAfter(qc);
        qc.setQueryData(["admin", "places", "entity", place.id], place);

        const id = place.latestRevisionId;
        const target = `/admin/revisions/place/${id}`;
        try {
          const revision = await api.getPlaceRevision(id);
          requireRevisionEtag(revision.etag);
          qc.setQueryData(revisionQuery("place", id).queryKey, revision);
          toast.push("success", "Место создано", "Первая ревизия загружена");
          return revision;
        } catch (error) {
          toast.push("error", "Место создано, но ревизия ещё не загружена",
            error instanceof ApiError ? error.userMessage : undefined);
          return null;
        } finally {
          nav(target, { replace: true });
        }
      }
      const res = await r.save.mutateAsync({ body: placePayload(form), etag: snapshot?.etag ?? null });
      setDirty(false);
      toast.push("success", "Черновик сохранён", `Новый ETag ${res.etag}`);
      return { data: res.data as PlaceRevisionDto, etag: res.etag };
    } catch (e) {
      handleError(e);
      return null;
    } finally {
      setCreating(false);
    }
  };

  const submit = async () => {
    if (!rev || !can.submit(me, rev.authorId)) return;
    const missing = missingForSubmit(form);
    if (Object.keys(missing).length) {
      setErrors((previous) => ({
        ...previous,
        ...(missing.mapUrl ? { mapUrl: "Укажите корректную HTTPS-ссылку для отправки" } : {}),
        ...(missing.checkedAt ? { checkedAt: "Укажите дату проверки места не старше 30 дней" } : {}),
        ...(missing["sources[0].checkedAt"] ? {
          "sources[0].checkedAt": "Перепроверьте официальный источник и укажите актуальную дату",
        } : {}),
      }));
      toast.push("error", "Не хватает данных для отправки", Object.values(missing).join(", "));
      return;
    }
    const saved = dirty ? await save() : null;
    if (dirty && !saved) return;
    try {
      await r.act.mutateAsync({
        action: "submit",
        etag: saved?.etag ?? snapshot?.etag ?? null,
      });
      toast.push(
        "success",
        "Отправлено на модерацию",
        "Ревизию проверит другой участник",
      );
    } catch (e) {
      handleError(e);
    }
  };

  const createRevision = async () => {
    if (!can.author(me)) return;
    if (!rev || !entity.data) {
      toast.push("error", "Объект ещё не загружен");
      return;
    }
    try {
      const res = await newRev.mutateAsync({
        entityId: rev.placeId,
        baseRevisionId: rev.id,
        etag: entity.data.etag,
      });
      toast.push(
        "success",
        "Создана новая ревизия",
        "Черновик скопирован из базовой версии",
      );
      nav(`/admin/revisions/place/${res.data.id}`);
    } catch (e) {
      handleError(e);
      if (e instanceof ApiError && e.status === 412) void entity.refetch();
    }
  };

  if (!create && r.query.isPending)
    return (
      <div className="row">
        <Spinner /> <span className="muted">Загружаем ревизию…</span>
      </div>
    );
  if (!create && !rev && r.query.error)
    return <ErrorCard error={r.query.error} onRetry={reload} />;

  const company = (tags ?? []).filter((t) => t.kind === "company");
  const interest = (tags ?? []).filter((t) => t.kind === "interest");
  const missing = Object.values(missingForSubmit(form));
  const canRestore =
    can.restore(me, rev?.authorId) &&
    entity.data?.status === "SUSPENDED" &&
    rev?.status === "APPROVED";

  return (
    <>
      <Link to="/admin/places" className="backlink">
        <Icon name="chevron-left" size={16} /> К списку мест
      </Link>
      <div className="adm-head">
        <div className="grow">
          <h1>{create ? "Новое место" : form.name || "Ревизия места"}</h1>
          <p>
            {create
              ? "Черновик не виден посетителям, пока его не опубликуют."
              : `/${entity.data?.slug ?? "…"} · версия №${rev?.revisionNo} · автор ${actorLabel(actors, rev?.authorId)}`}
          </p>
        </div>
        <div className="row wrap">
          {entity.data && <EntityBadge status={entity.data.status} />}
          {rev && <RevBadge status={rev.status} />}
        </div>
      </div>

      <ConflictBanner
        kind={r.conflict}
        onReload={reload}
        onNewVersion={can.author(me) ? createRevision : undefined}
      />
      {rev && (rev.status === "NEEDS_INFO" || rev.status === "REJECTED") && (
        <div className="adm-banner warn">
          <Icon name="info" size={18} />
          <div className="grow">
            <b>
              {rev.status === "NEEDS_INFO"
                ? "Модератор запросил уточнения"
                : "Ревизия отклонена"}
            </b>
            <p className="small">Создайте новую версию с исправлениями.</p>
          </div>
          {can.audit(me) && (
            <Link
              className="btn btn-ghost adm-btn-sm"
              to={`/admin/audit?entity_id=${rev.placeId}`}
            >
              <Icon name="history" size={15} /> Причина в журнале
            </Link>
          )}
        </div>
      )}
      {readOnly && !create && (
        <div className="adm-banner info">
          <Icon name="info" size={18} />
          <div>
            <b>Только просмотр</b>
            <p className="small">
              {rev?.status !== "DRAFT"
                ? "Правят только черновик — создайте новую версию."
                : "Черновик правит только его автор с ролью редактора."}
            </p>
          </div>
        </div>
      )}

      <div className="adm-form">
        <div className="adm-form-main">
          <section className="card adm-block">
            <h3>Основное</h3>
            {create && (
              <Field
                label="Slug (адрес в URL)"
                error={errors.slug}
                hint="Например: demo-gallery. Задаётся только при создании."
              >
                <input
                  className="input"
                  value={form.slug}
                  onChange={(e) => set({ slug: e.target.value.toLowerCase() })}
                  placeholder="demo-gallery"
                  maxLength={100}
                  disabled={readOnly}
                />
              </Field>
            )}
            <Field label="Название" error={errors.name}>
              <input
                className="input"
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                maxLength={150}
                disabled={readOnly}
              />
            </Field>
            <div className="adm-two">
              <Field label="Категория" error={errors.categoryId}>
                <select
                  className="input"
                  value={form.categoryId}
                  onChange={(e) => set({ categoryId: e.target.value })}
                  disabled={readOnly}
                >
                  <option value="">— выберите —</option>
                  {(cats ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Возрастная маркировка"
                hint="По проверенному источнику; 18+ в MVP исключены"
              >
                <input
                  className="input"
                  value={form.ageLabel}
                  onChange={(e) => set({ ageLabel: e.target.value })}
                  maxLength={10}
                  disabled={readOnly}
                />
              </Field>
            </div>
            <Field label="Адрес" error={errors.address}>
              <input
                className="input"
                value={form.address}
                onChange={(e) => set({ address: e.target.value })}
                maxLength={300}
                disabled={readOnly}
                placeholder="Белгород, ул. …"
              />
            </Field>
            <Field
              label="Описание"
              error={errors.description}
              hint="Своими словами по официальному источнику, без рекламы"
            >
              <textarea
                className="input"
                value={form.description}
                onChange={(e) => set({ description: e.target.value })}
                maxLength={2000}
                disabled={readOnly}
              />
            </Field>
            <div className="adm-counter tabular">
              {form.description.length} / 2000
            </div>
          </section>

          <section className="card adm-block">
            <h3>Цена и время</h3>
            <Field
              label="Тип цены"
              error={errors.price}
              hint="FROM и UNKNOWN не проходят строгий фильтр бюджета"
            >
              <select
                className="input"
                value={form.priceType}
                onChange={(e) => setPriceType(e.target.value as PriceType)}
                disabled={readOnly}
              >
                <option value="FREE">FREE — бесплатно</option>
                <option value="FIXED">FIXED — точная цена</option>
                <option value="RANGE">RANGE — диапазон</option>
                <option value="FROM">FROM — от … (верх неизвестен)</option>
                <option value="UNKNOWN">UNKNOWN — цена не уточнена</option>
              </select>
            </Field>
            <div className="adm-two">
              <Field
                label={
                  form.priceType === "RANGE"
                    ? "Минимум, ₽ / чел."
                    : "Цена, ₽ / чел."
                }
              >
                <input
                  className="input tabular"
                  type="number"
                  min={0}
                  step={0.01}
                  disabled={
                    readOnly ||
                    form.priceType === "FREE" ||
                    form.priceType === "UNKNOWN"
                  }
                  value={
                    form.priceMinKopecks == null
                      ? ""
                      : kopToRub(form.priceMinKopecks)
                  }
                  onChange={(e) =>
                    setMinRub(e.target.value === "" ? null : e.target.valueAsNumber)
                  }
                />
              </Field>
              <Field label="Максимум, ₽ / чел.">
                <input
                  className="input tabular"
                  type="number"
                  min={0}
                  step={0.01}
                  disabled={readOnly || form.priceType !== "RANGE"}
                  value={
                    form.priceMaxKopecks == null
                      ? ""
                      : kopToRub(form.priceMaxKopecks)
                  }
                  onChange={(e) =>
                    set({
                      priceMaxKopecks: e.target.value === "" ? null : rubToKop(e.target.valueAsNumber),
                    })
                  }
                />
              </Field>
            </div>
            <Field
              label="Длительность, минут (без дороги)"
              error={errors.duration}
            >
              <div className="adm-two">
                <input
                  className="input tabular"
                  type="number"
                  min={1}
                  max={2147483647}
                  placeholder="мин"
                  disabled={readOnly}
                  value={form.durationMinMinutes ?? ""}
                  onChange={(e) =>
                    set({
                      durationMinMinutes:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
                <input
                  className="input tabular"
                  type="number"
                  min={1}
                  max={2147483647}
                  placeholder="макс"
                  disabled={readOnly}
                  value={form.durationMaxMinutes ?? ""}
                  onChange={(e) =>
                    set({
                      durationMaxMinutes:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </div>
            </Field>
            <div className="row wrap">
              {[
                [60, 90],
                [60, 120],
                [120, 180],
              ].map(([a, b]) => (
                <button
                  key={`${a}-${b}`}
                  className="chip"
                  disabled={readOnly}
                  aria-pressed={
                    form.durationMinMinutes === a &&
                    form.durationMaxMinutes === b
                  }
                  onClick={() =>
                    set({ durationMinMinutes: a, durationMaxMinutes: b })
                  }
                >
                  {a}–{b} мин
                </button>
              ))}
              <button
                className="chip"
                disabled={readOnly}
                aria-pressed={form.durationMinMinutes == null}
                onClick={() =>
                  set({ durationMinMinutes: null, durationMaxMinutes: null })
                }
              >
                Неизвестно
              </button>
            </div>
            <Field label="Режим работы (строкой)">
              <input
                className="input"
                value={form.openingHours}
                onChange={(e) => set({ openingHours: e.target.value })}
                maxLength={500}
                disabled={readOnly}
                placeholder="Ежедневно 10:00–22:00"
              />
            </Field>
          </section>

          <section className="card adm-block">
            <h3>Теги подбора</h3>
            <div>
              <span className="overline">Компания</span>
              <div className="row wrap" style={{ marginTop: 8 }}>
                {company.map((t) => (
                  <button
                    key={t.id}
                    className="chip"
                    disabled={readOnly}
                    aria-pressed={form.tagIds.includes(t.id)}
                    onClick={() => toggleTag(t.id)}
                  >
                    <Icon name={TAG_ICON[t.slug] ?? "users"} size={15} />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="overline">Интересы</span>
              <div className="row wrap" style={{ marginTop: 8 }}>
                {interest.map((t) => (
                  <button
                    key={t.id}
                    className="chip"
                    disabled={readOnly}
                    aria-pressed={form.tagIds.includes(t.id)}
                    onClick={() => toggleTag(t.id)}
                  >
                    <Icon name={TAG_ICON[t.slug] ?? "spark"} size={15} />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="card adm-block">
            <h3>Проверка и источники</h3>
            <Field
              label="Официальный источник (HTTPS)"
              error={errors.sourceUrl ?? errors["sources[0].sourceUrl"]}
            >
              <input
                className="input"
                value={form.sources[0]?.sourceUrl ?? ""}
                onChange={(e) => setSource({ sourceUrl: e.target.value, checkedAt: "" })}
                disabled={readOnly}
                placeholder="https://…"
              />
            </Field>
            <div className="adm-two">
              <Field
                label="Тип источника"
                hint="sourceType — строка, перечень согласуется (§33)"
              >
                <input
                  className="input"
                  value={form.sources[0]?.sourceType ?? "official"}
                  onChange={(e) => setSource({ sourceType: e.target.value })}
                  disabled={readOnly}
                  maxLength={50}
                />
              </Field>
              <Field
                label="Дата проверки места"
                error={errors.checkedAt}
                hint="Перепроверка не реже 30 дней (UTC)"
              >
                <input
                  className="input"
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
                  disabled={readOnly}
                  value={form.checkedAt.slice(0, 10)}
                  onChange={(e) =>
                    set({ checkedAt: dateInputUtc(e.target.value) })
                  }
                />
              </Field>
            </div>
            <Field
              label="Дата проверки источника"
              error={errors["sources[0].checkedAt"] ?? errors.sources}
              hint="Укажите после фактической перепроверки источника. Дата проверки места её не изменяет (UTC)."
            >
              <input
                className="input"
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                disabled={readOnly}
                value={form.sources[0]?.checkedAt.slice(0, 10) ?? ""}
                onChange={(e) => setSource({ checkedAt: dateInputUtc(e.target.value) })}
              />
            </Field>
            <Field
              label="Заметка о доказательстве"
              hint="Не попадает в публичный DTO. Без персональных данных."
            >
              <textarea
                className="input"
                value={form.sources[0]?.evidenceNote ?? ""}
                onChange={(e) => setSource({ evidenceNote: e.target.value })}
                maxLength={2000}
                disabled={readOnly}
              />
            </Field>
            <div className="adm-two">
              <Field label="Сайт заведения" error={errors.websiteUrl}>
                <input
                  className="input"
                  value={form.websiteUrl}
                  onChange={(e) => set({ websiteUrl: e.target.value })}
                  disabled={readOnly}
                  placeholder="https://…"
                />
              </Field>
              <Field
                label="Ссылка на карту"
                error={errors.mapUrl}
                hint="HTTPS-ссылка обязательна для отправки на модерацию. Черновик можно сохранить без неё."
              >
                <input
                  className="input"
                  value={form.mapUrl}
                  onChange={(e) => set({ mapUrl: e.target.value })}
                  disabled={readOnly}
                  placeholder="https://…"
                />
              </Field>
            </div>
          </section>
        </div>

        <aside className="adm-form-side">
          <div className="card adm-block">
            <h3>Публикация</h3>
            {rev ? (
              <>
                <div className="adm-kv">
                  <span>Проверка действительна до</span>
                  <b className="tabular">{fmtDate(rev.reviewDueAt)}</b>
                </div>
                <div className="adm-kv">
                  <span>Опубликованная версия</span>
                  <b>{entity.data?.publishedRevisionId ? "Есть" : "Нет"}</b>
                </div>
                <details className="adm-tech">
                  <summary>
                    <Icon name="info" size={14} /> Подробности
                  </summary>
                  <dl>
                    <dt>Версия для записи (ETag)</dt>
                    <dd>{snapshot?.etag ?? "—"}</dd>
                    <dt>Идентификатор версии</dt>
                    <dd>{rev?.id ?? "—"}</dd>
                    <dt>Идентификатор места</dt>
                    <dd>{rev?.placeId ?? "—"}</dd>
                  </dl>
                </details>
                {missing.length > 0 && (
                  <div className="adm-banner warn" style={{ margin: 0 }}>
                    <Icon name="alert" size={18} />
                    <div>
                      <b>Для отправки не хватает</b>
                      <p className="small">{missing.join(", ")}</p>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="small muted">
                После создания появится номер ревизии и срок проверки.
              </p>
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
                    handleError(e);
                  }
                }}
              />
            )}

            {can.author(me) && rev && (
              <button
                className="btn btn-solid btn-block"
                onClick={createRevision}
                disabled={newRev.isPending || !entity.data}
              >
                {newRev.isPending ? (
                  <Spinner size={16} />
                ) : (
                  <Icon name="copy" size={16} />
                )}{" "}
                Новая ревизия из этой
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
              entity.data?.status === "ACTIVE" && (
                <Link
                  className="btn btn-ghost btn-block"
                  to={`/places/${entity.data.slug}`}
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
                readOnly || busy || (!dirty && !create) || (create && !config)
              }
            >
              {busy ? <Spinner size={16} /> : <Icon name="save" size={16} />}{" "}
              {create ? "Создать черновик" : "Сохранить"}
            </button>
          </div>
        </aside>
      </div>

      {/* §26: restore публикует эту APPROVED-ревизию и возвращает ACTIVE одной транзакцией */}
      <ReasonModal
        open={restoreOpen}
        required
        title="Восстановить публикацию"
        hint="Обычный publish скрытый объект не возвращает. Здесь публикуется одобренная ревизия и объект снова становится ACTIVE."
        confirmLabel="Восстановить"
        busy={entityAction.isPending}
        onCancel={() => setRestoreOpen(false)}
        onConfirm={async (reason) => {
          if (!rev || !entity.data) return;
          try {
            await entityAction.mutateAsync({
              id: rev.placeId,
              action: "restore",
              etag: entity.data.etag,
              reason,
              revisionId: rev.id,
            });
            toast.push("success", "Публикация восстановлена");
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

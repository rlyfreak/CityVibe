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
} from "../../shared/api/admin";
import { useCategories, useTags, useConfig } from "../../shared/api/queries";
import {
  kopToRub,
  rubToKop,
  fmtDate,
  TAG_ICON,
  shortId,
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
  PlaceRevisionInput,
  PriceType,
} from "../../shared/api/types";
import { MediaManager } from "../../shared/ui/MediaManager";

const emptyForm = (): PlaceRevisionInput & { slug: string } => ({
  slug: "",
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
  checkedAt: new Date().toISOString(),
  tagIds: [],
  media: [],
  sources: [
    {
      sourceUrl: "",
      sourceType: "official",
      checkedAt: new Date().toISOString(),
      evidenceNote: "",
    },
  ],
});

/* Черновик допускает пустые поля; строгую проверку делает сервер на submit */
function validateDraft(
  f: PlaceRevisionInput & { slug: string },
  create: boolean,
) {
  const e: Record<string, string> = {};
  if (create && !/^[a-z0-9-]{3,60}$/.test(f.slug))
    e.slug = "3–60 символов: латиница, цифры, дефис";
  if (f.name.length > 150) e.name = "До 150 символов";
  if (f.address.length > 300) e.address = "До 300 символов";
  if (f.description.length > 2000) e.description = "До 2000 символов";
  if (f.websiteUrl && !/^https:\/\//.test(f.websiteUrl))
    e.websiteUrl = "Только HTTPS";
  if (f.mapUrl && !/^https:\/\//.test(f.mapUrl)) e.mapUrl = "Только HTTPS";
  if (f.sources[0]?.sourceUrl && !/^https:\/\//.test(f.sources[0].sourceUrl))
    e.sourceUrl = "Только HTTPS";
  const { priceType: t, priceMinKopecks: min, priceMaxKopecks: max } = f;
  if (t === "FIXED" && min != null && min !== max)
    e.price = "FIXED: минимальная и максимальная цена совпадают";
  if (t === "RANGE" && min != null && max != null && min > max)
    e.price = "RANGE: 0 ≤ мин ≤ макс";
  if ((f.durationMinMinutes == null) !== (f.durationMaxMinutes == null))
    e.duration = "Обе границы или обе пустые";
  else if (
    f.durationMinMinutes != null &&
    f.durationMaxMinutes != null &&
    (f.durationMinMinutes <= 0 || f.durationMinMinutes > f.durationMaxMinutes)
  )
    e.duration = "0 < мин ≤ макс";
  return e;
}
function missingForSubmit(f: PlaceRevisionInput) {
  const m: string[] = [];
  if (!f.name.trim()) m.push("название");
  if (!f.address.trim()) m.push("адрес");
  if (!f.description.trim()) m.push("описание");
  if (!f.categoryId) m.push("категория");
  if (!f.checkedAt) m.push("дата проверки");
  if (!f.sources[0]?.sourceUrl) m.push("официальный источник");
  return m;
}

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

  const [form, setForm] = useState(emptyForm());
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);

  useEffect(() => {
    if (!rev) return;
    setForm({
      slug: entity.data?.slug ?? "",
      name: rev.name ?? "",
      description: rev.description ?? "",
      categoryId: rev.categoryId ?? "",
      address: rev.address ?? "",
      priceType: rev.priceType ?? "UNKNOWN",
      priceMinKopecks: rev.priceMinKopecks,
      priceMaxKopecks: rev.priceMaxKopecks,
      durationMinMinutes: rev.durationMinMinutes,
      durationMaxMinutes: rev.durationMaxMinutes,
      openingHours: rev.openingHours ?? "",
      websiteUrl: rev.websiteUrl ?? "",
      mapUrl: rev.mapUrl ?? "",
      ageLabel: rev.ageLabel ?? "",
      checkedAt: rev.checkedAt ?? new Date().toISOString(),
      tagIds: rev.tagIds,
      media: rev.media,
      sources: rev.sources.length
        ? rev.sources.map((s) => ({
            sourceUrl: s.sourceUrl,
            sourceType: s.sourceType,
            checkedAt: s.checkedAt,
            evidenceNote: s.evidenceNote,
          }))
        : emptyForm().sources,
    });
    setDirty(false);
  }, [rev?.id, r.etag, entity.data?.slug]);

  useEffect(() => {
    if (create && cats?.length && !form.categoryId)
      setForm((f) => ({ ...f, categoryId: cats[0].id }));
  }, [cats, create, form.categoryId]);

  const isAuthor = !!rev && !!me && rev.authorId === me.id;
  const canEdit = create
    ? can.author(me)
    : rev?.status === "DRAFT" && can.editDraft(me, rev?.authorId);
  const readOnly = !canEdit;
  const set = (p: Partial<PlaceRevisionInput & { slug: string }>) => {
    setForm((f) => ({ ...f, ...p }));
    setDirty(true);
  };
  const setSource = (p: Partial<PlaceRevisionInput["sources"][0]>) =>
    set({ sources: [{ ...form.sources[0], ...p }, ...form.sources.slice(1)] });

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
  const setMinRub = (v: number) =>
    set({
      priceMinKopecks: rubToKop(v),
      ...(form.priceType === "FIXED" ? { priceMaxKopecks: rubToKop(v) } : {}),
    });
  const toggleTag = (id: string) =>
    set({
      tagIds: form.tagIds.includes(id)
        ? form.tagIds.filter((x) => x !== id)
        : [...form.tagIds, id],
    });

  const payload = (): PlaceRevisionInput => ({
    name: form.name.trim(),
    description: form.description.trim(),
    categoryId: form.categoryId,
    address: form.address.trim(),
    priceType: form.priceType,
    priceMinKopecks: form.priceMinKopecks,
    priceMaxKopecks: form.priceMaxKopecks,
    durationMinMinutes: form.durationMinMinutes,
    durationMaxMinutes: form.durationMaxMinutes,
    openingHours: form.openingHours.trim(),
    websiteUrl: form.websiteUrl.trim(),
    mapUrl: form.mapUrl.trim(),
    ageLabel: form.ageLabel.trim(),
    checkedAt: form.checkedAt,
    tagIds: form.tagIds,
    media: form.media,
    sources: form.sources
      .filter((s) => s.sourceUrl.trim())
      .map((s) => ({
        ...s,
        sourceUrl: s.sourceUrl.trim(),
        checkedAt: form.checkedAt,
      })),
  });

  const handleError = (e: unknown) => {
    if (e instanceof ApiError) {
      setErrors(e.fieldErrors());
      toast.push("error", e.problem.title);
    } else toast.push("error", "Не удалось сохранить");
  };

  /* Возвращаем и данные, и свежий ETag — иначе следующий переход получит 412 */
  const save = async (): Promise<{
    data: PlaceRevisionDto;
    etag: string | null;
  } | null> => {
    const errs = validateDraft(form, create);
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.push("error", "Проверьте поля формы");
      return null;
    }
    try {
      if (create) {
        setCreating(true);
        const res = await api.createPlace({
          cityId: config?.city.id ?? "",
          slug: form.slug.trim(),
          revision: payload(),
        });
        qc.setQueryData(["rev", res.data.id], res);
        invalidateAfter(qc, [res.data.id]);
        toast.push(
          "success",
          "Место создано",
          "Черновик готов — заполните обязательные данные и отправьте",
        );
        nav(`/admin/revisions/place/${res.data.id}`, { replace: true });
        return res;
      }
      const res = await r.save.mutateAsync(payload());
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
    const missing = missingForSubmit(form);
    if (missing.length) {
      toast.push("error", "Не хватает данных для отправки", missing.join(", "));
      return;
    }
    const saved = dirty ? await save() : null;
    if (dirty && !saved) return;
    try {
      await r.act.mutateAsync({
        action: "submit",
        etag: saved?.etag ?? r.etag ?? undefined,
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
    }
  };

  if (!create && r.query.isPending)
    return (
      <div className="row">
        <Spinner /> <span className="muted">Загружаем ревизию…</span>
      </div>
    );
  if (!create && r.query.error)
    return <ErrorCard error={r.query.error} onRetry={() => r.reload()} />;

  const company = (tags ?? []).filter((t) => t.kind === "company");
  const interest = (tags ?? []).filter((t) => t.kind === "interest");
  const busy = r.busy || creating;
  const missing = missingForSubmit(form);
  const canRestore =
    can.restore(me) &&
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
        onReload={() => r.reload()}
        onNewVersion={createRevision}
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
                : "Черновик правит его автор или администратор."}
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
                  maxLength={60}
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
                  max={1000000}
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
                    setMinRub(Math.max(0, Number(e.target.value)))
                  }
                />
              </Field>
              <Field label="Максимум, ₽ / чел.">
                <input
                  className="input tabular"
                  type="number"
                  min={0}
                  max={1000000}
                  disabled={readOnly || form.priceType !== "RANGE"}
                  value={
                    form.priceMaxKopecks == null
                      ? ""
                      : kopToRub(form.priceMaxKopecks)
                  }
                  onChange={(e) =>
                    set({
                      priceMaxKopecks: Math.max(
                        0,
                        rubToKop(Number(e.target.value)),
                      ),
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
                  max={1440}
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
                  max={1440}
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
                maxLength={200}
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
            <MediaManager
              value={form.media}
              onChange={(media) => set({ media })}
              max={6}
              disabled={readOnly}
              title="Изображения"
              hint="Первое показывается в каталоге. На карточке места несколько изображений листаются."
            />
            <h3>Проверка и источники</h3>
            <Field
              label="Официальный источник (HTTPS)"
              error={errors.sourceUrl ?? errors["sources[0].sourceUrl"]}
            >
              <input
                className="input"
                value={form.sources[0]?.sourceUrl ?? ""}
                onChange={(e) => setSource({ sourceUrl: e.target.value })}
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
                  maxLength={30}
                />
              </Field>
              <Field
                label="Дата проверки"
                error={errors.checkedAt}
                hint="Перепроверка не реже 30 дней"
              >
                <input
                  className="input"
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
                  disabled={readOnly}
                  value={form.checkedAt.slice(0, 10)}
                  onChange={(e) =>
                    set({
                      checkedAt: e.target.value
                        ? new Date(e.target.value + "T12:00:00Z").toISOString()
                        : "",
                    })
                  }
                />
              </Field>
            </div>
            <Field
              label="Заметка о доказательстве"
              hint="Не попадает в публичный DTO. Без персональных данных."
            >
              <textarea
                className="input"
                value={form.sources[0]?.evidenceNote ?? ""}
                onChange={(e) => setSource({ evidenceNote: e.target.value })}
                maxLength={1000}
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
                hint="Пусто — сервер построит по адресу"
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
                    <dd>{r.etag ?? "—"}</dd>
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
                    await r.act.mutateAsync({ action, reason });
                    toast.push("success", "Решение применено");
                  } catch (e) {
                    handleError(e);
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

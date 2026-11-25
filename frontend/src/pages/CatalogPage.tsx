/* ============================================================
   Единый каталог /places: он же подбор.
   Фильтры живут в URL, поиск с debounce 300 мс,
   смена условий сбрасывает страницу.
   Бюджет по умолчанию не ограничен: ползунок в крайнем правом
   положении, значение «Любой». Сброс возвращает это состояние.
   ============================================================ */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { CatalogFilters } from "../shared/lib";
import {
  parseFilters,
  filtersToParams,
  hasActiveFilters,
  activeFilterChips,
  emptyHint,
  DEFAULT_FILTERS,
  fmtDuration,
  TAG_ICON,
  BUDGET_SLIDER_MAX,
} from "../shared/lib";
import { useCategories, useTags, usePlaces } from "../shared/api/queries";
import { PlaceCard } from "../shared/ui/PlaceCard";
import {
  PlaceSkeleton,
  EmptyState,
  ErrorCard,
  Pagination,
  Spinner,
} from "../shared/ui/bits";
import { Icon } from "../shared/ui/icons";

function FiltersPanel({
  f,
  onChange,
  open,
}: {
  f: CatalogFilters;
  onChange: (p: Partial<CatalogFilters>) => void;
  open: boolean;
}) {
  const { data: cats } = useCategories();
  const { data: tags } = useTags();
  const company = (tags ?? []).filter((t) => t.kind === "company");
  const interest = (tags ?? []).filter((t) => t.kind === "interest");
  const toggle = (arr: string[], v: string) =>
    arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];

  /* Ползунок: крайняя правая позиция снимает ограничение */
  const sliderValue =
    f.budgetMax == null
      ? BUDGET_SLIDER_MAX
      : Math.min(f.budgetMax, BUDGET_SLIDER_MAX);
  const onSlider = (raw: number) =>
    onChange({ budgetMax: raw >= BUDGET_SLIDER_MAX ? null : raw });
  /* Поле точного значения: пустое поле тоже снимает ограничение */
  const onInput = (raw: string) => {
    if (raw.trim() === "") {
      onChange({ budgetMax: null });
      return;
    }
    const n = Math.round(Number(raw));
    if (Number.isFinite(n))
      onChange({ budgetMax: Math.max(0, Math.min(1_000_000, n)) });
  };

  return (
    <aside
      className={`card filters-side ${open ? "" : "closed"}`}
      aria-label="Фильтры подбора"
    >
      <div className="fgroup">
        <div className="budget-head">
          <span className="overline">Бюджет</span>
          <span className="budget-value tabular">
            {f.budgetMax == null
              ? "Любой"
              : `до ${f.budgetMax.toLocaleString("ru-RU")} ₽`}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={BUDGET_SLIDER_MAX}
          step={100}
          value={sliderValue}
          aria-label="Максимальный бюджет, рублей"
          aria-valuetext={
            f.budgetMax == null ? "Без ограничения" : `до ${f.budgetMax} рублей`
          }
          onChange={(e) => onSlider(Number(e.target.value))}
        />
        <input
          className="input tabular"
          type="number"
          min={0}
          max={1000000}
          inputMode="numeric"
          value={f.budgetMax ?? ""}
          placeholder="Без ограничения"
          aria-label="Бюджет в рублях, точное значение"
          onChange={(e) => onInput(e.target.value)}
        />
      </div>

      <div className="fgroup">
        <span className="overline">Свободное время</span>
        <div className="fgroup-chips">
          {[60, 120, 180, 300].map((v) => (
            <button
              key={v}
              className="chip"
              aria-pressed={f.durationMax === v}
              onClick={() =>
                onChange({ durationMax: f.durationMax === v ? null : v })
              }
            >
              {fmtDuration(v, v)}
            </button>
          ))}
        </div>
        <input
          className="input tabular"
          type="number"
          min={1}
          max={1440}
          inputMode="numeric"
          placeholder="Своё значение, минут"
          value={
            f.durationMax != null &&
            ![60, 120, 180, 300].includes(f.durationMax)
              ? f.durationMax
              : ""
          }
          aria-label="Свободное время в минутах"
          onChange={(e) => {
            const v = e.target.value;
            onChange({
              durationMax:
                v === ""
                  ? null
                  : Math.max(1, Math.min(1440, Math.round(Number(v)))),
            });
          }}
        />
      </div>

      <div className="fgroup">
        <span className="overline">Компания</span>
        <div className="fgroup-chips">
          {company.map((t) => (
            <button
              key={t.id}
              className="chip"
              aria-pressed={f.company.includes(t.slug)}
              onClick={() => onChange({ company: toggle(f.company, t.slug) })}
            >
              <Icon name={TAG_ICON[t.slug] ?? "users"} size={15} /> {t.name}
            </button>
          ))}
        </div>
      </div>

      <div className="fgroup">
        <span className="overline">Интересы</span>
        <div className="fgroup-chips">
          {interest.map((t) => (
            <button
              key={t.id}
              className="chip"
              aria-pressed={f.interest.includes(t.slug)}
              onClick={() => onChange({ interest: toggle(f.interest, t.slug) })}
            >
              <Icon name={TAG_ICON[t.slug] ?? "spark"} size={15} /> {t.name}
            </button>
          ))}
        </div>
      </div>

      <div className="fgroup hide-mobile">
        <span className="overline">Категории</span>
        <div className="fgroup-chips">
          {(cats ?? []).map((c) => (
            <button
              key={c.id}
              className="chip"
              aria-pressed={f.categories.includes(c.slug)}
              onClick={() =>
                onChange({ categories: toggle(f.categories, c.slug) })
              }
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      <button
        className="btn btn-ghost btn-block"
        onClick={() => onChange({ ...DEFAULT_FILTERS, pageSize: f.pageSize })}
      >
        <Icon name="x" size={15} /> Сбросить фильтры
      </button>
    </aside>
  );
}

export default function CatalogPage() {
  const [sp, setSp] = useSearchParams();
  const f = parseFilters(sp);
  const { data: cats } = useCategories();
  const { data: tags } = useTags();
  const { data, isPending, isFetching, error, refetch } = usePlaces(f);
  const [panelOpen, setPanelOpen] = useState(() => hasActiveFilters(f));
  const [text, setText] = useState(f.q);

  const change = (patch: Partial<CatalogFilters>) => {
    const next = { ...f, ...patch };
    if (!("page" in patch)) next.page = 1;
    setSp(filtersToParams(next), { replace: true });
  };
  const resetAll = () => change({ ...DEFAULT_FILTERS, pageSize: f.pageSize });

  useEffect(() => {
    if (text === f.q) return;
    const t = setTimeout(() => change({ q: text.slice(0, 100) }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  useEffect(() => {
    setText(f.q);
  }, [f.q]);

  const catName = (s: string) => cats?.find((c) => c.slug === s)?.name ?? s;
  const tagName = (s: string) => tags?.find((t) => t.slug === s)?.name ?? s;
  const chips = activeFilterChips(f, catName, tagName);
  const active = hasActiveFilters(f);

  return (
    <div className="container">
      <div className="catalog-head">
        <h1>{active ? "Подбор мест" : "Каталог мест"}</h1>
        <p className="muted small">
          Белгород · только проверенные места · цены на одного человека
        </p>
      </div>

      <div className="searchbar" style={{ marginBottom: 12 }}>
        <Icon name="search" size={18} />
        <input
          className="input"
          type="search"
          maxLength={100}
          placeholder="Поиск по названию или описанию…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Поиск мест"
        />
      </div>

      <div className="cat-scroll">
        <button
          className="chip"
          aria-pressed={f.categories.length === 0}
          onClick={() => change({ categories: [] })}
        >
          Все
        </button>
        {(cats ?? []).map((c) => (
          <button
            key={c.id}
            className="chip"
            aria-pressed={f.categories.includes(c.slug)}
            onClick={() =>
              change({
                categories: f.categories.includes(c.slug)
                  ? f.categories.filter((x) => x !== c.slug)
                  : [...f.categories, c.slug],
              })
            }
          >
            {c.name}
          </button>
        ))}
      </div>

      <div className="filters-toggle" style={{ marginBottom: 12 }}>
        <button
          className="btn btn-ghost btn-block"
          onClick={() => setPanelOpen((o) => !o)}
          aria-expanded={panelOpen}
        >
          <Icon name="sliders" size={17} /> Фильтры
          {chips.length > 0 ? ` · ${chips.length}` : ""}
        </button>
      </div>

      <div className="catalog-grid">
        <FiltersPanel f={f} onChange={change} open={panelOpen} />
        <section aria-label="Результаты">
          {chips.length > 0 && (
            <div className="active-chips">
              {chips.map((c) => (
                <button
                  key={c.key}
                  className="chip chip-remove"
                  onClick={() => change(c.remove(f))}
                  aria-label={`Убрать фильтр ${c.label}`}
                >
                  {c.label}{" "}
                  <span className="chip-x">
                    <Icon name="x" size={12} />
                  </span>
                </button>
              ))}
              <button className="chip" onClick={resetAll}>
                Сбросить всё
              </button>
            </div>
          )}

          <div className="results-toolbar">
            <span className="count">
              {active ? "Подходит по вашим фильтрам" : "Все проверенные места"}
              {data ? ` · ${data.total}` : ""}
            </span>
            {isFetching && !isPending && <Spinner size={16} />}
            <span className="grow" />
            <select
              className="input"
              value={f.sort}
              onChange={(e) =>
                change({ sort: e.target.value as CatalogFilters["sort"] })
              }
              aria-label="Сортировка"
            >
              <option value="name_asc">По названию</option>
              <option value="price_asc">Сначала дешевле</option>
            </select>
            <select
              className="input hide-mobile"
              value={f.pageSize}
              onChange={(e) => change({ pageSize: Number(e.target.value) })}
              aria-label="Размер страницы"
            >
              <option value={10}>по 10</option>
              <option value={20}>по 20</option>
              <option value={50}>по 50</option>
            </select>
          </div>

          {isPending ? (
            <div className="results-list">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <PlaceSkeleton key={i} />
              ))}
            </div>
          ) : error ? (
            <ErrorCard error={error} onRetry={() => refetch()} />
          ) : data && data.items.length === 0 ? (
            <EmptyState
              icon="compass"
              title="Ничего не нашлось"
              text={emptyHint(f)}
            >
              <button className="btn btn-solid" onClick={resetAll}>
                Сбросить фильтры
              </button>
            </EmptyState>
          ) : (
            <>
              <div className="results-list">
                {data?.items.map((p) => (
                  <PlaceCard key={p.id} place={p} budgetMax={f.budgetMax} />
                ))}
              </div>
              {data && (
                <Pagination
                  page={data.page}
                  pageSize={data.pageSize}
                  total={data.total}
                  onPage={(p) => change({ page: p })}
                />
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

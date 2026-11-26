/* ============================================================
   Форматирование, фильтры каталога, мета справочников.
   Slug категорий и тегов — из fixtures backend.

   Бюджет по умолчанию НЕ задан: каталог показывает все места,
   включая FROM и UNKNOWN. Ограничение появляется только после
   явного действия пользователя и полностью снимается чипом,
   кнопкой «Любой» и сбросом.
   ============================================================ */
import type { PlaceListItemDto, TagDto, SortValue } from "./api/types";

/* 6 категорий. Оттенки приглушённые, чтобы не спорить с бренд-синим и розовым;
   категория всегда подписана иконкой и названием, не только цветом. */
export const CATEGORY_META: Record<
  string,
  { icon: string; hue: string; deep: string }
> = {
  culture: { icon: "columns", hue: "#2f4a91", deep: "#263d78" },
  food: { icon: "coffee", hue: "#8a5a3c", deep: "#6d452c" },
  entertainment: { icon: "dice", hue: "#b3457a", deep: "#8e2f53" },
  outdoors: { icon: "tree", hue: "#4d7a52", deep: "#3a5c3e" },
  sport: { icon: "bolt", hue: "#3d7f8c", deep: "#2c5f69" },
  creative: { icon: "brush", hue: "#7a5aa8", deep: "#5d4382" },
};
export const catMeta = (slug: string) =>
  CATEGORY_META[slug] ?? { icon: "compass", hue: "#2f4a91", deep: "#263d78" };

/* 11 тегов: interest и company */
export const TAG_ICON: Record<string, string> = {
  quiet: "moon",
  active: "bolt",
  art: "brush",
  social: "chat",
  "new-experiences": "spark",
  photography: "camera",
  solo: "user",
  "with-friend": "users",
  couple: "heart",
  friends: "users",
  family: "family",
};

/* Обложка подборки без изображения: детерминированные оттенки по slug */
export function collectionHues(slug: string): string[] {
  const keys = Object.keys(CATEGORY_META);
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return [0, 1, 2].map((i) => catMeta(keys[(h >> (i * 3)) % keys.length]).hue);
}

/* ---------- Деньги и время ---------- */
export const kopToRub = (k: number) => k / 100;
export const rubToKop = (r: number) => Math.round(r * 100);
const rub = (k: number) => kopToRub(k).toLocaleString("ru-RU");

/* null не превращаем в ноль */
export function fmtPrice(p: {
  priceType: PlaceListItemDto["priceType"] | null;
  priceMinKopecks: number | null;
  priceMaxKopecks: number | null;
}): string {
  const { priceType: t, priceMinKopecks: min, priceMaxKopecks: max } = p;
  if (t === "FREE") return "Бесплатно";
  if (t === "FIXED" && min != null) return `${rub(min)} ₽`;
  if (t === "RANGE" && min != null && max != null)
    return `${rub(min)}–${rub(max)} ₽`;
  if (t === "FROM" && min != null) return `от ${rub(min)} ₽`;
  return "Цена не уточнена";
}

export function fmtDuration(min: number | null, max: number | null): string {
  if (min == null && max == null) return "Время не указано";
  if (min != null && max != null && min !== max) return `${min}–${max} мин`;
  const v = (max ?? min)!;
  return v >= 60 && v % 60 === 0 ? `${v / 60} ч` : `${v} мин`;
}

export const fmtDate = (iso?: string | null) =>
  iso
    ? new Intl.DateTimeFormat("ru-RU", {
        timeZone: "Europe/Moscow",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date(iso))
    : "—";

export const fmtDateTime = (iso?: string | null) =>
  iso
    ? new Intl.DateTimeFormat("ru-RU", {
        timeZone: "Europe/Moscow",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso))
    : "—";

/* Календарный день в Москве — ключ для сравнения дат */
const mskDayKey = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

export const fmtTime = (iso?: string | null) =>
  iso
    ? new Intl.DateTimeFormat("ru-RU", {
        timeZone: "Europe/Moscow",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso))
    : "—";

/* «Сегодня, 19:30» / «Вчера, 08:00» / «24 ноября, 19:00» */
export function fmtWhen(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const key = mskDayKey(d);
  const time = fmtTime(iso);
  if (key === mskDayKey(new Date())) return `Сегодня, ${time}`;
  if (key === mskDayKey(new Date(Date.now() - 86400_000)))
    return `Вчера, ${time}`;
  const day = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
  }).format(d);
  return `${day}, ${time}`;
}

export const plural = (n: number, f: [string, string, string]) => {
  const a = Math.abs(n) % 100,
    b = a % 10;
  if (a > 10 && a < 20) return f[2];
  if (b > 1 && b < 5) return f[1];
  if (b === 1) return f[0];
  return f[2];
};

/* Внешняя навигация: маршрут до адреса, координаты пользователя не передаём */
export const buildMapUrl = (address: string) =>
  `https://yandex.ru/maps/?rtext=~${encodeURIComponent(address)}&rtt=auto`;

export const shortId = (id?: string | null) => (id ? id.slice(0, 8) : "—");

/* Название города для фразы «Куда сходить в …?» */
const CITY_WHERE: Record<string, string> = { belgorod: "Белгороде" };
export const cityWhere = (city?: { slug: string; name: string }) =>
  city ? (CITY_WHERE[city.slug] ?? city.name) : "городе";

/* ============================================================
   Фильтры каталога ↔ URL
   ============================================================ */
export interface CatalogFilters {
  q: string;
  categories: string[];
  company: string[];
  interest: string[];
  budgetMax: number | null;
  durationMax: number | null;
  sort: SortValue;
  page: number;
  pageSize: number;
}

/* Точечное изменение фильтров. Чипы и сброс возвращают именно дельту,
   чтобы не воскрешать устаревшие значения из замыкания рендера. */
export type FilterPatch = Partial<CatalogFilters>;

export const BUDGET_SLIDER_MAX = 5000;
export const BUDGET_PRESETS = [500, 1000, 1500, 3000];

/* Значение по умолчанию: бюджет не ограничен */
export const DEFAULT_FILTERS: CatalogFilters = {
  q: "",
  categories: [],
  company: [],
  interest: [],
  budgetMax: null,
  durationMax: null,
  sort: "name_asc",
  page: 1,
  pageSize: 20,
};

/* Пустая строка параметра — это отсутствие фильтра, а не ноль.
   Number('') === 0 раньше превращал ?budget_max= в строгий фильтр «бесплатно». */
const readInt = (v: string | null): number | null => {
  if (v == null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
};

export function parseFilters(sp: URLSearchParams): CatalogFilters {
  const budget = readInt(sp.get("budget_max"));
  const dur = readInt(sp.get("duration_max"));
  const page = readInt(sp.get("page"));
  const size = readInt(sp.get("page_size"));
  return {
    q: (sp.get("q") ?? "").slice(0, 100),
    categories: sp.getAll("category").filter(Boolean),
    company: sp.getAll("company").filter(Boolean),
    interest: sp.getAll("interest").filter(Boolean),
    budgetMax:
      budget != null && budget >= 0 && budget <= 1_000_000 ? budget : null,
    durationMax: dur != null && dur >= 1 && dur <= 1440 ? dur : null,
    sort: sp.get("sort") === "price_asc" ? "price_asc" : "name_asc",
    page: page != null && page >= 1 && page <= 1000 ? page : 1,
    pageSize: size != null && [10, 20, 50].includes(size) ? size : 20,
  };
}

/* В URL попадают только действующие значения.
   budget_max отсутствует, пока пользователь явно не задал сумму. */
export function filtersToParams(f: CatalogFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.q.trim()) sp.set("q", f.q.trim().slice(0, 100));
  f.categories.forEach((c) => c && sp.append("category", c));
  f.company.forEach((c) => c && sp.append("company", c));
  f.interest.forEach((c) => c && sp.append("interest", c));
  if (
    f.budgetMax != null &&
    Number.isInteger(f.budgetMax) &&
    f.budgetMax >= 0 &&
    f.budgetMax <= 1_000_000
  ) {
    sp.set("budget_max", String(f.budgetMax));
  }
  if (
    f.durationMax != null &&
    Number.isInteger(f.durationMax) &&
    f.durationMax >= 1 &&
    f.durationMax <= 1440
  ) {
    sp.set("duration_max", String(f.durationMax));
  }
  if (f.sort !== "name_asc") sp.set("sort", f.sort);
  if (f.page !== 1) sp.set("page", String(f.page));
  if (f.pageSize !== 20) sp.set("page_size", String(f.pageSize));
  return sp;
}

export const hasActiveFilters = (f: CatalogFilters) =>
  !!f.q.trim() ||
  f.categories.length > 0 ||
  f.company.length > 0 ||
  f.interest.length > 0 ||
  f.budgetMax != null ||
  f.durationMax != null;

/* Чипы активных фильтров. patch получает свежие фильтры и возвращает дельту. */
export function activeFilterChips(
  f: CatalogFilters,
  catName: (s: string) => string,
  tagName: (s: string) => string,
): {
  key: string;
  label: string;
  patch: (prev: CatalogFilters) => FilterPatch;
}[] {
  const chips: {
    key: string;
    label: string;
    patch: (prev: CatalogFilters) => FilterPatch;
  }[] = [];

  if (f.q.trim())
    chips.push({
      key: "q",
      label: `«${f.q.trim()}»`,
      patch: () => ({ q: "" }),
    });

  f.categories.forEach((c) =>
    chips.push({
      key: "cat-" + c,
      label: catName(c),
      patch: (prev) => ({
        categories: prev.categories.filter((v) => v !== c),
      }),
    }),
  );
  f.company.forEach((c) =>
    chips.push({
      key: "co-" + c,
      label: tagName(c),
      patch: (prev) => ({ company: prev.company.filter((v) => v !== c) }),
    }),
  );
  f.interest.forEach((c) =>
    chips.push({
      key: "in-" + c,
      label: tagName(c),
      patch: (prev) => ({ interest: prev.interest.filter((v) => v !== c) }),
    }),
  );

  if (f.budgetMax != null)
    chips.push({
      key: "budget",
      label: `до ${f.budgetMax.toLocaleString("ru-RU")} ₽`,
      patch: () => ({ budgetMax: null }),
    });

  if (f.durationMax != null)
    chips.push({
      key: "dur",
      label: `до ${fmtDuration(f.durationMax, f.durationMax)}`,
      patch: () => ({ durationMax: null }),
    });

  return chips;
}

/* Подсказка при пустой выдаче: какой фильтр ослабить */
export function emptyHint(f: CatalogFilters): string {
  if (f.budgetMax != null)
    return "Цена мест выше бюджета или не указана. Увеличьте бюджет либо выберите «Любой».";
  if (f.durationMax != null)
    return "Места без оценки времени исключаются. Увеличьте время или снимите фильтр.";
  if (f.q.trim())
    return "Проверьте запрос: поиск работает по названию и описанию.";
  if (f.interest.length || f.company.length)
    return "Уберите часть интересов или смените формат компании.";
  if (f.categories.length)
    return "В этой категории пока нет опубликованных мест.";
  return "Попробуйте изменить параметры подбора.";
}

export const tagKindOf = (tags: TagDto[], slug: string) =>
  tags.find((t) => t.slug === slug)?.kind;

import type { ContentSourceInput, PlaceRevisionDto, PlaceRevisionInput } from "../../shared/api/types";
import { isFreshRevisionCheck, isFreshSourceCheck } from "../../shared/api/catalogFreshness";

type TextField = "description" | "categoryId" | "address" | "openingHours" |
  "websiteUrl" | "mapUrl" | "ageLabel" | "checkedAt";

export type PlaceForm = Omit<PlaceRevisionInput, TextField> &
  Record<TextField, string> & { slug: string };

export const emptySource = (): ContentSourceInput => ({
  sourceUrl: "", sourceType: "official", checkedAt: "", evidenceNote: null,
});

export function placeForm(revision?: PlaceRevisionDto): PlaceForm {
  return {
    slug: "",
    name: revision?.name ?? "",
    description: revision?.description ?? "",
    categoryId: revision?.categoryId ?? "",
    address: revision?.address ?? "",
    priceType: revision?.priceType ?? "UNKNOWN",
    priceMinKopecks: revision?.priceMinKopecks ?? null,
    priceMaxKopecks: revision?.priceMaxKopecks ?? null,
    durationMinMinutes: revision?.durationMinMinutes ?? null,
    durationMaxMinutes: revision?.durationMaxMinutes ?? null,
    openingHours: revision?.openingHours ?? "",
    websiteUrl: revision?.websiteUrl ?? "",
    mapUrl: revision?.mapUrl ?? "",
    ageLabel: revision?.ageLabel ?? "",
    checkedAt: revision?.checkedAt ? utc(revision.checkedAt) : "",
    tagIds: revision?.tagIds ?? [],
    media: revision?.media ?? [],
    sources: revision?.sources.map(({ sourceUrl, sourceType, checkedAt, evidenceNote }) =>
      ({ sourceUrl, sourceType, checkedAt: checkedAt ? utc(checkedAt) : "", evidenceNote })) ?? [],
  };
}

const nullable = (value: string) => value.trim() || null;

function utc(value: string): string {
  // Keep fractional precision on timestamps already expressed in UTC.
  if (value.endsWith("Z")) return value;
  if (value.endsWith("+00:00")) return value.slice(0, -6) + "Z";
  return new Date(value).toISOString();
}

// Date-only input denotes the start of the selected UTC day, never noon in the future.
export function dateInputUtc(value: string): string {
  return value ? `${value}T00:00:00Z` : "";
}

export function placePayload({ slug: _slug, ...form }: PlaceForm): PlaceRevisionInput {
  return {
    ...form,
    name: form.name.trim(),
    description: nullable(form.description),
    categoryId: nullable(form.categoryId),
    address: nullable(form.address),
    openingHours: nullable(form.openingHours),
    websiteUrl: nullable(form.websiteUrl),
    mapUrl: nullable(form.mapUrl),
    ageLabel: nullable(form.ageLabel),
    checkedAt: form.checkedAt ? utc(form.checkedAt) : null,
    sources: form.sources.filter(s => s.sourceUrl.trim()).map(source => ({
      sourceUrl: source.sourceUrl.trim(),
      sourceType: source.sourceType.trim(),
      checkedAt: utc(source.checkedAt),
      evidenceNote: nullable(source.evidenceNote ?? ""),
    })),
  };
}

const validHttps = (value: string) => /^https:\/\/[^/\s\\]/.test(value) &&
  URL.canParse(value) && !/[\s\\]/.test(value);

export function missingForSubmit(form: PlaceForm, now = Date.now()): Record<string, string> {
  const missing: Record<string, string> = {};
  if (!form.name.trim()) missing.name = "название";
  if (!form.address.trim()) missing.address = "адрес";
  if (!form.description.trim()) missing.description = "описание";
  if (!form.categoryId) missing.categoryId = "категория";
  if (!isFreshRevisionCheck(form.checkedAt, now)) missing.checkedAt = "актуальная дата проверки места";
  const officialSources = form.sources.filter(source =>
    source.sourceType.trim() === "official" && validHttps(source.sourceUrl.trim()));
  if (!officialSources.length) missing.sources = "официальный HTTPS-источник";
  else if (!officialSources.some(source => isFreshSourceCheck(source.checkedAt, now)))
    missing["sources[0].checkedAt"] = "актуальная дата проверки официального источника";
  if (!validHttps(form.mapUrl.trim())) missing.mapUrl = "корректная HTTPS-ссылка на карту";
  return missing;
}

function validPrice(form: PlaceForm) {
  const { priceType, priceMinKopecks: min, priceMaxKopecks: max } = form;
  const valid = (value: number | null) => value === null || (Number.isSafeInteger(value) && value >= 0);
  if (!valid(min) || !valid(max)) return false;
  switch (priceType) {
    case "UNKNOWN": return min === null && max === null;
    case "FREE": return min === 0 && max === 0;
    case "FROM": return min !== null && max === null;
    case "FIXED": return min !== null && min === max;
    case "RANGE": return min !== null && max !== null && min <= max;
  }
}

export function validateDraft(form: PlaceForm, create: boolean) {
  const errors: Record<string, string> = {};
  const slug = form.slug.trim();
  if (create && (slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)))
    errors.slug = "До 100 символов: латиница, цифры, одиночные дефисы между словами";
  if (!form.name.trim()) errors.name = "Обязательное поле";
  const lengths = { name: 150, address: 300, description: 2000, openingHours: 500, ageLabel: 10 } as const;
  for (const [key, max] of Object.entries(lengths) as [keyof typeof lengths, number][]) {
    if (Array.from(form[key].trim()).length > max) errors[key] = `До ${max} символов`;
  }
  for (const key of ["websiteUrl", "mapUrl"] as const) {
    if (form[key].trim() && !validHttps(form[key].trim())) errors[key] = "Нужна абсолютная HTTPS-ссылка";
  }
  form.sources.forEach((source, index) => {
    if (!source.sourceUrl.trim()) return;
    const prefix = `sources[${index}]`;
    if (!validHttps(source.sourceUrl.trim())) errors[`${prefix}.sourceUrl`] = "Нужна абсолютная HTTPS-ссылка";
    if (!Number.isFinite(Date.parse(source.checkedAt))) errors[`${prefix}.checkedAt`] = "Укажите дату проверки источника";
    if (Array.from(source.sourceType.trim()).length > 50) errors[`${prefix}.sourceType`] = "До 50 символов";
    if (Array.from(source.evidenceNote?.trim() ?? "").length > 2000) errors[`${prefix}.evidenceNote`] = "До 2000 символов";
  });
  if (form.checkedAt && !Number.isFinite(Date.parse(form.checkedAt))) errors.checkedAt = "Некорректная дата";
  if (!validPrice(form)) errors.price = "Укажите суммы согласно типу цены";
  const { durationMinMinutes: min, durationMaxMinutes: max } = form;
  if ((min !== null || max !== null) &&
    (min === null || max === null || !Number.isInteger(min) || !Number.isInteger(max) ||
      min < 1 || min > max || max > 2147483647))
    errors.duration = "Укажите обе границы целыми числами: 0 < мин ≤ макс";
  return errors;
}

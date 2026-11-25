/* ============================================================
   Загрузчик утверждённых fixtures.
   Кроме данных читает problem-шаблоны и manifest.problemResponses:
   mock обязан вернуть тот же httpStatus и content-type.
   ============================================================ */
import type { ApiProblem, Role } from "./types";

export interface ProblemMeta {
  httpStatus: number;
  contentType: string;
}
export interface ActorInfo {
  id: string;
  username: string;
  roles: Role[];
}

export interface FixtureBundle {
  config?: any;
  categories?: any[];
  tags?: any[];
  places?: any[];
  placeDetails?: any[];
  collections?: any[];
  collectionDetails?: any[];
  users?: any[];
  adminPlaces?: any[];
  placeRevisions?: any[];
  adminCollections?: any[];
  collectionRevisions?: any[];
  moderationQueue?: any[];
  audit?: any[];
  /* Шаблоны ошибок по HTTP-статусу и их метаданные из manifest */
  problems: Record<number, ApiProblem>;
  problemMeta: Record<number, ProblemMeta>;
  source: "fixtures" | "seed";
}

const BASE = import.meta.env.BASE_URL ?? "/";

const DATA_FILES: Record<string, keyof FixtureBundle> = {
  config: "config",
  categories: "categories",
  tags: "tags",
  places: "places",
  "place-details": "placeDetails",
  collections: "collections",
  "collection-details": "collectionDetails",
  users: "users",
  "admin-places": "adminPlaces",
  "place-revisions": "placeRevisions",
  "admin-collections": "adminCollections",
  "collection-revisions": "collectionRevisions",
  "moderation-queue": "moderationQueue",
  audit: "audit",
};
const DEFAULT_PROBLEMS = [
  "problem",
  "problem-401",
  "problem-403",
  "problem-409",
  "problem-412",
  "problem-428",
];

/* Массив DTO, PagedResponse {items}, одиночный DTO {id, slug} */
export function asArray(raw: any): any[] {
  if (raw == null) return [];
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.items)) return raw.items;
  if (raw.id && raw.slug) return [raw];
  if (Array.isArray(raw.places)) return raw.places;
  if (Array.isArray(raw.data)) return raw.data;
  if (typeof raw === "object")
    return Object.entries(raw).map(([k, v]) =>
      v && typeof v === "object" ? { slug: k, ...(v as object) } : v,
    );
  return [];
}

async function readJson(name: string): Promise<any | null> {
  try {
    const res = await fetch(`${BASE}fixtures/${name}.json`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

let cache: FixtureBundle | null = null;
let actors: Record<string, ActorInfo> = {};

/* Роли берём как есть: Editor, Moderator, Admin */
function readRoles(roles: any): Role[] {
  const allowed: Role[] = ["Editor", "Moderator", "Admin"];
  const list: string[] = Array.isArray(roles) ? roles : [];
  const out = list.filter((r): r is Role => allowed.includes(r as Role));
  return out.length ? out : ["Editor"];
}

export async function loadFixtures(): Promise<FixtureBundle> {
  if (cache) return cache;
  const manifest = await readJson("manifest");
  const declared: string[] = Array.isArray(manifest?.files)
    ? manifest.files
    : [...Object.keys(DATA_FILES), ...DEFAULT_PROBLEMS];
  const meta: Record<string, ProblemMeta> = manifest?.problemResponses ?? {};

  const out: FixtureBundle = { problems: {}, problemMeta: {}, source: "seed" };
  for (const name of declared) {
    if (name === "manifest") continue;
    const raw = await readJson(name);
    if (raw == null) continue;

    /* problem* — не данные каталога, а шаблоны ответов об ошибках */
    if (name.startsWith("problem")) {
      const status = meta[name]?.httpStatus ?? raw.status;
      if (typeof status !== "number") continue;
      out.problems[status] = raw as ApiProblem;
      out.problemMeta[status] = {
        httpStatus: status,
        contentType: meta[name]?.contentType ?? "application/problem+json",
      };
      continue;
    }
    const key = DATA_FILES[name];
    if (!key) continue;
    if (key === "config") out.config = raw;
    else (out as any)[key] = asArray(raw);
  }

  /* Справочник актёров для журнала: в контракте нет /admin/users,
     поэтому имена берём из фиксов и только в mock-режиме */
  actors = {};
  (out.users ?? []).forEach((u: any) => {
    actors[u.id] = {
      id: u.id,
      username: u.username,
      roles: readRoles(u.roles),
    };
  });

  if (out.categories?.length && out.places?.length) out.source = "fixtures";
  cache = out;
  return out;
}

export const getProblemTemplate = (status: number): ApiProblem | null =>
  cache?.problems[status] ?? null;
export const getProblemContentType = (status: number): string =>
  cache?.problemMeta[status]?.contentType ?? "application/problem+json";
export const getActorDirectory = (): Record<string, ActorInfo> => actors;
export const resetFixtureCache = () => {
  cache = null;
  actors = {};
};

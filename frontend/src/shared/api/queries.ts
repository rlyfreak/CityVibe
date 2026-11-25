/* Публичные хуки. Каталог не кэшируем надолго: видимость должна быть свежей (§12). */
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api, ApiError } from "./client";
import { ERR } from "./types";
import { filtersToParams, type CatalogFilters } from "../lib";

/* Повтор только безопасных GET при временных сбоях (§14) */
export const retryRule = (count: number, err: unknown) => {
  if (err instanceof ApiError)
    return err.is(ERR.INTERNAL, ERR.UNAVAILABLE, ERR.RATE) && count < 2;
  return count < 2;
};
export const qk = {
  config: ["config"] as const,
  categories: ["categories"] as const,
  tags: ["tags"] as const,
  places: (f: CatalogFilters) =>
    ["places", filtersToParams(f).toString()] as const,
  place: (slug: string) => ["place", slug] as const,
  collections: ["collections"] as const,
  collection: (slug: string) => ["collection", slug] as const,
};
export const useConfig = () =>
  useQuery({
    queryKey: qk.config,
    queryFn: ({ signal }) => api.config(signal),
    staleTime: 5 * 60_000,
    retry: retryRule,
  });
export const useCategories = () =>
  useQuery({
    queryKey: qk.categories,
    queryFn: ({ signal }) => api.categories(signal),
    staleTime: 5 * 60_000,
    retry: retryRule,
  });
export const useTags = () =>
  useQuery({
    queryKey: qk.tags,
    queryFn: ({ signal }) => api.tags(signal),
    staleTime: 5 * 60_000,
    retry: retryRule,
  });
export function usePlaces(f: CatalogFilters) {
  return useQuery({
    queryKey: qk.places(f),
    queryFn: ({ signal }) => api.places(filtersToParams(f), signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
    retry: retryRule,
  });
}
export const usePlace = (slug: string) =>
  useQuery({
    queryKey: qk.place(slug),
    queryFn: ({ signal }) => api.place(slug, signal),
    staleTime: 0,
    retry: retryRule,
  });
export const useCollections = () =>
  useQuery({
    queryKey: qk.collections,
    queryFn: ({ signal }) => api.collections(signal),
    staleTime: 0,
    retry: retryRule,
  });
export const useCollection = (slug: string) =>
  useQuery({
    queryKey: qk.collection(slug),
    queryFn: ({ signal }) => api.collection(slug, signal),
    staleTime: 0,
    retry: retryRule,
  });

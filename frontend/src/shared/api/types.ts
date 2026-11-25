/* ============================================================
   DTO ровно по contract-v1.md / openapi.yaml (DRAFT).
   Деньги — целые копейки, время — ISO 8601 UTC, null ≠ 0.
   ============================================================ */

export type Role = "Editor" | "Moderator" | "Admin";
export type PriceType = "FREE" | "FIXED" | "RANGE" | "FROM" | "UNKNOWN";
export type EntityStatus = "ACTIVE" | "SUSPENDED" | "ARCHIVED";
export type RevisionStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "NEEDS_INFO"
  | "REJECTED"
  | "PUBLISHED"
  | "SUPERSEDED";
export type EntityKind = "place" | "collection";
export type SortValue = "name_asc" | "price_asc";

/* §7 DictionaryItemDto */
export interface DictionaryItemDto {
  id: string;
  slug: string;
  name: string;
}
export type CategoryDto = DictionaryItemDto;
export interface TagDto extends DictionaryItemDto {
  kind: "interest" | "company";
}

/* §8 MediaDto */
export interface MediaDto {
  id: string;
  url: string;
  altText: string;
}

/* §5 PlaceListItemDto */
export interface PlaceListItemDto {
  id: string;
  slug: string;
  name: string;
  category: string; // slug категории
  address: string;
  priceType: PriceType;
  priceMinKopecks: number | null;
  priceMaxKopecks: number | null;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  checkedAt: string;
  media: MediaDto[];
}

/* §6 PlaceDetailsDto */
export interface PlaceDetailsDto extends PlaceListItemDto {
  description: string;
  openingHours: string | null;
  tags: TagDto[];
  ageLabel: string | null;
  officialSourceUrl: string;
  websiteUrl: string | null;
  mapUrl: string;
}

/* §9 PagedResponse */
export interface PagedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

/* §10 подборки. cover — расширение контракта: обложка подборки (0 или 1 изображение) */
export interface CollectionListItemDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  placeCount: number;
  cover: MediaDto | null;
}
export interface CollectionDetailsDto extends CollectionListItemDto {
  places: PlaceListItemDto[];
}

/* §11 ConfigDto */
export interface ConfigDto {
  city: DictionaryItemDto;
  features: { events: boolean };
}

/* §13 ApiProblem: errors — массивы сообщений */
export interface ApiProblem {
  type: string;
  title: string;
  status: number;
  code: string;
  traceId: string;
  errors?: Record<string, string[]>;
}

/* §30 стабильные коды: фронт ветвится по code, не по тексту */
export const ERR = {
  VALIDATION: "VALIDATION_ERROR",
  AUTH: "AUTH_REQUIRED",
  ACCESS: "ACCESS_DENIED",
  CSRF: "CSRF_INVALID",
  NOT_FOUND: "NOT_FOUND",
  TRANSITION: "INVALID_TRANSITION",
  SLUG: "SLUG_CONFLICT",
  VERSION: "VERSION_CONFLICT",
  TOO_LARGE: "PAYLOAD_TOO_LARGE",
  MEDIA_TYPE: "UNSUPPORTED_MEDIA_TYPE",
  PRECONDITION: "PRECONDITION_REQUIRED",
  RATE: "RATE_LIMIT_EXCEEDED",
  INTERNAL: "INTERNAL_ERROR",
  UNAVAILABLE: "SERVICE_UNAVAILABLE",
} as const;

/* §16 CurrentUserDto: роли — массив, cookie-сессия, без токенов в JS */
export interface CurrentUserDto {
  id: string;
  username: string;
  roles: Role[];
}

/* §23 источники и медиа ревизии */
export interface ContentSourceDto {
  id: string;
  sourceUrl: string;
  sourceType: string;
  checkedAt: string;
  evidenceNote: string;
}
export interface ContentSourceInput {
  sourceUrl: string;
  sourceType: string;
  checkedAt: string;
  evidenceNote: string;
}
export interface RevisionMediaDto {
  mediaId: string;
  sortOrder: number;
  altText: string;
}

/* §23 PlaceRevisionDto */
export interface PlaceRevisionDto {
  id: string;
  placeId: string;
  revisionNo: number;
  status: RevisionStatus;
  authorId: string;
  name: string | null;
  description: string | null;
  categoryId: string | null;
  address: string | null;
  priceType: PriceType | null;
  priceMinKopecks: number | null;
  priceMaxKopecks: number | null;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  openingHours: string | null;
  websiteUrl: string | null;
  mapUrl: string | null;
  ageLabel: string | null;
  checkedAt: string | null;
  reviewDueAt: string | null;
  tagIds: string[];
  sources: ContentSourceDto[];
  media: RevisionMediaDto[];
}

/* §23 UpdatePlaceRevisionRequest — только редактируемые поля, PUT передаёт полное состояние */
export interface PlaceRevisionInput {
  name: string;
  description: string;
  categoryId: string;
  address: string;
  priceType: PriceType;
  priceMinKopecks: number | null;
  priceMaxKopecks: number | null;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  openingHours: string;
  websiteUrl: string;
  mapUrl: string;
  ageLabel: string;
  checkedAt: string;
  tagIds: string[];
  sources: ContentSourceInput[];
  media: RevisionMediaDto[];
}

/* §22 AdminPlaceDto. В утверждённом фиксе admin-collections нет cityId и createdAt,
   поэтому эти поля необязательны для обоих видов. etag — непрозрачная строка. */
export interface AdminPlaceDto {
  id: string;
  slug: string;
  status: EntityStatus;
  publishedRevisionId: string | null;
  latestRevisionId: string | null;
  latestRevisionStatus: RevisionStatus | null;
  etag: string;
  cityId?: string;
  createdAt?: string | null;
}
export type AdminCollectionDto = AdminPlaceDto;

/* §21 CreatePlaceRequest — вложенная ревизия */
export interface CreatePlaceRequest {
  cityId: string;
  slug: string;
  revision: Partial<PlaceRevisionInput>;
}

/* §27 CollectionRevisionDto */
export interface CollectionItemDto {
  placeId: string;
  position: number;
}
export interface CollectionRevisionDto {
  id: string;
  collectionId: string;
  revisionNo: number;
  status: RevisionStatus;
  authorId: string;
  title: string | null;
  description: string | null;
  reviewDueAt: string | null;
  items: CollectionItemDto[];
  media: RevisionMediaDto[]; // расширение: обложка, максимум один элемент
}
export interface CollectionRevisionInput {
  title: string;
  description: string;
  items: CollectionItemDto[];
  media: RevisionMediaDto[];
}
export interface CreateCollectionRequest {
  cityId: string;
  slug: string;
  revision: Partial<CollectionRevisionInput>;
}

/* §28 очередь */
export interface ModerationQueueItemDto {
  entityType: EntityKind;
  entityId: string;
  revisionId: string;
  revisionNo: number;
  title: string;
  status: RevisionStatus;
  authorId: string;
  submittedAt: string;
}

/* §29 аудит */
export interface AuditLogDto {
  id: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  revisionId: string | null;
  beforeState: string | null;
  afterState: string | null;
  reason: string | null;
  timestamp: string;
  requestId: string;
}

/* §26 восстановление: новая одобренная ревизия + ACTIVE одной транзакцией */
export interface RestoreRequest {
  revisionId: string;
  reason: string;
}
export interface ReasonRequest {
  reason: string;
}

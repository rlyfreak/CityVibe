/* ============================================================
   Единый словарь «человеческого» языка админки.
   Здесь и только здесь лежат подписи действий и состояний —
   чтобы журнал, очередь и карточки говорили одинаково.
   Технические коды (APPROVED, submit) остаются в API и в
   раскрывающихся «Подробностях», но не в основном тексте.
   ============================================================ */
import type { EntityStatus, RevisionStatus } from "./api/types";

/* Действие журнала: глагол, смысловой тон и иконка */
export const ACTION_TEXT: Record<
  string,
  { verb: string; tone: string; icon: string }
> = {
  create: { verb: "Создал черновик", tone: "neutral", icon: "plus" },
  update: { verb: "Изменил черновик", tone: "neutral", icon: "edit" },
  "new-revision": {
    verb: "Создал новую версию",
    tone: "neutral",
    icon: "copy",
  },
  archive: { verb: "Удалил в архив", tone: "danger", icon: "trash" },
  unarchive: {
    verb: "Восстановил из архива",
    tone: "success",
    icon: "archive",
  },
  "media-upload": {
    verb: "Загрузил изображение",
    tone: "neutral",
    icon: "image",
  },
  submit: { verb: "Отправил на проверку", tone: "info", icon: "arrow-right" },
  take: { verb: "Взял на проверку", tone: "info", icon: "shield" },
  approve: { verb: "Одобрил", tone: "success", icon: "check" },
  reject: { verb: "Отклонил", tone: "danger", icon: "x" },
  "needs-info": { verb: "Запросил уточнения", tone: "warn", icon: "info" },
  publish: { verb: "Опубликовал", tone: "success", icon: "spark" },
  suspend: { verb: "Скрыл из каталога", tone: "danger", icon: "eye-off" },
  restore: { verb: "Вернул в каталог", tone: "success", icon: "restore" },
  login: { verb: "Вошёл в панель", tone: "neutral", icon: "user" },
  logout: { verb: "Вышел из панели", tone: "neutral", icon: "logout" },
};

/* Незнакомое действие показываем как есть — не выдумываем перевод */
export const actionText = (action: string) =>
  ACTION_TEXT[action] ?? { verb: action, tone: "neutral", icon: "history" };
/* Глагол в середине фразы: «demo-editor опубликовал …» */
export const verbLower = (verb: string) =>
  verb.charAt(0).toLowerCase() + verb.slice(1);

/* Тип объекта словами */
export const ENTITY_WORD: Record<string, string> = {
  place: "Место",
  collection: "Подборка",
  session: "Сессия",
  media: "Изображение",
};
export const entityWord = (type: string) => ENTITY_WORD[type] ?? "Объект";

/* Состояния ревизии */
export const REVISION_LABEL: Record<RevisionStatus, string> = {
  DRAFT: "Черновик",
  PENDING_REVIEW: "Ждёт проверки",
  UNDER_REVIEW: "На проверке",
  APPROVED: "Одобрена",
  NEEDS_INFO: "Нужны уточнения",
  REJECTED: "Отклонена",
  PUBLISHED: "Опубликована",
  SUPERSEDED: "Заменена новой",
};
export const revLabel = (s: RevisionStatus | null | undefined) =>
  s ? (REVISION_LABEL[s] ?? s) : "—";

/* Состояния самого объекта */
export const ENTITY_LABEL: Record<EntityStatus, string> = {
  ACTIVE: "Активен",
  SUSPENDED: "Скрыт",
  ARCHIVED: "В архиве",
};
export const entityLabel = (s: EntityStatus) => ENTITY_LABEL[s] ?? s;

/* Универсальная подпись состояния: журнал пишет и ревизии, и объекты */
export const stateLabel = (s: string | null | undefined) =>
  !s
    ? "—"
    : (REVISION_LABEL[s as RevisionStatus] ??
      ENTITY_LABEL[s as EntityStatus] ??
      s);

/* Переход «было → стало» человеческими словами */
export function stateChange(
  before: string | null,
  after: string | null,
): string | null {
  if (!before && !after) return null;
  if (!before) return stateLabel(after);
  if (!after) return stateLabel(before);
  return `${stateLabel(before)} → ${stateLabel(after)}`;
}

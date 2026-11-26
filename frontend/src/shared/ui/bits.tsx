/* Базовые компоненты: бейджи, скелетоны, пустые состояния, ошибки, пагинация. */
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { catMeta } from "../lib";
import { ApiError } from "../api/client";
import { ERR } from "../api/types";

export function CategoryBadge({ slug, name }: { slug: string; name: string }) {
  const m = catMeta(slug);
  return (
    <span className="badge" style={{ background: m.hue + "22", color: m.deep }}>
      <Icon name={m.icon} size={13} /> {name}
    </span>
  );
}
export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <svg
      className="spinner"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="status"
      aria-label="Загрузка"
    >
      <circle cx="12" cy="12" r="9" stroke="var(--line-2)" strokeWidth="3" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="var(--terracotta)"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function PlaceSkeleton() {
  return (
    <div className="card skel-card" aria-hidden="true">
      <div className="skel" style={{ height: 110 }} />
      <div
        style={{
          display: "grid",
          gap: 8,
          alignContent: "start",
          paddingTop: 4,
        }}
      >
        <div className="skel" style={{ height: 14, width: "40%" }} />
        <div className="skel" style={{ height: 18, width: "80%" }} />
        <div className="skel" style={{ height: 12, width: "60%" }} />
        <div className="skel" style={{ height: 12, width: "50%" }} />
      </div>
    </div>
  );
}
export function EmptyState({
  icon = "compass",
  title,
  text,
  children,
}: {
  icon?: string;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className="card empty">
      <Icon name={icon} size={44} />
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children && <div className="row wrap">{children}</div>}
    </div>
  );
}
/* Сообщения по стабильным кодам §30, без раскрытия внутренностей */
const CODE_TEXT: Record<string, string> = {
  [ERR.RATE]: "Слишком много запросов. Подождите минуту и повторите.",
  [ERR.UNAVAILABLE]: "Сервис временно недоступен. Показываем последние данные.",
  [ERR.INTERNAL]: "Внутренняя ошибка сервиса. Повторите попытку.",
  [ERR.AUTH]: "Сессия истекла — войдите заново.",
  [ERR.ACCESS]: "Недостаточно прав для этого действия.",
  [ERR.NOT_FOUND]: "Объект недоступен или снят с публикации.",
  TRANSPORT_ERROR: "Нет связи с API. Проверьте, что backend запущен и прокси /api настроен.",
};
export function ErrorCard({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const msg =
    error instanceof ApiError
      ? (CODE_TEXT[error.code] ?? error.problem.title)
      : "Не удалось загрузить данные. Проверьте соединение.";
  const trace = error instanceof ApiError ? error.problem.traceId : null;
  return (
    <div className="card empty" role="alert">
      <Icon name="alert" size={40} />
      <h3>Что-то пошло не так</h3>
      <p>{msg}</p>
      {trace && <p className="small muted mono">trace {trace}</p>}
      {onRetry && (
        <div className="row">
          <button className="btn btn-ghost" onClick={onRetry}>
            <Icon name="history" size={16} /> Повторить
          </button>
        </div>
      )}
    </div>
  );
}
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
  return (
    <nav className="pagination" aria-label="Страницы">
      <button
        className="page-btn"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
        aria-label="Предыдущая страница"
      >
        <Icon name="chevron-left" size={16} />
      </button>
      {nums.map((n) => (
        <button
          key={n}
          className="page-btn tabular"
          aria-current={n === page ? "page" : undefined}
          onClick={() => onPage(n)}
        >
          {n}
        </button>
      ))}
      <button
        className="page-btn"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
        aria-label="Следующая страница"
      >
        <Icon name="chevron-right" size={16} />
      </button>
    </nav>
  );
}
export function Field({
  label,
  error,
  children,
  hint,
}: {
  label: string;
  error?: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && !error && <span className="small muted">{hint}</span>}
      {error && (
        <span className="err" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

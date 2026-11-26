/* Компоненты админки: модалки с фокус-трапом, бейджи, баннеры, решения. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { Spinner } from "./bits";
import type {
  EntityStatus,
  RevisionStatus,
  Role,
  CurrentUserDto,
} from "../api/types";
import { can, ENFORCE_AUTHOR_SEPARATION } from "../api/admin";
import { revLabel, entityLabel } from "../admin-language";

function useTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const list = () =>
      Array.from(
        node?.querySelectorAll<HTMLElement>(
          'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((e) => !e.hasAttribute("disabled"));
    list()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "Tab") {
        const l = list();
        if (!l.length) return;
        const first = l[0],
          last = l[l.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open, onClose]);
  return ref;
}

export function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useTrap(open, onClose);
  if (!open) return null;
  return (
    <div
      className="adm-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="adm-modal card"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <div className="adm-modal-head">
          <h3>{title}</h3>
          <button
            className="adm-icon-btn"
            onClick={onClose}
            aria-label="Закрыть"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="adm-modal-body">{children}</div>
      </div>
    </div>
  );
}
export function Drawer({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useTrap(open, onClose);
  if (!open) return null;
  return (
    <div
      className="adm-scrim right"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="adm-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <div className="adm-drawer-head">
          <b>{title}</b>
          <button
            className="adm-icon-btn light"
            onClick={onClose}
            aria-label="Закрыть панель"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="adm-drawer-body">{children}</div>
      </div>
    </div>
  );
}

/* Причина решения: §33 — для approve/reject/needs-info/publish обязательна */
export function ReasonModal({
  open,
  title,
  hint,
  required = true,
  confirmLabel,
  danger,
  busy,
  onCancel,
  onConfirm,
  extra,
}: {
  open: boolean;
  title: string;
  hint?: string;
  required?: boolean;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
  extra?: ReactNode;
}) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    if (open) {
      setReason("");
      setErr("");
    }
  }, [open]);
  const submit = () => {
    if (required && reason.trim().length < 3) {
      setErr("Причина обязательна — минимум 3 символа");
      return;
    }
    onConfirm(reason.trim());
  };
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      {hint && (
        <p className="small muted" style={{ marginBottom: 10 }}>
          {hint}
        </p>
      )}
      {extra}
      <div className="field">
        <label htmlFor="reason">
          Причина / основание решения{required ? " *" : ""}
        </label>
        <textarea
          id="reason"
          className="input"
          maxLength={500}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setErr("");
          }}
          placeholder="Например: цена подтверждена официальным источником от 25.11"
        />
        {err && (
          <span className="err" role="alert">
            {err}
          </span>
        )}
      </div>
      <div
        className="row"
        style={{ justifyContent: "flex-end", marginTop: 14 }}
      >
        <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          Отмена
        </button>
        <button
          className={`btn ${danger ? "btn-danger" : "btn-solid"}`}
          onClick={submit}
          disabled={busy}
        >
          {busy ? <Spinner size={16} /> : null}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/* Подписи состояний берём из общего словаря, здесь только цвет */
const REV_TONE: Record<RevisionStatus, string> = {
  DRAFT: 'neutral', PENDING_REVIEW: 'info', UNDER_REVIEW: 'info', APPROVED: 'success',
  NEEDS_INFO: 'warn', REJECTED: 'danger', PUBLISHED: 'success', SUPERSEDED: 'neutral',
}
export { revLabel }
export function RevBadge({ status }: { status: RevisionStatus | null }) {
  return <span className={`badge badge-${status ? REV_TONE[status] ?? 'neutral' : 'neutral'}`}><i className="dot" />{revLabel(status)}</span>
}
export function EntityBadge({ status }: { status: EntityStatus }) {
  const tone = { ACTIVE: 'success', SUSPENDED: 'danger', ARCHIVED: 'neutral' }[status]
  return <span className={`badge badge-${tone}`}><i className="dot" />{entityLabel(status)}</span>
}
export const ROLE_LABEL: Record<Role, string> = {
  Editor: "Редактор",
  Moderator: "Модератор",
  Admin: "Админ",
};
export function RoleBadges({ roles }: { roles: Role[] }) {
  return <>{roles.map(r => <span key={r} className="badge badge-info">{ROLE_LABEL[r] ?? r}</span>)}</>
}

export function ConflictBanner({
  kind,
  onReload,
  onNewVersion,
}: {
  kind: "" | "stale" | "immutable" | "access";
  onReload: () => void;
  onNewVersion?: () => void;
}) {
  if (!kind) return null;
  const text = {
    stale: [
      "Данные устарели",
      "Кто-то изменил запись. Загрузите свежую версию и повторите.",
    ],
    immutable: [
      "Так нельзя изменить",
      "Одобренную и опубликованную версию не правят. Создайте новую.",
    ],
    access: ["Недостаточно прав", "Сервер отклонил действие для вашей роли."],
  }[kind];
  return (
    <div className="adm-banner danger" role="alert">
      <Icon name="alert" size={18} />
      <div className="grow">
        <b>{text[0]}</b>
        <p className="small">{text[1]}</p>
      </div>
      <button className="btn btn-ghost" onClick={onReload}>
        <Icon name="history" size={15} /> Обновить
      </button>
      {kind === "immutable" && onNewVersion && (
        <button className="btn btn-solid" onClick={onNewVersion}>
          <Icon name="edit" size={15} /> Новая версия
        </button>
      )}
    </div>
  );
}

/* Решения: доступные действия строго по §17/§19 */
export function availableActions(status: RevisionStatus | null, user: CurrentUserDto | undefined, isAuthor: boolean): string[] {
  if (!status || !user) return []
  const blocked = ENFORCE_AUTHOR_SEPARATION && isAuthor
  /* take/approve/reject/publish — только Moderator и Admin */
  if (can.moderate(user) && !blocked) {
    if (status === 'PENDING_REVIEW') return ['take']
    if (status === 'UNDER_REVIEW') return ['approve', 'needs-info', 'reject']
    if (status === 'APPROVED') return ['publish']
  }
  /* submit — Editor, Moderator, Admin (автор черновика) */
  if (can.submit(user) && status === 'DRAFT' && can.editDraft(user, isAuthor ? user.id : null)) return ['submit']
  return []
}
const ACT_META: Record<
  string,
  {
    label: string;
    cls: string;
    icon: string;
    reason?: boolean;
    danger?: boolean;
  }
> = {
  submit: { label: "На модерацию", cls: "btn-solid", icon: "arrow-right" },
  take: { label: "Взять в работу", cls: "btn-ghost", icon: "shield" },
  approve: { label: "Одобрить", cls: "btn-clay", icon: "check", reason: true },
  "needs-info": {
    label: "Нужны данные",
    cls: "btn-ghost",
    icon: "info",
    reason: true,
  },
  reject: {
    label: "Отклонить",
    cls: "btn-danger",
    icon: "x",
    reason: true,
    danger: true,
  },
  publish: {
    label: "Опубликовать",
    cls: "btn-primary",
    icon: "spark",
    reason: true,
  },
};
export function DecisionButtons({
  status,
  user,
  isAuthor,
  busy,
  onAction,
  compact,
}: {
  status: RevisionStatus | null;
  user: CurrentUserDto | undefined;
  isAuthor: boolean;
  busy?: boolean;
  onAction: (action: string, reason?: string) => Promise<unknown> | void;
  compact?: boolean;
}) {
  const [modal, setModal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const actions = availableActions(status, user, isAuthor);
  if (!actions.length) {
        const why =
          ENFORCE_AUTHOR_SEPARATION && isAuthor
            ? "Ваша ревизия — нужен второй участник"
            : status === "PUBLISHED"
              ? "Ревизия опубликована"
              : status === "SUPERSEDED"
                ? "Историческая версия"
                : status === "NEEDS_INFO" || status === "REJECTED"
                  ? "Создайте новую ревизию с исправлениями"
                  : "Нет доступных действий";
    return <span className="small muted">{why}</span>;
  }
  const run = async (action: string, reason?: string) => {
    setPending(true);
    try {
      await onAction(action, reason);
      setModal(null);
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <div className="row wrap">
        {actions.map((a) => {
          const m = ACT_META[a];
          return (
            <button
              key={a}
              className={`btn ${m.cls}${compact ? " adm-btn-sm" : ""}`}
              disabled={busy || pending}
              onClick={() => (m.reason ? setModal(a) : run(a))}
            >
              {pending && modal === a ? (
                <Spinner size={15} />
              ) : (
                <Icon name={m.icon} size={15} />
              )}
              {m.label}
            </button>
          );
        })}
      </div>
      {modal && (
        <ReasonModal
          open
          title={ACT_META[modal].label}
          required
          hint={
            modal === "publish"
              ? "Проверка должна быть свежей. Скрытый объект публикация не возвращает — для этого есть «Вернуть»."
              : "Причина попадёт в журнал и будет видна автору."
          }
          confirmLabel={ACT_META[modal].label}
          danger={ACT_META[modal].danger}
          busy={pending}
          onCancel={() => setModal(null)}
          onConfirm={(reason) => run(modal, reason)}
        />
      )}
    </>
  );
}

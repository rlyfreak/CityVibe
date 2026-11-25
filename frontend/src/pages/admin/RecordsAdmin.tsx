/* ============================================================
   Журнал действий.
   Формат строки: КТО → ЧТО СДЕЛАЛ → с каким объектом → КОГДА → ПОЧЕМУ.
   Имена — из справочника участников, названия объектов — из ревизий.
   Технические идентификаторы (UUID, requestId, точное время) спрятаны
   в «Подробности»: они нужны QA, но не должны мешать чтению.
   ============================================================ */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  useAudit,
  useMe,
  useActors,
  useRevisionTitles,
  actorLabel,
  can,
} from "../../shared/api/admin";
import {
  ACTION_TEXT,
  actionText,
  verbLower,
  entityWord,
  stateChange,
} from "../../shared/admin-language";
import { fmtWhen, fmtDateTime } from "../../shared/lib";
import { Icon } from "../../shared/ui/icons";
import {
  EmptyState,
  ErrorCard,
  Pagination,
  PlaceSkeleton,
  Spinner,
} from "../../shared/ui/bits";

/* Порядок действий в фильтре — по смыслу рабочего цикла, не по алфавиту */
const ACTION_ORDER = [
  "create",
  "update",
  "new-revision",
  "submit",
  "take",
  "approve",
  "needs-info",
  "reject",
  "publish",
  "suspend",
  "restore",
  "archive",
  "unarchive",
  "media-upload",
  "login",
  "logout",
];

export default function AuditAdmin() {
  const [sp] = useSearchParams();
  const { data: me } = useMe();
  const { data: actors } = useActors();
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [actorId, setActorId] = useState("");
  /* entity_id приходит из ссылок «причина в журнале» — показываем чипом, а не полем UUID */
  const [entityId, setEntityId] = useState(sp.get("entity_id") ?? "");
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ page: String(page), page_size: "20" });
  if (action) params.set("action", action);
  if (entityType) params.set("entity_type", entityType);
  if (actorId) params.set("actor_id", actorId);
  if (entityId) params.set("entity_id", entityId);

  const enabled = can.audit(me);
  const { data, isPending, error, refetch, isFetching } = useAudit(params);
  const titles = useRevisionTitles(data?.items ?? []);

  if (!enabled) {
    return (
      <>
        <div className="adm-head">
          <div className="grow">
            <h1>Журнал действий</h1>
            <p>Доступен администратору.</p>
          </div>
        </div>
        <EmptyState
          icon="history"
          title="Раздел недоступен"
          text="Журнал видит администратор."
        >
          <Link to="/admin/places" className="btn btn-solid">
            К местам
          </Link>
        </EmptyState>
      </>
    );
  }

  const resetPage = () => setPage(1);

  return (
    <>
      <div className="adm-head">
        <div className="grow">
          <h1>Журнал действий</h1>
          <p>Кто и что менял в каталоге.</p>
        </div>
        {isFetching && <Spinner size={16} />}
      </div>

      <div className="adm-toolbar">
        <select
          className="input"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            resetPage();
          }}
          aria-label="Действие"
        >
          <option value="">Все действия</option>
          {ACTION_ORDER.map((a) => (
            <option key={a} value={a}>
              {ACTION_TEXT[a]?.verb ?? a}
            </option>
          ))}
        </select>
        <select
          className="input"
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            resetPage();
          }}
          aria-label="Тип объекта"
        >
          <option value="">Места и подборки</option>
          <option value="place">Только места</option>
          <option value="collection">Только подборки</option>
          <option value="session">Входы и выходы</option>
        </select>
        <select
          className="input"
          value={actorId}
          onChange={(e) => {
            setActorId(e.target.value);
            resetPage();
          }}
          aria-label="Участник"
        >
          <option value="">Все участники</option>
          {Object.values(actors ?? {}).map((a) => (
            <option key={a.id} value={a.id}>
              {a.username}
            </option>
          ))}
        </select>
        {entityId && (
          <button
            className="chip chip-remove"
            onClick={() => {
              setEntityId("");
              resetPage();
            }}
          >
            Только этот объект{" "}
            <span className="chip-x">
              <Icon name="x" size={12} />
            </span>
          </button>
        )}
        <span className="grow" />
        {data && (
          <span className="adm-note" style={{ margin: 0 }}>
            Записей: {data.total}
          </span>
        )}
      </div>

      {isPending ? (
        <div className="results-list">
          {[1, 2, 3].map((i) => (
            <PlaceSkeleton key={i} />
          ))}
        </div>
      ) : error ? (
        <ErrorCard error={error} onRetry={() => refetch()} />
      ) : !data?.items.length ? (
        <EmptyState
          icon="history"
          title="Записей нет"
          text="Измените фильтры или сделайте что-нибудь в каталоге."
        />
      ) : (
        <div className="card adm-feed">
          {data.items.map((row) => {
            const a = actionText(row.action);
            const who = actorLabel(actors, row.actorId);
            const objectName = row.revisionId
              ? titles[row.revisionId]
              : undefined;
            const change = stateChange(row.beforeState, row.afterState);
            const canOpen =
              !!row.revisionId &&
              (row.entityType === "place" || row.entityType === "collection");
            return (
              <article className="adm-event" key={row.id}>
                <span
                  className={`adm-event-mark adm-tone-${a.tone}`}
                  aria-hidden="true"
                >
                  <Icon name={a.icon} size={16} />
                </span>

                <div className="adm-event-body">
                  {/* Главное предложение: кто + что + с чем */}
                  <p className="adm-event-line">
                    <b>{who}</b> {verbLower(a.verb)}{" "}
                    {objectName ? (
                      <span className="adm-event-object">«{objectName}»</span>
                    ) : (
                      <span className="adm-event-object">
                        {entityWord(row.entityType).toLowerCase()}
                      </span>
                    )}
                  </p>

                  <div className="adm-event-meta">
                    <span>{entityWord(row.entityType)}</span>
                    {change && <span>· {change}</span>}
                    {canOpen && (
                      <Link
                        className="adm-event-link"
                        to={`/admin/revisions/${row.entityType}/${row.revisionId}`}
                      >
                        Открыть версию
                      </Link>
                    )}
                  </div>

                  {/* Причина решения — отдельным блоком, её ищут глазами */}
                  {row.reason && (
                    <p className="adm-event-reason">{row.reason}</p>
                  )}

                  <details className="adm-tech">
                    <summary>
                      <Icon name="info" size={14} /> Подробности
                    </summary>
                    <dl>
                      <dt>Точное время</dt>
                      <dd>{fmtDateTime(row.timestamp)}</dd>
                      <dt>Объект</dt>
                      <dd>
                        {row.entityType} · {row.entityId}
                      </dd>
                      {row.revisionId && (
                        <>
                          <dt>Версия</dt>
                          <dd>{row.revisionId}</dd>
                        </>
                      )}
                      <dt>Код действия</dt>
                      <dd>{row.action}</dd>
                      <dt>Запрос</dt>
                      <dd>{row.requestId}</dd>
                    </dl>
                  </details>
                </div>

                <span className="adm-event-when">{fmtWhen(row.timestamp)}</span>
              </article>
            );
          })}
        </div>
      )}
      {data && (
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          onPage={setPage}
        />
      )}
    </>
  );
}

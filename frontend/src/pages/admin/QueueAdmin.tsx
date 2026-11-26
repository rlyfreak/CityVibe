/* Очередь модерации. Перед решением читаем ревизию — оттуда берём свежий ETag. */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../shared/api/client";
import {
  useMe,
  useQueue,
  useActors,
  actorLabel,
  can,
  invalidateAfter,
  REV_PATH,
} from "../../shared/api/admin";
import {
  ERR,
  type ModerationQueueItemDto,
  type RevisionStatus,
} from "../../shared/api/types";
import { fmtWhen } from "../../shared/lib";
import { Icon } from "../../shared/ui/icons";
import { RevBadge, DecisionButtons } from "../../shared/ui/adminBits";
import {
  EmptyState,
  ErrorCard,
  Pagination,
  PlaceSkeleton,
  Spinner,
} from "../../shared/ui/bits";
import { useToast } from "../../shared/ui/Toasts";

const GROUPS: { status: RevisionStatus; title: string; hint: string }[] = [
  {
    status: "PENDING_REVIEW",
    title: "Ждут проверки",
    hint: "Возьмите версию в работу.",
  },
  {
    status: "UNDER_REVIEW",
    title: "На проверке",
    hint: "Решение нужно обосновать.",
  },
  {
    status: "APPROVED",
    title: "Готовы к публикации",
    hint: "Публикация заменит текущую версию.",
  },
];

export default function QueueAdmin() {
  const { data: me } = useMe();
  const { data: actors } = useActors();
  const qc = useQueryClient();
  const toast = useToast();
  const [kind, setKind] = useState<"" | "place" | "collection">("");
  const [status, setStatus] = useState<"" | RevisionStatus>("");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);

  const params = new URLSearchParams({ page: String(page), page_size: "20" });
  if (kind) params.set("entity_type", kind);
  if (status) params.set("status", status);
  const enabled = can.queue(me);
  const { data, isPending, error, refetch, isFetching } = useQueue(params);

  const act = useMutation({
    mutationFn: async (v: {
      item: ModerationQueueItemDto;
      action: string;
      reason?: string;
    }) => {
      const fresh =
        v.item.entityType === "place"
          ? await api.getPlaceRevision(v.item.revisionId)
          : await api.getCollectionRevision(v.item.revisionId);
      return api.transition(
        REV_PATH[v.item.entityType],
        v.item.revisionId,
        v.action,
        fresh.etag!,
        v.reason,
      );
    },
    onSuccess: (r, v) => {
      invalidateAfter(qc, [v.item.revisionId, r.data.id]);
      /* После публикации/скрытия/восстановления явно перезагружаем список объектов,
       чтобы получить актуальный ETag. Без этого при переходе в «Места» в течение
       staleTime (15 сек) используется старый ETag, и следующее действие (suspend)
       возвращает 412. */
      qc.refetchQueries({ queryKey: ["admin", "places"] });
      qc.refetchQueries({ queryKey: ["admin", "collections"] });

      const msg: Record<string, string> = {
        take: "Взято в работу",
        approve: "Одобрено",
        reject: "Отклонено",
        "needs-info": "Уточнения запрошены",
        publish: "Опубликовано",
      };
      toast.push("success", msg[v.action] ?? "Готово");
    },
    onError: (e) => {
      const stale =
        e instanceof ApiError && e.is(ERR.VERSION, ERR.PRECONDITION);
      toast.push(
        "error",
        e instanceof ApiError ? e.problem.title : "Не получилось",
        stale ? "Список обновлён — повторите решение" : undefined,
      );
      invalidateAfter(qc);
    },
    onSettled: () => setBusyId(null),
  });

  const items = useMemo(() => data?.items ?? [], [data]);

  if (!enabled) {
    return (
      <>
        <div className="adm-head">
          <div className="grow">
            <h1>Очередь модерации</h1>
            <p>Раздел доступен модератору и админу.</p>
          </div>
        </div>
        <EmptyState
          icon="shield"
          title="Раздел недоступен"
          text="Решения по проверке принимает модератор."
        >
          <Link to="/admin/places" className="btn btn-solid">
            К местам
          </Link>
        </EmptyState>
      </>
    );
  }

  return (
    <>
      <div className="adm-head">
        <div className="grow">
          <h1>Очередь модерации</h1>
          <p>Версии, которые ждут решения.</p>
        </div>
        {isFetching && <Spinner size={16} />}
        {can.audit(me) && (
          <Link to="/admin/audit" className="btn btn-ghost">
            <Icon name="history" size={16} /> Журнал
          </Link>
        )}
      </div>
      <div className="adm-toolbar">
        {(["", "place", "collection"] as const).map((k) => (
          <button
            key={k || "all"}
            className="chip"
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              setPage(1);
            }}
          >
            {k === "" ? "Всё" : k === "place" ? "Места" : "Подборки"}
          </button>
        ))}
        <span className="grow" />
        <select
          className="input"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as RevisionStatus | "");
            setPage(1);
          }}
          aria-label="Статус"
        >
          <option value="">Все статусы</option>
          <option value="PENDING_REVIEW">Ждут проверки</option>
          <option value="UNDER_REVIEW">На проверке</option>
          <option value="APPROVED">Готовы к публикации</option>
        </select>
      </div>

      {isPending ? (
        <div className="results-list">
          {[1, 2].map((i) => (
            <PlaceSkeleton key={i} />
          ))}
        </div>
      ) : error ? (
        <ErrorCard error={error} onRetry={() => refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="check"
          title="Очередь пуста"
          text="Все отправленные версии разобраны."
        />
      ) : (
        GROUPS.map((g) => {
          const list = items.filter((i) => i.status === g.status);
          if (!list.length) return null;
          return (
            <section key={g.status}>
              <div className="adm-section-title">
                {g.title} · {list.length}
                <i />
              </div>
              <p className="adm-note">{g.hint}</p>
              <div className="adm-queue">
                {list.map((item) => (
                  <article className="card adm-qcard" key={item.revisionId}>
                    <div className="adm-qcard-head">
                      <span className="badge badge-neutral">
                        <Icon
                          name={
                            item.entityType === "place" ? "map-pin" : "layers"
                          }
                          size={13}
                        />
                        {item.entityType === "place" ? "Место" : "Подборка"}
                      </span>
                      <b className="grow">{item.title}</b>
                      <RevBadge status={item.status} />
                    </div>
                    <div className="adm-qmeta">
                      <span>Версия №{item.revisionNo}</span>
                      <span>Автор: {actorLabel(actors, item.authorId)}</span>
                      <span>Отправлено {fmtWhen(item.submittedAt)}</span>
                    </div>
                    <div className="row wrap">
                      <DecisionButtons
                        status={item.status}
                        user={me}
                        isAuthor={item.authorId === me?.id}
                        compact
                        busy={busyId === item.revisionId}
                        onAction={async (a, reason) => {
                          setBusyId(item.revisionId);
                          await act
                            .mutateAsync({ item, action: a, reason })
                            .catch(() => {});
                        }}
                      />
                      <span className="grow" />
                      <Link
                        className="btn btn-ghost adm-btn-sm"
                        to={`/admin/revisions/${item.entityType}/${item.revisionId}`}
                      >
                        <Icon name="external" size={15} /> Открыть
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })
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

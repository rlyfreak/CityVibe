/* Подборки: placeCount / places по §10 контракта. */
import { Link, useParams } from "react-router-dom";
import { useCollections, useCollection } from "../shared/api/queries";
import { ApiError } from "../shared/api/client";
import { ERR } from "../shared/api/types";
import { catMeta, collectionHues, plural } from "../shared/lib";
import { PlaceCard } from "../shared/ui/PlaceCard";
import {
  PlaceSkeleton,
  EmptyState,
  ErrorCard,
  Spinner,
} from "../shared/ui/bits";
import { Icon } from "../shared/ui/icons";
import NotFoundPage from "./NotFoundPage";

export function CollectionsPage() {
  const { data, isPending, error, refetch } = useCollections();
  return (
    <div className="container">
      <div className="catalog-head">
        <h1>Подборки редакции</h1>
        <p className="muted small">
          Готовые маршруты под ситуацию. Показываем только проверенные места.
        </p>
      </div>
      {isPending ? (
        <div className="row" style={{ padding: 20 }}>
          <Spinner /> <span className="muted">Загружаем…</span>
        </div>
      ) : error ? (
        <ErrorCard error={error} onRetry={() => refetch()} />
      ) : !data?.length ? (
        <EmptyState
          icon="layers"
          title="Подборок пока нет"
          text="Редакция готовит первые маршруты."
        />
      ) : (
        <div className="results-list" style={{ marginTop: 8 }}>
          {data.map((c) => (
            <Link
              key={c.id}
              to={`/collections/${c.slug}`}
              className="card card-hover coll-card"
            >
              {c.cover && (
                <span className="coll-cover">
                  <img
                    src={c.cover.url}
                    alt={c.cover.altText || c.title}
                    loading="lazy"
                  />
                </span>
              )}
              <b style={{ fontSize: 18 }}>{c.title}</b>
              <p>{c.description}</p>
              <span>
                {c.placeCount}{" "}
                {plural(c.placeCount, ["место", "места", "мест"])} →
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function CollectionPage() {
  const { slug = "" } = useParams();
  const { data, isPending, error } = useCollection(slug);
  if (isPending)
    return (
      <div className="container" style={{ paddingTop: 24 }}>
        <div className="results-list">
          {[1, 2, 3].map((i) => (
            <PlaceSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  if (error) {
    if (error instanceof ApiError && error.is(ERR.NOT_FOUND))
      return <NotFoundPage collection />;
    return (
      <div className="container" style={{ paddingTop: 24 }}>
        <ErrorCard error={error} />
      </div>
    );
  }
  if (!data) return null;
  /* От мозаики берём реальные категории мест из карточки подборки */
  const hues = [...new Set(data.places.map((p) => catMeta(p.category).hue))];
  return (
    <div className="container">
      <Link to="/collections" className="backlink">
        <Icon name="chevron-left" size={16} /> Все подборки
      </Link>
      <div className="catalog-head" style={{ paddingTop: 4 }}>
        {data.cover ? (
          <div className="coll-hero">
            <img src={data.cover.url} alt={data.cover.altText || data.title} />
          </div>
        ) : (
          <div
            className="coll-mosaic"
            style={{ maxWidth: 220, marginBottom: 10 }}
          >
            {hues.map((h) => (
              <i key={h} style={{ background: h }} />
            ))}
          </div>
        )}
        <h1>{data.title}</h1>
        <p className="muted">{data.description}</p>
        <p className="small muted tabular" style={{ marginTop: 6 }}>
          {data.placeCount}{" "}
          {plural(data.placeCount, ["место", "места", "мест"])} · только видимые
          проверенные места
        </p>
      </div>
      <div className="results-list">
        {data.places.map((p) => (
          <PlaceCard key={p.id} place={p} />
        ))}
      </div>
    </div>
  );
}

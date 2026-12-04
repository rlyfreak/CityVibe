/* Карточка места: PlaceDetailsDto, медиа из API, mapUrl из контракта. */
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { usePlace, usePlaces, useCategories } from "../shared/api/queries";
import { ApiError } from "../shared/api/client";
import { ERR } from "../shared/api/types";
import {
  fmtPrice,
  fmtDuration,
  fmtDate,
  buildMapUrl,
  TAG_ICON,
  DEFAULT_FILTERS,
} from "../shared/lib";
import { PlaceArt } from "../shared/ui/PlaceArt";
import { PlaceCard } from "../shared/ui/PlaceCard";
import { CategoryBadge, ErrorCard, Spinner } from "../shared/ui/bits";
import { Icon } from "../shared/ui/icons";
import { useToast } from "../shared/ui/Toasts";
import NotFoundPage from "./NotFoundPage";
import { Gallery } from "../shared/ui/Gallery";
import { getAnnouncementPoster } from "../shared/ui/announcementPoster";

export default function PlacePage() {
  const { slug = "" } = useParams();
  const { state } = useLocation();
  const catalogSearch = typeof state?.catalogSearch === "string" && state.catalogSearch.startsWith("?")
    ? state.catalogSearch
    : "";
  const toast = useToast();
  const { data: p, isPending, error } = usePlace(slug);
  const { data: cats } = useCategories();
  const { data: similar } = usePlaces({
    ...DEFAULT_FILTERS,
    categories: p ? [p.category] : [],
    pageSize: 10,
  });

  if (isPending)
    return (
      <div className="container" style={{ paddingTop: 40 }}>
        <div className="row">
          <Spinner /> <span className="muted">Открываем карточку…</span>
        </div>
      </div>
    );
  if (error) {
    if (error instanceof ApiError && error.is(ERR.NOT_FOUND))
      return <NotFoundPage place />;
    return (
      <div className="container" style={{ paddingTop: 24 }}>
        <ErrorCard error={error} />
      </div>
    );
  }
  if (!p) return null;

  const catName = cats?.find((c) => c.slug === p.category)?.name ?? p.category;
  const mapUrl = p.mapUrl || buildMapUrl(p.address);
  const poster = getAnnouncementPoster(p);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(p.address);
      toast.push("success", "Адрес скопирован");
    } catch {
      toast.push("error", "Не удалось скопировать", "Выделите адрес вручную");
    }
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: p.name, url: location.href });
      } catch {
        /* отмена */
      }
    } else {
      try {
        await navigator.clipboard.writeText(location.href);
        toast.push("success", "Ссылка скопирована");
      } catch {
        toast.push("error", "Не удалось скопировать ссылку");
      }
    }
  };
  return (
    <div className="container">
      <Link className="backlink" to={{ pathname: "/places", search: catalogSearch }}>
        <Icon name="chevron-left" size={16} /> К каталогу
      </Link>
      <div className="place-layout">
        <article>
          <div className={poster ? "place-hero-art announcement-poster" : "place-hero-art"}>
            <Gallery
              key={poster?.image.id ?? p.id}
              media={poster ? [poster.image] : p.media}
              name={p.name}
              category={p.category}
              slug={p.slug}
            />
          </div>
          {poster && (
            <p className="small muted announcement-poster-source">
              Источник изображения: <a href={poster.sourceUrl} target="_blank" rel="noopener noreferrer">{poster.sourceLabel}</a>
            </p>
          )}
          <div className="row wrap" style={{ marginTop: 14 }}>
            <CategoryBadge slug={p.category} name={catName} />
            {p.ageLabel && (
              <span className="badge badge-neutral">{p.ageLabel}</span>
            )}
          </div>
          <h1 className="place-title">{p.name}</h1>
          <p className="muted">{p.description}</p>
          <div className="row wrap" style={{ marginTop: 12 }}>
            {p.tags.map((t) => (
              <Link
                key={t.id}
                to={`/places?${t.kind}=${t.slug}`}
                className="chip"
                style={{ minHeight: 36, fontSize: 13 }}
              >
                <Icon name={TAG_ICON[t.slug] ?? "spark"} size={14} /> {t.name}
              </Link>
            ))}
          </div>
          <div className="info-list">
            <div className="info-row">
              <Icon name="wallet" size={20} />
              <div className="grow">
                <div className="k">Цена на человека</div>
                <div className="v tabular">{fmtPrice(p)}</div>
                {p.priceType === "FROM" && (
                  <div className="small muted">
                    Указана минимальная цена, итоговая может быть выше.
                  </div>
                )}
                {p.priceType === "UNKNOWN" && (
                  <div className="small muted">Цену уточняйте у заведения.</div>
                )}
              </div>
            </div>
            <div className="info-row">
              <Icon name="clock" size={20} />
              <div>
                <div className="k">Сколько закладывать</div>
                <div className="v tabular">
                  {fmtDuration(p.durationMinMinutes, p.durationMaxMinutes)}
                </div>
                <div className="small muted">
                  Это время в месте, без дороги.
                </div>
              </div>
            </div>
            <div className="info-row">
              <Icon name="map-pin" size={20} />
              <div className="grow">
                <div className="k">Адрес</div>
                <div className="v">{p.address}</div>
              </div>
              <button
                className="btn btn-ghost"
                style={{ minHeight: 40, padding: "0 12px" }}
                onClick={copyAddress}
                aria-label="Скопировать адрес"
              >
                <Icon name="copy" size={16} />
              </button>
            </div>
            {p.openingHours && (
              <div className="info-row">
                <Icon name="history" size={20} />
                <div>
                  <div className="k">Режим работы</div>
                  <div className="v">{p.openingHours}</div>
                </div>
              </div>
            )}
          </div>
          {similar &&
            similar.items.filter((x) => x.slug !== p.slug).length > 0 && (
              <section className="section">
                <div className="section-head">
                  <h2>Ещё в категории «{catName}»</h2>
                  <Link to={`/places?category=${p.category}`}>Все →</Link>
                </div>
                <div className="mini-strip">
                  {similar.items
                    .filter((x) => x.slug !== p.slug)
                    .slice(0, 3)
                    .map((x) => (
                      <PlaceCard key={x.id} place={x} />
                    ))}
                </div>
              </section>
            )}
        </article>
        <aside className="place-aside">
          <a
            className="btn btn-primary btn-block"
            href={mapUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="route" size={18} /> Открыть маршрут
          </a>
          {p.websiteUrl && (
            <a
              className="btn btn-ghost btn-block"
              href={p.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Сайт заведения <Icon name="external" size={15} />
            </a>
          )}
          <button className="btn btn-ghost btn-block" onClick={share}>
            <Icon name="share" size={16} /> Поделиться
          </button>
          <div className="card source-card">
            <span className="overline">Проверка данных</span>
            <a
              href={p.officialSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="row"
              style={{ fontWeight: 700, fontSize: 14 }}
            >
              Официальный источник <Icon name="external" size={14} />
            </a>
            <span className="small muted tabular">
              Проверено {fmtDate(p.checkedAt)} · перепроверяем каждые 30 дней
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}

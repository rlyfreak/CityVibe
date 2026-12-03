/* Карточка места в списках: каталог, подборки, «ещё в категории» */
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { PlaceListItemDto } from "../api/types";
import { useCategories } from "../api/queries";
import { fmtPrice, fmtDuration, fmtDate } from "../lib";
import { PlaceArt } from "./PlaceArt";
import { getAnnouncementPoster } from "./announcementPoster";
import { CategoryBadge } from "./bits";
import { Icon } from "./icons";

export function PlaceCard({
  place,
  budgetMax,
}: {
  place: PlaceListItemDto;
  budgetMax?: number | null;
}) {
  const { data: cats } = useCategories();
  const catName =
    cats?.find((c) => c.slug === place.category)?.name ?? place.category;
  const [imgFailed, setImgFailed] = useState(false);
  const poster = getAnnouncementPoster(place);
  const media = place.media[0] ?? poster?.image;
  const { pathname, search } = useLocation();

  /* Проверяем, превышает ли верхняя граница цены заданный пользователем бюджет */
  const budgetKop = budgetMax != null ? budgetMax * 100 : null;
  const showsBudgetWarning =
    budgetKop != null &&
    ((place.priceType === "RANGE" &&
      place.priceMaxKopecks != null &&
      place.priceMaxKopecks > budgetKop) ||
      place.priceType === "FROM");

  return (
    <Link
      to={`/places/${place.slug}`}
      state={{ catalogSearch: pathname === "/places" ? search : "" }}
      className="card card-hover place-card"
    >
      <div className="art">
        {media && !imgFailed ? (
          <img
            className={poster ? "announcement-poster-image" : undefined}
            src={media.url}
            alt={media.altText || place.name}
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <PlaceArt
            category={place.category}
            slug={place.slug}
            label={`Иллюстрация: ${catName}`}
          />
        )}
      </div>
      <div>
        <CategoryBadge slug={place.category} name={catName} />
        <h3>{place.name}</h3>
        <div className="place-meta tabular">
          <span className="row">
            <Icon name="wallet" size={14} /> {fmtPrice(place)}
          </span>
          <span className="row">
            <Icon name="clock" size={14} />{" "}
            {fmtDuration(place.durationMinMinutes, place.durationMaxMinutes)}
          </span>
        </div>

        {/* Предупреждение о возможном превышении бюджета */}
        {showsBudgetWarning && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              color: "var(--warning)",
              marginTop: 4,
              fontWeight: 600,
              fontSize: 11,
            }}
          >
            <Icon name="alert" size={12} />
            Возможно, потребуется больше ₽
          </div>
        )}

        {/* Стандартная маркировка для UNKNOWN */}
        {place.priceType === "UNKNOWN" && (
          <div
            className="small"
            style={{ color: "var(--muted)", marginTop: 2 }}
          >
            Цену уточняйте у заведения
          </div>
        )}

        <div className="place-addr">
          {place.address} · проверено {fmtDate(place.checkedAt)}
        </div>
      </div>
    </Link>
  );
}

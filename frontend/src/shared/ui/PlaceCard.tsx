/* Карточка места: медиа из API либо собственный плейсхолдер (§8/§23). */
import { useState } from "react";
import { Link } from "react-router-dom";
import type { PlaceListItemDto } from "../api/types";
import { useCategories } from "../api/queries";
import { fmtPrice, fmtDuration, fmtDate } from "../lib";
import { PlaceArt } from "./PlaceArt";
import { CategoryBadge } from "./bits";
import { Icon } from "./icons";

export function PlaceCard({ place }: { place: PlaceListItemDto }) {
  const { data: cats } = useCategories();
  const catName =
    cats?.find((c) => c.slug === place.category)?.name ?? place.category;
  const [imgFailed, setImgFailed] = useState(false);
  const media = place.media[0];
  const unknownPrice =
    place.priceType === "UNKNOWN" || place.priceType === "FROM";
  return (
    <Link to={`/places/${place.slug}`} className="card card-hover place-card">
      <div className="art">
        {media && !imgFailed ? (
          <img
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
        {unknownPrice && (
          <div
            className="small"
            style={{ color: "var(--muted)", marginTop: 2 }}
          >
            {place.priceType === "FROM"
              ? "верхняя граница цены неизвестна"
              : "цену уточняйте у заведения"}
          </div>
        )}
        <div className="place-addr">
          {place.address} · проверено {fmtDate(place.checkedAt)}
        </div>
      </div>
    </Link>
  );
}

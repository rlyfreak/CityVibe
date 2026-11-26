/* ============================================================
   Галерея места: одно изображение или слайдер.
   Без автопрокрутки, с клавиатурой, свайпом и счётчиком.
   ============================================================ */
import { useRef, useState } from "react";
import type { MediaDto } from "../api/types";
import { PlaceArt } from "./PlaceArt";
import { Icon } from "./icons";

export function Gallery({
  media,
  name,
  category,
  slug,
}: {
  media: MediaDto[];
  name: string;
  category: string;
  slug: string;
}) {
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const startX = useRef<number | null>(null);
  const usable = media.filter((m) => !failed[m.id]);

  if (!usable.length) {
    return (
      <div className="place-hero-art">
        <PlaceArt
          category={category}
          slug={slug}
          label={`Иллюстрация: ${name}`}
        />
      </div>
    );
  }
  const total = usable.length;
  const current = Math.min(index, total - 1);
  const go = (next: number) => setIndex((next + total) % total);

  return (
    <div
      className="gallery"
      aria-roledescription="карусель"
      aria-label={`Изображения: ${name}`}
      tabIndex={total > 1 ? 0 : -1}
      onKeyDown={(e) => {
        if (total < 2) return;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          go(current - 1);
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          go(current + 1);
        }
      }}
      onPointerDown={(e) => {
        startX.current = e.clientX;
      }}
      onPointerUp={(e) => {
        if (startX.current == null || total < 2) return;
        const dx = e.clientX - startX.current;
        if (Math.abs(dx) > 40) go(current + (dx < 0 ? 1 : -1));
        startX.current = null;
      }}
    >
      <div
        className="gallery-track"
        style={{ transform: `translateX(-${current * 100}%)` }}
      >
        {usable.map((m, i) => (
          <div className="gallery-slide" key={m.id} aria-hidden={i !== current}>
            <img
              src={m.url}
              alt={m.altText || name}
              loading={i === 0 ? "eager" : "lazy"}
              onError={() => setFailed((f) => ({ ...f, [m.id]: true }))}
            />
          </div>
        ))}
      </div>

      {total > 1 && (
        <>
          <button
            className="gallery-nav prev"
            onClick={() => go(current - 1)}
            aria-label="Предыдущее изображение"
          >
            <Icon name="chevron-left" size={20} />
          </button>
          <button
            className="gallery-nav next"
            onClick={() => go(current + 1)}
            aria-label="Следующее изображение"
          >
            <Icon name="chevron-right" size={20} />
          </button>
          <div
            className="gallery-dots"
            role="tablist"
            aria-label="Выбор изображения"
          >
            {usable.map((m, i) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={i === current}
                aria-label={`Изображение ${i + 1}`}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
          <span className="gallery-count tabular" aria-live="polite">
            {current + 1} / {total}
          </span>
        </>
      )}
    </div>
  );
}

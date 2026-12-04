import type { MediaDto, PlaceListItemDto } from "../api/types";

/* Reviewed, bundled announcement covers for the December 2026 demo.
   They are not API Media entities; never send them to revision endpoints. */
type AnnouncementPoster = {
  title: string;
  image: MediaDto;
  sourceUrl: string;
  sourceLabel: string;
};

const posters = new Map<string, AnnouncementPoster>([
  ["announcement-bgtu-open-day-2026-12-06", {
    title: "День открытых дверей БГТУ — 6 декабря",
    image: {
      id: "poster-bgtu-2026-12-06",
      url: new URL("../../assets/announcements/bgtu-open-day-2026-12-06.jpg", import.meta.url).href,
      altText: "Афиша дня открытых дверей БГТУ имени Шухова, 6 декабря 2026, 10:00",
    },
    sourceUrl: "https://media.bstu.ru/novosti/v-bgtu-im-shuhova-proydet-den-otkrytyh-dverey/13765",
    sourceLabel: "Медиапортал БГТУ им. Шухова",
  }],
  ["announcement-chay-2026-12-12", {
    title: "Фестиваль авторского «ЧАЙ» — 12 декабря",
    image: {
      id: "poster-chay-2026-12-12",
      url: new URL("../../assets/announcements/chay-2026-12-12.webp", import.meta.url).href,
      altText: "Афиша фестиваля авторского «ЧАЙ», 12 декабря, 18:00, Мануфактура",
    },
    sourceUrl: "https://morepost.ru/belgorod/event/festival-avtorskogo-chai-v-belgorode-157335",
    sourceLabel: "Афиша Мануфактуры (MorePost)",
  }],
  ["announcement-aura-show-2026-12-12", {
    title: "Аура Шоу: 100 лет музыки в кино — 12 декабря",
    image: {
      id: "poster-aura-show-2026-12-12",
      url: new URL("../../assets/announcements/aura-show-2026-12-12.webp", import.meta.url).href,
      altText: "Постер программы «Аура Шоу: 100 лет музыки в кино»",
    },
    sourceUrl: "https://morepost.ru/belgorod/event/orkestr-pri-svechakh-aura-shou-100-let-muzyki-v-kino-belgorod-106346",
    sourceLabel: "Афиша Aura Show (MorePost)",
  }],
]);

// Require BOTH the original slug and title so changing the event/date cannot
// silently attach the old cover to a new announcement. Real API media wins.
export function getAnnouncementPoster(
  place: Pick<PlaceListItemDto, "slug" | "name" | "media">,
): AnnouncementPoster | undefined {
  const poster = posters.get(place.slug);
  if (place.media.length || poster?.title !== place.name) return undefined;
  return poster;
}

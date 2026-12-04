import type { MediaDto, PlaceListItemDto } from "../api/types";

/* Reviewed, bundled editorial covers for the CityVibe demo.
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
  ["belgu-studencheskaya-campus", {
    title: "БелГУ — кампус на Студенческой",
    image: {
      id: "cover-belgu-studencheskaya-campus",
      url: new URL("../../assets/student-places/belgu-campus.webp", import.meta.url).href,
      altText: "Фасад учебного корпуса БелГУ с колоннами на Студенческой",
    },
    sourceUrl: "https://bsuedu.ru/bsu/info/structure/detail.php?IBLOCK_ID=78&ID=2274",
    sourceLabel: "НИУ «БелГУ»",
  }],
  ["bukep-sadovaya-campus", {
    title: "БУКЭП — университетский кампус",
    image: {
      id: "cover-bukep-sadovaya-campus",
      url: new URL("../../assets/student-places/bukep-campus.webp", import.meta.url).href,
      altText: "Главный вход Белгородского университета кооперации, экономики и права",
    },
    sourceUrl: "https://vuzopedia.ru/vuz/3862",
    sourceLabel: "Вузопедия — карточка БУКЭП",
  }],
  ["cmi-studencheskaya", {
    title: "Центр молодёжных инициатив (ЦМИ)",
    image: {
      id: "cover-cmi-studencheskaya",
      url: new URL("../../assets/student-places/cmi.webp", import.meta.url).href,
      altText: "Студенческий фестиваль на сцене Центра молодёжных инициатив",
    },
    sourceUrl: "https://cmi31.ru/",
    sourceLabel: "ЦМИ — официальный сайт",
  }],
  ["bgiik-korolyova-campus", {
    title: "БГИИК — творческая площадка",
    image: {
      id: "cover-bgiik-korolyova-campus",
      url: new URL("../../assets/student-places/bgiik.webp", import.meta.url).href,
      altText: "Главный вход Белгородского государственного института искусств и культуры",
    },
    sourceUrl: "https://smapse.com/belgorod-state-institute-of-arts-and-culture-bsiik/",
    sourceLabel: "SMAPSE — карточка БГИИК",
  }],
]);

// Require BOTH the original slug and title so changing the event/date cannot
// silently attach an unrelated editorial cover. Real API media wins.
export function getAnnouncementPoster(
  place: Pick<PlaceListItemDto, "slug" | "name" | "media">,
): AnnouncementPoster | undefined {
  const poster = posters.get(place.slug);
  if (place.media.length || poster?.title !== place.name) return undefined;
  return poster;
}

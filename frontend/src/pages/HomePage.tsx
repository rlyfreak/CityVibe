import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  useCategories,
  useCollections,
  useConfig,
  usePlaces,
} from "../shared/api/queries";
import {
  catMeta,
  collectionHues,
  plural,
  cityWhere,
  DEFAULT_FILTERS,
} from "../shared/lib";
import { Icon } from "../shared/ui/icons";
import { Spinner } from "../shared/ui/bits";

/* Сценарии ведут в /places с готовыми параметрами URL */
const SCENARIOS = [
  {
    label: "До 1000 ₽ · 2 часа",
    to: "/places?budget_max=1000&duration_max=120",
  },
  { label: "Бесплатно", to: "/places?budget_max=0" },
  { label: "Спокойный отдых", to: "/places?interest=quiet" },
  { label: "Творчество", to: "/places?category=creative" },
];

function HeroScene() {
  return (
    <div className="hero-scene" aria-hidden="true">
      <svg viewBox="0 0 1440 220" preserveAspectRatio="none">
        <path
          d="M0 140 Q 240 60 480 120 T 960 100 T 1440 130 V220 H0 Z"
          fill="#f2eee2"
          opacity=".14"
        />
        <path
          d="M0 170 Q 320 110 640 160 T 1440 150 V220 H0 Z"
          fill="#f2eee2"
          opacity=".26"
        />
        <path
          d="M0 200 Q 360 150 720 190 T 1440 185 V220 H0 Z"
          fill="#f2eee2"
        />
        <path
          d="M120 190 C 400 130, 800 200, 1300 150"
          fill="none"
          stroke="#df8aa7"
          strokeWidth="3"
          strokeDasharray="2 12"
          strokeLinecap="round"
        />
        <g transform="translate(1284 128)">
          <path
            d="M16 34S4 22 4 13a12 12 0 0 1 24 0c0 9-12 21-12 21z"
            fill="#df8aa7"
          />
          <circle cx="16" cy="13" r="5" fill="#2f4a91" />
        </g>
      </svg>
    </div>
  );
}

export default function HomePage() {
  const { data: config } = useConfig();
  const { data: cats } = useCategories();
  const { data: colls, isPending } = useCollections();
  const { data: catalog } = usePlaces({ ...DEFAULT_FILTERS, pageSize: 50 });
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    catalog?.items.forEach((p) => {
      m[p.category] = (m[p.category] ?? 0) + 1;
    });
    return m;
  }, [catalog]);
  const city = config?.city.name ?? "Белгороде";

  const where = cityWhere(config?.city);

  return (
    <>
      <section className="hero">
        <div className="container">
          <h1 className="rise">
            Куда сходить
            <br />в <em>{where}</em>?
          </h1>
          <p className="hero-sub rise" style={{ animationDelay: ".08s" }}>
            Выберите бюджет, время и компанию — получите несколько подходящих
            мест
          </p>
          <div className="hero-ctas rise" style={{ animationDelay: ".16s" }}>
            <Link to="/places" className="btn btn-primary">
              <Icon name="sliders" size={18} /> Подобрать место
            </Link>
            <Link to="/collections" className="btn btn-chalk">
              Подборки редакции <Icon name="arrow-right" size={16} />
            </Link>
          </div>
          <div
            className="hero-scenarios rise"
            style={{ animationDelay: ".24s" }}
          >
            <span className="overline">Быстрые сценарии</span>
            <div className="scenario-row">
              {SCENARIOS.map((s) => (
                <Link key={s.to} to={s.to} className="scenario">
                  <Icon name="spark" size={14} />
                  {s.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
        <HeroScene />
      </section>

      <div className="container">
        <section className="section" id="categories">
          <div className="section-head">
            <h2>По настроению</h2>
            <Link to="/places">Все места →</Link>
          </div>
          <div className="cat-grid">
            {(cats ?? []).map((c) => {
              const m = catMeta(c.slug);
              const n = counts[c.slug] ?? 0;
              return (
                <Link
                  key={c.id}
                  to={`/places?category=${c.slug}`}
                  className="card card-hover cat-tile"
                >
                  <span
                    className="cat-ico"
                    style={{ background: m.hue + "22", color: m.deep }}
                  >
                    <Icon name={m.icon} size={26} />
                  </span>
                  <b>{c.name}</b>
                  <span>
                    {catalog
                      ? n > 0
                        ? `${n} ${plural(n, ["место", "места", "мест"])}`
                        : "пока нет мест"
                      : "…"}{" "}
                    <Icon name="arrow-right" size={12} />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="section" id="collections">
          <div className="section-head">
            <h2>Подборки редакции</h2>
            <Link to="/collections">Все подборки →</Link>
          </div>
          {isPending ? (
            <div className="row">
              <Spinner />{" "}
              <span className="muted small">Загружаем подборки…</span>
            </div>
          ) : (
            <div className="coll-strip">
              {(colls ?? []).map((c) => (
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
                  <b>{c.title}</b>
                  <p>{c.description}</p>
                  <span>
                    {c.placeCount}{" "}
                    {plural(c.placeCount, ["место", "места", "мест"])} →
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="section" id="how">
          <div className="section-head">
            <h2>Как это работает</h2>
          </div>
          <div className="steps">
            {[
              {
                n: 1,
                t: "Задайте параметры",
                d: "Бюджет на человека, свободное время, формат компании и интересы",
              },
              {
                n: 2,
                t: "Сравните варианты",
                d: "Только проверенные места с честными ценами",
              },
              {
                n: 3,
                t: "Откройте маршрут",
                d: "Один тап — и вы в картографическом сервисе с маршрутом до адреса",
              },
            ].map((s) => (
              <div key={s.n} className="card step">
                <span className="step-num">{s.n}</span>
                <div>
                  <b>{s.t}</b>
                  <p>{s.d}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="card trust">
            <div className="row">
              <Icon name="shield" size={22} />
              <p>
                <b>Только проверенные места</b>Источник и дата проверки — в
                каждой карточке
              </p>
            </div>
            <div className="row">
              <Icon name="history" size={22} />
              <p>
                <b>Перепроверка каждые 30 дней</b>Просроченные карточки
                скрываются автоматически
              </p>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

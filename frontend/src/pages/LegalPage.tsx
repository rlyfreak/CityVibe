/* ============================================================
   Правовые страницы и канал обращений.
   Тексты короткие и по делу; юридические подробности готовит оператор.
   Обращения уходят письмом с почты пользователя — в контракте v1
   нет endpoints обращений, поэтому сайт ничего не собирает.
   ============================================================ */
import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { usePlaces } from "../shared/api/queries";
import { DEFAULT_FILTERS } from "../shared/lib";
import { Field } from "../shared/ui/bits";
import { Icon } from "../shared/ui/icons";
import { useToast } from "../shared/ui/Toasts";
import NotFoundPage from "./NotFoundPage";

/* На сайте показываем адрес оператора.
   Письмо уходит на рабочий ящик команды — без бекендера это mailto. */
const OPERATOR_EMAIL = "operator@cityvibe.example";
const INBOX_EMAIL = "aleksejseryj659@yandex.ru";

const TEXTS: Record<
  string,
  { title: string; sections: { h: string; p: string[] }[] }
> = {
  privacy: {
    title: "Персональные данные",
    sections: [
      {
        h: "Кто отвечает",
        p: [
          "Оператора данных команда определяет письменно до публичного запуска.",
        ],
      },
      {
        h: "Что собираем",
        p: [
          "Посетители не регистрируются. Для работы и защиты сайта могут обрабатываться IP-адреса — без рекламы.",
          "У команды: логин, хеш пароля, роль и журнал действий.",
          "В обращениях — только контакт для ответа и суть вопроса.",
        ],
      },
      {
        h: "Где и сколько храним",
        p: [
          "Базы данных размещаем в России. Технические логи — до 14 дней, события безопасности — до 90 дней, резервные копии — 14 дней.",
        ],
      },
      {
        h: "Ваши права",
        p: [
          "Можно запросить доступ к своим данным, исправление или удаление — через страницу «Обратная связь». Отвечаем в сроки закона.",
        ],
      },
    ],
  },
  terms: {
    title: "Условия использования",
    sections: [
      {
        h: "Что такое CityVibe",
        p: [
          "Бесплатный гид по местам отдыха Белгорода. Без рекламы и платного продвижения.",
        ],
      },
      {
        h: "Что мы не обещаем",
        p: [
          "Наличие мест, точную цену и актуальность расписания — уточняйте у заведения.",
          "Цена «от …» и «не уточнена» не участвует в строгом фильтре бюджета.",
          "Карты и сайты заведений — внешние сервисы со своими правилами.",
        ],
      },
      {
        h: "Контент",
        p: [
          "Тексты и иллюстрации свои или используем на законном основании. Нашли ошибку — напишите нам.",
        ],
      },
    ],
  },
  cookies: {
    title: "Cookies и логи",
    sections: [
      {
        h: "Посетители",
        p: [
          "Каталог не использует cookies и не собирает идентификаторы посетителей.",
        ],
      },
      {
        h: "Команда",
        p: [
          "Админка использует служебную cookie сессии и защитный токен формы. Токены не сохраняются в браузере и не пишутся в логи.",
        ],
      },
    ],
  },
  moderation: {
    title: "Модерация и подбор",
    sections: [
      {
        h: "Как место попадает в каталог",
        p: [
          "Редактор готовит карточку по официальному источнику и отправляет на проверку. Проверяет и публикует другой участник.",
          "Данные перепроверяем не реже 30 дней. Просроченные карточки скрываются.",
        ],
      },
      {
        h: "Скрытие и возврат",
        p: [
          "Опасную или недостоверную карточку снимаем сразу — из каталога, подборок и по прямой ссылке.",
          "Вернуть можно только после новой проверки и публикации одобренной версии.",
        ],
      },
      {
        h: "Как работает подбор",
        p: [
          "Это фильтры по вашим параметрам: бюджет, время, категория, компания, интересы. Профиль предпочтений мы не собираем.",
          "Между группами фильтров — «И», внутри группы — «ИЛИ». В строгий бюджет попадают только места с известной верхней ценой. Бюджет мы не расширяем сами.",
        ],
      },
      {
        h: "Жалобы",
        p: ["Через страницу «Обратная связь» или почту оператора."],
      },
    ],
  },
};

export function LegalPage() {
  const { kind = "" } = useParams();
  const text = TEXTS[kind];
  if (!text) return <NotFoundPage />;
  return (
    <div className="container">
      <article className="prose">
        <h1>{text.title}</h1>
        {text.sections.map((s) => (
          <section key={s.h}>
            <h2>{s.h}</h2>
            {s.p.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
        ))}
      </article>
    </div>
  );
}

const TOPICS = [
  "Ошибка в карточке места",
  "Жалоба на контент",
  "Вопрос о персональных данных",
  "Другое",
];

export function ContactPage() {
  const toast = useToast();
  const { data: places } = usePlaces({ ...DEFAULT_FILTERS, pageSize: 50 });
  const [topic, setTopic] = useState(TOPICS[0]);
  const [placeSlug, setPlaceSlug] = useState("");
  const [message, setMessage] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  /* Письмо собираем локально: пользователь видит текст до отправки */
  const letter = useMemo(() => {
    const place = places?.items.find((p) => p.slug === placeSlug);
    return [
      `Тема: ${topic}`,
      place ? `Место: ${place.name}` : "Место: не о конкретном месте",
      "",
      message.trim() || "— опишите ситуацию —",
      "",
      replyTo.trim()
        ? `Контакт для ответа: ${replyTo.trim()}`
        : "Контакт для ответа: не указан",
    ].join("\n");
  }, [topic, placeSlug, message, replyTo, places]);

  const validate = () => {
    const e: Record<string, string> = {};
    if (message.trim().length < 10) e.message = "Минимум 10 символов";
    if (replyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo))
      e.replyTo = "Проверьте адрес";
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const openMail = () => {
    if (!validate()) return;
    window.location.href = `mailto:${INBOX_EMAIL}?subject=${encodeURIComponent("CityVibe · " + topic)}&body=${encodeURIComponent(letter)}`;
    toast.push(
      "info",
      "Открываем почту",
      "Если клиент не настроен — скопируйте текст",
    );
  };
  const copyLetter = async () => {
    if (!validate()) return;
    try {
      await navigator.clipboard.writeText(`Кому: ${INBOX_EMAIL}\n\n${letter}`);
      toast.push("success", "Текст скопирован");
    } catch {
      toast.push("error", "Не удалось скопировать");
    }
  };

  return (
    <div className="container">
      <div className="catalog-head">
        <h1>Обратная связь</h1>
        <p className="muted small">Ошибки в карточках, жалобы и вопросы.</p>
      </div>
      <div className="contact-grid">
        <div className="card form-card">
          <Field label="Тема">
            <select
              className="input"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            >
              {TOPICS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
          {(topic === TOPICS[0] || topic === TOPICS[1]) && (
            <Field label="Место">
              <select
                className="input"
                value={placeSlug}
                onChange={(e) => setPlaceSlug(e.target.value)}
              >
                <option value="">Не о конкретном месте</option>
                {(places?.items ?? []).map((p) => (
                  <option key={p.id} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Сообщение" error={errors.message}>
            <textarea
              className="input"
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Что не так и что должно быть"
            />
          </Field>
          <Field
            label="Email для ответа (необязательно)"
            error={errors.replyTo}
          >
            <input
              className="input"
              type="email"
              value={replyTo}
              onChange={(e) => setReplyTo(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
            />
          </Field>
          <div>
            <span className="overline">Предпросмотр</span>
            <div className="letter-preview" style={{ marginTop: 6 }}>
              {letter}
            </div>
          </div>
          <div className="row wrap">
            <button className="btn btn-primary" onClick={openMail}>
              <Icon name="mail" size={16} /> Открыть письмо
            </button>
            <button className="btn btn-ghost" onClick={copyLetter}>
              <Icon name="copy" size={16} /> Скопировать
            </button>
          </div>
        </div>
        <aside className="card form-card">
          <span className="overline">Почта оператора</span>
          <a
            className="row"
            style={{ fontWeight: 700 }}
            href={`mailto:${OPERATOR_EMAIL}`}
          >
            <Icon name="mail" size={18} /> {OPERATOR_EMAIL}
          </a>
        </aside>
      </div>
    </div>
  );
}

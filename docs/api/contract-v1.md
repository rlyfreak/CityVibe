
# CityVibe API Contract v1.0

Статус: реализованный контракт v1 на интегрированном `main`,
базовая версия [`7667a42`](https://github.com/rlyfreak/CityVibe/commit/7667a4258787bc479ab768d703db6a2b4a2bcfb7) от 28.11.2026.
Техническая регрессия пройдена; полная приёмка и публичный выпуск
не подтверждены. Основание: CityVibe ТЗ v3.0, BE-01 и последующие BE/FE/QA-этапы.

## 1. Общие положения

- Архитектура: REST API.
- Базовый путь: /api/v1.
- Формат данных: JSON UTF-8.
- Именование полей: camelCase.
- Идентификаторы: UUID.
- Дата и время: ISO 8601, UTC.
- Денежные значения: целые копейки.
- Длительность: целые минуты.
- Неизвестные значения: null.
- Публичная часть не требует авторизации.
- Production использует единый origin.

Локальный адрес API:
http://localhost:5100/api/v1

## 2. Публичные endpoints

| Method | Path | Description |
|---|---|---|
| GET | /config | Конфигурация приложения |
| GET | /categories | Активные категории |
| GET | /tags | Активные теги |
| GET | /places | Каталог и фильтрация |
| GET | /places/{slug} | Карточка места |
| GET | /collections | Список подборок |
| GET | /collections/{slug} | Карточка подборки |
| GET | /media/{id} | В режиме плейсхолдеров возвращает 404 |

Все пути указаны относительно /api/v1.

## 3. Фильтрация каталога

GET /api/v1/places

| Parameter | Type | Restrictions |
|---|---|---|
| q | string | До 100 символов |
| category | string[] | Slug категорий |
| company | string[] | Slug тегов company |
| interest | string[] | Slug тегов interest |
| budget_max | integer | 0–1000000 рублей |
| duration_max | integer | 1–1440 минут |
| sort | string | name_asc, price_asc |
| page | integer | 1–1000, default 1 |
| page_size | integer | 1–50, default 20 |

Массивы передаются повторяющимися параметрами.

Пример:

GET /api/v1/places?category=culture&category=food

Правила:

- AND между группами фильтров.
- OR внутри одной группы.
- Поиск без учёта регистра.
- Сначала проверяется публичная видимость.
- Затем применяются фильтры.
- Затем сортировка и пагинация.
- Бюджет проверяется по верхней границе цены.
- Длительность проверяется по верхней границе.
- Неизвестные значения исключаются при
  соответствующем строгом фильтре.
- Фильтры не расширяются автоматически.
- Сортировка по умолчанию: name ASC, id ASC.
- price_asc: известная верхняя цена по
  возрастанию, FROM и UNKNOWN в конце,
  затем name ASC, id ASC.

## 4. Типы стоимости

| Type | Min | Max |
|---|---|---|
| FREE | 0 | 0 |
| FIXED | value | value |
| RANGE | value | value |
| FROM | value | null |
| UNKNOWN | null | null |

Для RANGE: 0 <= min <= max.
Для FIXED: min = max >= 0.
Для FROM: min >= 0.

FROM и UNKNOWN не проходят строгий
бюджетный фильтр.

Стоимость указывается на человека.

## 5. PlaceListItemDto

| Field | Type |
|---|---|
| id | UUID |
| slug | string |
| name | string |
| category | string |
| address | string |
| priceType | PriceType |
| priceMinKopecks | integer or null |
| priceMaxKopecks | integer or null |
| durationMinMinutes | integer or null |
| durationMaxMinutes | integer or null |
| checkedAt | datetime |
| media | MediaDto[] |

category содержит slug категории.

## 6. PlaceDetailsDto

Расширяет PlaceListItemDto.

| Field | Type |
|---|---|
| description | string |
| openingHours | string or null |
| tags | TagDto[] |
| ageLabel | string or null |
| officialSourceUrl | string |
| websiteUrl | string or null |
| mapUrl | string |

Формат openingHours — строка или null; frontend использует этот формат.

## 7. DictionaryItemDto

| Field | Type |
|---|---|
| id | UUID |
| slug | string |
| name | string |

CategoryDto соответствует DictionaryItemDto.

TagDto дополнительно содержит:

kind: interest или company.

## 8. MediaDto

| Field | Type |
|---|---|
| id | UUID |
| url | string |
| altText | string |

В текущем MVP выдача файлов отключена независимо от наличия публичной
связи с контентом; используется режим плейсхолдеров. Публичные места возвращают `media: []`,
подборки отображаются без обложек. Прямой запрос `GET /media/{id}` и запросы
к `/admin/media` возвращают `404 NOT_FOUND` с `Cache-Control: no-store`
при доступной квоте (при превышении лимита возможен 429).
Загрузка, импорт и привязка изображений отключены и в live, и в
локальном mock-режиме. Схема MediaDto сохраняет тип ответа для совместимости.

## 9. PagedResponse

{
  "items": [],
  "page": 1,
  "pageSize": 20,
  "total": 0
}

Пустая выдача возвращает 200 OK.

## 10. CollectionListItemDto

| Field | Type |
|---|---|
| id | UUID |
| slug | string |
| title | string |
| description | string |
| placeCount | integer |

CollectionDetailsDto дополнительно содержит:

places: PlaceListItemDto[].

Скрытые и просроченные места исключаются.
Пустые подборки не публикуются в API.

## 11. ConfigDto

{
  "city": {
    "id": "10000000-0000-0000-0000-000000000001",
    "slug": "belgorod",
    "name": "Белгород"
  },
  "features": {
    "events": false
  }
}

Афиша отключена по умолчанию.

## 12. Публичная видимость

API возвращает только действующий
опубликованный и проверенный контент.

Черновики, скрытые, архивные и просроченные
объекты недоступны по прямому URL.

Недоступный объект возвращает 404.

Ответы каталога и проверяемых медиа:
Cache-Control: no-store.

Внутренние сведения модерации, данные авторов
и доказательства проверки не выдаются
публичным API.

## 13. Ошибки

Content-Type: application/problem+json

{
  "type": "about:blank",
  "title": "Validation failed",
  "status": 400,
  "code": "VALIDATION_ERROR",
  "traceId": "example-trace-id",
  "errors": {
    "budget_max": [
      "Invalid value"
    ]
  }
}

| Status | Description |
|---|---|
| 200 | Успешный запрос |
| 400 | Некорректные параметры |
| 404 | Объект недоступен или маршрут отключён |
| 413 | Слишком большой запрос (`PAYLOAD_TOO_LARGE`) |
| 429 | Превышен лимит запросов (`RATE_LIMIT_EXCEEDED`) |
| 500 | Внутренняя ошибка |
| 503 | Сервис недоступен |

429 содержит `Retry-After` в секундах и `Cache-Control: no-store`.
Релизный gateway ограничивает тело запроса до 1 MiB; его 413 также
возвращает ProblemDetails с `PAYLOAD_TOO_LARGE` и `Cache-Control: no-store`.

## 14. Интеграция frontend

- Frontend использует согласованные DTO.
- Справочники загружаются через API.
- Null не преобразуется в ноль.
- Рубли форматируются из копеек.
- Фильтры синхронизируются с URL.
- При изменении фильтров page сбрасывается.
- Debounce поиска: 300 мс.
- Устаревшие запросы отменяются.
- Повтор запросов допускается только для безопасных GET при временных
  сбоях (до двух автоматических повторов). HTTP 4xx, включая 429, не
  повторяются автоматически при восстановлении сети; есть ручной повтор.
- При смене фильтров прежние карточки не показываются как новая выдача;
  пустой результат и ошибка имеют разные состояния.
- Mock применяет те же строгие бюджетные границы; fixtures доступны
  только в dev/mock и не входят в production.

## 15. Границы текущего контракта

Справочники, подборки, конфигурация, DTO ошибок, cookie, CSRF, ETag
и If-Match реализованы. Формальное расширение состава справочников,
фиксированный перечень sourceType, media, афиша, аналитика и рабочий
канал обращений не входят в подтверждённый Demo. Изменения контракта
вносятся через Pull Request с синхронизацией backend, frontend и тестов.

## 16. Административный API

Базовый путь: /api/v1/admin.

Административный API предназначен только
для авторизованных сотрудников CityVibe.

Регистрация посетителей отсутствует.
Публичная регистрация сотрудников отсутствует.

### Авторизация

| Method | Path | Description |
|---|---|---|
| GET | /auth/csrf | Получение CSRF-токена |
| GET | /auth/me | Текущая сессия |
| POST | /auth/login | Вход |
| POST | /auth/logout | Выход |

Используется ASP.NET Core Identity
с cookie-аутентификацией.

JWT и хранение токенов авторизации
в localStorage не используются.

### LoginRequest

{
  "username": "demo-editor",
  "password": "example-password"
}

Значения приведены только как пример DTO.

### CurrentUserDto

{
  "id": "30000000-0000-4000-8000-000000000001",
  "username": "demo-editor",
  "roles": ["Editor"]
}

Успешный login возвращает CurrentUserDto
и устанавливает cookie сессии.

GET /auth/me возвращает CurrentUserDto
либо 401 при отсутствии сессии.

Успешный logout возвращает 204 No Content.

### CSRF

GET /auth/csrf возвращает:

{
  "requestToken": "example-token"
}

Все изменяющие запросы административного
API, включая login и logout, требуют
заголовок:

X-CSRF-TOKEN: requestToken

После login и logout клиент повторно
получает CSRF-токен.

Cookie и CSRF-токены не записываются
в логи и постоянные хранилища frontend.

Frontend отправляет запросы с credentials.

## 17. Роли и полномочия

| Action | Editor | Moderator | Admin |
|---|---|---|---|
| Создание черновика | Yes | No | No |
| Редактирование черновика | Yes | No | No |
| Отправка на проверку | Yes | No | No |
| Взятие на проверку | No | Yes | No |
| Одобрение | No | Yes | No |
| Отклонение | No | Yes | No |
| Запрос исправлений | No | Yes | No |
| Публикация | No | Yes | No |
| Экстренное скрытие | No | Yes | Yes |
| Восстановление публикации | No | Yes | No |
| Управление аккаунтами | No | No | Yes |

Роли могут совмещаться только при явном
назначении, но это не отменяет ограничений
на действия с собственной ревизией.

Автор ревизии не может её одобрить
или опубликовать.

Admin не может обходить модерацию.

Frontend скрывает недоступные действия,
но сервер самостоятельно проверяет права.

QA использует тестовые аккаунты на staging.

## 18. Статусы объектов

PlaceStatus и CollectionStatus:

- ACTIVE
- SUSPENDED
- ARCHIVED

ACTIVE сам по себе не означает, что объект
опубликован и доступен посетителям.

Для публичной видимости необходима
действующая опубликованная ревизия.

## 19. Статусы ревизий

RevisionStatus:

- DRAFT
- PENDING_REVIEW
- UNDER_REVIEW
- APPROVED
- NEEDS_INFO
- REJECTED
- PUBLISHED
- SUPERSEDED

### Переходы

| Action | From | To |
|---|---|---|
| submit | DRAFT | PENDING_REVIEW |
| take | PENDING_REVIEW | UNDER_REVIEW |
| approve | UNDER_REVIEW | APPROVED |
| reject | UNDER_REVIEW | REJECTED |
| needs-info | UNDER_REVIEW | NEEDS_INFO |
| publish | APPROVED | PUBLISHED |

При публикации новой ревизии предыдущая
опубликованная ревизия становится SUPERSEDED.

После NEEDS_INFO или REJECTED редактор
создаёт новую ревизию DRAFT.

Редактировать можно только разрешённый
черновик.

Одобренные и опубликованные ревизии
не редактируются напрямую.

## 20. Административный каталог

| Method | Path | Description |
|---|---|---|
| GET | /places | Список объектов |
| POST | /places | Создание объекта и черновика |
| POST | /places/{id}/revisions | Новая ревизия |
| GET | /place-revisions/{id} | Получение ревизии |
| PUT | /place-revisions/{id} | Обновление черновика |
| POST | /places/{id}/suspend | Экстренное скрытие |
| POST | /places/{id}/restore | Восстановление |

Пути указаны относительно /api/v1/admin.

GET /places поддерживает пагинацию,
поиск и фильтр по статусу объекта.
Поиск сопоставляет подстроку без учёта регистра со slug
и названием последней ревизии.

## 21. CreatePlaceRequest

{
  "cityId": "10000000-0000-0000-0000-000000000001",
  "slug": "demo-museum",
  "revision": {
    "name": "Демонстрационный музей"
  }
}

Создание объекта одновременно создаёт
его первоначальную ревизию DRAFT.

Незаполненные поля разрешены в черновике,
если это не нарушает ограничения БД.

Перед отправкой на модерацию выполняется
проверка обязательных данных.

Сервер самостоятельно назначает:

- id;
- authorId;
- status;
- revisionNo;
- createdAt;
- version.

Передача этих полей клиентом не позволяет
изменять их серверные значения.

Успешное создание возвращает 201 Created,
Location и данные созданного объекта.
Location указывает на GET первой ревизии.
Slug уникален в пределах города.

## 22. AdminPlaceDto

{
  "id": "20000000-0000-4000-8000-000000000001",
  "cityId": "10000000-0000-0000-0000-000000000001",
  "slug": "demo-museum",
  "status": "ACTIVE",
  "publishedRevisionId": null,
  "latestRevisionId": "40000000-0000-4000-8000-000000000001",
  "latestRevisionStatus": "DRAFT",
  "createdAt": "2026-11-25T09:00:00Z",
  "etag": "\"1\""
}

etag содержит непрозрачное значение
для операций с самим объектом.

GET /places возвращает
PagedResponse<AdminPlaceDto>.

## 23. PlaceRevisionDto

{
  "id": "40000000-0000-4000-8000-000000000001",
  "placeId": "20000000-0000-4000-8000-000000000001",
  "revisionNo": 1,
  "status": "DRAFT",
  "authorId": "30000000-0000-4000-8000-000000000001",
  "name": "Демонстрационный музей",
  "description": "Синтетическое описание",
  "categoryId": "50000000-0000-4000-8000-000000000001",
  "address": "Демонстрационный адрес",
  "priceType": "RANGE",
  "priceMinKopecks": 30000,
  "priceMaxKopecks": 60000,
  "durationMinMinutes": 60,
  "durationMaxMinutes": 90,
  "openingHours": "10:00–18:00",
  "websiteUrl": null,
  "mapUrl": "https://example.com/map",
  "ageLabel": "6+",
  "checkedAt": "2026-11-25T09:00:00Z",
  "reviewDueAt": "2026-12-25T09:00:00Z",
  "tagIds": [],
  "sources": [],
  "media": []
}

Поля, необязательные на стадии черновика,
могут содержать null.

Для обновления используется отдельный
UpdatePlaceRevisionRequest, содержащий
только редактируемые поля.

Срок проверки места равен checkedAt + 30 дней.
Если checkedAt отсутствует, reviewDueAt равен null.

Дата проверки места и checkedAt каждого источника независимы.
Изменение даты проверки места не обновляет даты источников.
Для отправки на модерацию необходимо, чтобы хотя бы один официальный
HTTPS-источник был фактически проверен в пределах последних 30 дней.
До реализации хранения медиа принимается только пустой массив
media. Непустой массив возвращает 400 VALIDATION_ERROR.

id, placeId, authorId, revisionNo,
status и version клиент не изменяет.

### ContentSourceDto

{
  "id": "60000000-0000-4000-8000-000000000001",
  "sourceUrl": "https://example.com",
  "sourceType": "official",
  "checkedAt": "2026-11-25T09:00:00Z",
  "evidenceNote": "Демонстрационный источник"
}

Перечень sourceType согласуется отдельно.

Закрытые доказательства и персональные
данные не передаются через публичный API.

### RevisionMediaDto

{
  "mediaId": "70000000-0000-4000-8000-000000000001",
  "sortOrder": 0,
  "altText": "Описание изображения"
}

При отсутствии разрешённых изображений
frontend использует плейсхолдер.

## 24. Модерация

POST /place-revisions/{id}/{action}

Допустимые action:

- submit
- take
- approve
- reject
- needs-info
- publish

Пример тела запроса:

{
  "reason": "Данные проверены"
}

Для reject, needs-info, approve и publish
фиксируется причина или основание решения.

Успешная операция возвращает обновлённый
PlaceRevisionDto и новый ETag.

Для сохранения черновика mapUrl допускает null.
Для отправки места на модерацию требуется корректная HTTPS-ссылка на карту;
при отсутствии ссылки сервер возвращает 400 VALIDATION_ERROR с errors.mapUrl.
При сохранении ссылок на карту, сайт и источник символы Unicode в пути,
параметрах и фрагменте преобразуются в percent-encoding. Уже закодированные
последовательности сохраняются.

При отправке места проверяется актуальность официального источника;
при отсутствии подходящего актуального источника возвращается
400 VALIDATION_ERROR с errors.sources. Дата проверки источника
редактируется отдельно от даты проверки места.
Перед публикацией сервер повторно проверяет
актуальность данных и все условия допуска.

Публикация выполняется транзакционно.

## 25. Конкурентное редактирование

GET /place-revisions/{id}
возвращает заголовок:

ETag: "7"

PUT и переходы статусов требуют:

If-Match: "7"

ETag хранится клиентом как непрозрачная
строка, включая кавычки.

После успешного изменения сервер
возвращает новый ETag.

Ошибки:

- 428 — отсутствует If-Match.
- 412 — версия уже изменилась.
- 409 — переход статуса недопустим.

Frontend при 412 предлагает обновить
данные, а не перезаписывает изменения.

Для suspend и restore применяется ETag
самого объекта, а не его ревизии.
Создание новой ревизии также требует ETag объекта. Конкурентное создание
ревизий защищено версией объекта: устаревший fork получает 412.
В ответ сервер возвращает ETag новой ревизии и её Location.
Актуальный ETag объекта доступен в административном каталоге.

## 26. Экстренное скрытие

POST /places/{id}/suspend

{
  "reason": "Источник требует перепроверки"
}

Объект становится SUSPENDED.

После успешного действия он отсутствует:

- в публичном каталоге;
- в результатах поиска;
- в подборках;
- по прямой ссылке;
- в выдаче медиа, если отсутствует
  другая действующая публичная связь.

Действие записывается в аудит.

POST /places/{id}/restore

{
  "revisionId": "40000000-0000-4000-8000-000000000002",
  "reason": "Повторная проверка завершена"
}

Восстановление требует новой проверенной
и одобренной ревизии.

Публикация этой ревизии и восстановление ACTIVE выполняются
одной транзакцией.

Автоматическое восстановление старой
карточки не допускается.

## 27. Административные подборки

| Method | Path |
|---|---|
| GET | /collections |
| POST | /collections |
| POST | /collections/{id}/revisions |
| GET | /collection-revisions/{id} |
| PUT | /collection-revisions/{id} |
| POST | /collection-revisions/{id}/{action} |
| POST | /collections/{id}/suspend |
| POST | /collections/{id}/restore |

Для подборок используются аналогичные
статусы, ETag и правила модерации.

### CollectionRevisionDto

{
  "id": "80000000-0000-4000-8000-000000000001",
  "collectionId": "90000000-0000-4000-8000-000000000001",
  "revisionNo": 1,
  "status": "DRAFT",
  "authorId": "30000000-0000-4000-8000-000000000001",
  "title": "Демонстрационная подборка",
  "description": "Описание подборки",
  "reviewDueAt": "2026-12-25T09:00:00Z",
  "items": [
    {
      "placeId": "20000000-0000-4000-8000-000000000001",
      "position": 0
    }
  ]
}

Позиции и идентификаторы мест внутри
одной ревизии подборки уникальны.

Публичная подборка содержит только
доступные на момент запроса места.

## 28. Очередь модерации

GET /moderation/queue

Query parameters:

- entity_type: place / collection;
- status: RevisionStatus;
- page;
- page_size.

### ModerationQueueItemDto

{
  "entityType": "place",
  "entityId": "20000000-0000-4000-8000-000000000001",
  "revisionId": "40000000-0000-4000-8000-000000000001",
  "revisionNo": 1,
  "title": "Демонстрационный музей",
  "status": "PENDING_REVIEW",
  "authorId": "30000000-0000-4000-8000-000000000001",
  "submittedAt": "2026-11-25T10:00:00Z"
}

Ответ: PagedResponse<ModerationQueueItemDto>.

## 29. Журнал аудита

GET /audit

Query parameters:

- entity_type;
- entity_id;
- actor_id;
- action;
- page;
- page_size.

### AuditLogDto

{
  "id": "a0000000-0000-4000-8000-000000000001",
  "actorId": "30000000-0000-4000-8000-000000000001",
  "action": "submit",
  "entityType": "place",
  "entityId": "20000000-0000-4000-8000-000000000001",
  "revisionId": "40000000-0000-4000-8000-000000000001",
  "beforeState": "DRAFT",
  "afterState": "PENDING_REVIEW",
  "reason": null,
  "timestamp": "2026-11-25T10:00:00Z",
  "requestId": "example-request-id"
}

Ответ: PagedResponse<AuditLogDto>.

Журнал доступен только уполномоченным
сотрудникам.

Публичный доступ, изменение и удаление
записей через API не предусматриваются.

Пароли, cookies, CSRF-токены и закрытые
документы в журнал не записываются.

## 30. Административные ошибки

| HTTP | Code |
|---|---|
| 400 | VALIDATION_ERROR |
| 401 | AUTH_REQUIRED |
| 403 | ACCESS_DENIED |
| 403 | CSRF_INVALID |
| 404 | NOT_FOUND |
| 409 | INVALID_TRANSITION |
| 409 | SLUG_CONFLICT |
| 412 | VERSION_CONFLICT |
| 413 | PAYLOAD_TOO_LARGE |
| 415 | UNSUPPORTED_MEDIA_TYPE |
| 428 | PRECONDITION_REQUIRED |
| 429 | RATE_LIMIT_EXCEEDED |
| 500 | INTERNAL_ERROR |
| 503 | SERVICE_UNAVAILABLE |

Формат: application/problem+json.

Frontend обрабатывает стабильный code,
а не текст сообщения об ошибке.

Ответы 500 и 503 не раскрывают stack trace,
строки подключения и внутренние сведения.

При 429 возвращается Retry-After и Cache-Control: no-store.

## 31. Ограничения MVP

Не реализуются:

- аккаунты посетителей;
- публичная регистрация;
- отзывы;
- платежи и бронирование;
- кабинеты партнёров;
- персонализированное ранжирование;
- публичная афиша;
- поведенческая аналитика.

В текущем Demo загрузка, импорт, привязка и выдача файлов отключены;
используются плейсхолдеры. Маршруты событий и аналитики также отключены
(404 при доступной квоте). Новый функционал требует отдельной реализации
и приёмки. Страница обратной связи — информационная заглушка без формы,
почтового адреса и реальной доставки. Публичный запуск требует рабочего
контакта, утверждённой процедуры и теста доставки.

## 32. Статус реализации и верификации

Backend и frontend интегрированы. На `7667a42` прошли 260 backend
и 14 frontend-тестов (0 падений, 0 пропусков):
[Backend CI](https://github.com/rlyfreak/CityVibe/actions/runs/46173050692) · [Frontend CI](https://github.com/rlyfreak/CityVibe/actions/runs/46173103857).
Независимые проверки [QA-07](https://github.com/rlyfreak/CityVibe/issues/35#issuecomment-7242794348) и [QA-08](https://github.com/rlyfreak/CityVibe/issues/36#issuecomment-7242802803)
подтверждают локальный объём. Полная приёмка остаётся неподтверждённой
(см. [приёмку Demo](../demo-acceptance.md)).

Изменения контракта вносятся через Pull Request с обновлением
OpenAPI, DTO, dev fixtures и тестов.


## 33. Уточнения административного контракта

- Имя cookie сессии: cityvibe_session.
- CSRF-заголовок: X-CSRF-TOKEN.
- Cookie авторизации: HttpOnly, Secure,
  SameSite согласно конфигурации безопасности.
- Административные ответы: Cache-Control: no-store.
- PUT передаёт полное редактируемое состояние.
- Новая ревизия создаётся из baseRevisionId.
- Создание новой ревизии требует If-Match
  самого объекта.
- Редактировать DRAFT может только его автор
  с ролью Editor.
- reviewDueAt места рассчитывается сервером
  согласно правилам актуальности контента.
- Очередь модерации доступна Moderator.
- Аудит доступен Moderator и Admin.
- Для submit и take допускается тело {}.
- Для approve, reject, needs-info и publish
  требуется непустая причина.
- Обычный publish не восстанавливает
  SUSPENDED-объект.
- Restore публикует новую APPROVED-ревизию
  и восстанавливает ACTIVE транзакционно.
- После действий, меняющих объект, frontend
  обновляет его данные и ETag.
- Денежные значения не превышают
  Number.MAX_SAFE_INTEGER.
- sourceType пока представлен строкой;
  допустимые значения требуют согласования.

Уточнения отражают текущую реализацию. Изменение семантики sourceType
и расширение контракта требуют отдельного согласования.

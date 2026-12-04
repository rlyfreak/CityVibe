# CityVibe
CityVibe — a web platform for discovering urban places, leisure activities and personalized city experiences.

## Технологический стек

- Backend: ASP.NET Core, .NET 10 LTS
- Frontend: React 18, TypeScript, Vite 7, TanStack Query
- Database: PostgreSQL 17
- ORM: Entity Framework Core
- Testing: xUnit, ArchUnitNET, Node.js test runner
- Infrastructure: Docker Compose, Nginx (TLS, единый origin)
- CI: GitHub Actions

## Требования к окружению

- Git
- .NET 10 SDK (см. global.json)
- Docker Desktop или Docker Engine
- Docker Compose v2
- Node.js 24.18.0 и npm (версия Node.js в Frontend CI)
- PowerShell 7 для скриптов развёртывания; локальные Windows-команды ниже также используют PowerShell

## Структура проекта

- backend/CityVibe.Api — REST API
- backend/CityVibe.Tests — автоматизированные тесты
- frontend/ — клиентское приложение
- infra/ — инфраструктура и скрипты
- docs/ — документация проекта
- .github/workflows/ — автоматизированные проверки

## Единый локальный адрес (Demo / Render)

После настройки `.env` с собственным паролем запустите:

```powershell
docker compose -f compose.unified.yaml up -d --build --wait
```

Сайт, API и вход команды доступны на [http://localhost:8080](http://localhost:8080).
PostgreSQL не публикуется на хосте; миграции выполняются до запуска web.
Это отдельный Compose-проект с собственными томами, не изменяющий существующий
стенд. Для остановки используйте `docker compose -f compose.unified.yaml down`
без `-v`. Для разработки с hot reload используйте обычный запуск ниже.

[Render Demo: один Docker Web Service + Render PostgreSQL](docs/render-demo.md).
Render запускает `/app/render-start.sh`: сначала миграции, затем web.
Локальные Compose-команды сохраняют отдельный этап миграций.
Существующий HTTPS-стенд на Nginx остаётся штатным релизным и офлайн-резервом.

## Локальный запуск

### 1. Клонирование

    git clone https://github.com/rlyfreak/CityVibe.git
    cd CityVibe

### 2. Настройка окружения

Скопируйте `.env.example` в `.env`:

    Copy-Item .env.example .env

Замените POSTGRES_PASSWORD на собственный пароль.
Не добавляйте файл `.env` в Git.

### 3. Запуск PostgreSQL

    docker compose up -d --wait postgres

### 4. Настройка подключения backend

    .\infra\scripts\load-env.ps1

Скрипт формирует переменную окружения
ConnectionStrings__DefaultConnection.

Для Linux и macOS необходимо самостоятельно
задать эту переменную окружения, используя
параметры PostgreSQL из файла .env.

### 5. Восстановление зависимостей

    dotnet restore backend/CityVibe.sln --locked-mode
    dotnet tool restore

### 6. Применение миграций PostgreSQL

После настройки подключения и восстановления инструментов выполните из корня репозитория:

    dotnet tool run dotnet-ef database update --project backend/CityVibe.Api

Миграции создают таблицы и заполняют справочники. На чистой базе каталог без добавленных мест возвращает пустой список.

### 7. Запуск backend

    dotnet run --project backend/CityVibe.Api

Адрес приложения отображается в терминале. Для профиля HTTP локальный API слушает `http://localhost:5100`.

### Быстрый запуск на Windows (после настройки `.env`)

    .\infra\scripts\start-backend.ps1

Скрипт запускает PostgreSQL, настраивает подключение, восстанавливает зависимости и применяет миграции до запуска API. При ошибке любого подготовительного шага запуск прекращается. Повторный запуск не удаляет Docker Volume и применяет только отсутствующие миграции. Скрипт предназначен для локальной разработки; в production миграции выполняются отдельным этапом деплоя.

### 8. Запуск frontend (отдельный терминал)

    cd frontend
    npm ci
    $env:VITE_API_MODE = 'live'
    npm run dev

Откройте http://127.0.0.1:5173. Vite проксирует `/api` на
`http://127.0.0.1:5100`; административный вход — `/admin/login`.
На Linux/macOS используйте `VITE_API_MODE=live npm run dev`.
Без live dev-сервер использует mock и синтетические fixtures. Production
всегда работает с реальным API; mock и fixtures не входят в сборку.
Подробности — [frontend/README.md](frontend/README.md).
Для живой админки нужны отдельные служебные учётные записи; создание
описано в [инструкции выкладки](docs/release-operations.md#чистый-запуск).

## Health Checks

- GET /api/health — проверка доступности API.
- GET /api/ready — проверка подключения к PostgreSQL и отсутствия неприменённых миграций EF Core. Возвращает 503, пока хотя бы одна миграция отсутствует, и 200 после применения всех миграций. Проверка только читает историю миграций, не изменяет схему. Для production учётной записи приложения нужен доступ на чтение истории миграций.
- GET /openapi/v1.json — спецификация API
  в окружении Development.

После запуска проверьте `/api/health`, `/api/ready`, `/api/v1/config` и `/api/v1/places`: все должны вернуть HTTP 200. На новой БД `places` возвращает `total: 0` и `items: []`. Если readiness возвращает 503, проверьте лог PostgreSQL, настройки подключения и выполнение шага миграций. Не удаляйте существующую базу или volume для устранения неприменённых миграций.

## Тестирование

Все тесты, включая проверки PostgreSQL:

    .\infra\scripts\load-env.ps1
    docker compose up -d --wait postgres
    dotnet test backend/CityVibe.sln

Тесты без работающей базы данных:

    dotnet test backend/CityVibe.sln --filter "Category!=PostgreSql"

Для frontend из его каталога:

    npm ci
    npm run build
    npm test
    npm audit --omit=dev --audit-level=high

Полные CI-проверки и рекомендательный анализ — [контроль качества](docs/quality-control.md).

## Остановка PostgreSQL

    docker compose stop postgres

Для демонтажа локального Compose-проекта без удаления данных:

    docker compose down

Данные сохраняются в именованном Docker Volume. Не используйте `down -v`
для обычной остановки и не удаляйте тома других стендов.

## Публичные лимиты API и reverse proxy (OPS-02)

На одном экземпляре API действуют две квоты на IP с общей границей минутного окна Fixed Window.
Для путей под /api/v1 учитывается до 120 запросов на IP за окно. В этот лимит
входят запросы, отклонённые отдельной квотой поиска. GET /api/v1/places,
включая выдачу без q, допускает до 60 запросов на IP за то же окно.
Очереди нет. Ответ 429 содержит ProblemDetails, Retry-After в секундах и
Cache-Control: no-store. Маршруты /api/health и /api/ready вне квоты.

Настройки RateLimiting__GeneralPermitLimit и RateLimiting__SearchPermitLimit
задают квоты с указанными значениями по умолчанию. Приложение проверяет диапазоны
1–120 и 1–60 и требует, чтобы поисковая квота не превышала общую.
RateLimiting__MaxTrackedIps задаёт число отдельных IP-записей на экземпляр
за окно, от 1 до 16384, по умолчанию 16384. Сверх этого числа новые IP
делят резервные квоты без выделения отдельных записей. Записи удаляются
после окна, в том числе без новых запросов. Настройки отключения лимитера
в конфигурации приложения нет.

Для релизной конфигурации Nginx, HTTPS и доверенного прокси используйте
[инструкцию по развёртыванию и восстановлению](docs/release-operations.md).

Пользователи за общим NAT делят квоты. При отсутствии адреса соединения
запросы делят одну резервную квоту. На границе окна возможен всплеск из двух
соседних квот. Состояние хранится в памяти экземпляра и сбрасывается при
рестарте. Несколько реплик не обеспечивают одну общую квоту без ограничителя
на общем входе. IP служит ключом краткоживущего состояния и не добавляется
в публичный ответ, бизнес-таблицы и аналитику.

## Демонстрационная сборка

Demo включает публичный каталог, подборки, фильтры и карточки,
служебную панель редактора/модератора, публикацию, скрытие, восстановление
и аудит. Для показа используются синтетические данные и HTTPS.
Медиа — плейсхолдеры; афиша, аналитика и приём обращений отключены.
Контакт оператора — информационная заглушка без формы, почтового адреса
и обещания доставки. Рабочий контакт и процедура обращений обязательны
перед публичным запуском.

- [Приёмка Demo](docs/demo-acceptance.md)
- [Офлайн-резерв и сценарий показа](docs/demo-reserve.md)
- [Развёртывание, резервное копирование и восстановление](docs/release-operations.md)
- [API v1](docs/api/contract-v1.md)
- [Архитектурные тесты](docs/architecture-tests.md)
- [Контроль качества](docs/quality-control.md)
- [История QA и текущий статус](docs/qa/qa-01-be02.md)

## Правила разработки

- Не выполнять разработку непосредственно в main.
- Создавать отдельные ветки для задач.
- Вносить изменения через Pull Request.
- Проверять сборку и тесты перед слиянием.
- Не хранить пароли и токены в репозитории.
- Обновлять packages.lock.json при изменении зависимостей.

## Текущий статус

По состоянию на 28.11.2026 интегрированная сборка Demo в main: [`7667a42`](https://github.com/rlyfreak/CityVibe/commit/7667a4258787bc479ab768d703db6a2b4a2bcfb7),
с тем же деревом исходников, что и проверенный `55b479e`.
PR [#67](https://github.com/rlyfreak/CityVibe/pull/67),
[#69](https://github.com/rlyfreak/CityVibe/pull/69),
[#68](https://github.com/rlyfreak/CityVibe/pull/68) и
[#70](https://github.com/rlyfreak/CityVibe/pull/70) слиты с сохранением истории.

- **Техническая регрессия:** 260 backend-тестов с PostgreSQL и ArchUnitNET,
  14 frontend-тестов — 274/274, без падений и пропусков.
  [Backend CI](https://github.com/rlyfreak/CityVibe/actions/runs/46173050692) · [Frontend CI](https://github.com/rlyfreak/CityVibe/actions/runs/46173103857) · [независимый QA](https://github.com/rlyfreak/CityVibe/issues/35#issuecomment-7242794348).
- **Demo:** локальный HTTPS, резерв на ПК и гостевой сценарий на iPhone 12
  в Safari проверены. [Резерв](https://github.com/rlyfreak/CityVibe/issues/37#issuecomment-7242793443) · [iPhone](https://github.com/rlyfreak/CityVibe/issues/36#issuecomment-7243091032).
- **Не подтверждено:** Android, фактический внешний маршрут, сетевой
  контроль с третьего устройства, пилот, целевая внешняя площадка,
  офлайн-репетиция на ноутбуке показа и командный Go/No-Go.
- **Публичный релиз:** не выполнен; рабочий контакт и доставка не приняты.
  Тег `v0.1.0-rc.1` отсутствует. Закрытие GitHub-задачи не заменяет
  подтверждение критериев приёмки.

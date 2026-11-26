# CityVibe
CityVibe — a web platform for discovering urban places, leisure activities and personalized city experiences.

## Технологический стек

- Backend: ASP.NET Core, .NET 10 LTS
- Frontend: React, TypeScript, Vite (в разработке)
- Database: PostgreSQL 17
- ORM: Entity Framework Core
- Testing: xUnit
- Infrastructure: Docker Compose
- CI: GitHub Actions

## Требования к окружению

- Git
- .NET 10 SDK (см. global.json)
- Docker Desktop или Docker Engine
- Docker Compose v2
- PowerShell для локальных скриптов Windows

## Структура проекта

- backend/CityVibe.Api — REST API
- backend/CityVibe.Tests — автоматизированные тесты
- frontend/ — клиентское приложение
- infra/ — инфраструктура и скрипты
- docs/ — документация проекта
- .github/workflows/ — автоматизированные проверки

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

Адрес приложения отображается в терминале.

### Быстрый запуск на Windows (после настройки `.env`)

    .\infra\scripts\start-backend.ps1

Скрипт запускает PostgreSQL, настраивает подключение, восстанавливает зависимости и применяет миграции до запуска API. При ошибке любого подготовительного шага запуск прекращается. Повторный запуск не удаляет Docker Volume и применяет только отсутствующие миграции. Скрипт предназначен для локальной разработки; в production миграции выполняются отдельным этапом деплоя.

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

## Остановка PostgreSQL

    docker compose down

Данные сохраняются в Docker Volume.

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

В репозитории пока нет production-конфигурации Nginx. Для OPS-02 необходимо
указать фактические адреса непосредственных доверенных proxy в
ReverseProxy__KnownProxies__0, ReverseProxy__KnownProxies__1 и далее.
При пустом списке API использует адрес транспортного соединения. Приложение
обрабатывает один переход X-Forwarded-For и только от указанного peer. На
proxy нужно отбросить входящий X-Forwarded-For и сформировать значение из
проверенного адреса клиента. Прямой доступ клиентов к Kestrel следует закрыть
сетевыми правилами. Автоматический режим ASPNETCORE_FORWARDEDHEADERS_ENABLED
должен быть выключен. Поведение проверяют через фактический production proxy.

Пользователи за общим NAT делят квоты. При отсутствии адреса соединения
запросы делят одну резервную квоту. На границе окна возможен всплеск из двух
соседних квот. Состояние хранится в памяти экземпляра и сбрасывается при
рестарте. Несколько реплик не обеспечивают одну общую квоту без ограничителя
на общем входе. IP служит ключом краткоживущего состояния и не добавляется
в публичный ответ, бизнес-таблицы и аналитику.

## Правила разработки

- Не выполнять разработку непосредственно в main.
- Создавать отдельные ветки для задач.
- Вносить изменения через Pull Request.
- Проверять сборку и тесты перед слиянием.
- Не хранить пароли и токены в репозитории.
- Обновлять packages.lock.json при изменении зависимостей.

## Текущий статус

MVP находится в активной разработке.

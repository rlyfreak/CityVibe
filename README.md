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

### 6. Запуск backend

    dotnet run --project backend/CityVibe.Api

Адрес приложения отображается в терминале.

## Health Checks

- GET /api/health — проверка доступности API.
- GET /api/ready — проверка подключения к PostgreSQL.
- GET /openapi/v1.json — спецификация API
  в окружении Development.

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

## Правила разработки

- Не выполнять разработку непосредственно в main.
- Создавать отдельные ветки для задач.
- Вносить изменения через Pull Request.
- Проверять сборку и тесты перед слиянием.
- Не хранить пароли и токены в репозитории.
- Обновлять packages.lock.json при изменении зависимостей.

## Текущий статус

MVP находится в активной разработке.

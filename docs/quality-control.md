# Контроль качества CityVibe

## Проверки в GitHub Actions

Существующая задача `Build and test backend` обязательна для workflow.
Она восстанавливает NuGet-зависимости в locked mode с проверкой уязвимостей,
собирает решение в Release, запускает все xUnit-тесты через `dotnet test`,
проверяет Docker Compose и восстанавливает локальный `dotnet-ef`. После штатного прогона тестов smoke запускает собранный API на чистой PostgreSQL CI, проверяет readiness 503, применяет миграции через `dotnet-ef` и проверяет readiness, конфигурацию и пустой каталог (200).
PostgreSQL работает как сервис задачи. Тесты ArchUnitNET выполняются внутри
общего `dotnet test` без фильтра по категориям. Текущие модули активируют все
правила. Условия запуска указаны в [описании архитектурных тестов](architecture-tests.md).

Задача `Backend quality (advisory)` работает параллельно в том же workflow.
Она использует Node.js 24.11.1, .NET SDK из `global.json`, восстанавливает
NuGet-пакеты в locked mode, устанавливает `aislop` 0.23.0,
`JetBrains.ReSharper.GlobalTools` 2026.3.0.2 и `roslynator.dotnet.cli`
1.0.1. Roslynator включён в `.aislop/config.yml`, поэтому его наличие
проверяется до сканирования. Задача запускает полный `aislop ci` с порогом
`ci.failBelow: 70` и помещает статус подготовки, установки и анализа в
GitHub Step Summary. JSON сканирования остаётся в журнале задачи и во
временном каталоге runner. Результат задачи пока не блокирует workflow.

Задача качества не получает строку подключения к PostgreSQL. Рабочие
задания получают только `contents: read`, а checkout не сохраняет
учётные данные для команд в репозитории. Телеметрия и история `aislop`
выключены переменными окружения. Команды публикации результатов не
выполняются. Архитектурный движок `aislop` выключен в конфигурации,
поскольку границы backend проверяет ArchUnitNET.

### Frontend CI

`Build, test and audit frontend` использует Node.js 24.18.0,
`npm ci`, `npm run build` (TypeScript и Vite), `npm test`
и `npm audit --omit=dev --audit-level=high`. Даже с
`VITE_API_MODE=mock` production-артефакт обязан содержать
`dist/brand/logo-round.png`, не содержать `dist/fixtures`
и маркер реализации mock в `dist/assets`. Workflow запускается
при изменениях `frontend/**` или собственной конфигурации, а также
вручную. Backend CI запускается на каждом PR в main и push в main.

### Проверенная интеграция — 28.11.2026

| Проверка | Результат | Доказательство |
|---|---|---|
| Backend Release, PostgreSQL 17, ArchUnitNET | 260 прошло, 0 упало, 0 пропущено | [Backend CI на 7667a42](https://github.com/rlyfreak/CityVibe/actions/runs/46173050692) |
| Frontend build, tests, production audit | 14 прошло, 0 упало, 0 пропущено | [Frontend CI на 7667a42](https://github.com/rlyfreak/CityVibe/actions/runs/46173103857) |
| aislop (advisory) | 74/100, порог 70; 149 предупреждений, 0 ошибок на проверенном кандидате | [QA-07 на 55b479e](https://github.com/rlyfreak/CityVibe/issues/35#issuecomment-7242794348) |
| Локальный live/HTTPS, CSP и резерв | Pass в выполненном объёме | [QA-08](https://github.com/rlyfreak/CityVibe/issues/36#issuecomment-7242802803) · [QA-09](https://github.com/rlyfreak/CityVibe/issues/37#issuecomment-7242793443) |

Итоговый merge-коммит `7667a42` сохранил дерево проверенного
`55b479e`. 274 успешных автотеста не заменяют полную физическую,
эксплуатационную и командную приёмку. Оставшиеся проверки перечислены
в [Demo acceptance](demo-acceptance.md).

## Локальное воспроизведение

Установите версии инструментов, указанные выше, и SDK из `global.json`.
Для полного прогона тестов настройте `ConnectionStrings__DefaultConnection`
через `infra/scripts/load-env.ps1` и запустите PostgreSQL:

```powershell
docker compose up -d --wait postgres
. .\infra\scripts\load-env.ps1
dotnet restore backend/CityVibe.sln --locked-mode
dotnet build backend/CityVibe.sln
dotnet test backend/CityVibe.sln
$env:AISLOP_NO_TELEMETRY = '1'
$env:AISLOP_NO_HISTORY = '1'
aislop ci
aislop scan -d
git diff --check
```

Для проверки задачи качества без PostgreSQL достаточно locked restore и
`aislop ci`. `aislop scan -d` выводит подробности для локального разбора,
а `aislop ci` возвращает машинный JSON и код выхода согласно порогу 70.

Ошибка установки инструмента, отсутствие корректного JSON и пропущенный
движок означают неполный анализ. Ненулевой код `aislop ci` может означать
результат ниже порога, диагностическую ошибку или сбой выполнения.
Проверяйте JSON и журнал соответствующего шага. Статус `SKIP` у теста
ArchUnitNET означает, что необходимой production-области пока нет.
Его нельзя засчитывать как проверку соответствующего ограничения.

Для frontend из каталога `frontend`:

    npm ci
    npm run build
    npm test
    npm audit --omit=dev --audit-level=high

## Перевод в обязательный quality gate

До снятия `continue-on-error` подтвердите работу всех установленных
анализаторов на удалённом runner, отсутствие непредвиденных пропусков,
корректность JSON-отчёта и повторяемость результата на PR. Разберите
фактические замечания и сбои установки, затем согласуйте блокирующий
статус с командой. Существующий порог 70 и отключённый архитектурный
движок `aislop` сохраняются. Проверяйте, что все архитектурные правила
выполняются в полном прогоне тестов.

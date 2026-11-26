# Контроль качества CityVibe

## Проверки в GitHub Actions

Существующая задача `Build and test backend` обязательна для workflow.
Она восстанавливает NuGet-зависимости в locked mode с проверкой уязвимостей,
собирает решение в Release, запускает все xUnit-тесты через `dotnet test`,
проверяет Docker Compose и восстанавливает локальный `dotnet-ef`. После штатного прогона тестов smoke запускает собранный API на чистой PostgreSQL CI, проверяет readiness 503, применяет миграции через `dotnet-ef` и проверяет readiness, конфигурацию и пустой каталог (200).
PostgreSQL работает как сервис задачи. Тесты ArchUnitNET выполняются внутри
общего `dotnet test` без фильтра по категориям. Пока в `Common` и `Features`
нет production-типов, четыре архитектурных теста показывают `SKIP`.
Причины и условия их включения указаны в [описании архитектурных тестов](architecture-tests.md).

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

## Перевод в обязательный quality gate

До снятия `continue-on-error` подтвердите работу всех установленных
анализаторов на удалённом runner, отсутствие непредвиденных пропусков,
корректность JSON-отчёта и повторяемость результата на PR. Разберите
фактические замечания и сбои установки, затем согласуйте блокирующий
статус с командой. Существующий порог 70 и отключённый архитектурный
движок `aislop` сохраняются. Четыре отложенных правила ArchUnitNET
должны включиться при появлении соответствующих production-типов.

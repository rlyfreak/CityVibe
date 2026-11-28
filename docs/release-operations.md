# Развёртывание и восстановление CityVibe

Стек запускается на Docker Engine с Linux-контейнерами и Compose v2. Команды ниже рассчитаны на PowerShell 7 на Windows и Linux. Все команды выполняются из корня репозитория. PostgreSQL и Kestrel доступны только внутри Docker.

## Сборка и настройки

```powershell
docker build -f backend/CityVibe.Api/Dockerfile -t cityvibe-api:<commit> .
docker build -f frontend/Dockerfile -t cityvibe-gateway:<commit> .
```

Для выпуска закрепите digest базовых образов в build args `DOTNET_SDK_IMAGE`, `DOTNET_RUNTIME_IMAGE`, `NODE_IMAGE`, `NGINX_IMAGE` и `CITYVIBE_POSTGRES_IMAGE`. Запишите commit, платформу и идентификаторы либо digest итоговых образов. На релизном хосте используйте утверждённые образы. Внутренний nginx слушает TLS на 8443.

Создайте отдельный каталог конфигурации вне Git. Ограничьте права ACL или `chmod 700` для каталога и `chmod 600` для файлов. В `release.compose.env` укажите абсолютные пути к двум env-файлам и каталогу с `fullchain.pem` и `privkey.pem`:

```dotenv
CITYVIBE_API_IMAGE=cityvibe-api:<commit>
CITYVIBE_GATEWAY_IMAGE=cityvibe-gateway:<commit>
CITYVIBE_TLS_DIR=/secure/cityvibe/tls
CITYVIBE_API_ENV_FILE=/secure/cityvibe/api.env
CITYVIBE_POSTGRES_ENV_FILE=/secure/cityvibe/postgres.env
CITYVIBE_ALLOWED_HOSTS=localhost
CITYVIBE_BIND=127.0.0.1
CITYVIBE_HTTPS_PORT=8443
CITYVIBE_PROXY_SUBNET=172.31.245.0/28
CITYVIBE_PROXY_IP=172.31.245.14
```

В `postgres.env` задайте `POSTGRES_DB`, `POSTGRES_USER` и случайный `POSTGRES_PASSWORD`. В `api.env` задайте `ConnectionStrings__DefaultConnection` со значениями этих полей и `Host=postgres`. В `release.compose.env` задайте `CITYVIBE_ALLOWED_HOSTS` по фактическому имени хоста без порта. Доступ к Docker даёт доступ к параметрам контейнеров. Ограничьте его операторами. Для отдельной копии выберите другое имя проекта, свободный порт, непересекающуюся подсеть и IP из неё. Стенд по умолчанию доступен через loopback. Для согласованного внешнего хоста настройте адрес привязки, firewall и доверенный TLS-сертификат.

Для штатной выкладки есть единая команда:

```powershell
./infra/scripts/deploy-release.ps1 -Project cityvibe-stage -EnvFile /secure/cityvibe/release.compose.env -BaseUrl https://localhost:8443 -CaCertificate /secure/cityvibe/tls/fullchain.pem
```

При обновлении существующей базы дополнительно передайте `-BackupArchive /secure/backups/cityvibe-before-update.dump`. Обновление запускайте после загрузки утверждённых образов. Если миграция не пройдёт, API останется остановленным.

## Чистый запуск

```powershell
$project = 'cityvibe-stage'
$envFile = '/secure/cityvibe/release.compose.env'
$compose = @('compose', '-p', $project, '--env-file', $envFile, '-f', 'compose.release.yaml')
docker @compose config --quiet
docker @compose up -d --wait postgres
docker @compose run --rm --no-deps migrate
docker @compose up -d api gateway
./infra/scripts/smoke-release.ps1 https://localhost:8443 -CaCertificate /secure/cityvibe/tls/fullchain.pem
```

Переходите к следующему шагу только при коде выхода 0. Для CA, уже доверенного ОС, опустите `-CaCertificate`. Для первичного наполнения создайте раздельные учётные записи `docker @compose exec api dotnet CityVibe.Api.dll provision-staff <user> <Editor|Moderator|Admin>` и введите пароль интерактивно. На чистом стенде каталог пуст до публикации. Для конкурсного стенда используйте синтетические места и подборки. Храните том ключей Data Protection с ограниченным доступом. При создании нового тома пользовательские сессии потребуется открыть заново.

## Обновление и откат

Сохраните предыдущие ссылки на образы и конфигурацию. В согласованное окно остановите API, сделайте проверенную копию, поменяйте ссылки на образы и примените миграции. Если миграция завершилась ошибкой, держите API остановленным до проверки фактической истории миграций. При успехе запустите API и gateway и выполните smoke. Проверьте историю миграций и ранее опубликованные объекты.

```powershell
docker @compose stop api
./infra/scripts/database-release.ps1 backup $project $envFile /secure/backups/cityvibe-before-update.dump
docker @compose run --rm --no-deps migrate
docker @compose up -d api gateway
```

Для отката образов верните проверенные предыдущие ссылки в env-файле и повторите запуск и smoke только после проверки совместимости старого приложения с текущей схемой. Если схема несовместима, разверните отдельный проект с прежними образами, восстановите копию и проверьте его перед переключением трафика. Зафиксируйте интервал данных между созданием копии и переключением. Сохраните предыдущую базу для разбора.

## Проверка восстановления

Сохраните dump и файл `.sha256` в защищённом каталоге. Для репетиции используйте отдельный пустой проект с тем же PostgreSQL 17, другими паролем, портом и подсетью. Инструмент проверяет SHA-256 и чтение оглавления архива. Restore выполняется в одной транзакции и останавливается при ошибке.

```powershell
$restoreProject = 'cityvibe-stage-restore'
$restoreEnvFile = '/secure/cityvibe/restore.compose.env'
$restore = @('compose', '-p', $restoreProject, '--env-file', $restoreEnvFile, '-f', 'compose.release.yaml')
docker @restore up -d --wait postgres
./infra/scripts/database-release.ps1 restore $restoreProject $restoreEnvFile /secure/backups/cityvibe-before-update.dump
docker @restore run --rm --no-deps migrate
docker @restore up -d api gateway
./infra/scripts/smoke-release.ps1 https://localhost:8444 -CaCertificate /secure/cityvibe/tls/fullchain.pem
```

Сравните историю миграций, контрольные строки и карточки. Измерьте время от старта восстановления до успешного smoke отдельно от времени выполнения `pg_restore`. Для регулярной эксплуатации настройте ежедневное расписание, копирование в отдельное шифрованное хранилище и ротацию 14 дней после подтверждения площадки. Для офлайн-резерва на отдельной машине заранее выполните `docker image save` для трёх закреплённых образов, `docker image load` на резерве и проверку запуска с отключённым внешним интернетом.

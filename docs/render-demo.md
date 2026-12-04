# CityVibe: единый origin и Render Demo

## Архитектура

Корневой `Dockerfile` собирает React/Vite в production, публикует ASP.NET Core
и копирует `dist` в `wwwroot`. В браузере один origin: `/` и SPA-маршруты —
фронтенд, `/api/v1/*` — реальный API. Фикстуры, Swagger и OpenAPI недоступны.
Отсутствующие API-ресурсы и статические файлы не возвращают HTML SPA.
Существующие Dockerfile, Nginx, release Compose и dev hot reload сохранены.

## Локальная репетиция

1. Создайте `.env` из `.env.example` (если ещё нет) и задайте собственный пароль.
2. Выполните из корня:

   ```powershell
   docker compose -f compose.unified.yaml up -d --build --wait
   ```

3. Откройте http://localhost:8080 и проверьте /api/health, /api/ready,
   /api/v1/config, /api/v1/places, /admin/login.
   Для другого порта задайте CITYVIBE_WEB_PORT в .env.
4. Создайте служебную учётную запись в интерактивном терминале:

   ```powershell
   docker compose -f compose.unified.yaml exec web dotnet CityVibe.Api.dll provision-staff demo-editor Editor
   ```

5. Для остановки: `docker compose -f compose.unified.yaml down` (без -v).

HTTP Development используется только для локального loopback; не публикуйте
этот порт в LAN или интернете. В облаке cookie Secure/SameSite и CSRF остаются
production-политиками. Проект cityvibe-unified изолирован от прежнего
cityvibe и релизных проектов, у него собственные postgres_data и key_ring.
На чистой базе каталог пуст; существующие записи не импортируются автоматически.
Перед обновлением непустой базы сохраните проверенный dump; остановите web,
примените миграции, затем снова запустите web. Не очищайте тома.

## Развёртывание временного Demo на Render

Только синтетические данные! Не production. Используйте Free Web Service,
Free Render Postgres 17, оба в Frankfurt. Проверяйте стоимость перед созданием.
Blueprint создаёт ресурсы, связывает DATABASE_URL (внутренний URI, Npgsql
преобразует его в строку подключения с SSL Require) и закрывает публичный
доступ к PostgreSQL. На платном тарифе нельзя использовать данную модель
доверия прокси без новой проверки.

1. После прохождения CI и согласования Demo в Render Dashboard выберите
   New → Blueprint, подключите rlyfreak/CityVibe и проверенную ветку.
   Путь Blueprint: render.yaml.
2. Проверьте два ресурса: cityvibe-demo (Docker Free Web Service) и
   cityvibe-demo-db (Free Postgres 17). Не выбирайте платные планы.
3. Подтвердите создание. Render назначает домен *.onrender.com и HTTPS,
   приложение слушает HTTP 0.0.0.0:$PORT внутри контейнера.
   Blueprint задаёт единственный исполняемый файл `/app/render-start.sh`,
   включённый в образ с правом исполнения. Скрипт выполняет существующий
   CLI migrate, затем через exec запускает web только при успешной миграции.
   Это исключает интерпретацию составной строки с `&&` как имени команды. Это исключение для
   одноэкземплярного Demo Free, где pre-deploy недоступен. Не переносите этот
   режим на production; там миграции отдельным этапом. Автодеплой отключён:
   обновляйте вручную после резервного копирования и проверок.
   Для уже созданной неудачной выкладки сначала синхронизируйте Blueprint
   с исправленным `render.yaml` (Manual sync), при необходимости запустите
   Manual Deploy → Deploy latest commit. Не пересоздавайте базу.
4. Проверьте readiness и фактический внешний HTTPS:

   ```powershell
   ./infra/scripts/smoke-release.ps1 https://<фактический-хост>.onrender.com
   ```

   Дополнительно проверьте /api/v1/does-not-exist (404 ProblemDetails, не HTML),
   /assets/nonexistent.js (404), /openapi/v1.json (404),
   /admin/login после обновления страницы, cookies Secure, получение CSRF,
   вход, изменение записи, выход и отказ неавторизованной записи.
   Проверьте лимиты с независимых сетей и невозможность обойти квоту с
   подменёнными X-Forwarded-For и CF-Connecting-IP. Проверка на локальном
   стенде не заменяет реальный Render smoke.

## Наполнение каталога и доступ команды

Миграции создают только схему и справочники. Для наполнения синтетическими
объектами и provision-staff на Free (у него нет SSH) используйте доверенную
локальную машину. Открывать базу всем адресам нельзя. При необходимости
временно добавьте только свой IP /32 (IPv6 /128) в DB IP allow list, используйте
внешний hostname и отдельную строку Npgsql с SSL Mode=VerifyFull;
после операции немедленно удалите временное правило.
На локальном ПК с собранным образом передайте
ConnectionStrings__DefaultConnection через переменную окружения (без
пароля в аргументах, истории или Git) и выполните:

```powershell
docker run --rm -it -e ConnectionStrings__DefaultConnection cityvibe-unified:local dotnet CityVibe.Api.dll provision-staff demo-editor Editor
```

Пароль вводится интерактивно. После работы удалите локальную переменную
окружения. Для добавления места используйте обычную админку и модерацию.
При переносе предыдущего проверенного dump используйте отдельную пустую
целевую базу и существующие правила backup/restore, без очистки текущей базы.
Не копируйте реальные персональные данные и действующие учётные записи в Demo.

## Ограничения и безопасность

- Режим Hosting:RenderFreeEdge включается явно только для Free Web Services,
  которые не принимают private network ingress. Render перенаправляет HTTP
  на HTTPS; Cloudflare перезаписывает CF-Connecting-IP. В этом режиме IP
  берётся только из одного корректного CF-Connecting-IP, X-Forwarded-For
  и X-Forwarded-Proto от клиента не используются. При отсутствии edge
  заголовка разрешены только health/readiness. AllowedHosts задан фактическим
  onrender.com доменом. Не добавляйте custom domain и не переходите на paid
  без отдельной настройки доверенной цепочки прокси и AllowedHosts.
- Ключи Data Protection на Free непостоянны; после перезапуска/сна нужно
  повторить вход и CSRF. Локально ключи находятся в именованном томе.
- Free засыпает после 15 минут простоя, пробуждение занимает около минуты.
  Free PostgreSQL ограничен 1 GB, истекает через 30 дней и не имеет
  автоматических backups. До защиты проверьте холодный старт и держите
  прежний локальный HTTPS/офлайн-резерв.
- Отсутствие публичного продукта и рабочий контакт оператора остаются
  релизными блокерами. Demo не превращается в production из-за доступной
  ссылки. Не открывайте Render до согласования конкурсного показа.
- Опорная документация:
  [Web services](https://render.com/docs/web-services),
  [Free](https://render.com/docs/free),
  [Blueprint](https://render.com/docs/blueprint-spec),
  [Postgres](https://render.com/docs/postgresql-creating-connecting),
  [Private network](https://render.com/docs/private-network),
  [CF-Connecting-IP](https://render.com/articles/host-pocketbase-on-render).

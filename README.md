# Afterglow v0.2 Connected

**Your own corner of the internet.**

Личное пространство для музыкального вкуса и самовыражения. Одна кодовая база работает как сайт и Telegram Mini App.

## Возможности

- Вход из Telegram Mini App, облачный профиль с аватаром, обложкой, фоном и музыкальной коллекцией.
- Четыре темы, предпросмотр, выбор трека дня, сортировка музыки и настройки видимости.
- Обновляемые веб-ссылки, открытие профиля через Telegram и поиск публичных профилей.
- Приватность, экспорт JSON, удаление аккаунта и добровольный перенос из v0.1.
- Обычный браузер открывает публичные страницы. Редактор аккаунта доступен внутри Telegram.

## Запуск

Понадобятся Node.js 24 с npm и Git. В папке проекта выполните:

```sh
npm ci
npm run dev
```

Откройте [localhost:5173/afterglow/](http://localhost:5173/afterglow/). Для Homebrew-пакета `node@24`, если команда `npm` пока недоступна, выполните `export PATH="$(brew --prefix node@24)/bin:$PATH"` в текущем терминале.

```sh
npm run lint
npm run typecheck
npm run test
npm run build
npm run preview
```

Для браузерных проверок запустите предпросмотр сборки и в другом терминале задайте `AFTERGLOW_CHROME` с путём к установленному Chrome, затем выполните `npm run test:browser`. Для проверки опубликованного сайта укажите его URL в `AFTERGLOW_URL`.

Сборка находится в `dist/`. Предпросмотр сборки по умолчанию открывается на [localhost:4173/afterglow/](http://localhost:4173/afterglow/).

## Стек и структура

React, Vite, TypeScript, Tailwind CSS, Motion, Lucide React, Zod, LocalStorage, IndexedDB, Telegram Web App API и GitHub Actions. Шрифты и демонстрационные иллюстрации доступны локально. Лицензии шрифтов включены в сборку ([Manrope](public/licenses/manrope.txt), [Space Mono](public/licenses/space-mono.txt)).

| Путь | Назначение |
| --- | --- |
| `src/pages`, `src/components` | Экраны и общие компоненты |
| `src/features`, `src/themes` | Профиль, коллекция, редактор и темы |
| `src/services`, `src/hooks` | Хранилище, изображения, Telegram и маршруты |
| `src/types`, `src/utils`, `src/assets` | Модели данных, валидация и локальные ресурсы |
| `tests` | Модульные тесты |
| `.github/workflows/deploy.yml` | Проверки, сборка и публикация |

## Настройка облачного проекта

1. Создайте проект Supabase на тарифе Free. В его панели **Connect** скопируйте URL и publishable key.
2. Скопируйте `.env.example` в локальный `.env.local`. Заполните `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` и `VITE_TELEGRAM_BOT_USERNAME`. Все `VITE_*` значения доступны в браузере.
3. Из терминала выполните `npx supabase login`, затем `npx supabase link --project-ref <project-ref>`. Используйте локальный тестовый стек или отдельный тестовый проект перед применением в рабочей базе.
4. Сопоставьте настройки Supabase Auth с `supabase/config.toml`. Для Afterglow отключите самостоятельную регистрацию пользователей в Auth. Сервер создаёт аккаунты через административный API.
5. Прочитайте SQL в `supabase/migrations/`. Просмотрите план через `npx supabase db push --remote --dry-run` и примените через `npx supabase db push --remote` после согласования. Миграции создают приватный бакет `afterglow-images`, ограничения размера и правила RLS.

В **Edge Functions → Secrets** задайте `TELEGRAM_BOT_TOKEN` из BotFather и `TELEGRAM_IDENTITY_SECRET` как случайную строку с длиной не менее 32 символов. Сохраните резервную копию секрета в менеджере паролей. После запуска используйте прежнее значение при смене токена бота. При необходимости задайте `AFTERGLOW_ALLOWED_ORIGINS` списком HTTPS-источников через запятую. По умолчанию разрешён `https://justlisty.github.io`. Для локальных функций добавьте нужный localhost в тестовом окружении.

```sh
npx supabase functions deploy telegram-session --use-api
npx supabase functions deploy profile-media --use-api
npx supabase functions deploy delete-account --use-api
```

Проверьте, что параметры `verify_jwt` из конфигурации применились. Эти функции сами проверяют подлинность Telegram или сессию Supabase в зависимости от операции. [Справка Supabase](https://supabase.com/docs/guides/functions/function-configuration) · [Telegram Mini Apps](https://core.telegram.org/bots/webapps)

## Архитектура

`ConnectedApp` использует прежние компоненты профиля и коллекции. `src/services/cloud.ts` управляет сессией и обращается к SQL-функциям. Сохранение профиля, настроек, музыки и ссылок происходит одной транзакцией. Номер редакции защищает от незаметной перезаписи данных с другого устройства. `ProfileRepository` читает локальные данные v0.1 для импорта.

В приватной схеме хранится сопоставление Telegram ID с UUID Supabase Auth. Публичные SQL-функции формируют страницы без данных аккаунта и скрытых музыкальных блоков. Изображения лежат в приватном бакете, а временные ссылки подписываются для разрешённых изображений. Подробности в [SECURITY.md](SECURITY.md).

**Рабочее окружение v0.2.0.** Первые две миграции применены в SQL Editor одной транзакцией и записаны в историю миграций проекта. Три функции развернуты через редактор Supabase из этих же исходников. Для следующих обновлений используйте CLI после подключения к проекту и сверки истории.

## Telegram

Для существующего [@AfterglowMiniAppBot](https://t.me/AfterglowMiniAppBot) в BotFather используется **Mini Apps → Main App** с адресом `https://justlisty.github.io/afterglow/`. После деплоя откройте Mini App из профиля бота. Прямая ссылка имеет вид `https://t.me/AfterglowMiniAppBot?startapp=profile_username`. Она открывает страницу профиля, а право доступа определяется отдельно.

## Публикация и обновление

1. В GitHub **Settings → Secrets and variables → Actions → Variables** добавьте `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` и `VITE_TELEGRAM_BOT_USERNAME`.
2. Проверяйте изменения в ветке и тестовом Supabase. После одобрения сначала примените совместимые миграции и обновите Edge Functions. Проверьте серверные функции перед объединением с `main`.
3. GitHub Actions запускает проверки, собирает и публикует `/afterglow/` при обновлении `main`. Проверьте Actions, сайт, публичную ссылку в обычном браузере и вход в настоящем Telegram на двух тестовых аккаунтах.
4. Для отката frontend создайте новый коммит с возвратом проверенного состояния или повторно разверните проверенную сборку. Миграции добавляют отдельные объекты. При сбое сначала остановите выпуск frontend и восстановите предыдущую версию функций. Изменение уже применённой схемы выполняйте новой проверенной миграцией; существующие облачные данные сохраняйте.

## Восстановление на другом компьютере

Установите Git и Node.js 24, выполните `git clone https://github.com/JustListy/afterglow.git` и `npm ci`. Восстановите публичную конфигурацию из панели Supabase. Для администрирования используйте отдельный вход в CLI. Секреты восстановите в Edge Functions из менеджера паролей.

## Ограничения

- Профиль приватен до включения публичности. После её отключения ранее выданные подписанные ссылки могут работать до двух минут.
- Никнейм можно изменить. Ссылки со старым никнеймом могут перестать работать. Старые ссылки v0.1 с данными во фрагменте открываются как снимки.
- Экспорт JSON содержит данные профиля и коллекции. Сами файлы изображений в JSON не включены.
- Бесплатный проект Supabase может приостанавливаться при отсутствии активности. Его можно возобновить из панели Supabase. [Тарифы Supabase](https://supabase.com/pricing)
- Публичные страницы имеют общие метаданные GitHub Pages.

Дальнейшие этапы описаны в [ROADMAP.md](ROADMAP.md).

### Интеграционные тесты Connected

Для автоматической проверки используйте отдельный локальный Supabase, настроенный по `supabase/config.toml`. Запустите Edge Functions с тестовыми `TELEGRAM_BOT_TOKEN=fixture-bot-key`, `TELEGRAM_IDENTITY_SECRET` произвольной тестовой длиной от 32 символов и `AFTERGLOW_ALLOWED_ORIGINS=http://127.0.0.1:4174`. Подключите сайт к локальному API и запустите его на порту 4174.

- `supabase/tests/connected.sql` проверяет SQL и права на транзакционных тестовых данных.
- `node tests/connected-api.mjs` и `node tests/connected-browser.mjs` используют `AFTERGLOW_LOCAL_STACK` с путём к локальному JSON конфигурации, например выводу `supabase stack status --env`. В JSON тестам нужны только `API_URL` и `PUBLISHABLE_KEY`. Храните этот файл вне репозитория.
- Для браузерного теста задайте `AFTERGLOW_CHROME` с путём к установленному Chromium или Chrome.

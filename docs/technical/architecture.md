# Архитектура FamilyTime

Для разработчика: используйте эту страницу, чтобы определить, где менять
поведение. Команды проверки приведены в [локальном руководстве](../development.md).

## Схема production

```txt
Browser / installed PWA
  -> HTTPS
  -> Caddy
       -> static SvelteKit build for /, /app/* and assets
       -> reverse_proxy /api/* to PocketBase
       -> /_/* blocked publicly; admin via SSH tunnel
  -> PocketBase
       -> SQLite
       -> pb_data file storage
       -> pb_hooks business rules
       -> pb_migrations schema
       -> realtime/SSE
       -> cron jobs
       -> Go Web Push sender + SQLite push_deliveries (no separate worker service)
```

## Frontend boundaries

Установленная PWA использует Web Push, локальное состояние подписки в IndexedDB и
same-origin API. Подробности защиты, очереди и ограничений: [Web Push](web-push.md).

В приложении `@sveltejs/adapter-static` с `fallback: '200.html'`, SSR отключён на
корневом layout. Service worker кеширует оболочку и ресурсы, не сохраняет API-ответы.
В dev старый worker отключается; статическое поведение проверяется через preview.
Отдельные маршруты настроек: `/app/settings/notifications` и `/app/settings/widgets`.

Основные каталоги:

```txt
apps/web/
  src/
    lib/
      api/           # PocketBase wrappers
      components/    # small Svelte components
      constants/     # collection names, roles, categories, routes
      design/        # tokens.css, icon registry
      stores/        # session, family, calendar, realtime
      types/         # domain and PocketBase types
      utils/         # date, recurrence, permissions, validation
    routes/
    service-worker.ts
  static/
    icons/
    manifest.webmanifest
```

## Backend boundaries

PocketBase отвечает за auth, файлы, realtime и SQLite. Доступ защищают правила
коллекций из миграций, JS hooks и авторизация отдельных Go endpoints. Клиентские
фильтры и выбор активного профиля сами по себе не дают прав.

Основные точки входа:

```txt
pocketbase/
  main.go              # PocketBase, JSVM, регистрация Go-подсистем
  pb_migrations/       # коллекции, индексы, правила доступа
  pb_hooks/            # валидация, повторения, статусы и inbox
  internal/push/       # очередь и доставка Web Push
  internal/birthdays/  # напоминания о днях рождения
  internal/media/      # защищённые фото и ссылки
  internal/widgets/    # подключение Scriptable и сводки
```

См. [модель данных](data-model.md) для связей и правил доступа, [напоминания](reminders.md)
для расписания и [сценарии продукта](../product/user-flows.md) для ожидаемого поведения.

## Data model rule

Все семейные данные должны быть family-scoped:

```txt
families
family_members
items
item_occurrences
day_annotations
item_comments
item_activity
notifications
invitations
push_subscriptions
chore_templates
```

Today не читает `items` за все время. Рабочие виды дня/недели/месяца читают `item_occurrences` по range и при необходимости expand parent item/member/category data.

Вкладка `Календарь` является годовым навигатором: она читает `day_annotations` для выбранного года и агрегированные маркеры по дням. Особые даты, дни рождения и государственные праздники не смешиваются с `item_occurrences`.

## Realtime rule

Подписки открываются только для активного контекста:

- Today: today range + attention notifications;
- Calendar: visible range;
- Feed: active family activity;
- Notifications: текущий `recipient_member`.

При смене route, active family, active member или range соответствующая подписка закрывается и создается новая. Подписки ленты и уведомлений не пересоздаются при смене дня внутри той же семьи/профиля. Всплески событий одной подписки объединяются в один callback за 120 мс; поздно открывшиеся подписки закрываются, если их контекст уже покинут.

## Ограниченные оптимизации клиента и повторов

- Today и Calendar монтируют только один responsive shell на breakpoint 768px, а не обе скрываемые CSS версии. Composer остаётся вне shell, поэтому изменение размера окна не уничтожает введённый черновик.
- При 768–1199px workspace использует компактную левую навигацию и modal-inspector по кнопке «Сводка»; от 1200px тот же экземпляр inspector становится постоянной колонкой. Action `workspaceInspector` меняет только режим native dialog, сохраняя slot и несохранённые формы. Документ и фон блокируются общим modal-focus helper только в modal-режиме.
- Touch-preview на планшете закрепляется рядом с календарным днём и открывается через showModal; телефонная шторка определяется шириной до 768px, а не наличием touch. При mouse pointer остаётся hover-preview. Высота окна/клавиатура не меняет breakpoint; узкий Split View переключается в телефонную компоновку.
- Today хранит в памяти своего route только один загруженный диапазон occurrences, не старше 60 секунд при навигации. Это TTL чтения, без фонового polling. День и неделя используют одну неделю; смена дня переиспользует её данные. Ключ включает family/member, часовой пояс и данные участников. Смена контекста, выход с route и неудачный refresh очищают кеш. Realtime, повторная загрузка и восстановление сети обновляют серверные данные, а не читают кеш.
- При archive/visibility/owner/participants/assignees изменениях hook внутри существующей транзакции обновляет только штатный `families.updated`. Это нейтральная family-scoped инвалидация без содержимого скрытой записи, доступная по существующему ViewRule семьи. Today немедленно очищает расписание/ленту/уведомления и сводку; Calendar закрывает preview и обновляет маркеры. Activity дополнительно обновляет диапазон при переносах за его границы. Повторный PB_CONNECT, focus и visibility-only возврат в PWA восстанавливают пропущенные данные с объединением событий и cleanup.
- Модель месяца строит только выбранный месяц; события группируются по дням один раз. Лента, уведомления и особые даты не загружаются заново на каждое переключение дня.
- Кеш Intl содержит максимум 64 неизменяемых правила форматирования, без пользовательских данных. Ключ включает locale и все опции, включая IANA timezone.
- PocketBase материализует серию в существующей транзакции: читает уже созданные ключи нужного диапазона страницами по 200 вместо запроса на каждую дату. Переносы идентифицируются исходным recurrence_key; отменённые и legacy occurrences также не дублируются. Схема SQLite и правила доступа не меняются.

### Быстрая навигация и особые даты

В сборке `7510cd9` повторно используются уже загруженные данные недели.
В следующей оптимизированной реализации «Сегодня» также разделяет один
незавершённый запрос между переходами внутри того же диапазона. Записи
отображаются для последней выбранной даты. Смена семьи, участника, состава
профилей или часового пояса сбрасывает диапазон и исключает старые ответы.
Ручное обновление и realtime по-прежнему запрашивают свежие данные.

Проверка: на локальном стенде замедлите ответ API и до его получения
переключите несколько дней одной недели. Для исходной навигации ожидается
одна загрузка диапазона, а не отдельная на каждый день. Не включайте в подсчёт
пагинацию, сводку и ленту. Перейдите к следующей неделе или смените профиль:
новая загрузка обязательна.

При построении месяца и года особые даты группируются по месяцу и числу
один раз на модель. Условия повтора проверяются для года конкретной ячейки,
включая дни соседних лет. Индекс не хранится между загрузками.

## Deployment

Caddy направляет разрешённые API-запросы в PocketBase до обработки SPA fallback.
Публичный доступ к панели PocketBase закрыт. На HOSTKEY frontend берётся из
`/opt/familytime/current/web`, backend запускает `familytime-pocketbase`, постоянные
данные находятся в `/var/lib/familytime/pb_data` вне каталога релизов. HTTPS обслуживает
Caddy. Бинарник PocketBase не хранится в git.

До переключения новый backend проверяют на изолированной копии SQLite.
Файловое хранилище в эту копию не входит. Для отката сохраняют предыдущий
релиз и резервную копию данных. После переключения сверяют доступность API,
версию и затронутый сценарий. Пути выше относятся к HOSTKEY, не к
[локальному запуску](../development.md#запуск) или прежнему размещению.

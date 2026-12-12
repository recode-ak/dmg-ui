# Бриф Ф2. Уведомление в беседе и Telegram насквозь

Вход — [plan.md](../plan.md) § 3, § 4 Ф2; spec — К-2, К-3, К-4, К-10, К-11. Опирается на Ф1: `DataPath` (экспорт во входе `dmg-ui`), `ComposedMessage`, запас текстом `ScreenComposer.textLinks`. Бриф — заказ исполнителю: spec читать не нужно.

**Учесть из Ф1 (сдача брифа 1, § 14).** `DataPath` — объект во входе `dmg-ui`: `value(data, path)`, `filled(data, path)` (непустая строка или `undefined`). Сканер нейтральности ядра (`checks/channel-word-scanner.ts`) запрещает в `packages/core` слова `url`, `href`, `https`, `page`, `button`, «кнопк…», «сообщени…», «страниц…» — в именах и текстах ядра, включая тесты (адреса в тестах ядра — `example.org/…` без схемы или через константу вне ядра). Отсюда имена доставки: `outlinks`, `link`. Запас текстом экрана — `ScreenComposer.textLinks` (вынести в `LinkText` в этой фазе). Состав входа `dmg-ui` закреплён `checks/package-manifest.test.ts` — новые экспорты дописать туда.

## 1. Цель и режим

Автор объявляет кнопку-ссылку **действием уведомления в Def**: `actions: { join: { label, description, link: 'inviteUrl' } }` — путь к строковому полю `data` уведомления. Сообщение уведомления в беседе и Telegram несёт URL-кнопку с подписью из Def; мессенджер без `capabilities.links` — ссылку в конце текста. Режим — новое поведение; объединение типов действия уведомления — ломающее для читающих `uc`/`reply` (так задумано).

## 2. Границы

**Трогаем:**
- ядро: `packages/core/src/manifest/notification-def.types.ts`, `notification-action.ts`, новый `notification-link.ts` (класс `NotificationLink`), `notification-def.ts`; `packages/core/src/server/server.types.ts` (`DeliveredNotification.outlinks`, `NotificationOutlink`), `ui-notifier.ts` (`actionInputs`, `build`), `uc-routes.ts`; `packages/core/src/runtime/notification-actions.ts`; граф действия уведомления — `packages/core/src/graph/ui-props.ts` (`notificationAction`), `ui-props.types.ts`, `ui-nodes.ts` (`notificationActionNodes`), `ui-edges.ts` (действия уведомления), `ui-graph-reader.ts`/`.types.ts` (`notificationActions`), `rules/notification-action.rule.ts` (UI-42 — не читать `input` у ссылки; запрет действий у места остаётся и для ссылок);
- `chat-ui`: `packages/chat-ui/src/conversation/conversation-replies.ts` (`notice`), `conversation-notices.ts` (`deliver` — адреса, запас текстом), общий `LinkText` (вынос `ScreenComposer.textLinks`, им пользуются составитель и уведомление); CH-01 — `packages/chat-ui/testing/limits/notification-limits.ts`, `example-limits.ts`;
- пример: `packages/example/src/platform/ui/todo/shared/task-assigned.notification.ts` (поле `taskUrl` в `data`, действие-ссылка), код `frontend/todo/logic/shared/task-assigned.ncode.ts` (адрес `https://example.org/tasks/<taskId>` — по образцу `UserPage` из Ф1), пример `sample` получает `taskUrl`;
- сквозной тест `tg-bot` (образец — `packages/tg-bot/testing/telegram-notice-action-story.test.ts`): уведомление со ссылкой — URL-кнопка первым рядом.

**Не трогаем:** уведомление в место (UI-41/UI-42 запрещают ему действия — ссылки тоже; `DeliveredPlaceNotification` без правки); страница — `web-ui` и учебный набор (Ф4; но `tsc` должен остаться зелёным — если `PageDelivery` строит сообщение из `DeliveredNotification`, `outlinks` он пока не передаёт); `UI_PROPS.action.link` и правило UI-43 (Ф3); край канала (`TelegramKeyboard`, `MessageFit`, `MemoryMessenger`, `ExternalUrl`); `docs/` (Ф5), кроме JSDoc.

## 3. Было → станет

- **Было:** элемент `actions` уведомления — только действие с UC (`uc`, `input`, `catches?`, `reply`); кнопки-ссылки у уведомления нет.
- **Станет:**
  - `NotificationSpec.actions: Readonly<Record<string, NotificationActionSpec | NotificationLinkSpec>>`; `NotificationLinkSpec = ItemTexts & { readonly link: string; readonly uc?: never; readonly input?: never; readonly catches?: never; readonly reply?: never }`; у `NotificationActionSpec` — `readonly link?: never`. Смешение в рантайме (ссылка с `uc`/`input`/`catches`/`reply`) — бросок конструктора `NotificationDef` (текст с именами уведомления и действия).
  - `NotificationLink` — `name`, `label`, `description`, `link`; адрес по данным через `DataPath.filled` (имя метода без `url`); `normalize()` → `{ name, label, description, link }`. `NotificationDef.actions: Readonly<Record<string, NotificationAction | NotificationLink>>`; различать — по полю (`link` у ссылки, `uc` у действия) или признаку `kind` — на исполнителе, один способ на весь код. `NormalizedNotificationAction` — объединение.
  - `UiNotifier.actionInputs` — вход только у действий с UC; `build` — `outlinks` получателя: по каждой ссылке в порядке Def адрес по данным, непустые → `[{ name, link }]`; ключ `outlinks` только когда список не пуст (доставки без ссылок побайтно прежние).
  - `NotificationActions.run` — имя ссылки → `unknown`, UC не зовётся.
  - `uc-routes.ts` — маршрут UC только у действий с UC.
  - Граф: `UI_PROPS.notificationAction` — вариант `{ input, reply }` | `{ link }`; `UiNodes` пишет свойства по виду; `UiEdges` — у ссылки нет `invokes` и рёбер ошибок; `UiGraphReader.notificationActions` — по виду. UI-42 пропускает ссылки в сверке входа; у места — нарушение и для ссылки (текст прежний).
  - `ConversationReplies.notice(text, links, actions, outlinks = [])` — `MessageLink { label из Def действия, url: link }` в порядке доставки; подпись — тем же поиском, что `actionLabel` (нет действия или это не ссылка — бросок). `ConversationNotices.deliver` передаёт `n.outlinks ?? []`; при `messenger.capabilities.links === undefined` — запас текстом `LinkText` (тот же, что у экрана: через пустую строку, каждая ссылка своей строкой, небезопасный адрес — одной подписью).
  - CH-01: `NotificationLimits.check(text, links, actions, outlinks = [])` — подписи ссылок-кнопок в разрезе `label`, разрез `link` по адресу (вместо броска — строка «ссылка <имя>: адрес длиннее лимита …»), индексы `line()` пересчитать под порядок вариантов, который строит мера; `ExampleLimits` — адреса ссылок из данных примера (`DataPath.filled`), `reply` — только у действий с UC.

## 4. Что уже есть

- Ряды: `TelegramKeyboard` ставит `message.links` первыми рядами — у уведомления то же самое (`TelegramMessenger.markup` общий для `send`, `notify`, `update`); правка `tg-bot` не нужна.
- Правка на месте после нажатия действия (D-UI-150) — текст ответа без кнопок: ссылка уходит вместе с действиями, это принято (spec § 6). Проверить, что так и есть, тестом не дублировать — один случай.
- Образцы тестов: `conversation-notices.test.ts`, `ui-notifier.test.ts`, `notification-def.test.ts`, `notification-actions.test.ts`, `ui-nodes`/`ui-edges` тесты, `notification-action.rule.test.ts`, `notification-limits`/`example-limits` тесты.

## 5. Контракты

- `NotificationLinkSpec`, `NotificationLink` (во входе `dmg-ui` рядом с `NotificationAction`).
- `NotificationOutlink = { readonly name: string; readonly link: string }`; `DeliveredNotification.outlinks?: readonly NotificationOutlink[]`.
- `NormalizedNotificationAction` — объединение `{ name, label, description, uc, input, catches, reply } | { name, label, description, link }`.
- `ConversationReplies.notice(…, outlinks?)`; `LinkText` — внутренний помощник `chat-ui` (экспорт не нужен).

## 6. Сохраняемое поведение

Уведомления без ссылок: доставка, сообщение, ряды, правка на месте, снимок беседы, граф (свойства, рёбра) — побайтно прежние (К-11).

## 7. Случаи

Ядро:
1. Def со ссылкой нормализуется с `link`; действие с UC — как раньше.
2. Ссылка с `uc`/`input`/`catches`/`reply` — бросок `NotificationDef` (таблица).
3. `UiNotifier`: адрес по пути → `outlinks: [{ name, link }]`; пусто/`null`/`''`/нет поля → без ключа `outlinks`; две ссылки — порядок Def; вход UC — только у действий с UC.
4. `NotificationActions.run` по имени ссылки → `unknown`.
5. `uc-routes`: ссылка маршрута не даёт.
6. Граф: узел ссылки — свойства `{ link }`, без `invokes`; узел действия с UC — прежний; UI-42 на ссылке без нарушений; у места — нарушение.

Чат:
7. Беседа: уведомление со ссылкой — `links: [{ label из Def, url }]` в сообщении; ряд действий и кнопки экранов — как были.
8. Без `capabilities.links` — ссылка в конце текста; небезопасный — подписью.
9. `MemoryMessenger` с небезопасным адресом — `undelivered` (`rejected`), записи ссылок сброшены.
10. Нажатие действия рядом со ссылкой — правка на месте без кнопок (один случай).
11. CH-01: подпись и адрес ссылки уведомления меряются (длинная подпись, длинный адрес, `options.max`).
12. `tg-bot`: сквозной — URL-кнопка уведомления первым рядом.

## 8. Критерии приёмки фазы

Случаи зелёные; `flock ~/.cache/heavy-run.lock bun run check` зелёный; CODE-04 — JSDoc ссылается на D-UI-168.

## 9. Документы

`docs/` — в Ф5; в фазе — JSDoc.

## 10. Данные, доступ

Снимок беседы — формат прежний (ссылки — в сообщении, записей ссылок у URL-кнопок нет). Адрес — из поля Def; проверка — край канала; в лог — без адреса.

## 11. Не покрыто платформой

Нет.

## 12. Комнаты

Одна комната исполнителя, тест раньше кода, коммиты по шагам, только свои пути. Ревью Ф1–Ф2 — отдельная комната после фазы.

## 13. Риски, решено без человека

- Объединение в `NotificationDef.actions` задевает всех читателей (`grep -rn '\.actions' packages --include=*.ts` по уведомлениям) — `tsc` их назовёт; `web-ui` и пример страницы — только чтобы оставались зелёными.
- Пример `task-assigned` меняет снимки беседы/Telegram примера — обновить осознанно, сверив, что изменилось только появление ссылки.

## 14. Сдача

**Сделано.** Случаи § 7 зелёные (1–6 ядро, 7–12 чат, CH-01, Telegram).
- Ядро: `NotificationLinkSpec`, класс `NotificationLink` (`name`, `label`, `description`, `link`, `filled(data)` через `DataPath.filled`, `normalize()`), оба во входе `dmg-ui` (`checks/package-manifest.test.ts` дописан); `NotificationDef.actions` — объединение, смешение ссылки с `uc`/`input`/`catches`/`reply` — бросок «Уведомление <имя>, действие <имя>: link и <ключ> вместе — …»; `NormalizedNotificationAction` — объединение. Вид различается полем — `'link' in action` во всём коде. `UiNotifier`: вход — только у действий с UC, `outlinks` получателя в порядке Def, без адресов ключа нет; `NotificationOutlink` во входе `dmg-ui/server`. `NotificationActions.run` по ссылке — `unknown`; `UcRoutes.forSession` — у ссылки маршрута нет. Граф: `UI_PROPS.notificationAction` — `v.union` двух вариантов, `UiNodes` пишет `{ link }`, `UiEdges` у ссылки без `invokes`/`catches`, `UiGraphReader.notificationActions` — по виду; UI-42 вход ссылки не сверяет, у места — прежнее нарушение.
- `chat-ui`: `LinkText` (вынос `ScreenComposer.textLinks`) и `TextTail` (абзац с хвостом — общий с нумерованными строками вида), экспорта нет. `ConversationReplies.notice(…, outlinks = [])` — `links` сообщения, подпись из Def (нет ссылки или это действие с UC — бросок «у уведомления <id> нет ссылки <имя>»); `ConversationNotices.deliver` — `n.outlinks ?? []`, без `capabilities.links` — `LinkText`. CH-01: `NotificationLimits.check(…, outlinks = [])` — подпись и адрес кнопки-ссылки («ссылка <имя>: подпись|адрес длиннее лимита …»), место в `options.max`; `ExampleLimits` — адреса из данных примера, `reply` — только у действий с UC.
- Пример: `taskAssigned` — `data.taskUrl`, действие-ссылка `details` («Открыть задачу»), `sample` с адресом; код кладёт `TaskPage.url(taskId)` (`frontend/todo/logic/shared/task-page.ts`, по образцу `UserPage`).
- Тесты: `notification-link.test.ts`, `ui-notifier.links.test.ts`, случаи в `notification-def`, `notification-actions`, `uc-routes`, `ui-graph-provider`, `notification-action.rule`, `conversation-notices` (describe «кнопка-ссылка»), `example-limits` (CH-01 кнопки-ссылки уведомления), `telegram-notice-action-story` (URL-кнопка первым рядом). Снимки/ожидания примера обновлены осознанно — изменилось только появление адреса и ссылки: `ui-notifier.test.ts`, `notification-def.test.ts`, `screen-preview.test.ts`, `ui-graph-provider.test.ts` (у `taskCompleted` сравнение со своей схемой), `conversation-story.test.ts`, `telegram-story.test.ts`, `example-bot.test.ts`, `example-web.test.ts`, `web-ui/testing/page-story.test.ts` (данные во входящих несут `taskUrl`; `PageDelivery` не правился).

**Коммиты.** `f34c65c` feat(core)!: действие-ссылка уведомления; `2c357fc` feat(example): ссылка на задачу в уведомлении «назначена задача»; `46fd18f` refactor(chat-ui): запас ссылок текстом — LinkText; `49d610f` feat(chat-ui): кнопка-ссылка уведомления в беседе; `150261a` test(tg-bot): URL-кнопка уведомления первым рядом; `a45c025` test(chat-ui): тип спеки ссылки в мере CH-01.

**Гейт.** `flock ~/.cache/heavy-run.lock bun run check` — зелёный: biome чисто, `tsc` обоих проектов чисто, `bun test` 8031 из 8031 (база 7997), `docs --check` — нарушений нет. Тест `tg-bot` «сообщество на Telegram — очередь» не падал.

**Отклонения от брифа и почему.**
- `taskUrl` в схеме данных — `v.optional`: тесты беседы, web-ui и tg-bot строят доставку `taskAssigned` руками с `{ title }`, обязательное поле уронило бы их на проверке данных (К-11 — без ссылок всё прежнее). Код уведомления адрес кладёт всегда; без адреса кнопки нет (`DataPath.filled`).
- `notice` получает кнопки-ссылки с `id` уведомления (`NotificationOutlink & { notification }`), как действия — `NotificationPress`: без действий у `notice` нет `id` уведомления, чтобы найти подпись в Def.
- Метод адреса — `NotificationLink.filled(data)` (без `url`; `address` спутался бы с `Address` экрана).
- CH-01 без `capabilities.links`: текст меряется с хвостом подписей (формат `LinkText`), кнопки и адреса не меряются — как у показа экрана. Разрез `link` стража один на адрес и подпись: адрес — когда `unit: utf8` и `max === links.url`, иначе подпись.
- Тесты ядра не пишут `taskUrl`/`https` (сканер нейтральности): форма `taskAssigned` — `link: expect.any(String)`, доставка примера — `data: objectContaining({ title })` и `outlinks` с `stringContaining('example.org/tasks/<id>')`, превью — данные из примера Def.
- Сквозной тест `tg-bot` (случай 12) дописан после кода чата: это проводка, до правки чата он был бы красным (кнопок-ссылок у уведомления не было).

# План: «Ссылка как вид действия»

Вход — [spec.md](./spec.md) (вердикты круга 1, В-1 решён координатором: путь к полю `data`). Шляпы: tech-lead ядра (`core`), чата (`chat-ui`, `tg-bot`), страницы (`web-ui`, учебный набор примера); platform-architect — сработал триггер «правка платформы, контракт для потребителей». data-keeper — по триггеру «снимок»: формат снимка беседы не меняется (ссылки уже в сообщении, D-UI-142), устаревшие записи ссылок — К-10. security-auditor — по триггеру «внешний вход»: адрес из данных идёт в URL-кнопку и `href`; мера — та же `ExternalUrl` на краю (D-UI-142), новое — путь адреса объявлен в Def, а не в коде.

---

## 0. Саммари

**Как делаем.** `link: '<путь>'` у действия экрана (`ActionSpec`) и у действия уведомления (вид элемента `actions`). Ядро при сборке вида разворачивает путь по `data`, отсекает «нет адреса», `hidden`, `disabled` — в `ActionView.link` лежит адрес, только если кнопка есть. Доставка уведомления несёт адреса ссылок получателя (`DeliveredNotification.outlinks`, ключ только когда есть). Беседа ставит кнопки-ссылки на последнее сообщение из вида (экран) и из доставки (уведомление); подпись — из Def. Ссылки представления (`kit.link`, 3-й аргумент `kit.message`, `ViewMessage.links`) удалены. Страница: действие-ссылка — не форма, а ссылка; уведомление на странице несёт адреса. Граф: свойство `link`, без `invokes`/`leadsTo`; новое правило UI-43. Край канала (Telegram, `MemoryMessenger`, текстовый запас, `ExternalUrl`) — как есть.

**Фазы.**
1. **Экран в беседе и Telegram насквозь** — Def, вид, исполнитель, составитель, удаление ссылок представления, пример карточки, CH-01 экрана (US-2, US-3).
2. **Уведомление в беседе и Telegram насквозь** — Def, доставка, исполнитель, беседа, CH-01, пример уведомления (US-1, US-8).
3. **Граф и правило** — свойства, рёбра, UI-43, UI-42, состояние из графа (US-5, US-9).
4. **Страница** — экран и уведомление на странице, учебный набор, браузерный сценарий (US-2 для страницы).
5. **Документы и решение выпуска** — гайды, справочник, D-UI-168 с «Что сломано» и «Подъёмом», обсуждения (US-4, US-6, US-7, US-10).

**Главные решения.** Тип действия уведомления — объединение «действие с UC | ссылка» (`NotificationLinkSpec`), а не отдельный ключ: «вид действия» один в экране и уведомлении. Шаг кода у действия-ссылки исключён на уровне типов (`ActionSteps` без ключей-ссылок); лишний шаг — бросок `ScreenUnit`. Обход пути — общий помощник `DataPath` (ядро: значение по пути в данных; схема по пути — для правил UI-38 и UI-43).

**Что уже есть и берём.** `MessageLink`, `TextMessage.links`, `MessageFit` (разрез `link`), `TelegramKeyboard` (URL-кнопки первыми рядами), `ScreenComposer.textLinks` (запас текстом), `ExternalUrl`, отпечаток и снимок беседы, `LinkModels`/`h()` учебного набора — всё D-UI-142.

**Вопросы человеку.** Нет.

## 1. Расхождения

Сверено с кодом вердиктом domain-modeler (spec § 7) — таблица элементов spec дополнена. Возвращено в spec: К-8 — сочетание ссылки с `uc`, `to`, `input`, `fields`, `confirm`, `row` (и у ссылки уведомления — с `uc`, `input`, `catches`, `reply`) ловит конструктор Def броском, а не UI-43: форма видна сразу при импорте; UI-43 — путь и `primary`. Уточнение: «исполнитель действий страницы» — клиентский (`call` UC по проводу), поэтому К-10 для страницы — действие-ссылку клиент не исполняет: её нет среди форм.

## 2. Что уже есть

| Узел | Берём | Меняем |
|---|---|---|
| `ScreenAction`, `ScreenDef` | нормализация, `ActionFields` | поле `link`, проверка конструктора (ссылка без `uc`, `to`, `input`, `fields`, `confirm`, `row`) |
| `ScreenUnit.present` | доступность, `hidden` | ветка ссылки: адрес по пути, отсев `disabled` и «нет адреса» |
| `ActionRun` | `unavailable('unknown')` | ссылка → `unknown` |
| `NotificationAction`, `UiNotifier`, `NotificationActions`, `uc-routes` | вход UC из payload | вид-ссылка, адреса получателя; маршрут UC — только у действий с `uc` |
| `ScreenComposer` | `textLinks`, `check` | ссылки из вида, не из представления |
| `ConversationReplies.notice` | ряды действий и экранов | ряды ссылок, запас текстом |
| `UI_PROPS`, `UiNodes`, `UiEdges`, UI-38 | обход схемы по пути | `link`, UI-43 |
| `PageFormModel`, `PageRenderer` | формы | ссылка — не форма |
| Пример `user-card`, `task-assigned` | — | действие-ссылка в Def |

gen — не затронут: заготовки экрана и уведомления действий не пишут.

## 3. Устройство

**Ядро (`dmg-ui`).**
- `ActionSpec.link?: string` — путь к строковому полю `data` (через точку). Конструктор `ScreenAction` бросает при `link` вместе с `uc`, `to`, `input`, `fields`, `confirm` или `row`. `ScreenAction<I, U, L extends string | undefined = string | undefined>` с полем `readonly link: L`; `ScreenActions` передаёт `LinkOf<A>`; `ActionSteps` отсекает ключ переназначением `as D['actions'][K]['link'] extends string ? never : K`. `AvailabilityFns` ключи-ссылки оставляет (`hidden`, `disabled`). Лишний шаг без аннотации `tsc` не ловит — бросок `ScreenUnit`.
- `NormalizedAction.link?` — путь, ключ только у ссылки.
- `NotificationSpec.actions: Record<string, NotificationActionSpec | NotificationLinkSpec>`, `NotificationLinkSpec = ItemTexts & { link: string; uc?: never; input?: never; catches?: never; reply?: never }`, у `NotificationActionSpec` — `link?: never`; смешение в рантайме — бросок конструктора `NotificationDef`. Класс `NotificationLink` рядом с `NotificationAction`; `NotificationDef.actions` — их объединение, общее у обоих — `name`, `label`, `description`, признак вида. `NormalizedNotificationAction` — объединение (`link` вместо `uc`/`input`/`catches`/`reply`).
- `DataPath` — `value(data, path)`: непустая строка или `undefined` (пустая строка, `null`, не строка, нет поля → `undefined`; одно правило для экрана и уведомления, К-3); `schema(json, path)` для правил (Ф3). Поглощает обход пути `screen/action-rows.ts` (по данным) и `rules/row-action.rule.ts` (по схеме, Ф3). Экспорт во входе `dmg-ui` — его читает CH-01 (`chat-ui/testing`).
- `ActionView.link?: string` — адрес; у ссылки `fields: []`, `availability: { kind: 'available' }`.
- `DeliveredNotification.outlinks?: readonly NotificationOutlink[]`, `NotificationOutlink = { name, link }` (в ядре нет слова `url` — сканер нейтральности) — порядок Def, только непустые адреса.
- `ActionRun` (после `unit.action`, до `readOnly`), `NotificationActions.run` — ссылка → `unknown`.
- `ScreenHelp` — ссылка уже попадает в «Что можно сделать» (без правки кода, только тест).

**Чат (`chat-ui`, `tg-bot`).**
- `ViewKit.link`, `ViewMessage.links`, 3-й аргумент `kit.message` — удалены. `MessageLink` во входе остаётся (тип мессенджера).
- `ScreenComposer`: ссылки последнего сообщения — `ActionView` с `link` в порядке вида, подпись из Def; `options()` их пропускает; выход — `ComposedScreen.messages: readonly ComposedMessage[]`, `ComposedMessage = ViewMessage & { links? }` (читают `ConversationReplies.screen`, `screen-fingerprint.ts`, `dialog-renderer.ts`, `testing/limits/screen-limits.ts`); запас текстом — общий `LinkText` (вынос `textLinks`), им же пользуется уведомление.
- `ConversationReplies.notice(text, links, actions, outlinks)` — `MessageLink` из `outlinks` с подписью из Def. Запас текстом без `capabilities.links` — в `ConversationNotices` (у неё есть `messenger.capabilities`), `LinkText`; конструктор `ConversationReplies` не меняется.
- Устаревшая ссылка беседы на действие, которое в Def — ссылка, — «Эта кнопка устарела.» без броска: проверка по Def (`def.actions[name].link`) до `ActionRun` (ревизия проверяется раньше — чаще будет «Экран обновился.»).
- CH-01: `NotificationLimits.check` получает адреса — разрез подписи и разрез `link` по адресу, индексы `line()` пересчитать; `ExampleLimits` берёт адреса из данных примера через `DataPath`, `reply` — только у действий с `uc`.
- `tg-bot` — без правки кода.

**Страница (`web-ui`, пример).**
- `PageFormModel`: действие с `link` — не форма; `PageFormSet.links` (подпись из Def, адрес). `PageRenderer` — строкой ссылки. Пропуск формы — уже в Ф1 (иначе страница нарисует ссылку кнопкой действия); рисование — Ф4.
- `NotificationMessage.outlinks?` — тип и строгая схема провода `wire/page-messages.ts` (`v.optional(v.array(v.strictObject({ name, link })))`), `PageDelivery`, `PageInbox`, `PageInboxEntry`.
- Учебный набор: `ScreenControls` (`region-model.types.ts`) получает `links`, рисуют `body-dom` и `body-freeze`; `link?` у тела `user` удаляется — ссылка карточки идёт из `ActionView.link`; `inbox-model`/`inbox-dom` — ссылки уведомления. Связь пропала — ссылка остаётся активной (на сервер не идёт).

**Граф.** `UI_PROPS.notificationAction` — вариант `{ input, reply }` | `{ link }`, `UiNodes`, `UiEdges` (у ссылки уведомления нет `invokes`), `UiGraphReader.notificationActions` — **в Ф2** (объединение типов иначе краснит `tsc` и проверку свойств). `UI_PROPS.action.link?` и правила — Ф3. UI-43 (по Def, как UI-38): путь ведёт к полю `type: string` (с `null`-веткой `anyOf` — допустимо, поле необязательное — допустимо), ссылка не `primary`; для уведомления — по схеме `data` уведомления. UI-42 пропускает ссылки, запрет действий у места остаётся (и для ссылок). Версии поставщиков — на выпуске.

## 4. Фазы

### Ф1. Экран в беседе и Telegram насквозь
- **Цель:** у карточки экрана кнопка-ссылка из Def — в беседе, Telegram и мессенджере без кнопок. **Истории:** US-2 (чат), US-3.
- **Слои:** ядро (Def, вид, `ActionRun`, `ScreenUnit`, `ScreenHelp`, `DataPath`), `chat-ui` (составитель, `ViewKit`, `ConversationOutcomes`, CH-01 экрана), пример `user-card` (Def, данные, код, чат-представление).
- **Режим:** новое поведение; удаление ссылок представления — ломающее.
- **Критерии:** К-1, К-3, К-4 (экран), К-5, К-10 (экран, беседа), К-11 (экран); `grep -rn 'kit\.link' packages/ --include=*.ts` — пусто, в `view-kit.ts` нет `link(`, в `view.types.ts` нет `links`; страница не рисует ссылку кнопкой действия; `flock … bun run check` зелёный.
- **Зависимости:** нет. **Комната:** бриф — менеджер; тесты и код — исполнитель (одна комната, тест раньше кода); ревью — отдельная комната после Ф2.

### Ф2. Уведомление в беседе и Telegram насквозь
- **Цель:** сообщение уведомления несёт кнопку-ссылку из Def. **Истории:** US-1, US-8.
- **Слои:** ядро (`NotificationLink`, `NotificationDef`, `UiNotifier`, `NotificationActions`, `server/uc-routes.ts`, типы доставки; граф действия уведомления — `UI_PROPS.notificationAction`, `UiNodes`, `UiEdges`, `UiGraphReader`), `chat-ui` (`ConversationReplies.notice`, `ConversationNotices`, `LinkText`, CH-01 уведомления), пример `task-assigned`, сквозной тест `tg-bot`.
- **Критерии:** К-2, К-3/К-4 (уведомление), К-10 (уведомление), К-11 (уведомления без ссылок — побайтно прежние); гейт зелёный.
- **Зависимости:** Ф1 (`DataPath`, `LinkText`).

### Ф3. Граф и правило
- **Цель:** граф видит действия-ссылки; UI-43. **Истории:** US-5, US-9.
- **Слои:** ядро `graph` (`UI_PROPS.action.link`, `UiNodes` действия экрана, правило UI-43, UI-42, UI-38 на `DataPath.schema`), `docs/reference/rules.md`.
- **Критерии:** К-7, К-8; состояние примера из графа показывает `link:` у действия карточки и уведомления; гейт зелёный.
- **Зависимости:** Ф1, Ф2.

### Ф4. Страница
- **Цель:** страница рисует ссылки экрана и уведомления без правки представления под ссылку. **Истории:** US-2 (страница).
- **Слои:** `web-ui` (`PageFormModel`, `PageRenderer`, провод уведомления — тип и схема `wire/page-messages.ts`, `PageInboxEntry`), учебный набор (`ScreenControls`, `body-dom`, `body-freeze`, тело `user`) и клиент примера, браузерный сценарий.
- **Критерии:** К-6; `bun run browser` зелёный; гейт зелёный.
- **Зависимости:** Ф1, Ф2.

### Ф5. Документы и решение выпуска
- **Цель:** знание и «Подъём». **Истории:** US-4, US-6, US-7, US-10.
- **Слои:** `docs/guides` (`channel-package-view.md` — представление, строящее варианты из `view.actions`, пропускает `link`; `web-channel-contract.md`, `frontend-tasks-status.md`, `story-screen-notification*.md`, `telegram.md`, `messenger-package.md`, `channel-package*.md`, `web-channel-client.md`), `docs/reference` (`rules.md`, `testing.md`, `naming.md`), `docs/decisions.md` (D-UI-168: «Версия», «Что сломано», «Подъём» с тремя местами u7; D-UI-142 — «переиграно D-UI-168»), `docs/roadmap/discussion.md` (DISC-UI-23 снят; кандидат — ссылка у уведомления в место), README примера web.
- **Критерии:** К-9; `docs --check` зелёный; признаки поиска «Подъёма» проверены на u7 (только чтение).
- **Зависимости:** Ф1–Ф4.

Ревью — отдельная комната: после Ф2 (ядро и чат) и после Ф4 (граф, страница); документы — в приёмке.

## 5. Данные, доступ

- **Данные (data-keeper).** Снимок беседы: формат прежний. Запись ссылки беседы на действие, ставшее ссылкой при подъёме, — «Эта кнопка устарела.» (К-10). Отпечаток у экранов на `kit.link` сменится один раз (подпись из Def) — «Что сломано».
- **Доступ (security-auditor).** Адрес из данных: проверка `ExternalUrl` на краю — без изменений (URL-кнопка, `tg://`, `href` учебного набора). Новое: в вид попадает только адрес действия, объявленного в Def, — представление не может подставить чужой. Действие-ссылку нельзя исполнить (К-10). В лог — без адреса (D-UI-142).

## 6. Вопросы человеку

Нет.

## 7. Решено без человека

- **Объединение типов действия уведомления, а не ключ `links`** — один «вид действия» в экране и уведомлении; `links` уже занят экранами. *Переиграть:* отдельный ключ в `NotificationSpec`.
- **`DeliveredNotification.outlinks` — ключ только когда есть** (имя без `url`: сканер нейтральности ядра) — доставки без ссылок побайтно прежние (К-11), исчерпывающие разборы у пакетов канала не ломаются. *Переиграть:* обязательный массив.
- **Ссылка в «Что можно сделать»** — переход наружу — то, что человек может сделать. *Переиграть:* фильтр в `ScreenHelp`.
- **Устаревшая ссылка беседы — «Эта кнопка устарела.»** — человек со старой клавиатурой не должен ронять беседу. *Переиграть:* бросок, как у прочих неизвестных действий.
- **Асимметрия экрана и уведомления:** у экрана адрес — в виде действия (`ActionView.link`), у уведомления — отдельные `outlinks` доставки: у доставки нет вида действий, а К-5 закрепляет «ссылка в виде — кнопка есть». *Переиграть:* `InstanceView.outlinks` вместо `ActionView.link` (снимет тихое место «чужой обход `view.actions`»).
- **Тихие поломки — в «Что сломано» (Ф5):** пакет канала или представление, которые сами обходят `view.actions`, покажут ссылку кнопкой (нажатие — `unknown`, в `chat-ui` — устарела/бросок); реализация `NotificationDelivery`, не читающая `outlinks`, потеряет кнопку; `MessengerPort.notify` впервые получает `Message` с `links`; строгая схема провода страницы — вкладка старой сборки отвергнет уведомление с `outlinks`. Ловит `tsc`: `ViewKit.link`, 3-й аргумент `kit.message`, `ViewMessage.links`, `ComposedScreen.messages`, объединения `NotificationDef.actions`, `NotificationSpec.actions`, `NormalizedNotificationAction`.
- **Ревью после Ф2 и после Ф4** (а не после каждой фазы) — Ф1/Ф2 и Ф3/Ф4 делят код. *Переиграть:* ревью на каждой фазе.

## 8. Вердикты

**Круг 1 (2026-12-12), свежий читатель в шляпах:**
- **tech-lead ядра:** возражение — граница Ф2/Ф3: объединение типов уведомления краснит `tsc` (`ui-nodes`, `ui-edges`, `uc-routes`) и проверку свойств графа. Снято: граф действия уведомления и `uc-routes` — в Ф2. Правки: форма `L`, `never`-ключи и бросок `NotificationDef`, `DataPath` поглощает обходы пути и экспортируется, `available`.
- **tech-lead чата:** да с правкой → `ComposedMessage` и его читатели, критерий grep Ф1, запас текстом уведомления в `ConversationNotices`, устаревшая ссылка — по Def до `ActionRun`, CH-01 уведомления.
- **tech-lead страницы:** возражение — Ф1 меняет вид, страница нарисует ссылку кнопкой. Снято: пропуск формы ссылки — в Ф1. Правки Ф4: схема провода, `PageInboxEntry`, узлы учебного набора.
- **keeper:** да с правкой → К-8 в spec (конструктор, а не UI-43); истории и критерии покрыты фазами; сверх рамки нет.
- **platform-architect:** да с правкой → § 7: тихие поломки и асимметрия.

**Итог:** возражений нет. Утверждение — по Автопилоту (вопросов человеку нет; форма Def — пакет сам, координатор 2026-12-12).

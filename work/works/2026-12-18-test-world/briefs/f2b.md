# Бриф Ф2б: покрытие уведомлений

**Назначение:** заказ комнате реализации Ф2б трека 43: границы, контракты, случаи.

## 1. Цель и режим

«Доставлено» — правда, дыры покрытия уведомлений бота названы (SC-4). Возражение tech-lead 1 проверки плана снимается исходом доставки. Режим: новое поведение, тест за тестом по ритму плана: исход → запись → команда. Запись `notified` при недоставке меняется (была ложной); порт с `void` работает как прежде. С ревью Ф2а: находка 4 (условие выпуска), заметки 12, 13.

## 2. Границы

- Трогаем: `packages/core/src/server/` (`server.types.ts`, `ui-notifier.ts`, `index.ts`), `packages/core/src/runtime/ui-observer.types.ts`; `packages/chat-ui/src/conversation/` (`conversations.ts`, `conversation.ts`); `packages/tg-bot/testing/` — `bot-api/memory-bot-api.ts`, `case/chat-transcript.ts`, `case/walk-chat-case.ts`, `world/telegram-world.ts`, `world/telegram-person.ts`, новый `coverage/`, вход `index.ts`; пример — новый `runner-coverage.ts`, `README.md`; `package.json` (`check`, `test:notified`); `checks/package-manifest.chat-ui.test.ts`, `scripts/consumer-smoke.sh` (новое значение входа); документы — § 9.
- Не трогаем: `dmg-core`, доставку в место (`PlaceDelivery`, `CommunityNotices`) и страницы (`PageDelivery`) — остаток DEBT-UI-21, dev-режим (Ф3), панель (Ф4).
- Признак мест правки: `grep -rnE "notified[^B]|NotificationDelivery|DEBT-UI-21|покрыти" docs llms.txt CHANGELOG.md packages/example/src/runners/tg-bot/README.md`. Найдено до правки: `channel-package-boundary.md:63` («пишет `notified` и для недошедшего (DEBT-UI-21)»), `messenger-package.md:60`, `roadmap/debt.md:52-56`, `decisions.md:1618` (D-UI-56); прочее — `notified` снимка беседы и `NotificationDelivery` в списке портов — верно.

## 3. Было → станет

| Было | Станет |
|---|---|
| `Conversations.deliver` — `Promise<void>`: нет собеседника, чужая беседа, хранилище, отказ и бросок порта, повтор — `warn`/`error` и тихий возврат (`conversations.ts:143-163`, `conversation.ts:316-324`) | `Promise<DeliveryOutcome>`: `delivered` / `repeat` / `undelivered` (из `ConversationNotices.deliver`, `conversation-notices.ts:54-100`); прочие ветки — `undelivered`; логи прежние |
| `UiNotifier.deliver` пишет `notified` после любого возврата без броска (`ui-notifier.ts:375-392`; DEBT-UI-21) | `notified` — при `delivered` или `void`; `repeat`, `undelivered`, бросок — запись `undelivered` |
| покрытия нет | мир пишет доставленные узлы в каталог `DMG_UI_NOTIFIED_DIR`; `notificationCoverage({ app, dir })` называет дыры; гейт примера — с покрытием |
| стенограмма выдаёт вызов, отказанный портом, за пришедшее; номер — по счёту отправок (ревью Ф2а, 4) | исход вызова — у `MemoryBotApi`; отказ — строкой «не дошло», номер — из ответа порта |

## 4. Что уже есть

- Исход доставки беседой уже считается — `ConversationNotices.deliver` (`conversation-notices.ts:54`), наружу его глушит `Conversation.notify` (`=== 'delivered'`).
- Запись `notified` и в место (`ui-notifier.ts:420-427`); наблюдатель мира — `MemoryUiObserver` (`core/testing/memory-ui-observer.ts`), записи — `records`.
- Уведомления приложения — `app.notifications`, id узла — `new UiIds(app.set).notification(def)` (`core/src/address/ui-ids.ts:76`); у примера — `exampleUi/todo/taskAssigned`, `exampleUi/todo/taskCompleted` (проба скриптом в `~/.cache`); оба доставляет `runner-bot.test.ts`.
- Долг: DEBT-UI-21 «доставка не возвращает итога» (`roadmap/debt.md:52`) — гасится для бесед; остаток — место и страница.
- Школа: свой порт доставки не пишет (`delivery: this.conversations`, `open-school/runners/bot/src/ui/open-school-bot.ts:159`), запись `notified` не читает (`grep -rn notified --include=*.ts` — только комментарий e2e).

## 5. Контракты

```ts
// dmg-ui/server
type DeliveryOutcome = 'delivered' | 'repeat' | 'undelivered';
type NotificationDelivery = {
  deliver(n: DeliveredNotification): Promise<DeliveryOutcome | void>; // void — как delivered
};
// UiRecord (dmg-ui) — новая ветка
| { kind: 'undelivered'; recipient: string; eventId: string; repeat: boolean };
// dmg-ui/chat-ui
class Conversations { deliver(n): Promise<DeliveryOutcome> } // не бросает, как прежде
// dmg-ui/tg-bot/testing
type BotApiCallOutcome = BotApiResult<unknown> | 'thrown';
class MemoryBotApi { outcome(call: BotApiCall): BotApiCallOutcome | undefined } // нет — ещё не завершён
type NotificationCoverageSpec = { readonly app: AnyUiAppDef; readonly dir: string };
type NotificationCoverage = { readonly missing: readonly string[]; readonly text: string };
function notificationCoverage(spec: NotificationCoverageSpec): NotificationCoverage;
```

- **`UiNotifier`:** `delivered`/`void` → `notified` (как сейчас); `repeat` → `undelivered`, `repeat: true`; `undelivered` → `repeat: false`; бросок порта → `logger.error` (как сейчас) и `undelivered`, `repeat: false`. Место — без правки.
- **Запись мира:** `cleanup()` последним шагом пишет `<dir>/<pid>-<uuid>.json` — отсортированные id узлов записей `notified` наблюдателя; каталог создаётся. Переменной нет или пусто — ничего не пишет. Сбой записи — ошибка уборки, как у прочих шагов.
- **`notificationCoverage`:** читает `*.json` каталога, `missing` — id уведомлений `app.notifications` без доставки, порядок Def; узлы других приложений не в счёт. Текст: всё доставлено — `Покрытие уведомлений «<app>»: доставлены все <n>.`; дыры — `Покрытие уведомлений «<app>»: не доставлено ни одним тестом мира — <k> из <n>:`, строки `- <id> «<label>»`, затем `Дописать шаг, доставляющий его: тест на мире, после которого уведомление приходит получателю.`
- **Команда продукта** (образец — пример, scripts `package.json`): `"test:notified": "rm -rf <dir> && DMG_UI_NOTIFIED_DIR=<dir> bun test … && bun <скрипт сверки> <dir>"`, каталог — `node_modules/.cache/dmg-ui-notified`; `check` — `test:notified` вместо `test`. Скрипт сверки примера (`runner-coverage.ts`): `missing` пуст — текст в вывод, код 0; иначе текст в поток ошибок, код 1. Упавший `bun test` — сверки нет (`&&`).
- **Стенограмма:** номер нового сообщения — `result.message_id` ответа порта; вызов с отказом — `- <кто>, не дошло (<что>): отказ порта <код> «<описание>»`, бросок — `…: сбой порта`, нет исхода — `…: ответа порта нет`; `<что>` — `сообщение`, `правка сообщения <n>`, `кнопки сообщения <n>`, `удаление сообщения <n>`, `ответ на нажатие`. `answer()` человека — только ответ, принятый портом.
- **`walk`:** в «Пришло» сообщение, где сменилась только клавиатура, — с ` (только кнопки)`; неудача действия — `new Error(…, { cause })`.

**Неверное объявление → отказ:**

| Объявление | Отказ |
|---|---|
| каталога `dir` нет | `notificationCoverage: каталога «<dir>» нет — тесты шли без DMG_UI_NOTIFIED_DIR?` |
| в каталоге нет `*.json` | `notificationCoverage: в «<dir>» нет записей мира — тесты шли без DMG_UI_NOTIFIED_DIR или без TelegramWorld` |
| файл не JSON или не список строк | `notificationCoverage: «<файл>» — не список id уведомлений` |
| скрипт сверки без каталога | `runner-coverage: каталог — первым аргументом`, код 2 |
| `deliver` продукта возвращает не исход (`'ok'`) | `tsc` — случай типов |

## 6. Сохраняемое поведение

Порт `void` — запись `notified` (тест `ui-notifier.test.ts:342` без правки). Логи `Conversations` — те же. 9 ожиданий `deliver(...).resolves.toBeUndefined()` в `conversations.test.ts` переписываются на точный исход — усиление, не ослабление. Журнал `MemoryBotApi` не меняется (тесты с `toEqual` по журналу — без правок). Стенограммы без отказов порта — те же.

## 7. Случаи

Красный — чем падает до реализации.

**Исход** (`conversations.test.ts`, `ui-notifier.test.ts`):

1. `Conversations.deliver`: доставлено — `delivered`; повтор события — `repeat`; нет собеседника, чужая беседа, хранилище не прочиталось, нет уведомления в наборе, отказ порта, бросок порта — `undelivered` — красный: `undefined`.
2. `UiNotifier`: порт `undelivered` — записи `notified` нет, есть `undelivered` (`repeat: false`, получатель, `eventId`, след, без данных) — красный: пишется `notified`.
3. Порт `repeat` — `undelivered`, `repeat: true` — красный: `notified`.
4. Бросок порта — `error` как прежде и `undelivered` — красный: записи нет.
5. Порт `delivered` — `notified` — характеризация (зелёный до правок, ловит мутант «только void»).
6. Сквозной: Борису без чата (`peers` → нет) поручение — у наблюдателя мира `undelivered`, нет `notified` — красный: `notified` есть. Уровень — мир примера (`runner-bot.test.ts`).

**Покрытие** (`coverage/*.test.ts`):

7. Мир с переменной: после `cleanup` в каталоге один файл, в нём id доставленного уведомления — красный: файла нет.
8. Без переменной (и пустая) — каталог пуст — характеризация после 7 (ловит мутант «пишет всегда»).
9. `notificationCoverage`: фикстура — файлы без `taskCompleted` — `missing`, текст с «Дописать шаг, доставляющий его» — красный: нет модуля.
10. Два файла (два воркера) — объединение; всё доставлено — текст «доставлены все 2» — красный: нет модуля.
11. Приложение с одним уведомлением набора: узел другого приложения в файле — не дыра и не в тексте — красный: нет модуля.
12. Отказы таблицы § 5 — по тесту на строку — красный: нет модуля.

**Стенограмма и `walk`** (`chat-transcript.test.ts`, `walk-chat-case.test.ts`, `telegram-world.test.ts`):

13. `failNext` и два `say` — «не дошло (сообщение): отказ порта 400 …», настоящее — «сообщение 1»; правка тем же — «не дошло (правка сообщения 1)» — красный: ложное «сообщение 1» (проба ревью 4).
14. `throwNext` — «сбой порта» — красный: строка как пришедшее.
15. `MemoryBotApi.outcome`: ответ, отказ, бросок, удержанный — нет исхода до `release` — красный: метода нет.
16. `answer()` при отказе порта на ответ нажатия — бросок «ответа нет» — красный: отдаёт текст.
17. «Пришло» неудачи: сообщение со сменой только кнопок — ` (только кнопки)` — красный: пометки нет.
18. Неудача действия: `error.cause` — исходная ошибка — красный: `cause` нет.

**Гейт примера:** ручной мутант — убрать тест, доставляющий `taskCompleted` — `bun run test:notified` код 1 и текст с его id (запись в сдаче).

Не повторяем: логи `Conversations` (свои тесты), исход беседы в каждой ветке ниже `Conversations` (`conversation-notices.test.ts`). Мутации — нужны.

## 8. Критерии

`plan.md` «Ф2б» целиком; находка 4 ревью Ф2а — случаи 13–16; заметки 12, 13 — 17, 18; `flock ~/.cache/heavy-run.lock bun run check` зелёный с покрытием; копия школы — `tsc` и `bun test` без новых падений против базы (база: `tsc` — 0, `bun test` — 7011 pass / 0 fail, 633 файла, школа на `dmg-ui 0.49.0`, прогон этой комнаты). Правила: TST-04, TST-08, CODE-04, сканер слов канала в `packages/core`.

## 9. Документы

`docs/decisions.md`: новое D-UI-211 (раздел «Уведомления») — исход доставки и запись `undelivered`, «Что сломано»; D-UI-56 — «Уточнено D-UI-211»; новое D-UI-212 (раздел «Telegram») — покрытие: переменная, файлы, функция, команда. `channel-package-boundary.md` § 9, `messenger-package.md:60`, `roadmap/debt.md` — DEBT-UI-21 сужается до места и страницы. `telegram-checks.md` § 10 и `testing.md` § 3 — строки о покрытии; `CHANGELOG.md` «Готовится»; README раннера — команда покрытия.

## 10–12. Данные, Доступ; платформа; комнаты

Триггера нет: тестовый код и запись id узлов (без данных людей) в каталог разработчика. Ядру правка не нужна. Одна комната-задание; совместимость — прогон на копии школы до сдачи.

## 13. Риски, решения, вопросы

- **«Что сломано»** (D-UI-211): тихо — запись `notified` о недошедшем пропадает; исчерпывающий `switch` по `UiRecord.kind` у продукта — новая ветка `undelivered` (`tsc`); обёртка, которая отдаёт `delivery.deliver()` как `Promise<void>`, — `tsc`. У школы ничего из этого нет (§ 4).
- Риск: `test:notified` медленнее `test` — сверка секунды; каталог — в `node_modules/.cache`, в git не попадает.
- Решено без человека:
  - `void` — как `delivered`: иначе каждый порт продукта стал бы недоставкой; переиграть — ломающим выпуском;
  - повтор — запись `undelivered` с `repeat: true`, а не `notified`: доставлено было раньше, тем записью;
  - имя переменной `DMG_UI_NOTIFIED_DIR`, файл на мир, запись в `cleanup`: воркеры `bun test` не делят память (план § 7); мир без `cleanup` — дыра, видная сверкой;
  - функция возвращает итог, код выхода — скрипт продукта: пакет не диктует, куда печатать.
- Вопросов нет. Вердикты: tech-lead, test-designer — достаточен.

## 14. Сдача

Готово; подробно — [reviews/f2b-handoff.md](../reviews/f2b-handoff.md). Коммиты: `838ff3c`, `9008e0a`, `cb37d21`, `18cb028`, `c9fddeb`; гейт — 9211 pass / 0 fail (база 9188), покрытие примера — «доставлены все 2»; копия школы — `tsc` 0, `bun test` 7011 / 0 на базе и на новой версии.

**Отступления:** случай 6 — пользователь домена без Telegram (`runnerWorld(offline)`), не Борис: у Бориса чат есть, `failOn` попадает в ответ Анне; вне «Трогаем» — зона `node:fs`/`node:path` покрытия в `checks/core-import-scanner.ts`, `writing-docs.md`, D-UI-178, `channel-package.md`, `runner-world.ts`, 11 ожиданий `conversation-notices.test.ts`; smoke не тронут (проверяет только непустой вход); запись — функция `writeNotifiedNodes`, а не класс; помощник теста уведомителя — поле `outcome`; имена тестов без ссылки на ревью трека — отдельным коммитом; бриф — 12,3 тыс. знаков.

**Пробелы:** доставка на страницу без исхода (DEBT-UI-21; место закрыто правкой по ревью); скрипт сверки автотестом не покрыт (коды — вручную; код 1 подтвердил мутант гейта ревью на полном прогоне); `dmg-core mutate` по правке — за менеджером.

*После ревью* ([f2b-handoff.md](../reviews/f2b-handoff.md#после-ревью)): коммит `8eca5b4` — исход доставки в место по форме D-UI-211 (`PlaceDelivery`, `CommunityNotices`, ветка `undelivered` с `to: 'place'`), сбой выгрузки бесед после отправки исход не меняет (пробой подтвердил), тесты зоны сканера покрытия и порядка `missing`, D-UI-211 по форме D-UI-203, CODE-04. Гейт — 9232 / 0; школа `65e81ab14` — `tsc` 0, 7032 / 0 до и после. Отступления правки — `ConversationLog.defect` с операцией `unload`, D-UI-143 и `messenger-package.md` сверх названного.

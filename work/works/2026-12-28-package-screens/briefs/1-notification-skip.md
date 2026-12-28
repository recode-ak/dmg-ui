# Ф1. Уведомление «не нужно»

**Цель.** Код уведомления, которому не о чем писать, заканчивает `ok(undefined)`: доставки нет, предупреждения нет, у наблюдателя запись `skipped`. Режим — новое поведение.

**Границы.** `packages/core/src/runtime/notification-code.ts` (тип и слова `load`), `packages/core/src/runtime/ui-observer.types.ts`, `packages/core/src/server/ui-notifier.ts`, их тесты, документы ниже. Не трогаем: `action-run.ts`, `screen-unit.ts`, `NotificationDef`, порт доставки, `form/`.

**Уже есть.** Образец «дела нет» — `PlugCode.load` → `undefined` (`runtime/plug-unit.ts` `loaded`). Записи по получателю и месту — `notified` в `UiNotifier.deliver` и `deliverPlace`. `accepted` при отказе уже отдаёт `undefined`: «не нужно» — отдельный признак, а не то же `undefined`.

**Контракты.**

- `load(ctx): Promise<Result<NotificationDataOf<D> | undefined, DomainError>>`; `ok(undefined)` — «не нужно». Признак — `undefined`, до сверки схемой `data`; `ok(null)` — по-прежнему данные не по схеме, дефект.
- `UiRecord`: `{ kind: 'skipped', recipient, eventId }` и `{ kind: 'skipped', to: 'place', eventId }` — с общими `node`, `trace`.
- Лог по «не нужно» не пишется ни на каком уровне.
- Видимых фраз нет.

**Случаи** (уровень — `UiNotifier` на стабах; К — красный до кода).

1. К. Человеку `ok(undefined)`: доставок 0, записи — ровно одна `skipped` с получателем и `eventId`, лог пуст.
2. К. Два получателя, одному «не нужно»: второму доставлено, записи `skipped` и `notified`.
3. К. «Не нужно» — `links` кода не зовётся, у уведомления с действиями и ссылкой наружу подстановки не считаются.
4. К. Место: `ok(undefined)`, два места в ответе query — доставок 0, одна `skipped` с `to: 'place'`, адреса места в записи нет.
5. `ok(null)` — `defect`, как прежде; `err` — `refused` и `warn`, как прежде (сторож; есть — не дублировать).
6. Покрытие уведомлений: `skipped` доставкой не считается (`writeNotifiedNodes`).
7. Типы: код с `load`, который отдаёт только данные, компилируется без правок.

**Документы.** Найти по `covers:` изменённых путей и поиском `git grep -n "отказ уведомления\|доставки не будет\|kind: 'notified'\|undelivered" -- docs llms.txt packages`; гайд — `docs/guides/story-screen-notification.md` (`NotificationCode<D>`): когда «не нужно», а когда отказ, с коротким примером. Решение D-UI-235 в `docs/decisions.md` — раздел Ф1, «Что сломано»: исчерпывающий разбор `UiRecord`. Как писать — `docs/writing-docs.md`.

**Критерии.** Случаи зелёные; `bun run check` — 0 (запускает менеджер); мутации изменённых строк — менеджер.

## Сдача

**Статус:** готово; гейт и мутации — за менеджером.

**Сделано.** `load` отдаёт `ok(undefined)` — «не нужно»: `UiNotifier` (`loaded` → признак `SKIPPED` до сверки схемой) пишет `skipped` человеку или одну на места и не доставляет, `links` не зовётся, лога нет. Две ветки `skipped` в `UiRecord`, тип и комментарий `load`. D-UI-235, гайд `story-screen-notification.md` § 4, шаг «Уведомления» `channel-package.md`. Тесты: случаи 1–3, 5 — `ui-notifier.test.ts`, 4 — `ui-notifier.places.test.ts`, 6 — `write-notified-nodes.test.ts`.

**Отступления:**

- Подзаголовок в D-UI-235 без номера «Ф1»: `checks/track-references.test.ts` запрещает номера процесса в `docs/`.
- Пример в гайде — строкой в абзаце, без блока кода: лист был у предела 150 строк (DOC-01).
- `channel-package.md` брифом не назван: шаг 5 перечислял записи наблюдателя уведомителя.
- Случай 3 — без отдельной проверки подстановок: её даёт случай 1 (единственная запись `skipped`, доставок нет, на уведомлении с `reply`-подстановкой и ссылкой наружу); отдельный тест — `links` не зовётся.

**Проверки.**

- `bun test packages/core packages/tg-bot/testing/coverage` — 2849 pass, 0 fail.
- `bun test docs-tree track-references guide-tasks rule-catalog` — зелёные; `dmg-core docs --check` — нарушений нет.
- `bunx biome check` по изменённым `.ts` — ошибок нет, одно предупреждение, бывшее в `HEAD`: неиспользуемый импорт `NotificationOutlink` в `ui-notifier.ts:29`.
- `bun run check`, `tsc` (случай 7), browser, mutate — не запущено: запускает менеджер.

**Красные до кода.**

- случаи 1, 3 (подстановки) — вместо `skipped` запись `defect` «данные не по схеме (поля: )»;
- случай 2 — у «молчащего» получателя `defect` вместо `skipped`;
- случай 4 — `defect` вместо `skipped` с `to: 'place'`.

Зелёные до кода, проверены поломкой руками (после кода):

- `links` не зовётся — вызов `links` перед возвратом `SKIPPED`: упал «links кода не зовётся»;
- `ok(null)` — `=== undefined` заменено на `== null`: упал «ok(null) — не «не нужно», а дефект»;
- покрытие — `writeNotifiedNodes` считает и `skipped`: упали оба теста `writeNotifiedNodes`.

`err` → `refused` и `warn` — нового теста нет: держат «чтение данных отказало» (до пробы — «задачи нет среди поручений получателя») и «отказ UC получателей» (`accepted` общий).

**Крайние случаи:** человек, двое, место с двумя местами, `null`; пустой список мест не менялся (`load` не зовётся). **Лишних тестов** нет: каждый ловит свою поломку.

**Поиск по документам.** `covers:` в `dmg-ui` нет (`git grep -n "^covers:" -- docs llms.txt` — пусто). `git grep -n "отказ уведомления\|доставки не будет\|kind: 'notified'\|undelivered" -- docs llms.txt packages`: `notification-code.ts`, `ui-observer.types.ts`, `ui-notifier.ts` — обновлены или верны; `decisions.md` — история решений; `channel-package-boundary.md`, `messenger-package.md`, `chat-ui`, `server.types.ts` — про исход доставки канала, «не нужно» до канала не доходит; `debt.md` — долг `PageDelivery`, не связан; `discussion.md` (DISC-UI-37) — закрытие на «Итоге».

**Гейт** (менеджер): `bun run check` — 0, 10365 тестов, `tsc` чисто (случай 7). Мутации: 19, убито 17, отсеяно типами 1, выжил 1 — шум: `SKIPPED = ''` меняет только значение внутренней метки.

**Пробелы:** `ui-observer.types.ts` мутациями не проверен: одни типы, тестов нет.

**Сомнения.** Набор с `data`, допускающей `undefined`, меняет поведение (названо в «Что сломано», п. 3) — альтернатива: отдельный тип-признак вместо `undefined`; цена — новое имя в API ради случая, которого в репо не видно (не сверено по продуктам).

**Хвосты.** `CHANGELOG.md` «Готовится» и DISC-UI-37 — на «Итог»; неиспользуемый импорт в `ui-notifier.ts` — вне фазы.

**Проба гайда** (агент без контекста, Sonnet medium, 101 тыс. токенов): вещь собрана с первого раза, 5 тестов зелёных; разницу «не нужно» и отказа понял из одного абзаца § 4. Пробелы:

- образец `task-assigned.ncode.ts` спорил с гайдом — «задачи нет» отдавал `TASK_NOT_FOUND`: теперь «не нужно»; у `task-completed.ncode.ts` остался отказ: писать есть о чём, не прочитано название; отказ чтения в `ui-notifier.test.ts` держит свой тест;
- § 9 не говорил, как проверить записи: «не нужно» видно по значению `load`, записи пишет ядро; у `MemoryUiObserver` назван `records`;
- состав `dmg-ui/testing/fixtures` и подставной транспорт под `UiNotifier` не описаны: продукту для этой проверки не нужны, не правлю.

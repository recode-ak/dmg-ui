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

Пишет исполнитель.

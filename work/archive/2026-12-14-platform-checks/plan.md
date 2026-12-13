# План: «Платформа проверяет вместо тестов продукта»

Спек — [spec.md](./spec.md). Фазы независимы по коду, кроме Ф4 (ждёт В1); порядок — по ценности для продуктов: R-36 первым (open-school ждёт).

| Фаза | Что | Где | Тесты (до кода) |
|---|---|---|---|
| Ф1 | помощники контекста `load` | `core/testing/read-stub.ts`, пример `task-assigned.ncode.test.ts`, `story-screen-notification-run.md`, `reference/testing.md`, D-UI-172 (уточнение) | `read-stub.test.ts`: контекст уведомления и экрана, вывод Def по ожидаемому типу (`@ts-expect-error` на опечатку payload) |
| Ф2 | двери в превью | `runtime/screen-preview.ts`, сверка перехода — общее место с `action-run.ts` | `screen-preview.test.ts`: вне `to`, необъявленный выход, чужая заметка → бросок; свой экран, верная дверь, выход — вид; UC, ввод, строка, ссылка, скрытое, отключённое — не пробуются |
| Ф3 | метки и подтверждения в снимке | `graph/ui-nodes.ts`, `ui-props.ts(.types)`, `rules/filled-texts.rule.ts` | `ui-docs.test.ts`/`ui-graph-provider*.test.ts`: `data` у экрана с меткой, `confirm` строкой у действия и варианта; UI-13 на пустом `confirm` |
| Ф4 | показ «вид → Message» | `manifest/notification-def*`, `runtime/screen-preview*`, `chat-ui/src/conversation/message-preview.ts`, `dialog-renderer.ts`, `example/.../telegram-preview.ts` | `message-preview.test.ts` (совпадение с беседой на тех же видах: ряды, «Ещё», шапка, «Назад»; уведомление с кнопками); `screen-preview.test.ts` (payload примера: по схеме, не по схеме, без); снимки `DialogRenderer` и Telegram |
| Ф5 | DISC-UI-33, выпуск | гайд автора текстов, реестр, `RELEASING.md` | — |

Ревью каждой фазы — субагент (проверка: лист platform-architect/ревьюера, срез, spec), не автор.

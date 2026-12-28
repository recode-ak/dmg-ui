# План

## Саммари

Три фазы, независимые по файлам: рантайм уведомления; рантайм действия и вклада; проверка имён. Код `chat-ui` не правится: шаг «Итог» есть, добавлен только тест. Выпуск — этой же работой после итога, отдельным «да» Нурболата.

## Расхождения

- DISC-UI-98 ждал правки мастера из одного поля. Не нужна: отказ без поля ставит курсор на итог (`wizard.ts` `reject`), вид — `WizardReplies.summary`; проба `probes/single-field-note.ts`.
- Повтор с тем же ключом не вернёт прежний отказ: ядро хранит только `Ok`, после `Err` запись снимается (`dmg-core` `docs/reference/transport.md`, «Сохраняется»).
- `ActionTransition.moved` пускает свой экран с другими параметрами, а на чужой бросает, и бросок стал бы отказом `SERVER_INTERNAL`: адрес `afterPlug` сверяется раньше.

## Устройство

- **Ф1.** `notification-code.ts` — тип `load`: `Result<NotificationDataOf<D> | undefined, DomainError>`. `ui-notifier.ts` — `loaded` отдаёт «не нужно» до сверки схемой; `notifyRecipient` и `notifyPlace` пишут `skipped` и не доставляют. Лог — ничего. Покрытие (`write-notified-nodes.ts`) `skipped` не считает. Образец: `task-assigned.ncode.ts` — «не нужно», когда задачи нет; `task-completed.ncode.ts` — отказ, как был: писать есть о чём.
- **Ф2.** `CatchSpec` — третья форма `{ error, form: true }` (`screen-def.types.ts`, `screen-def.ts` `catchesOf`, нормализация и ребро `catches` графа — рядом с `catchFields`). `RefusalText` и `action-run.ts` `call` — у действия с формой такой код отдаёт отказ без `field` мимо `step.caught`; `caught` в отказе прежний: по нему канал берёт свой текст экрана. Форма есть, если у действия нет `row` и во входе есть поле. Вклады — без изменений. `screen-code.ts` — `afterPlug?(ctx: { params, data, context }): Address | undefined` — только после успеха; адрес сверяет и дефект пишет `ActionRun`, образец `notification-actions.ts` `note`. Правила графа — в UI-39 и UI-53, новых ID нет.
- **Ф3.** `ui-file-names.types.ts` — `UiNamesLayout = UiNamesTreeLayout | UiNamesModuleLayout` (`{ module, tests? }`); место — `ui-module-folder-place.ts`. Корень: один `<m>.ui-module.ts`, `.views`, `.socket`, файлы без вида. Ниже — один уровень папок: `.story`, `.screen`, `.notification`, `.plug`, `.socket`; `.scode`, `.ncode`, `.pcode`, `.view` — парой в той же папке. `.set` и виды оболочки — нарушение. Тест рядом, имя, один вид на файл — общие. `<m>` — имя файла (`tasks`), а не `name` модуля (`polisTasks`). Папка сторис именем не сверяется, правило «экран у своей сторис или в `shared/`» здесь не действует.

## Фазы

| Ф | Цель | Истории | Критерии spec | Комнаты |
|---|---|---|---|---|
| 1 | уведомление «не нужно» | US-1 | 1 | код — Sonnet medium, ревью — Opus medium |
| 2 | отказ на форме и адрес после решения | US-2, US-3 | 2–5 | то же; правка `runtime` — `dmgweb` предупреждён |
| 3 | `NM-01` для модуля одной папкой | US-4 | 6; прогон на копии `tasks-ui` | то же |

Каждая: бриф → красные тесты → код → документы по `covers:` → `check` → мутации → гайд пробует агент без контекста → ревью. Ф2 — ещё `bun run browser`: прежний набор, случая с `form: true` в нём нет; страницу с ним проверяет `browser/example-web-form-refusal.browser.test.ts`, добавлен при закрытии.

## Решено без человека

- Одна запись решения на работу: D-UI-235; «Что сломано» и «Подъём» — в ней же, для выпуска.

## Вердикты

`reviews/plan.md`: Ф1 и Ф3 — можно начинать после правок критериев (внесены); Ф2 — сверена, можно.

# Ф2. Отказ на форме, адрес после решения

**Цель.** (а) Экран объявляет код отказа, который остаётся на форме: введённое цело, повтор — «Отправить». (б) После успеха решения вклада экран места называет свой следующий адрес. Режим — новое поведение; без объявления — прежнее.

**Границы** (`packages/core/src`): `manifest/screen-def.types.ts`, `manifest/screen-def.ts`, `manifest/screen-action.ts` (геттер «есть форма»), `runtime/refusal-text.ts`, `runtime/action-run.ts`, `runtime/screen-unit.ts`, `runtime/screen-unit.types.ts`, `screen/screen-code.ts`, `screen/screen-code.types.ts`, `graph/ui-edges.ts`, `graph/ui-graph-reader.ts`, `graph/rules/catch-field.rule.ts`, `graph/rules/talk.rule.ts`; экспорт типов — как у соседних. Не трогаем: `form/`, `packages/web-ui`, `runtime/notification-*`, `server/`. В `packages/chat-ui` — только тесты.

**Уже есть.** Отказ без поля ставит мастер на «Итог» с введённым и «Отправить», и с одним полем тоже: `probes/single-field-note.ts`. Образец «успех UC не становится отказом» — `runtime/notification-actions.ts` `note`. Привязка к полю — `catchFields`, UI-39, `props.field` ребра `catches`.

**Контракты.**

- `CatchSpec` — ещё `{ error, form: true }`. `ScreenDef.catchForms: ReadonlySet<string>` кодов; в нормализации `catchForms: string[]`, без них ключа нет; у ребра `catches` — `props.form: true`.
- Форма у действия есть: `row` нет и во входе есть хотя бы одно поле.
- Код с `form` у действия с формой: `Refusal` без `field`, `caught: true` (канал берёт свой текст экрана), `caught` кода экрана не зовётся. У действия без формы `form` ничего не меняет. Варианты вкладов — по своим `catches`, без изменений.
- `ScreenCode.afterPlug?(ctx: { params, data, context }): Address | undefined` — после успеха UC варианта-решения; `data` — кадр до решения; `undefined` или метода нет — прежний адрес. Не зовётся: после отказа, у варианта-перехода и ссылки.
- Адрес от `afterPlug` сверяет `ActionRun` до `ActionTransition`: бросок, не адрес, чужой экран — одна запись `defect` узла действия (`records.defect`), исход — прежний адрес и заметка `done` вклада.
- Видимых фраз нет.

| Неверное объявление | Итог |
|---|---|
| `form` вместе с `field` | отказ типов: взаимные `never` |
| `form: false` | отказ типов |
| код дважды, в том числе `field` и `form` | бросок `define`, есть |
| нет действия с формой, чей UC объявляет код (базовый код ядра — любого действия с UC и формой) | UI-39 |
| экран-разговор (`talk`) | UI-53 |

**Случаи** (К — красный до кода).

1. К. Одно поле, код с `form`, у экрана есть `caught`: исход `refused` без `field`, `caught` кода экрана не позван. То же с несколькими полями.
2. Тот же код у действия без полей и у действия строки: `caught` позван, как прежде.
3. Код без `form` и `{ error, field }` — прежние (есть тесты — не дублировать).
4. К. Беседа, форма с одним полем: шаг «Итог», текст представления экрана на этот код, введённое, «✅ Отправить»; нажатие — вызов UC с тем же входом и тем же `requestId`; успех закрывает мастер.
5. Беседа после отказа: «Пред.» и другой текст — тот же `requestId`; `REQUEST_CONFLICT` `input` и `executed` снимают мастер, `in_progress` оставляет (покрыто в `conversation-wizard-outcomes.test.ts` — назвать, не дублировать).
6. Вклад с полями и своей заметкой на `SERVICE_UNAVAILABLE` на экране, где этот код с `form`: заметка вклада, как прежде.
7. К. `afterPlug` с другими параметрами: `moved` на свой экран с заметкой вклада; с теми же — `stayed` с заметкой; `undefined` — прежнее.
8. К. Бросок, не адрес, чужой экран: `stayed`, заметка `done`, ровно одна запись `defect`, UC вызван один раз.
9. `afterPlug` не зовётся после отказа и у варианта-перехода.
10. К. Типы таблицы — `@ts-expect-error`; UI-39 и UI-53 — красный и зелёный граф; нормализация и ребро.

**Документы.** `covers:` изменённых путей и `git grep -n "catches" -- docs llms.txt`. Гайд `story-screen-notification.md`: три формы `catches` и когда какая. `form` — когда запись точно не прошла или повтор безопасен; неизвестно, записалось ли, — уводи `caught` и скажи словами (случай u7-dev). `service-module.md`: `afterPlug` — `data` прежний, следующее дело даёт `load`, после отказа не зовётся. `reference/rules.md` — UI-39, UI-53. Решение — D-UI-235, раздел Ф2. Как писать — `docs/writing-docs.md`.

**Критерии.** Случаи зелёные; `check`, `browser`, мутации запускает менеджер.

## Сдача

Пишет исполнитель.

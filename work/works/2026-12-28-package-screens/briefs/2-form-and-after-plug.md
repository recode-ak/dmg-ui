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

**Статус:** готово; гейт — за менеджером.

**Сделано.**

- (а) `CatchFormSpec` `{ error, form: true }` (взаимные `never` с `field`), `ScreenDef.catchForms`, `catchForms` в нормализации, `props.form` ребра `catches`, `ScreenAction.hasForm`, `RefusalText.keepsForm`; `ActionRun` не зовёт `caught` для кода на форме у действия с формой. UI-39 и UI-53.
- (б) `ScreenCode.afterPlug?`, тип `AfterPlugContext`, `ScreenUnit.afterPlug` (ответ без сверки); сверка — `ActionRun.redirected`.
- Экспорт: `CatchFormSpec`, `AfterPlugContext`.
- Документы: D-UI-235 (два раздела и заголовок), `story-screen-notification.md`, `service-module.md`, `reference/rules.md` (UI-39, UI-53), `channel-package.md`.

**Отступления:**

- Вне «Границ»: `graph/ui-props.ts` (строгая схема свойств ребра `catches` отвергла бы `form`), `graph/ui-kinds.ts` (описание ребра).
- Тесты — в новых файлах рядом, а не в `screen-instance.plugs/plug-variants/form.test.ts` и `conversation-wizard-outcomes.test.ts`: своя сцена, общие фикстуры (кнопки экранов) не менялись — `screen-instance.catch-forms.test.ts`, `screen-instance.after-plug.test.ts`, `conversation-wizard-form-refusal.test.ts`.
- Случаи 4–5 написаны после кода ядра; красные проверены поломкой (ниже).
- Название UI-39 в каталоге — «Отказу на поле или на форме есть куда лечь».
- Сверх списка брифа — строка `refused` в `channel-package.md`.

**Проверки.**

- `bun test packages/core/src packages/chat-ui/src/conversation/conversation-wizard-form-refusal.test.ts checks/` — 3706 pass, 0 fail.
- `bun test` `conversation-wizard-outcomes.test.ts` (вместе с ядром) — зелёный.
- `bunx biome check` по своим файлам — чисто.
- `bunx dmg-core docs --check` — нарушений нет (74 документа).
- `tsc` (в том числе `@ts-expect-error` в `screen-def.test.ts`), `bun run check`, `browser`, мутации — не запущено: запускает менеджер.

**Чем падали красные тесты.**

| Тест | Падение до кода |
|---|---|
| `screen-def.test.ts`, «catches на форме»: `catchForms` и нормализация | `catchForms` — `undefined` |
| `refusal-text.test.ts`, «отказ на форме» (2) | `form.keepsForm is not a function` |
| `catch-forms`: одно поле, несколько полей | `exited` вместо `refused`: позван `caught` |
| `catch-field.rule.test.ts` (5 нарушений), `talk.rule.test.ts` (1), `ui-graph-provider.test.ts` (1) | строк правила нет, у ребра свойства `{}` |
| `after-plug`: другие параметры | `stayed` вместо `moved` |
| `after-plug`: бросок, не адрес, чужой экран | записей `defect` 0 вместо 1 |
| `conversation-wizard-form-refusal` (2), поломка: в `ActionRun` признак формы заменён на `false` | мастер закрыт выходом «Закрыто»; кнопки «Пред.» нет |

Зелёные и до кода (характеризация): действие без полей и строки, вариант вклада со своей заметкой, `afterPlug` с теми же параметрами, `undefined`, без метода, «не зовётся».

Случай 3 — прежние тесты `catches с полем` и без поля. Случай 5: `REQUEST_CONFLICT` `input`, `executed`, `in_progress` — `conversation-wizard-outcomes.test.ts`, «Мастер — запрос уже принят»; не дублировано.

**Поиск по документам.** `git grep -n "catches" -- docs llms.txt`: в `llms.txt` — нет; правлены листы из «Сделано»; оставлены без правок `channel-package-view.md` и `messenger-package.md` (тексты отказов и действия уведомления — не меняются), `story-screen-notification-run.md`, `frontend-tasks-form.md` (пример поля — верен), прежние решения и `roadmap/discussion.md`. `covers:` и `docs:impact` в `dmg-ui` нет (`docs/roadmap/discussion.md`) — список по `git grep` и «Что куда писать».

**Крайние случаи и лишние тесты.** Случаи брифа закрыты все; лишних не вижу: `refusal-text` держит признак, `catch-forms` — проводку в исполнителе.

**Гейт** (менеджер): `bun run check` — 0, 10397 тестов, `tsc` чисто. `browser`: первый прогон 132 из 133, упал `history-calibration` (сверка порядка событий Chrome, наш код не зовёт); ещё пять прогонов подряд — 133 из 133: гонка теста, в хвосты. Мутации: с явными `--tests` (для `action-run.ts` команда тестов по имени не нашла) выжили 4: два по делу — тест «у своего действия не зовётся» не ловил переход с заметкой, поправлен; один — случай UI-39 «кода без привязки, действие без полей», добавлен; один показал лишнюю проверку `'to' in transition` — убрана.

**Пробелы:** страничный канал на коде с `form` запуском не проверялся; чтением — `page-form-model.ts:198`: отказ без поля форму не снимает, текст встаёт замечанием области.

**Сомнения.**

- Страница (`web-ui`, не трогалась): как она показывает отказ на форме с `caught: true` без поля — не сверено.
- Адрес своего экрана, собранный в обход `Def.at`, `ActionRun` по схеме `params` не сверяет — как и у `done`; цена сверки — повторный разбор параметров.

**Хвосты.**

- `CHANGELOG.md`, «Готовится», не правил: шаг «Итог» работы.
- `story-screen-notification.md` — 150 строк из 150: следующее дополнение потребует деления.
- Во время фазы в копии шли чужие коммиты Ф1 (`f521ae3`, `18877fe`); пересечений с правками Ф2 нет.

**Гейт на сведённой ветке** (Ф1–Ф3): `bun run check` — 0, 10439 тестов; мутации `action-run.ts`, `catch-field.rule.ts`, `screen-action.ts` — 39, выживших нет.

**Проба гайда** (агент без контекста, Sonnet medium, 149 тыс. токенов): экран с формой, вклад и `afterPlug` собраны, 5 тестов зелёных; форму `catches` выбрал верно в обоих случаях. Пробелы:

- код «сервис не ответил», где свои слова при `form` и почему повтор безопасен — дописано в `story-screen-notification.md`;
- `RuntimeKit` со своим набором, обязательные `screens: []` и `stories: []` у модуля только со вкладом, вид `address` в исходе `moved` — прежние пробелы, не от этой работы: в хвосты.

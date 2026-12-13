# Бриф Ф1: сквозной срез вклада (трек 17)

Вход: [spec.md](./spec.md), [plan.md](./plan.md). Режим — новое поведение, TDD (красный → минимальный код → зелёный). Навык слоя — `docs/guides/index.md`, раздел «Навык слоя»; что куда писать — `docs/writing-docs.md`. Гейт фазы — `flock ~/.cache/heavy-run.lock bun run check` (тяжёлый прогон только так). Коммит — не делать: вернуть менеджеру diff и строку сдачи.

## Что сдаёт фаза

Механизм «место сервиса — вклад потребителя» насквозь для варианта-решения в беседе: сервис ставит место на экран, потребитель объявляет вклад в своём модуле, набор собирает, экран сервиса показывает тексты вклада, нажатие варианта зовёт UC потребителя и даёт заметку итога (успех и ожидаемый отказ). Без графа (Ф2), без перехода/ссылки/ввода/Telegram/страницы (Ф3), без уведомлений (Ф4).

## Описание (`packages/core/src/manifest`)

1. **`SocketDef`** (`socket-def.ts`, `.types.ts`), `extends Def`, `dmg = 'socket'`. Спека: `DefSpec` + `given: v.GenericSchema` (что сервис даёт вкладу), `take?: v.GenericSchema` (что берёт от вклада), `texts: Record<string, { label; description; required?: true; many?: true }>`, `variants: 'any' | Record<string, { kind: 'press' | 'go' | 'link'; required?: true }>`. `normalize()` — минимальный (граф — Ф2, но форма должна сериализоваться). Понятий задач в ядре нет.
2. **`PlugDef`** (`plug-def.ts`, `.types.ts`), `dmg = 'plug'`, генерик по спеке (как `ScreenDef`). Спека: `DefSpec` + `socket: AnySocketDef`, `key: string`, `reads: AnyUseCaseDef[]` (query), `data: v.GenericSchema`, `texts: Record<string, string | readonly string[]>` (подстановки `{путь}` из `data` — `DefText`), `variants: Record<string, VariantSpec>`.
   - `VariantSpec` в Ф1 — только решение: `ItemTexts & HintText & { effect: string; uc: AnyUseCaseDef; input?; fields?; confirm?; done?: string; catches?: readonly { error: AnyErrorDef; note: string }[] }`. `effect` — «что будет» (`{путь}` из `data`); `done` — текст заметки после успеха, `catches[].note` — при отказе с этим кодом (оба с `{путь}` из `data` вклада). Тип варианта сделать объединением с местом под `go`/`link` (Ф3), сейчас только ветка решения.
   - Конструктор строит действия вариантов — **`PlugAction extends ScreenAction`** (`plug-action.ts`): имя `<вклад>.<вариант>`, поля `plug`, `variant`, `effect`, `done`, `catches`. Тексты для бросков — с именем вклада.
3. **`UiModuleSpec`**: `sockets?: readonly AnySocketDef[]`, `plugs?: readonly AnyPlugDef[]` (поля `UiModuleDef` — пустой массив по умолчанию, `normalize` — имена, ключи только где есть, чтобы снимки графа продуктов не менялись).
4. **`ScreenSpec.sockets?: readonly { socket: AnySocketDef; at: string }[]`** — место на экране; `at` — путь (`DataPath`) в `data` к показу вклада или к массиву показов. Def экрана не знает вкладов.
5. **Сборка — `UiSetDef`** при построении (Def не мутировать!): по местам экранов своих модулей собирает вклады своих модулей. API набора: `actionsOf(screen)` → свои действия ∪ действия вариантов вкладов его мест (кэш по экрану); `plugsOf(screen)` (или `binding(screen)`) → вклады мест экрана; бросок — два вклада одного места с одним ключом, совпадение имени действия варианта с именем действия экрана или другого варианта. Вклад, чьё место не в наборе, — не бросок (правило графа Ф2).

## Исполнение (`packages/core/src/runtime`, `screen`)

6. **`PlugCode`** (класс-основа, как `ScreenCode`): `load(ctx: { given; read; context })` → `Promise<{ data; take } | undefined>` (`undefined` — дела нет); `commands?: { [вариант]: (ctx: { data; given; input; context }) => вход UC }` — без записи вход UC = вход варианта. Типизация по спеке вклада (данные — `v.InferOutput` `data`, `given` — по схеме места).
   - Реестр: `CodeLoader.plug(def, () => import(...))` в `<m>-codes.ts` потребителя; полнота UI-06 (`ui-completeness.ts`, `CodeLoaders`) — ровно один загрузчик на вклад модуля; `ModuleRegistries.owners` — ещё вклады. `ModuleRegistries.required` для приложения — ещё модули вкладов мест используемых экранов.
7. **Юнит экрана, связанный со сборкой.** `ScreenUnit` строит шаги и вид по действиям, которые ему дали (по умолчанию — `def.actions`), а не по `def.actions` напрямую; `ScreenLogic` — тоже. `AppCodeLoaders.screen(def)` отдаёт юнит, связанный с набором (`set.actionsOf(def)` и юниты вкладов), кэш на сборку. Прочие места, читающие `unit.def.actions` (`screen-help.ts`, `instance-views.ts`, …), — через `unit.actions`. `RefusalText` юнита — коды экрана ∪ `catches` вариантов.
8. **Порт показа в загрузке.** `LoadContext.plugs.show(socket, key, given)` → `Promise<PlugShow | undefined>`: вклад по `(место, ключ)` из сборки; нет — `undefined`; иначе `load` кода вклада с `DeclaredReads` по `reads` вклада, `given`/`data`/`take` — по схемам (не по схеме — `CodeDefect`). `PlugShow`: `{ plug, key, texts (заполненные, пустые строки `many` выброшены, пустой одиночный — нет ключа), variants: { action, label, effect }[], take, given, data }`. Схема показа для `data` сервиса — `PlugShow.schema(socket)` (valibot). Сервис без места — порт бросает `CodeDefect` на чужое место.
9. **Исполнение варианта — `ActionRun`.** Действие-вариант: доступно, только если в `data` по `at` есть показ его вклада (иначе `hidden` — и в виде, и при нажатии); шаг — от юнита вклада: `command` строит вход из показа; после успеха — переход на свой экран с заметкой вклада, при отказе с кодом из `catches` варианта — то же с её текстом; прочий отказ — как у экрана. Заметка: значение заметки вклада (`{ plug, variant, outcome, data }`), сверка — **в `ActionRun.noteText`** (одна точка: свой экран или вклад этого действия), текст — `DefText.fill` из данных показа; пустой — без заметки. Исход — `stayed` с `note` (перечитывание на месте).
10. **Маршруты UC сервера** (`server/uc-routes.ts`): у экрана — `reads` ∪ UC `set.actionsOf(screen)` ∪ `reads` вкладов его мест.

## Беседа (`packages/chat-ui`)

11. Подписи действий — по действиям набора (`labelsOf` в `screen-composer.ts`, мастер `wizard-forms.ts`): вариант вклада — кнопка с подписью варианта. Помощник для представления сервиса (например `PlugLines.of(show)` в `chat-ui`): строки текстов показа и строки «подпись — что будет» вариантов. Страницу и Telegram не трогать (Telegram — та же беседа; подписи придут сами — проверить, что не сломано).

## Учебный проект (`packages/example`)

12. Место «раздел профиля» у `profile` (`SocketDef` в модуле `profile`, место на `ProfileSummaryScreenDef`, `given` — `{ userId }`, договор: тексты `title` (обязательный), `lines` (`many`); варианты `'any'`). Вклад `todo`: «Мои задачи» — чтение задач владельца, тексты «Открытых задач: {open}», вариант «Выполнить все» (`CompleteTasksUcDef`, `confirm`, `effect`, `done` «✅ Выполнено задач: {open}», `catches` `TASK_ALREADY_DONE` → «ℹ️ …»). Код вклада — `frontend/todo/logic/...`, реестр `todo-codes.ts`. Представление профиля в беседе показывает раздел (строки показа). Учебный проект — образец для продуктов: имена по правилу 3 «Принципа» ядра (код по роли), раскладка папок — D-UI (папки сторис; вклад — в папку сторис или `shared/`).
13. Истории беседы учебного проекта (`*.story.test.ts`/история беседы): человек открывает профиль — видит раздел задач; «Выполнить все» → подтверждение → заметка «✅ Выполнено задач: N» и обновлённый раздел; гонка — заметка отказа. Новый текст перед видом сверять сквозной историей беседы, а не только таблицей исходов (урок трека 13).

## Тесты и проверки

- Конструкторы: сочетания договора и вклада — бросок где обязан (два ключа, конфликт имён); пустые тексты `many` выбрасываются; `effect` с подстановкой.
- Сборка: `actionsOf` без мест — `def.actions` тот же; два набора с одним экраном сервиса — каждый свои вклады (Def не мутирован).
- Исполнение: показ есть/нет → видимость; успех → `stayed` с заметкой; `catches` → заметка; чужой отказ → отказ; `command` строит вход; данные вклада не по схеме — дефект.
- Убыль тестов — списком в сдаче (что защищал → где покрыто).
- Ловушки: адрес учебного списка с `{ page: 0 }` в `packages/core` не писать (сканер слов канала `checks/channel-word-scanner.ts`; в ядре нет слов `page`, `button`, `url`…); bun `toMatchObject({ f: expect.stringContaining(…) })` подменяет поле — проверять поле отдельно; после переименования теста сверять `__snapshots__`.

## Сдача (вернуть менеджеру)

Строка «Ход» для `tasks.md`: что сделано (файлы), крайние случаи, убыль тестов, что не затронуто по `bun run docs:impact` (если есть) или почему, перечитанные JSDoc и листы над изменённым кодом, итог гейта (число pass), открытые вопросы. Документы (гайды, справочник) — Ф4; JSDoc и `docs/reference` для новых публичных имён — если `docs --check` требует.

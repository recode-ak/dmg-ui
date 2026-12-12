# Бриф Ф1. Экран в беседе и Telegram насквозь

Вход — [plan.md](../plan.md) § 3, § 4 Ф1; spec — К-1, К-3, К-4, К-5, К-10, К-11. Бриф — заказ исполнителю: spec читать не нужно.

## 1. Цель и режим

Автор объявляет кнопку-ссылку **действием экрана в Def**: `actions: { join: { label, description, link: 'group.inviteUrl' } }` — путь к строковому полю `data`. Беседа и Telegram показывают её URL-кнопкой на последнем сообщении вида с подписью из Def; мессенджер без `capabilities.links` — ссылкой в конце текста. Ссылки представления (`kit.link`, 3-й аргумент `kit.message`, `ViewMessage.links`) удаляются.

Режим — новое поведение; удаление ссылок представления — ломающее (так задумано).

## 2. Границы

**Трогаем:**
- ядро: `packages/core/src/manifest/screen-def.types.ts`, `screen-action.ts`, `screen-def.ts`; `packages/core/src/screen/screen-code.types.ts` (`ActionSteps`); `packages/core/src/runtime/screen-unit.ts`, `action-run.ts`, `screen-help.ts`, `outcome.types.ts` (`ActionView`); новый помощник пути `DataPath` (ядро, рядом с манифестом или `runtime`);
- `chat-ui`: `packages/chat-ui/src/view/view-kit.ts`, `view.types.ts`, `screen-composer.ts`; `packages/chat-ui/src/conversation/conversation-replies.ts` (`screen`), `conversation-outcomes.ts` (устаревшая ссылка); `packages/chat-ui/testing/limits/*` (экран);
- страница — **минимально**: `packages/web-ui/src/view/page-form-model.ts`, `page-renderer.ts` и учебный `packages/example/src/frontend/web-kit/region-controls.ts` не делают формы/кнопки из действия с `link` (рисовать ссылку — Ф4);
- пример: `platform/ui/users/view-user/user-card.screen.ts`, код `frontend/users/logic/view-user/user-card.scode.ts`, чат-представление `frontend/users/chat/view-user/user-card.view.ts`, `logic/shared/user-page.ts`.

**Не трогаем:** уведомления (Ф2); граф, свойства, правила (Ф3 — свойство `link` в графе пока не появляется: `UI_PROPS.action` — `strictObject`, поэтому в нормализацию графа (`UiNodes`) поле не передавать; `NormalizedAction.link` — да); рисование ссылки страницей (Ф4: веб-карточка пользователя пока рисует свою ссылку `LinkModels` как сейчас); край канала — `MessageLink`, `TextMessage.links`, `MessageFit`, `TelegramKeyboard`, `ExternalUrl`, отпечаток и снимок беседы — без правки; документы `docs/` (Ф5), кроме JSDoc в коде.

## 3. Было → станет

- **Было:** представление ставит ссылки — `kit.message(text, options, [kit.link(label, url)])`; ядро о ссылках не знает.
- **Станет:**
  - `ActionSpec.link?: string`. Действие-ссылка — без `uc`, `to`, `input`, `fields`, `confirm`, `row`: иначе бросок конструктора `ScreenAction` (текст по образцу ошибок `ActionFields`, с именем экрана и действия). `visible`, `hint` — можно.
  - `ScreenAction.link: string | undefined`; `normalize()` даёт `link` только у ссылки (иначе ключа нет — прежние нормализации побайтно те же).
  - Код экрана не задаёт шаг действию-ссылке: тип `ActionSteps` такие ключи не перечисляет; `ScreenUnit` не требует `done` у ссылки, а шаг, заданный ссылке, — `CodeDefect` («код экрана задал шаг действию-ссылке <имя>»). Доступность (`availability`) у ссылки — обычная.
  - `ScreenUnit.present`: у действия-ссылки адрес — `DataPath.value(data, link)`; нет строки или пустая строка → действия в виде нет; ответ доступности `hidden` или `disabled` → нет; «только чтение» ссылку не гасит. Иначе `ActionView` `{ name, hint?, availability: { kind: 'available' }, fields: [], link: <адрес> }`.
  - `ActionRun.run`: действие-ссылка → `unavailable('unknown')` — после `unit.action`, до проверки `readOnly`; шаг и UC не зовутся.
  - `ScreenHelp` — ссылка уже попадает в «Что можно сделать» (`items`; `isLead` — `false`, целей нет): правки кода не нужно, только тест.
  - `ScreenComposer`: `options()` пропускает действия с `link`; ссылки последнего сообщения — `MessageLink { label: подпись из Def, url: view.link }` в порядке вида (после `withChoices`, до запаса текстом); `check()` больше не проверяет ссылки представления. Выход составителя — `ComposedScreen.messages: readonly ComposedMessage[]`, `ComposedMessage = ViewMessage & { readonly links?: readonly MessageLink[] }` (тип во входе `chat-ui`); публичный `ViewMessage` ключа `links` не имеет. Читатели выхода переходят на `ComposedMessage`: `ConversationReplies.screen`, `conversation/screen-fingerprint.ts`, `dialog/dialog-renderer.ts`, `testing/limits/screen-limits.ts`.
  - `ViewKit.link` и 3-й аргумент `ViewKit.message` удалены; `ViewMessage.links` удалён.
  - Устаревшая ссылка беседы: запись ссылки беседы ведёт к действию, которое в Def экрана — ссылка (`def.actions[name].link`, клавиатура до подъёма), — беседа показывает `CONVERSATION_TEXTS.stale` («Эта кнопка устарела.») **до** вызова исполнителя (`ConversationOutcomes.unavailable('unknown')` бросает — туда не доходить). Ревизия проверяется раньше — при сменившемся виде будет «Экран обновился.», это верно.
  - Пример: в `UserCardScreenDef` — `data.pageUrl` (строка, `F.*` по образцу соседних полей) и действие `page: { label: 'Страница пользователя', description: …, link: 'pageUrl' }`; адрес кладёт загрузка кода карточки (`UserPage.url(userId)`); чат-представление — без `kit.link`. Пример `active` в Def получает `pageUrl`.

## 4. Что уже есть

- Обход пути по `data` — сейчас в `packages/core/src/screen/action-rows.ts:56` (по данным) и `rules/row-action.rule.ts:80` (по схеме). `DataPath` — общий помощник: в Ф1 — обход по данным, им же пользуется `action-rows.ts` (поведение строк прежнее); обход схемы добавит Ф3. Экспорт `DataPath` во входе `dmg-ui` (его прочтёт CH-01 в Ф2).
- Ссылки на сообщении после составителя уже текут до `TelegramKeyboard`, `MessageFit`, `MemoryMessenger`, отпечатка и снимка — их не трогать.
- Запас текстом — `ScreenComposer.textLinks`: работает на ссылках сообщения показа; Ф2 вынесет его в общий `LinkText` — в Ф1 можно оставить на месте.
- Тесты-образцы: `screen-composer-links.test.ts`, `conversation-button-links.test.ts`, `example-limits.links.test.ts` — переписать с `kit.link` на действие-ссылку в Def (сценарии те же: кнопка, запас текстом, плохой адрес, длинный адрес, `options.max`, отпечаток).

## 5. Контракты

- `ActionSpec.link?: string` — путь через точку к строковому полю `data`.
- `ScreenAction<I, U, L extends string | undefined = string | undefined>` с полем `readonly link: L`; `ScreenActions` передаёт `LinkOf<A>`; `ActionSteps` отсекает ключ: `as D['actions'][K]['link'] extends string ? never : K`; `AvailabilityFns` ключи-ссылки оставляет. `AnyScreenDef` присваивается от любого экрана, как сейчас (`L` ковариантен).
- `NormalizedAction.link?: string`.
- `ActionView.link?: string` — адрес; есть только у действия-ссылки, которое показано.
- `DataPath.value(data: unknown, path: string): unknown` (значение по пути или `undefined`) и, для ссылок, `DataPath.url(data, path): string | undefined` — непустая строка, иначе `undefined` (пустая строка, `null`, не строка, нет поля). Точные имена — на исполнителе, смысл — этот.
- Публичный вход `chat-ui`: без `ViewKit.link`; `ViewMessage` без `links`; `MessageLink` остаётся.

## 6. Сохраняемое поведение

Экраны без действий-ссылок: вид экземпляра, сообщения, отпечатки, снимки беседы — побайтно прежние (К-11). Край канала — прежний.

## 7. Случаи

Ядро (юнит):
1. Def с `link` нормализуется с `link`; без — без ключа.
2. `link` вместе с `uc` / `to` / `input` / `fields` / `confirm` / `row` — бросок конструктора (по случаю на ключ, таблицей).
3. `present`: адрес по пути (вложенный путь) → `ActionView.link`; поля нет / `undefined` / `null` / `''` / не строка → действия нет; `hidden`, `disabled` → нет; «только чтение» → ссылка есть.
4. `ScreenUnit`: у ссылки без шага — без броска; шаг у ссылки — `CodeDefect`.
5. `ActionRun`: ссылка → `unavailable: unknown`, шаг и UC не зовутся.
6. `ScreenHelp`: ссылка в «Что можно сделать».
7. Типы: экран со ссылкой — код без шага ссылки компилируется (тест типов `expectTypeOf`/`@ts-expect-error` по образцу соседних `*.types.test.ts`, если такие есть).

Чат (интеграция через `MemoryMessenger`, беседа):
8. Карточка со ссылкой: последнее сообщение — `links: [{ label из Def, url }]`, вариантов-действий для ссылки нет; Telegram — URL-кнопка первым рядом (сквозной тест `tg-bot`, если есть образец экрана со ссылкой — перенести).
9. Мессенджер без `capabilities.links` — ссылка в конце текста; небезопасный адрес — одной подписью.
10. Небезопасный адрес у `MemoryMessenger` — `rejected` (как сейчас для `kit.link`); длинный — отброс с `warn`.
11. Нет адреса — сообщение без `links`, отпечаток как у экрана без ссылки.
12. Устаревшая ссылка беседы на действие-ссылку — «Эта кнопка устарела.».
13. CH-01 экрана: подпись и адрес ссылки примера меряются (`example-limits.links.test.ts`).

Не проверять повторно: работу `TelegramKeyboard`, `MessageFit`, `ExternalUrl` — они не меняются.

## 8. Критерии приёмки фазы

- Случаи выше зелёные; `grep -rn 'kit\.link' packages/ --include=*.ts` — пусто; в `view-kit.ts` нет метода `link`, в `view.types.ts` у `ViewMessage` нет `links`; страница (`PageFormModel`, `PageRenderer`, `region-controls`) не рисует ссылку кнопкой действия, снимки страницы примера прежние, кроме карточки пользователя, если её снимок видит новое поле `pageUrl`.
- `flock ~/.cache/heavy-run.lock bun run check` — зелёный (биом, tsc обоих проектов, `bun test`, `docs --check`).
- Правила: CODE-04 (ссылки в коде — на ID решений; новое решение будет D-UI-168 — в JSDoc ссылайтесь на него), JSDoc на русском, стиль соседнего кода.

## 9. Документы

`docs/` — в Ф5. В фазе — JSDoc изменённых типов и классов (`@see D-UI-168`).

## 10. Данные, доступ

Снимок беседы — формат прежний; устаревшая запись — случай 12. Адрес — только из поля, объявленного в Def; проверка — край канала.

## 11. Не покрыто платформой

Нет.

## 12. Комнаты

Одна комната исполнителя: тест раньше кода (красный → код → зелёный), коммиты по шагам (`feat(core): …`, `feat(chat-ui): …`), только свои пути (`git commit -- <пути>`, не `-a`). Ревью — отдельной комнатой после Ф2.

## 13. Риски, решено без человека

- Тип признака ссылки в `ScreenAction` может потянуть правку `AnyScreenDef` и `ScreenActions` — держать `AnyScreenDef` структурным, как сейчас.
- Тест браузера страницы (`bun run browser`) Ф1 не запускает: веб меняется минимально (без формы ссылки), рисование — Ф4.

## 14. Сдача

*Пишет исполнитель:* что сделано, коммиты, итог гейта (число тестов), отклонения от брифа и почему.

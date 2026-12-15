# platform-architect: контракты Ф2–Ф4 (трек 28)

Комната — задание (Plan, opus), только чтение; код на `59ba244` и незакоммиченная Ф1. Полный ответ — ниже выжимкой; брифы Ф2–Ф4 строятся на нём.

## Ф2 — показ справки (`chat-ui`, ядро не трогаем)

- Тексты: `HelpTexts` = `{ heading; index («К справке»); resume («Вернуться»); buttons; input; more; notices; commands }`; раздел — `{ readonly revision: 1; label; …строки }`, ключи строк — как в Ф1, включая условные (`numbers`, `press`, `start`, `link`). Строки с подписью кнопки или словом команды — шаблоны со слотами `{next}`, `{prev}`, `{command}`, `{entry}` (внутренний тип `Slot<K>`); заполнение — `DefText.fill` (D-UI-175). `HELP_SECTION_TEXTS … as const satisfies HelpTexts`. `ConversationTextOverrides.help?: HelpTexts` — полный набор.
- `tsc` ловит: ревизия раздела — литерал (`revision: 2` → ошибка у продукта), новый раздел или строка — новый обязательный ключ, снятая строка — лишний ключ литерала, нет слота — ошибка шаблонного типа. Запасной вариант, если типы тяжелы: проверка при сборке `Conversations` (отказ), но уже не `tsc`.
- Ссылка: `RefEntry`/`RefTarget` `{ ref; kind: 'help'; to: HelpSectionKey | 'index' | 'resume'; label; message?: NoticeMessage }`; справка без экрана — «В начало» записью `home`; `RefTable.delivered` ставит `message` записям `notice` и `help` (D-UI-150).
- Сообщение: `ConversationReplies.help(body, sections, open, live): Message` — одно для оглавления и раздела; порядок: «К справке» (в разделе), разделы (мастер — `input` первым), «Вернуться» / «В начало».
- `ConversationOutput.aside(message): Promise<MessageHandle | undefined>` — как `note` (сбивает положение), возвращает handle.
- Нажатие `help`: раздел/оглавление → `messenger.update(handle)`, ссылки старого сообщения снимаются; `edited: false` или без `edit` → новое сообщение (как `ConversationNotices.settle`). `resume` → мастер — `input.reask`; живой экран — `screens.show()`; иначе `screens.home`.
- Превью: `MessagePreview.help(p: HelpPreview): { index: Message; sections: { key; message }[] }`, `HelpPreview = { app; view?; wizard?; links?; home?; texts? }`.
- Экспорт `dmg-ui/chat-ui`: `HelpTexts`, `HelpSectionKey`, `HELP_SECTION_TEXTS`.
- Совместимость: `/help` — сообщение с кнопками (тесты и снимки продуктов); `RefEntry` и `ConversationSnapshotSchema` шире — исчерпывающий `switch` по `RefEntry.kind` у потребителя не соберётся; откат — снимок с записью `help` не примется (`badSnapshot`, беседа с нуля, `conversations.ts:274–277`), версию снимка не поднимаем (образец `reply`, D-UI-175). `HelpText.of`, общая справка, `HELP_TEXTS` — как есть.
- Места: `grep -rn "case 'home'\|literal('home')\|kind: 'home'" packages/chat-ui/src --include=*.ts` (`conversation.ts:591`, `ref-table.ts:106`, `conversation-snapshot.ts:181`, `conversation-replies.ts:323`); `grep -rn "helpText\|HELP_SECTION_TEXTS\|spec\.texts\|delivered(" packages/chat-ui/src`; `grep -rln "/help\|kind: 'help'" packages/*/src`. Правила UI-xx не затронуты.
- Отступление от SC-1 (решает tech-lead): мессенджер с `options.max < 7` — листание «Ещё» потребовало бы `page` с `of: 'help'`; предложение — не листать, «Вернуться» держать всегда.

## Ф3 — заметки действия уведомления (ядро `dmg-ui`, канал — одно место)

- `NotificationSpec.notes?: Record<string, NoteSpec>`; `NotificationDef.notes`; класс `NotificationNote` (`with`, `text`, `normalize`), общее со `ScreenNote` — внутренний помощник; `NotificationNoteValue = { notification; note; data? }`.
- `NotificationCode<D>.done?(done: NotificationDone<D>): NotificationNoteValue | undefined`; `NotificationDone<D>` — объединение по действиям: `{ action; input; output }` по UC действия.
- `NotificationActionsSpec.codes: AppCodeLoaders` (обязательное); после `result.ok` — `codes.notification(def)` → `done?.(…)` → сверка → `{ kind: 'done'; reply; note? }`.
- Источник «что сделал UC» — выход UC в метод (как `ActionStep.done(ctx, output)`); перечитывание не берём. Всплывающий ответ — `reply` (CH-01, 200 у Telegram); правка сообщения — `note ?? reply`; без `edit` — `react(note ?? reply)` с `MessageFit`. Канал: `act`, `settle` (`conversation-notices.ts:131–162`).
- `NormalizedNotification.notes?`; свойство узла уведомления; правила UI-13, UI-14, UI-26, UI-44 — на заметки уведомления.
- Совместимость: `tsc` — прямые конструкторы `NotificationActions` (`core/testing/ui-runtime.fixture.ts`, свой канал продукта), подделки `AnyNotificationDef` без `notes`. Снимок беседы не меняется.
- Риски: бросок `done`, чужая заметка, имя не из `notes`, данные не по схеме, бросок загрузчика → дефект в наблюдатель и `reply`; успех UC не превращается в отказ.

## Ф4 — цель исхода по данным выхода (ядро `dmg-ui`)

- `ScreenDef.atExit(from: { [param]: путь в data выхода }): ExitAddress<this>`; класс `ExitAddress` (`address/exit-address.ts`): `address(data): Address | undefined` (`DataPath.value`, `v.safeParse` по `params`).
- `OutcomeAfter = 'back' | 'home' | Address | ExitAddress`; `NormalizedAfter`, `UiOutcomeAfterProps` — ветка `{ screen; from }`; схема `ui-props.ts:13`.
- `ExitTargets.of/find(screen, exit, data)` — `data` обязателен; собранный адрес — `{ kind: 'at' }`, не собран — `back`. Беседа — `exited(…, data, …)` (`conversation-outcomes.ts:265`); ветка `at` (`conversation-screens.ts:200–203`) не пишет закрытый экран в путь. Страница — `page-client.ts:643`.
- Правило **UI-49**: выход исхода с `atExit` имеет `data`, путь каждого параметра ведёт к полю данных выхода (`DataPath.branches`), ключи — поля `params` цели.
- Граф: экран статичен — `redirects` как сейчас, помощник `screenOf(after)` вместо двух `instanceof Address` (`ui-edges.ts:74`, `ui-story-entries.ts:115`); UI-05, UI-36, UI-22, UI-25 — без правки.
- Совместимость: `tsc` — свой пакет канала с `ExitTargets.find` без `data`, разбор `OutcomeAfter` «адрес, иначе строка»; граф без `params` у `after` — только у продуктов с `atExit`. Откат — Def с `atExit` не соберётся.
- Риски: беседа и страница — после выхода карточка, «Назад» не на закрытый; нет поля → `back` (вопрос: запись в лог канала); UI-49 случаи; нормализованная форма по `UI_PROPS`.

## Для Ф5

Три решения с «Что сломано» по пунктам выше; «Подъём» — `tsc` open-school на дереве выпуска.

# Сдача Ф2б: покрытие уведомлений

**Назначение:** сдача Ф2б трека 43 исполнителем (tech-lead, test-designer, developer — одна комната-задание) ревью фазы.

**Бриф:** [briefs/f2b.md](../briefs/f2b.md). **База фазы:** `094876b`. **Коммиты:** `f8fc2e9` — бриф; `838ff3c` — исход доставки, запись `undelivered`, D-UI-211, DEBT-UI-21 сужен; `9008e0a` — исход вызова у `MemoryBotApi`, стенограмма «не дошло», `answer()`, заметки 12 и 13; `cb37d21` — имена тестов без ссылки на ревью трека; `18cb028` — покрытие: запись мира, `notificationCoverage`, `test:notified`, D-UI-212, документы; `c9fddeb` — тест «уведомление набора вне приложения» усилен по ручному мутанту; сдача — этим коммитом.

## Статус

Готово. Сделано:

- **Исход доставки** (`dmg-ui/server`): `DeliveryOutcome = 'delivered' | 'repeat' | 'undelivered'`; `NotificationDelivery.deliver` — `Promise<DeliveryOutcome | void>` (`void` — как `delivered`; `biome-ignore noConfusingVoidType` с причиной — совместимость порта `Promise<void>`). `Conversation.notify` отдаёт исход беседы, `Conversations.deliver` — `Promise<DeliveryOutcome>`: нет уведомления в наборе, нет собеседника, чужая беседа, хранилище, отказ и бросок порта, дефект — `undelivered`; логи прежние.
- **Запись наблюдателя:** `UiRecord` — ветка `{ kind: 'undelivered', node, trace, recipient, eventId, repeat }`; `UiNotifier.deliver`: `delivered`/`void` — `notified`, `repeat` — `undelivered` с `repeat: true`, `undelivered` и бросок — `repeat: false` (бросок — ещё `logger.error`, как было). Место — без правки.
- **Находка 4 ревью Ф2а:** `MemoryBotApi.outcome(call)` — исход в `WeakMap` рядом с журналом (журнал не тронут); стенограмма берёт номер сообщения из ответа порта, вызов без успеха — `- <кто>, не дошло (<что>): отказ порта <код> «<описание>»` / `сбой порта` / `ответа порта нет`; счёт отправок в стенограмме убран. `answer()` человека — только ответ, принятый портом. Тип `BotApiCallOutcome` — во входе.
- **Заметки 12, 13:** «Пришло» неудачи `walk` — ` (только кнопки)` у сообщения, где сменилась только клавиатура; неудача действия — `new Error(…, { cause })`.
- **Покрытие** (`packages/tg-bot/testing/coverage/`): `writeNotifiedNodes(records, env)` — уборка мира последним шагом пишет `<dir>/<pid>-<uuid>.json` (id узлов `notified`, без повторов, по порядку), переменной `DMG_UI_NOTIFIED_DIR` нет или пусто — ничего; `notificationCoverage({ app, dir })` → `{ missing, text }`, отказы — таблица брифа § 5. Вход `dmg-ui/tg-bot/testing` + `notificationCoverage` и типы.
- **Гейт примера:** скрипт `test:notified` (очистка `node_modules/.cache/dmg-ui-notified` → `bun test --parallel=2 --no-isolate` с переменной → `runner-coverage.ts`), `check` — `test:notified` вместо `test`. Сверка учебного бота — `packages/example/src/runners/tg-bot/runner-coverage.ts` (0 — всё доставлено, 1 — дыры, 2 — без каталога).
- **Сканер импортов:** зона `packages/tg-bot/testing/coverage/` — `node:fs`, `node:path` (остальной `tg-bot/testing` — как был).
- Документы — § «Документы».

**Отступления:** (сводка — также в брифе, § 14)

1. **Случай 6 — пользователь домена без Telegram, а не Борис.** У Бориса чат есть всегда (`RUNNER_PERSONS`), а `failOn('sendMessage')` попадает в ответ Анне раньше уведомления (проба: после `anna.say(boris.uuid)` — `editMessageReplyMarkup` Анне, `sendMessage` Анне, `sendMessage` Борису). `runnerWorld(offline)` — uuid пользователей домена без Telegram (`RunnerApp` их не слышит, `peers` → нет).
2. **Вне «Трогаем» брифа:** `checks/core-import-scanner.ts` — зона покрытия (у `tg-bot/testing` `node:*` запрещён, а покрытию нужны файлы; запись — D-UI-212); `docs/writing-docs.md` («Состав `check`»), D-UI-178 — «Уточнено D-UI-212», `docs/guides/channel-package.md` § 5; `runner-world.ts` (параметр `offline`); `conversation-notices.test.ts` — 11 ожиданий `true`/`false` переписаны на точный исход (бриф § 6 назвал только 9 в `conversations.test.ts`). `scripts/consumer-smoke.sh` не тронут — он проверяет только, что вход не пуст.
3. **Запись — функция `writeNotifiedNodes`** (файл `write-notified-nodes.ts`), а не класс со статикой: biome `noStaticOnlyClass`.
4. **Помощник теста уведомителя** — поле `outcome` в `Setup` (`ui-notifier.test.ts`), а не подкласс `StubDelivery`: переопределение с другим возвратом `tsc` не пускает.
5. **Имена тестов** коммита `9008e0a` несли «ревью Ф2а» — `TrackReferenceScanner` красный; снято `cb37d21` (хук гонит только `docs:check`).
6. Бриф — 12,3 тыс. знаков при пределе около 10 тыс.

## Проверки

| Что | Итог |
|---|---|
| гейт `flock ~/.cache/heavy-run.lock bun run check`, деревья `18cb028` и `c9fddeb` + сдача (повтор — тот же итог) | pass: lint — 2 предупреждения, оба чужие (`packages/core/src/runtime/notification-targets.ts:12` `noStaticOnlyClass`; `packages/core/src/server/ui-notifier.ts:29` — неиспользуемый `NotificationOutlink`, было `:28`), tslint, docs:check — нарушений нет (70 документов), `test:notified` — **9211 pass / 0 fail**, 458 файлов, «Покрытие уведомлений «exampleDialog»: доставлены все 2.»; 14,9 с (база 9188) |
| `bun run test:notified` отдельно | код 0; в каталоге 98 файлов миров |
| ручной мутант гейта: `DMG_UI_NOTIFIED_DIR=<каталог> bun test runner-bot.test.ts -t "поручение Борису"`, затем `runner-coverage.ts <каталог>` | код 1: `не доставлено ни одним тестом мира — 1 из 2: - exampleUi/todo/taskCompleted «Поручение выполнено»` и подсказка |
| `runner-coverage.ts` без аргумента | код 2, «каталог — первым аргументом» |
| **копия школы — база** (`~/.cache/t43-f2b-school`, `open-school` `7bcfb8c9a`, `dmg-ui 0.49.0`, `node_modules` копией, под `flock`) | `tsc --noEmit` — код 0; `bun test` — **7011 pass / 0 fail**, 633 файла, 19,9 с |
| **копия школы — новая версия** (`node_modules/dmg-ui` — распакованный `bun pm pack` дерева `c9fddeb`) | `tsc --noEmit` — код 0; `bun test` — **7011 pass / 0 fail**, 633 файла, 21,6 с — новых падений нет |
| копия школы удалена, оригинал | `git -C open-school status --short` — пусто |

База 9188 → 9211: + 4 (уведомитель), + 1 (сквозной без Telegram), + 2 (`MemoryBotApi.outcome`), + 2 (стенограмма), + 1 (`answer`), + 1 (`cause`), + 12 (покрытие: запись 4, сверка 8). Покрытие у школы не включали (бриф): школа не на мире пакета; её порт доставки — `Conversations` (`open-school/runners/bot/src/ui/open-school-bot.ts:159`), запись `notified` она не читает.

## Случаи брифа → тесты

| Случай | Тест |
|---|---|
| 1 | `conversations.test.ts`: 9 ожиданий `resolves.toBe('delivered' \| 'undelivered')`, «повтор по событию … исход — delivered, затем repeat», «порт отказал — исход undelivered…» |
| 2 | `ui-notifier.test.ts` «канал: не дошло — записи notified нет, запись undelivered…» |
| 3 | там же «канал: повтор по событию — запись undelivered с repeat: true…» |
| 4 | там же «бросок доставки — запись undelivered с repeat: false…» |
| 5 | там же «канал: дошло — запись notified…»; `void` — «запись notified — получатель…» без правки |
| 6 | `runner-bot.test.ts` «поручение пользователю без Telegram…» (отступление 1) |
| 7 | `write-notified-nodes.test.ts` «уборка мира с переменной окружения — файл…» |
| 8 | там же «переменной нет / пустая — ничего не пишется»; «два мира — два файла» |
| 9 | `notification-coverage.test.ts` «уведомление без доставки — в missing и в тексте…» |
| 10 | там же «файлы двух миров объединяются…» |
| 11 | там же «уведомление набора вне приложения — не дыра…» |
| 12 | там же — каталога нет, нет `*.json`, файл не JSON / не список / не строки |
| 13 | `chat-transcript.test.ts` «вызов, отказанный портом, — «не дошло»…» (проба ревью: `failNext`, два `say`, правка тем же) |
| 14 | там же «бросок порта — «сбой порта»; вызов без ответа порта…» |
| 15 | `memory-bot-api.test.ts` «outcome: ответ порта…», «outcome: вызов, придержанный holdOn…» |
| 16 | `telegram-world.test.ts` «answer: порт отказал ответу на нажатие…» |
| 17 | `walk-chat-case.test.ts` «снятие кнопок прежнего места … с пометкой «(только кнопки)»» (ожидание прежнего теста дополнено) |
| 18 | там же «неудача действия несёт исходную ошибку в cause» |

Красные до кода: исход — `conversations.test.ts` 13 падений (`undefined` вместо исхода), уведомитель — 3 (пишется `notified`, нет `undelivered`), сквозной — на коде до правки `kinds` содержит `notified`; стенограмма и порт — `outcome is not a function`, ложное «сообщение 1»; `answer` — отдаёт текст; `walk` — нет пометки, `cause` нет (проверено и на `git stash` кода); покрытие — `Cannot find module`.

## Мутации

Ручные (скрипт `~/.cache/t43f2b/mutate.py`, по одному дефекту, восстановление `git checkout`), 23 — убито 22, выжил 1 и закрыт тестом (`c9fddeb`):

| Мутант | Итог |
|---|---|
| уведомитель: всё — `notified`; `repeat` всегда `false`; бросок без записи; `void` — `undelivered` | убиты — 2–5 |
| беседы: нет собеседника, хранилище, дефект — `delivered`; чужая — `repeat` | убиты — 1 |
| запись: пустая переменная пишет; недошедшее в счёт; без сортировки; мир без записи | убиты — 7, 8 |
| сверка: без подсказки; не только `*.json`; не строки допустимы | убиты — 9, 12 |
| сверка: весь набор вместо `app.notifications` | **выжил** — файл нёс второе уведомление набора; тест 11 переписан (в файле только чужой узел, «1 из 1»), убит |
| порт: отказ без исхода; бросок без исхода | убиты — 13–15 |
| стенограмма: отказ — как дошедшее; ждущий — как дошедший | убиты — 13, 14 |
| человек: ответ без проверки исхода | убит — 16 |
| `walk`: без пометки кнопок; без `cause` | убиты — 17, 18 |

`dmg-core mutate` — за менеджером.

**Пробелы:** доставка в место (`PlaceDelivery`) и страницы (`PageDelivery`) исхода не отдаёт — `notified` о недошедшем там остаётся (DEBT-UI-21 сужен до них); скрипт `runner-coverage.ts` автотестом не покрыт — его коды проверены вручную (§ «Проверки»), путь «дыры → код 1» держит `notificationCoverage`; мутант гейта — прогоном подмножества тестов, а не снятием теста.

## Документы

| Документ | Итог |
|---|---|
| `docs/decisions.md` | обновлён: новое D-UI-211 («Уведомления» — исход доставки, запись `undelivered`, «Что сломано»), новое D-UI-212 («Telegram» — покрытие), D-UI-56 и D-UI-178 — «Уточнено», D-UI-210 — номер из ответа порта, «не дошло», `answer`, пометка и `cause` |
| `docs/guides/telegram-checks.md` § 10 | обновлён: `outcome(call)` у `MemoryBotApi`, пункт «Покрытие уведомлений» |
| `docs/reference/testing.md` § 3 | обновлён: пункт «Покрытие уведомлений» |
| `docs/guides/channel-package-boundary.md` § 9, `messenger-package.md`, `channel-package.md` § 5 | обновлены: исход доставки вместо «наблюдатель пишет `notified` и для недошедшего» |
| `docs/roadmap/debt.md` | DEBT-UI-21 сужен: место и страница |
| `docs/writing-docs.md` | обновлён: «Состав `check`» — шаг `test:notified` |
| `packages/example/src/runners/tg-bot/README.md` | обновлён: шаг 7 — `bun run test:notified` |
| `CHANGELOG.md` «Готовится» | три строки: исход и `notified`, покрытие, стенограмма |
| `llms.txt`, `docs/guides/index.md` | не затронуты, потому что новых листов нет |

Обещания документов → код или тест:

| Утверждение | Где держится |
|---|---|
| `notified` — только о дошедшем; `void` — как `delivered`; повтор — `undelivered`, `repeat: true` (D-UI-211, CHANGELOG) | случаи 2–5, мутанты уведомителя |
| `Conversations.deliver` — исход по веткам (D-UI-211, `channel-package-boundary.md`) | случай 1 |
| запись мира — файл на мир, без переменной ничего, только `notified` (D-UI-212) | случаи 7, 8 |
| текст сверки и подсказка, узлы других приложений не в счёт, отказы (D-UI-212, `telegram-checks.md`, `testing.md`) | случаи 9–12 |
| `check` — `test:notified` вместо `test`; упавший `bun test` сверку не запускает (D-UI-212, README, `writing-docs.md`) | `package.json` (`&&`), гейт; ветка «упал» — не сверена прогоном |
| стенограмма: номер из ответа порта, «не дошло» (D-UI-210) | случаи 13–15 |

## Тесты

**Все ли крайние случаи:** да для формы брифа — каждая ветка исхода беседы, каждый исход уведомителя и бросок, переменная нет/пусто, два мира, каталог нет / без файлов / мусор, чужой узел, отказ, бросок и ожидание порта у каждого видимого вызова. Не покрыто: исход доставки в место и на страницу (вне фазы), скрипт сверки автотестом.

**Лишних тестов нет** — список тестов фазы:

| Тест | Защищает |
|---|---|
| уведомитель: не дошло | запись `undelivered` с полями, нет `notified`, нет данных |
| уведомитель: повтор | `repeat: true` |
| уведомитель: дошло | `delivered` — `notified` (ловит «только `void`») |
| уведомитель: бросок | `undelivered` при броске |
| сквозной: без Telegram | проводка `Conversations` → `UiNotifier` на учебном узле |
| порт: `outcome` ×2 | ответ, отказ, бросок; ожидание и чужой вызов; журнал прежний |
| стенограмма ×2 | «не дошло» с кодом, номер из ответа, правка тем же; сбой, ожидание, «что» у каждого вызова |
| `answer` при отказе | отказанный ответ не в счёт |
| `walk`: `cause` | исходная ошибка |
| запись ×4 | файл и его содержимое через мир; два файла; нет и пусто |
| сверка ×8 | дыра с текстом; объединение и «все»; чужое приложение; три отказа каталога, три мусора |

**Переписанные тесты:** `conversations.test.ts` — 9 ожиданий `toBeUndefined` → точный исход, повтор и отказ порта — ожидание исхода; `conversation-notices.test.ts` — 11 ожиданий `true`/`false` → исход; `walk-chat-case.test.ts` «снятие кнопок прежнего места» — текст неудачи с «(только кнопки)»; `package-manifest.chat-ui.test.ts` — состав входа + `notificationCoverage`.

## Сомнения

- **Повтор — `undelivered` с `repeat: true`.** Повтор доставлен раньше, той записью; продукт, считающий недоставку, должен отсекать `repeat`. Альтернатива — отдельный вид `repeated`; цена — третья ветка `UiRecord`.
- **Бросок порта теперь даёт запись `undelivered`** — новое поведение для портов продукта с броском (раньше только `logger.error`). Записано в «Что сломано» D-UI-211 как тихое.
- **Запись в уборке:** мир без `cleanup` не пишет — его доставки — дыра сверки. Для мира это и так обязательный шаг (D-UI-209).

## Вопрос менеджеру

- DEBT-UI-21 сужен, а не закрыт: доставка в место и страница без исхода. Закрывать в этом треке (малая правка `CommunityNotices` и `PageDelivery` по форме D-UI-211) или оставить долгом?

## После ревью

Ревью — [f2b.md](./f2b.md); решения менеджера по находкам 1, 3–6 и уточнение координатора к находке 3 (направление A). Коммит кода — `8eca5b4`; эта запись — следующим коммитом.

| Находка | Что сделано | Тест / проверка |
|---|---|---|
| 1. Место по попытке | `PlaceDelivery.deliver` — `Promise<DeliveryOutcome \| void>`; `CommunityNotices.deliver` — `delivered` после записи в тему, `repeat` на отсев, `undelivered` — нет порта сообщества или темы в возможностях, нет handle, отказ `writeTopic` (и темы нет), бросок представления, `handles` или порта. `UiNotifier.deliverPlace` — по форме `deliver`: `notified` с `to: 'place'` только при `delivered`/`void`, иначе новая ветка `UiRecord` `{ kind: 'undelivered', node, trace, to: 'place', eventId, repeat }`; бросок — `undelivered` и `logger.error`, как было. DEBT-UI-21 сужен до страницы, триггер — «первое уведомление на страницу в покрытии продукта или в его статистике доставки». Документы, обещавшие «только о дошедшем», теперь верны дословно: заголовок и тело D-UI-211, D-UI-212 «Запись», `telegram-checks.md` § 10, `testing.md` § 3, CHANGELOG; ещё D-UI-143 «Уточнено D-UI-211», `channel-package-boundary.md` § 9, `messenger-package.md` (CommunityNotices) | красный до правки: `ui-notifier.places.test.ts` — 3 падения (не дошло, повтор, бросок на первом месте); `community-notices.test.ts` — 10 падений (исход каждой ветки). `write-notified-nodes.test.ts` — запись `undelivered` места не в счёт |
| 3. D-UI-211 по форме D-UI-203 | первая строка «Версия `0.50.0`.» (была); «Что сломано» — пять пунктов: две громкие (ветки `UiRecord`, вход `dmg-ui`; обёртка `Promise<void>` над `NotificationDelivery`/`PlaceDelivery` — `dmg-ui/server`, `Conversations`/`CommunityNotices` — `dmg-ui/chat-ui`) и три тихие (`notified` о недошедшем пропадает — человеку и месту, бросок порта даёт `undelivered`; повтор — `undelivered` с `repeat: true`, счёт `notified` падает, `MemoryUiObserver` — `dmg-ui/testing`; точное равенство `records`/`kinds()`). «Подъём» — четыре шага: ветка в разборе, обёртка (`Promise<DeliveryOutcome \| void>` или `await` без `return`), что проверить по тихому, строка open-school «шагов нет» | `docs:check` — нарушений нет |
| 4. Ложное «не дошло» после отправки | пробой **подтверждено**: бросок выгрузки чужой беседы (`Conversation.close` при `limit: 1`) после отправки давал `undelivered`. Исправлено: выгрузка — `release(peer)` со своим `try`, сбой — `error` `{ operation: 'unload' }` (`ConversationLog.defect`), исход отправленного — `delivered`, снимок записан. Ветка «после `messenger.notify`» (`refs.delivered`, `seen.accept`, `output.knock`) — только память: запись в `Map`, `Set` и флаг, внешнего кода и ввода-вывода нет, бросить нечему; `save` ловит свои сбои сам | `conversations.test.ts` «бросок выгрузки чужой беседы после отправки — исход delivered, снимок записан, сбой уборки — error в логе» — красный до правки (`undelivered`) |
| 5. Тесты зоны и порядка | `core-import-scanner.chat-ui.test.ts` — `describe` зоны `tg-bot/testing/coverage/`: `node:fs`, `node:path`, тестовые входы, соседи — можно; `node:child_process`, `dmg-core/app`, `../../src/index` — нарушение. `notification-coverage.test.ts` — приложение `CompletedFirst` (Def не по алфавиту), две дыры в порядке Def в `missing` и в тексте | мутанты ревью убиты: зона «`forbidden: []`, `allowed: ['*']`» — 2 падения; `missing` в обратном порядке — 1 падение |
| 6. CODE-04 и документы | `chat-transcript.ts` — D-UI-210 и «не дошло» в первом предложении; `conversations.ts` `deliver` — D-UI-211 в первом предложении; `channel-package-boundary.md` § 9 — бросок порта даёт ещё и `undelivered` с `repeat: false`, порт без исхода — дошедший | `docs:check` |
| 7. Ф4: `node:fs` во входе | не сейчас — в бриф Ф4 у менеджера | — |

**Мутанты правки** (ручные, `~/.cache/t43f2b/mutate2.py`, восстановление из памяти, не `git checkout`): 14 из 14 убиты — место: всегда `notified`, `repeat` всегда `false`, бросок без записи, `void` как `undelivered`; `CommunityNotices`: каждая из восьми веток с подменённым исходом; беседы: выгрузка без `release`, сбой уборки без лога.

**Гейт** на `8eca5b4`: `flock ~/.cache/heavy-run.lock bun run check` — pass. `test:notified` 9232 pass / 0 fail, 458 файлов (до правки 9211); «Покрытие уведомлений «exampleDialog»: доставлены все 2.»; docs:check — нарушений нет (70 документов); lint — 2 прежних предупреждения (`notification-targets.ts:12`, `ui-notifier.ts:29`).

**Копия школы** (`open-school` `65e81ab14`, `git archive HEAD` + `cp -a node_modules` + `data/fixtures` из оригинала; `bun test` напрямую — скрипт `test` школы сам берёт тот же замок): база (`dmg-ui 0.49.0`) — `tsc` 0, 7032 pass / 0 fail, 634 файла; новая (`bun pm pack` дерева `8eca5b4`) — `tsc` 0, 7032 / 0. Копия удалена, оригинал чист. Уведомления в место у школы (`stream-topic-*`) идут через `CommunityNotices`: исход их тесты не ломает.

**Отступления:** `ConversationLog.defect` — операция `unload` (вне «Трогаем» брифа); заглушки порта мест в `ui-notifier.places.test.ts` отдают `DeliveryOutcome | undefined` — без `biome-ignore`, присваивается порту с `void`; `messenger-package.md` и D-UI-143 «Уточнено» — сверх названных менеджером документов.

**Пробелы:** доставка на страницу без исхода (DEBT-UI-21); `dmg-core mutate` по правке — за менеджером.

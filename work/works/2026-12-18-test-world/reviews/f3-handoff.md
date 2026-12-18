# Сдача Ф3: dev-режим

**Назначение:** сдача Ф3 трека 43 исполнителем (tech-lead, test-designer, developer, security-auditor — одна комната-задание) ревью фазы.

**Бриф:** [briefs/f3.md](../briefs/f3.md). **База фазы:** `4530e61`. **Коммиты:** `5a6728b` — бриф; `95e7e19` — пакет: `dmg-ui/tg-bot/dev` (`DevPersonas`, `DevClock`, `DevBotApi`, `ZoneTime`), `checkTelegramPersons`, зоны сканера, `exports`, smoke, D-UI-213, документы; `5d5a73d` — учебный раннер: `runner-dev.ts`, `EXAMPLE_TG_DEV`, README; сдача — этим коммитом.

## Статус

Готово. Сделано:

- **Вход `dmg-ui/tg-bot/dev`** (`packages/tg-bot/dev/index.ts`): `DevPersonas`, `DevClock`, типы `DevPersonasSpec`, `DevInbound`, `DevClockSpec`. Отдельно от `dmg-ui/tg-bot`; в `exports`, `scripts/consumer-smoke.sh` (четырнадцать входов).
- **`DevPersonas`** (`dev-personas.ts`): `receive(update)` → `{ kind: 'reply', reply }` | `{ kind: 'update', update }`, не бросает (мусор — как есть). Команды `/persona` и `/clock` — только `message` личного чата dev-аккаунта; подмена — копией: `from.id`, `chat.id` — `telegram` персоны, `username` снят; до первого `/persona` — как есть. Нажатие (`callback_query` личного чата dev-аккаунта) — от адресата по карте `message_id → ключ`; вне карты — как есть. `wrap(api)` → `DevBotApi` (`dev-bot-api.ts`): `sendMessage`, `editMessageText` в чат персоны — в dev-чат, текст `DevPersonas.mark(name) + text` (`→ <имя>\n`), `entities[].offset + mark.length` (UTF-16); `editMessageReplyMarkup`, `deleteMessage` — в dev-чат; ответ `sendMessage` с `message_id` — в карту. Отказы объявления — таблица брифа § 5; проверка людей — `checkTelegramPersons` (вынесена из `TelegramWorld.check`, тексты мира прежние).
- **`DevClock`** (`dev-clock.ts`, зона — `zone-time.ts` на `Intl`): `clock` = `now() + сдвиг`; `command(text)` — `+N<m|h|d>` (`ClockShift`), `чч:мм` (ближайшие), `дд.мм[.гггг] чч:мм`; не позже текущего — «Назад нельзя» с состоянием; мимо формы — «Не понял», формы, состояние; без аргумента — состояние и формы. После сдвига — `info` `{ byMs, offsetMs }`, `await onShift(before)`; сбой — `error` `{ error: <имя> }`, сдвиг остаётся, ответ называет сбой. Зона не IANA — отказ.
- **Учебный раннер:** `RunnerDev.assemble({ bus, logger, dataDir, dev, now? })` → `{ app, dev }` — `RunnerApp` с людьми `RUNNER_PERSONS` (uuid `testUuid(key)`) и часами `DevClock` (`EXAMPLE_TIME_ZONE`), `onShift` → `app.runDueJobs`; `dev.wrap(api)`, `dev.target(node, api)` — приёмник опроса (ответ команды — `sendMessage`, сбой — `error` без данных). `main.ts`: при `EXAMPLE_TG_DEV` — эта сборка, трасса под перенаправлением, строка «Готов… dev-режим. Персоны…» без id. `RunnerEnv`: `EXAMPLE_TG_DEV` — `dev?`; при `NODE_ENV=production`, с `EXAMPLE_TG_USERS`, мусор — отказ (код 1 у `main.ts`).
- **Зоны:** сканер импортов — зона `packages/tg-bot/dev/` (без среды и тестовых входов; из `testing/` — `case/clock-shift`, `world/check-telegram-persons`, `world/telegram-world.types`), раскладка — `dev/` только у `tg-bot`; раннер `tg-bot` — `dmg-ui/tg-bot/dev`; NM-01 — `packages/tg-bot/dev` в `others`.

**Отступления:**

1. **Красный не у каждого теста:** случаи 3, 7, 12, 13, 16 зелёные при записи — поведение вошло шагом раньше (3 — «как есть» с первого шага; 7 — до кода нажатий; 12, 13 — вместе с формами даты; 16 — допуск с первого шага). Каждый держит свой мутант (§ «Мутации»). Красный 10 — «мимо формы», а не «по UTC»: формы вошли сразу по зоне.
2. **Сверх случаев брифа:** «мусорный апдейт — как есть» (`receive` не бросал бы на `null`, красный — `TypeError`); раннер — «ответ команды не ушёл — `error`, приём не бросает».
3. **`RunnerDev.assemble`** — сборка `RunnerApp` с dev-часами внутри раннера-модуля, а не в `main.ts`: проводка `onShift → runDueJobs` закреплена тестом (мутант — убит).
4. **Вне «Трогаем»:** `checks/core-import-scanner.example.test.ts` (вход dev в зоне раннера), `checks/repo-file-names.test.ts`, `docs/reference/naming-package.md` § 3 (каталог `dev/`; в § 9 брифа назван).
5. Ссылка `telegram-checks.md` на `runner-dev.ts` — с коммита `95e7e19`, файл — в `5d5a73d` (хук сверяет рабочее дерево).
6. Бриф — 11,3 тыс. знаков при пределе около 10 тыс.

**Пробелы:**

- `bun run smoke` до импорта входов не дошёл: шаг «состав» ждёт дерево выпуска (`bun pm pack`), у коммита ветки — всё дерево репо (код 1, ожидаемо); состав входа держит `package-manifest.chat-ui.test.ts`, сверку smoke ↔ `exports` — `package-manifest.test.ts`. Полный smoke — на теге выпуска.
- `main.ts` автотестом не покрыт (вход процесса): его ветки — `RunnerEnv` и `RunnerDev`, оба под тестами.
- На живом Telegram dev-режим не проверен (пометка, карта нажатий, `/clock` на настоящем боте) — ручная проверка tester'а.
- `/persona@<бот>` (команда с именем бота) не распознаётся; добавляет ли клиент имя бота в личке — не сверено.
- `dmg-core mutate` — за менеджером.

## Проверки

| Что | Итог |
|---|---|
| гейт `flock ~/.cache/heavy-run.lock bun run check`, дерево `5d5a73d` | pass: lint — 2 прежних предупреждения (`notification-targets.ts:12`, `ui-notifier.ts:29`), tslint — 0, docs:check — нарушений нет (70 документов), `test:notified` — **9287 pass / 0 fail**, 461 файл, 13,5 с; «Покрытие уведомлений «exampleDialog»: доставлены все 2.» (база 9232) |
| `bun run smoke git+file://…#5d5a73d` | код 1 на шаге «состав» — ожидаемо вне дерева выпуска (Пробелы) |

База 9232 → 9287 (+55): `dev-personas.test.ts` 18, `dev-clock.test.ts` 15, `runner-dev.test.ts` 3, `runner-env.test.ts` +8, `readme.test.ts` +1 (переменная), `core-import-scanner.chat-ui.test.ts` +8, `.layout` +1, `package-manifest.chat-ui.test.ts` +1. `bun test <файл>` по каждому.

## Мера Доступа → тест

| Мера (бриф § 10) | Тест |
|---|---|
| вход `dmg-ui/tg-bot/dev` вне прод-входа | `package-manifest.test.ts` (ключи `exports`), `package-manifest.chat-ui.test.ts` «вход dmg-ui/tg-bot/dev»; `core-import-scanner.chat-ui.test.ts` — зона `tg-bot/dev` без среды и тестовых входов |
| учебный раннер с dev-аккаунтом при `NODE_ENV=production` — отказ, код 1 | `runner-env.test.ts` «при NODE_ENV=production — отказ…»; код 1 — `main.ts` (`!env.ok` → `exit(1)`, как у всех отказов окружения) |
| `/persona`, `/clock` — только от dev-аккаунта, остальным — текст беседе | `dev-personas.test.ts` «/persona и /clock от чужого аккаунта — обычный текст беседе…» |
| подмена — только личных апдейтов, группа — как есть | там же «апдейты dev-аккаунта в группе — как есть…» (текст, обе команды, нажатие) |
| нажатие — от адресата по карте; вне карты — как есть | «нажатие на сообщении Бориса при персоне Анна — от Бориса», «нажатие на сообщении вне карты адресатов — как есть…» |
| `info`: ключ персоны, сдвиг; id Telegram нет | «след: info с ключом персоны и сдвигом часов; id Telegram нет ни в одной записи»; `dev-clock.test.ts` «сбой колбэка…» — `error` с именем ошибки, без текста |
| ник dev-аккаунта не попадает в запись персоны | «/persona anna — … без ника…» |
| dev-аккаунт не персона | «telegram персоны — dev-аккаунт: отказ» |

## Случаи брифа → тесты

| Случай | Тест |
|---|---|
| 1–3 | `dev-personas.test.ts` «/persona anna…», «ключ вне персон и без ключа…», «до /persona…» |
| 4, 5 | «sendMessage персоне — в dev-чат…», «правка текста — с пометкой и сдвигом…» |
| 6, 7 | «нажатие на сообщении Бориса…», «нажатие на сообщении вне карты…» |
| 8 | `describe` «неверное объявление» — `dev` ×4, персон нет, dev-персона, форма людей |
| 9–11 | `dev-clock.test.ts` «+2d, затем +1h…», «чч:мм…», «дд.мм чч:мм и дд.мм.гггг чч:мм…» |
| 12–14 | «%s — не позже текущего…» ×2, «%s — мимо формы…» ×7, «/clock без аргумента…» |
| 15 | «сбой колбэка сдвига…»; отказ зоны — «зона не IANA — отказ» |
| 16–18 | `dev-personas.test.ts` `describe` «доступ» |
| 19 | `runner-env.test.ts` `describe` «EXAMPLE_TG_DEV» — 8 тестов |
| 20 | `runner-dev.test.ts` — персона и пометка; `/clock +3h` → задание прогнано; сбой ответа |
| 21 | `core-import-scanner.chat-ui.test.ts` (зона dev, 8), `.layout.test.ts` (`dev/` только у tg-bot), `.example.test.ts` (вход dev в раннере), `package-manifest*.test.ts` |

Красные до кода: нет модулей (`Cannot find module`) — персоны, часы, раннер; сущность съехала на длину пометки (`slice` даёт «�\nЗа», `offset` 0 вместо 7); нажатие ушло как есть от dev-аккаунта; отказы объявления не бросали; формы времени — часы не сдвинуты; без аргумента — «Не понял «»»; сбой колбэка — бросок; зона — `invalid time zone`; группа — команда принята; след — ответа `/clock` нет; мусор — `TypeError`; `RunnerEnv` — 7 падений; проверки репо — `exports`, smoke и состав входа — 3 падения, зона `dev` и раскладка — 9, вход dev в зоне раннера — 1.

## Мутации

Ручные, по одному дефекту (`~/.cache/t43f3/mutate.py`, восстановление из памяти): **21 из 21 убиты** — без проверки лички; команды от любого; нажатие от текущей; вне карты — текущая; ник не снят; `telegram` в логе; без лога персоны; сдвиг по кодовым точкам; правка без пометки; удаление и кнопки не перенаправлены; карта не пишется; равный момент принят; без «завтра»; колбэк без `await`; сдвиг заменяет, а не копится; год всегда текущий; dev-персона допустима; `production` не проверен; `USERS` с `DEV` принят; сбой ответа не пойман. Ещё: проводка `onShift → runDueJobs` снята — `runner-dev.test.ts` красный.

## Документы

| Документ | Итог |
|---|---|
| `docs/decisions.md` | новое D-UI-213 (раздел «Telegram»), «Что сломано: нет» |
| `docs/guides/telegram-checks.md` § 10 | пункт «Dev-режим живого бота» |
| `docs/guides/telegram.md` § 3 | строка «Dev-режим» — только тестовый бот, мимо прод-пути |
| `docs/reference/naming-package.md` § 3 | каталог `dev/` у `tg-bot` |
| README раннера, `.env.example` | шаг 8, переменная `EXAMPLE_TG_DEV`, `NODE_ENV` |
| `CHANGELOG.md` «Готовится» | строка dev-режима |
| `llms.txt`, `docs/guides/index.md` | не затронуты: новых листов нет (гайд — Ф4) |

Обещания документов → код или тест:

| Утверждение | Где держится |
|---|---|
| команды — только из личного чата dev-аккаунта; группа и чужие — как есть (D-UI-213, `telegram-checks.md`, README) | случаи 16, 17 |
| пометка `→ <имя>` первой строкой, сдвиг в UTF-16 (D-UI-213, CHANGELOG) | случаи 4, 5 |
| нажатие — от адресата, вне карты — как есть (D-UI-213) | случаи 6, 7 |
| до первого `/persona` — как есть (D-UI-213) | случай 3 |
| `/clock` — три формы по зоне, только вперёд, `onShift`, сбой — `error` (D-UI-213, README) | случаи 9–15, 20 |
| `info` без id Telegram (D-UI-213, README) | случай 18 |
| раннер при `NODE_ENV=production` и с `EXAMPLE_TG_USERS` не стартует (D-UI-213, `telegram.md`, README) | случай 19; код 1 — `main.ts` |
| вход вне прод-входа, зона без среды (D-UI-213, `naming-package.md`) | случай 21 |

## Тесты

**Все ли крайние случаи:** да для формы брифа — каждый вид исходящего вызова, личка/группа/чужой, нажатие в карте и вне, каждая форма `/clock` и её отказ, равный момент, ночной переход на завтра, отказ колбэка, каждый отказ объявления и окружения. Не покрыто: `main.ts`, живой Telegram, DST (зона примера без перехода; `ZoneTime.at` сверяет обратным переводом — несуществующее местное время — отказ «Не понял»).

**Лишних тестов нет:** каждый тест держит свой мутант или отказ (выше); раннер не повторяет пакет — проводка (люди мира, `onShift → runDueJobs`, сбой ответа).

## Сомнения

- **`EXAMPLE_TG_USERS` с `EXAMPLE_TG_DEV` — отказ.** Личность раннера позиционная (`TelegramPeople`): смешать два списка — сломать соответствие uuid ↔ id. Цена: в dev-режиме второго настоящего аккаунта нет (шаг `manual` панели на учебном боте — только персоны).
- **Карта нажатий в памяти** — после перезапуска нажатие на старом сообщении идёт от dev-аккаунта (бот его не знает — тишина), а не от адресата.

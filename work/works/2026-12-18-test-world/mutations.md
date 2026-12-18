# Мутации

Строки дописывает `dmg-core mutate --report`; «Ложных» и «Пробелы» — исполнитель при сдаче фазы. Работа с этим файлом при закрытии подаёт платформе заявку «к сведению» (D-143).

| Дата | Коммит | База | Мутантов | Убито | Выжило | Отсеяно типами | Ложных | Пробелы | Время, с | dmg-core |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-18 | f2f736b | 620a328 | 101 | 73 | 17 | 11 | 11 | 6 — закрыты тестами до ревью | 156.2 | 0.27.0 |
| 2026-12-18 | 484d668 | 7bfdaf3 | 287 | 240 | 40 | 7 | 9 | 31 — закрыты тестами до ревью | 216.0 | 0.27.0 |
| 2026-12-18 | 4ecac58 | 094876b | 119 | 107 | 1 | 11 | 1 | по делу 0; пропущено: packages/core/src/runtime/ui-observer.types.ts — нет тестов; пропущено: packages/example/src/runners/tg-bot/runner-coverage.ts — нет тестов (скрипт, коды 0/1/2 — вручную, «Пробелы» сдачи); пропущено: packages/tg-bot/testing/case/chat-transcript.types.ts — нет тестов | 65.5 | 0.27.1 |
| 2026-12-18 | 289a89c | 73f18ad | 30 | 24 | 1 | 5 | 1 | по делу 0; пропущено: packages/core/src/runtime/ui-observer.types.ts — нет тестов | 45.6 | 0.27.1 |
| 2026-12-18 | 4da3657 | 4530e61 | 242 | 204 | 19 | 19 | 4 | по делу 15 — закрыты тестами до ревью (дефект «завтра» в сутках на 25 ч исправлен); `zone-time.ts:68` — эквивалентный; пропущено: packages/example/src/runners/tg-bot/main.ts — нет тестов; пропущено: packages/example/src/runners/tg-bot/runner-dev.types.ts — нет тестов; пропущено: packages/tg-bot/dev/dev-personas.types.ts — нет тестов | 153.9 | 0.27.1 |
| 2026-12-18 | 11a822c | bd25afe | 30 | 25 | 2 | 3 | 2 | по делу 0; пропущено: packages/example/src/runners/tg-bot/main.ts — нет тестов; пропущено: packages/example/src/runners/tg-bot/runner-dev.types.ts — нет тестов; пропущено: packages/tg-bot/dev/dev-personas.types.ts — нет тестов | 18.3 | 0.27.1 |
| 2026-12-18 | e064325 | 8323c05 | 22 | 14 | 8 | 0 | 8 | по делу 0;  | 55.2 | 0.27.1 |
| 2026-12-18 | e04fa86 | a3c3f8f | 405 | 270 | 133 | 2 | 20 | по делу 113 — закрыты тестами и правкой до ревью (повтор по `live/`: 367, выжило 12 → по делу 0); `live-run.ts:619` — эквивалентный; пропущено: browser/browser-page.ts — тесты красные до мутаций; пропущено: browser/telegram-k.stub.ts — тесты красные до мутаций; пропущено: packages/example/src/runners/tg-bot/runner-live.ts — нет тестов; пропущено: packages/tg-bot/live/page/live-k-chat.ts — нет тестов; пропущено: packages/tg-bot/live/page/live-panel.ts — нет тестов; пропущено: packages/tg-bot/live/page/live-run.types.ts — нет тестов | 957.4 | 0.27.1 |
| 2026-12-18 | 90477fd | 809407d | 103 | 88 | 13 | 2 | 0 | по делу 13 — закрыты до сверки (12 тестами, 1 снятием дубля; повтор по `live-run.ts`, `chat-label.ts`: 78 из 78); пропущено: browser/telegram-k.stub.ts — тесты красные до мутаций; пропущено: packages/tg-bot/live/page/live-k-chat.ts — нет тестов; пропущено: packages/tg-bot/live/page/live-panel.ts — нет тестов | 343.7 | 0.27.1 |
| 2026-12-18 | 042e97e | 8d9f913 | 20 | 18 | 2 | 0 | 2 | по делу 0 (выжившие — фикстура);  | 8.9 | 0.27.1 |

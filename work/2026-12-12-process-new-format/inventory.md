# Опись старого процесса в `dmg-ui`

Снято 2026-12-12 (версия `0.27.1`), только чтение. Что считать старым — карта `u7-school`, `work/maps/legacy-process.md`: роли, скилы, доставка через `dmg-core sync`, процессный лист пакета.

## Объекты

| # | Объект | Что в нём | Кто ссылается |
|---|---|---|---|
| 1 | `agents/roles/dmg-ux.md` (63 строки) | роль постановки `ux`: вопрос, видимость (домен не видит), таблица «вопрос → лист», способ работы, запреты, гейт, отчёт; frontmatter `tools`, `model.claude` | `llms.txt`, README (58, 79, 83), `skills/dmg-ui/SKILL.md` § 1, `docs/process.md` § 1–3, `docs/guides/gen-kinds.md:32`, `docs/decisions.md` (D-UI-125, ≈301), `discussion.md` (DISC-UI-4, 25 и др. — история) |
| 2 | `agents/roles/dmg-ui-author.md` (61 строка) | роль автора среза UI: три дерева фронта (D-UI-117), таблица «вопрос → лист», способ работы, запреты, гейт, отчёт; frontmatter `tools`, `model.claude` | `llms.txt`, README, `SKILL.md` § 1, `docs/process.md`, `gen-kinds.md:32`, `docs/reference/testing.md:52`, `decisions.md` (D-UI-124 ≈279, D-UI-125), `discussion.md` (DISC-UI-5, 8 и др.) |
| 3 | `skills/dmg-ui/SKILL.md` (38 строк) | маршрут по ситуации: § 1 постановка (роли, `process.md`), § 2 прямые ответы, § 3 оглавления, § 4 перед завершением | `llms.txt` («сначала скил»), README (58, 79), `gen-kinds.md:32`, `decisions.md` (D-UI-125, ≈301) |
| 4 | `docs/process.md` (63 строки) | § 1 роли слоя; § 2 место `dmg-ux` в цепочке `user → ux → product → architect`; § 3 срез UI: состав ролей, «домен и UI в одном срезе», red по видам, «Читаемость решения в графе»; § 4 гейт среза UI | `docs/index.md:11`, `docs/writing-docs.md:34`, README:79, `SKILL.md` § 1, `docs/reference/testing.md:45`, `decisions.md` (D-UI-125) |
| 5 | Доставка `dmg-core sync` | вход `dmg-ui/dmg-core` при `providers: ["dmg-ui"]` отдаёт виды `gen` **и** роли с скилом; роли `dmg-core` находит по соглашению `agents/roles/*.md` (`dmg-core`, `src/cli/package-source.ts`) — своего кода доставки в `dmg-ui` нет | README:58, `gen-kinds.md:32`, `decisions.md` (D-UI-124, D-UI-125 «добавлено без поломки») |
| 6 | `llms.txt` | «Агентам: сначала скил, затем оглавление»; строки «Скил dmg-ui», «Роль dmg-ui-author», «Роль dmg-ux»; оглавление упоминает «процесс» | вход дерева `docs --check` |
| 7 | README | :58 (вход `dmg-ui/dmg-core` «доставляет роли и скил»), :79 (агентам — скил, роли, процесс), :83 (раскладка репо: `agents/roles/`) | — |
| 8 | `docs/index.md`, `docs/writing-docs.md` | ссылка «Процесс UI»; в `writing-docs.md` — строка «процесс слоя UI» и строка о `checks/track-references.test.ts` (сканирует `agents/`, `skills/`) | — |
| 9 | `checks/track-references.test.ts:107–115` | проверка «нет ссылок на трек, `conductor/`, `u7-school`» читает `agents/` и `skills/` | гейт `check` |

Не процесс, остаются: `debt.md`, `discussion.md`, `docs/decisions.md` (история решений — не правится, новое решение ссылается на D-UI-125), виды `gen` (`packages/gen`).

## Знание только в старом

Чего нет в листах `docs/guides`, `docs/reference`, `docs/concepts` — при удалении теряется, если не перенести:

- `process.md` § 3 «Читаемость решения в графе» — три вопроса проектирующему (входы, общий экран, что граф не покажет) и числа узлов и рёбер в отчёте;
- `process.md` § 2 — когда ux вызывать и когда нет (перенос экранов с тем же путём — без ux); выход ux — сценарий на языке манифестов и «было → стало»;
- `process.md` § 3 — порядок «домен и Def UC до UI в одном срезе»; новый UC из среза UI — эскалация, а не UC внутри среза; кто пишет red представления;
- `process.md` § 4 — что из UI проверяет машина в гейте (сводка со ссылками; само знание — в листах);
- роли — видимость ux (контракт UC только как «что человек может сделать и прочитать»), запреты и форма отчёта; таблицы «вопрос → лист» частично дублируют `SKILL.md` и `docs/index.md`.

## Привязка к среде

Frontmatter ролей: `tools: [read, …]`, `model: { claude: sonnet }` — знание о Claude в пакете (против решения 4 карты).

## Что открыто до К

- Форма, в которой `dmg-ui` поставляет специалистов ux и ui и шаг процесса UI («основа» над `dmg-core`, черновик — карта, «Расширение основы»).
- Судьба доставки `sync` для `dmg-ui` — решается в `dmg-core` (у `dmg-ui` своего кода доставки нет).
- Что делать polis, сидящему на копиях ролей `dmg-ux`, `dmg-ui-author`, — решение К.

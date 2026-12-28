# Сверка с продуктами: dmg-ui ветки `work/2026-12-28-package-screens` (R-156)

**Вердикт: polis, u7-dev и open-school с пакетом ветки компилируются, тесты с ним не хуже базы, поломок нет.**

## Что сверялось

- Пакет: `git archive 4863d228` → `bun pm pack --ignore-scripts` → `dmg-ui-0.63.0.tgz` (shasum `2520606b503b88ad9d20b9f33bb1af526775c6b2`). Номер версии ещё прежний, новую отличает `afterPlug`.
- polis `9cd753748b3d3696506164d23fc95edec7d9da2f`, u7-dev `bb68b74043efd4e6e7f2ac28bbd979170e2a4152`: `git archive`, `bun install --frozen-lockfile --ignore-scripts`; ядро — из lock продукта (0.34.0). Репо продуктов только читались.

- open-school `125fde90d05db2825890213de99ed7b6196ac895`: так же, тот же tgz (shasum совпал); `data/`, `logs/`, `.env*` в копию не брались, незакоммиченное репо — тоже. На базе dmg-ui 0.63.0, ядро **0.34.1**.

## База → с пакетом ветки

| Продукт | Проверка | База (0.63.0) | Пакет ветки |
|---|---|---|---|
| polis | `bun run tslint` (tsc --noEmit) | 0 ошибок | 0 ошибок |
| polis | `bun run test` | 3823 pass, 0 fail, 239 файлов | 3823 pass, 0 fail, 239 файлов |
| u7-dev | `bun run tslint` | 0 ошибок | 0 ошибок |
| u7-dev | `bun run test` | 507 pass, 0 fail, 60 файлов | 507 pass, 0 fail, 60 файлов |
| open-school | `bun run tslint` | 0 ошибок | 0 ошибок |
| open-school | `bun run test` | 8744 pass, 5 fail, 738 файлов | 8744 pass, 5 fail, 738 файлов (те же) |
| open-school | `docs:check`, `docs:gen:check`, `arch:check` | зелёные | зелёные |

5 падений open-school — от копии без данных, на базе те же. 4 `DataDirAudit` (нет `data/fixtures`) прошли после `bun run seed:fixtures` в копии. «Каталог мира › живые данные — отказ» падает, потому что копия лежит внутри `/tmp`; с `TMPDIR` вне копии файл зелёный. Оба повтора — с пакетом ветки.

С пакетом ветки дополнительно зелёные в polis и u7-dev (на базе не гонялись): `docs:check`, `docs:gen:check` (расхождений нет), `arch:check`.

База polis совпала с прежней попыткой.

## Доказательство подмены

- В каждом продукте настоящий каталог `dmg-ui` один: `node_modules/.bun/dmg-ui@…/node_modules/dmg-ui`; остальное — симлинки на него (`find … -name dmg-ui` + `readlink -f`: polis 4 пути, u7-dev 11, цель одна). Каталог удалён и создан заново из tgz; соседи в `.bun` (`dmg-core`, `valibot`) не тронуты.
- `Bun.resolveSync('dmg-ui', <потребитель>)` ведёт в этот каталог, и в `screen/screen-code.ts` есть `afterPlug?(`: polis — корень и `platform/tasks-ui`; u7-dev — корень, `platform/ui`, `runners/bot`, все пять пакетов `frontend/`, `tasks-ui` из зависимости `open-polis`.
- До подмены `afterPlug` в пакете не было ни в одном файле.
- `tsc --listFilesOnly`: все файлы dmg-ui (polis 636, u7-dev 649) — из этого каталога.
- Симлинков, ведущих за пределы копии, нет; значит, в настоящие репо копия не ссылается.

- open-school: `.bun` нет (плоская раскладка), каталог один — `node_modules/dmg-ui`; удалён и создан заново, `afterPlug` до подмены нет, после есть. Все 27 пакетов с `dmg-ui` в `package.json` разрешаются в него; `tsc --listFilesOnly` — 655 файлов dmg-ui, все из него. Ссылок за пределы копии нет.

## Проверка чувствительности

Временный `platform/tasks-ui/src/zz-probe.ts` в копии polis, tsc красный (rc=2):

- `afterPlug`, возвращающий число: `TS2322: Type 'number' is not assignable to type 'Address<AnyScreenDef>'`;
- `Extract<UiRecord, { kind: 'skipped' }>['kind'] = 'x'`: `TS2322: Type '"x"' is not assignable to type '"skipped"'`.

После удаления файла tsc снова rc=0. В open-school не повторялась.

## Поломки

Не найдено. Из «Что сломано» D-UI-235 ни один пункт продукты не задел. `u7-dev/scripts/ui-file-names.test.ts` импортирует `UiNamesLayout` (стал объединением) — компилируется и проходит.

## «Что сломано» D-UI-235 и open-school

Поиск — `grep -rnE --include=*.ts --exclude-dir=node_modules <образец>` по копии.

1. `UiRecord` — не задет: `grep -rnw UiRecord` — 0 вхождений; `UiNotifier|UiObserver` — наблюдатель передаётся или пустой; tsc зелёный.
2. `NotificationCode.load` — не задет: `NotificationCode<` — 42 класса-наследника, `\.load\(` в их тестах зовёт конкретный класс; tsc зелёный.
3. Тихое `ok(undefined)` — не задет: на базе (старый тип `load` не допускает `undefined`) tsc зелёный, значит такого возврата в коде нет; `^\s*data:\s*v\.(optional|undefinedable|nullish|any|unknown)` — пусто (схемы, объявленные иначе, поиск не видит).
4. `CatchSpec` — не задет: `CatchSpec|CatchFieldSpec|in spec\b|\.catches\b` — пусто.
5. `UiNamesLayout` — не задет: только литерал `LAYOUT` в `scripts/ui-file-names.test.ts`, поля не читаются; тест зелёный.
6. `catchForms`, `hasForm` — `catchForms|hasForm` пусто.

## Не проверено

- Ядро 0.34.1: проверено только на open-school; polis и u7-dev — на 0.34.0 из их lock.
- open-school: `lint`, `lock:check`, `docs:links`, `gen:e2e`; незакоммиченные правки основной копии; поведение на настоящих данных.
- `lint`, `lock:check` продуктов (biome не зависит от пакета; `lock:check` на подменённом каталоге ничего не говорит).
- Живой бот, браузер, выкатка; поведение сверх того, что покрыто тестами продуктов.
- Копия `open-polis` внутри u7-dev — закреплённый там коммит, свои тесты из неё не гонялись.
- Другие потребители dmg-ui, кроме polis, u7-dev и open-school.

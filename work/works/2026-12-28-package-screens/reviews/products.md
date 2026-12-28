# Сверка с продуктами: dmg-ui ветки `work/2026-12-28-package-screens` (R-156)

**Вердикт: polis и u7-dev с пакетом ветки компилируются и проходят тесты, поломок нет.**

## Что сверялось

- Пакет: `git archive 4863d228` → `bun pm pack --ignore-scripts` → `dmg-ui-0.63.0.tgz` (shasum `2520606b503b88ad9d20b9f33bb1af526775c6b2`). Номер версии ещё прежний, новую отличает `afterPlug`.
- polis `9cd753748b3d3696506164d23fc95edec7d9da2f`, u7-dev `bb68b74043efd4e6e7f2ac28bbd979170e2a4152`: `git archive`, `bun install --frozen-lockfile --ignore-scripts`; ядро — из lock продукта (0.34.0). Репо продуктов только читались.

## База → с пакетом ветки

| Продукт | Проверка | База (0.63.0) | Пакет ветки |
|---|---|---|---|
| polis | `bun run tslint` (tsc --noEmit) | 0 ошибок | 0 ошибок |
| polis | `bun run test` | 3823 pass, 0 fail, 239 файлов | 3823 pass, 0 fail, 239 файлов |
| u7-dev | `bun run tslint` | 0 ошибок | 0 ошибок |
| u7-dev | `bun run test` | 507 pass, 0 fail, 60 файлов | 507 pass, 0 fail, 60 файлов |

С пакетом ветки дополнительно зелёные в обоих (на базе не гонялись): `docs:check`, `docs:gen:check` (расхождений нет), `arch:check`.

База polis совпала с прежней попыткой.

## Доказательство подмены

- В каждом продукте настоящий каталог `dmg-ui` один: `node_modules/.bun/dmg-ui@…/node_modules/dmg-ui`; остальное — симлинки на него (`find … -name dmg-ui` + `readlink -f`: polis 4 пути, u7-dev 11, цель одна). Каталог удалён и создан заново из tgz; соседи в `.bun` (`dmg-core`, `valibot`) не тронуты.
- `Bun.resolveSync('dmg-ui', <потребитель>)` ведёт в этот каталог, и в `screen/screen-code.ts` есть `afterPlug?(`: polis — корень и `platform/tasks-ui`; u7-dev — корень, `platform/ui`, `runners/bot`, все пять пакетов `frontend/`, `tasks-ui` из зависимости `open-polis`.
- До подмены `afterPlug` в пакете не было ни в одном файле.
- `tsc --listFilesOnly`: все файлы dmg-ui (polis 636, u7-dev 649) — из этого каталога.
- Симлинков, ведущих за пределы копии, нет; значит, в настоящие репо копия не ссылается.

## Проверка чувствительности

Временный `platform/tasks-ui/src/zz-probe.ts` в копии polis, tsc красный (rc=2):

- `afterPlug`, возвращающий число: `TS2322: Type 'number' is not assignable to type 'Address<AnyScreenDef>'`;
- `Extract<UiRecord, { kind: 'skipped' }>['kind'] = 'x'`: `TS2322: Type '"x"' is not assignable to type '"skipped"'`.

После удаления файла tsc снова rc=0.

## Поломки

Не найдено. Из «Что сломано» D-UI-235 ни один пункт продукты не задел. `u7-dev/scripts/ui-file-names.test.ts` импортирует `UiNamesLayout` (стал объединением) — компилируется и проходит.

## Не проверено

- Ядро 0.34.1: сверка только на 0.34.0 из lock продуктов.
- `lint`, `lock:check` продуктов (biome не зависит от пакета; `lock:check` на подменённом каталоге ничего не говорит).
- Живой бот, браузер, выкатка; поведение сверх того, что покрыто тестами продуктов.
- Копия `open-polis` внутри u7-dev — закреплённый там коммит, свои тесты из неё не гонялись.
- Другие потребители dmg-ui, кроме polis и u7-dev.

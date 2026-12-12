# Спек: «Поставка деревом выпуска» (трек 7 карты заявок, часть dmg-ui)

Вид — рефакторинг поставки: поведение пакета для продукта сохраняется, меняется состав `node_modules/dmg-ui/`. Заявка — agora R-18 («Ответ», «Судьба»). Способ — D-132 `dmg-core` (`0.21.1`, команда `dmg-core release-tree`); часть ядра — `dmg-core/work/archive/2026-12-12-release-tree/`.

## Проблема

Bun 1.4.4 при установке из git кладёт в `node_modules` всё дерево коммита тега: `files` не применяется. У продуктов в `node_modules/dmg-ui/` — `work/`, `acceptance/`, `browser/`, `checks/`, `scripts/`, `AGENTS.md`, `RELEASING.md`, тесты.

## Решение

Тег `vX.Y.Z` — на коммите выпуска ветки `release`, дерево которого = `bun pm pack` коммита релиза main (D-132). Команда — из зависимости ядра: `bunx dmg-core release-tree`. Спецификатор потребителя прежний.

- devDependency `dmg-core` → `#v0.21.1` (в нём команда); peer не меняется (`>=0.21.0 <0.22.0`).
- Состав `files`: прежний (`packages/` без тестов и снимков, `docs/`, `llms.txt`) плюс образцы для автора продукта — учебный проект `packages/example/` со снимками и сквозные сценарии каналов `packages/*/testing/*-story.test.ts` (гайды зовут их «Образец»; без них ссылка у продукта ведёт в пустоту). Прочие тесты, `acceptance/`, `browser/` не поставляются: «Проверено:» и образцы автора пакета канала — адрес в репо (уточнено по ревью).
- Проверка состава после установки по git: `consumer-smoke.sh` — верхний уровень `node_modules/dmg-ui` и тесты; `bun run smoke:release` — smoke по коммиту выпуска из `HEAD` через временный голый репо (до тега).

## Критерии

1. `bunx dmg-core release-tree` работает в репо `dmg-ui`; `--verify` зелёный.
2. Тест состава архива: верхний уровень — `LICENSE`, `README.md`, `docs`, `llms.txt`, `package.json`, `packages`; тесты — только `packages/example/**` и `packages/*/testing/*-story.test.ts`.
3. smoke: в `node_modules/dmg-ui` нет `work/`, `AGENTS.md`, `RELEASING.md`, `acceptance/`, `browser/`, `checks/`, `scripts/`, тестов вне учебного проекта и сценариев каналов; входы импортируются, `tsc` зелёный.
4. `bun run smoke:release` зелёный на коммите релиза.
5. `RELEASING.md`: шаг тега — команды координатору; «Состав поставки» по D-132.
6. Решение `D-UI-170` (версия `0.33.1`, «Что сломано: ничего»); D-UI-2 уточнено.
7. Выпуск `0.33.1` до «выпуск готов»: гейт, приёмка, коммит релиза; тег и push — координатор.

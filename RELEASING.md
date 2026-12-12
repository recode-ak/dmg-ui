# Выпуск `dmg-ui`

**Назначение:** чек-лист выпуска пакета командой платформы: готовность, «Что сломано», коммит релиза, тег, шаг после тега. Способы поставки и чек-лист ядра — `RELEASING.md` репо `dmg-core` (в поставку ядра не входит); поставка деревом выпуска — D-132 ядра (`node_modules/dmg-core/docs/decisions.md`).

---

## Чек-лист

1. **Пакет готов.** `bun run check` и `bun run browser` зелёные — браузерный прогон вне `check` и иначе расходится с кодом незаметно (с `0.27.0` по `0.31.0` краснел тест поля). `version` в `package.json` равна будущему тегу, версии поставщиков графа (`UI_VERSION`, `CHAT_VERSION`, `TELEGRAM_VERSION`, `PAGE_VERSION`) — ей же: тесты поставщиков сверяют их с `package.json`. В разделе «Статус» [README](README.md) — версия выпуска; строка установки — новый тег.
2. **Опора `dmg-core`.** Peer `dmg-core` — `^0.x`: новая минорная ядра с прежним диапазоном не ставится. Выпуск `dmg-ui` с поднятым диапазоном (`peerDependencies` и тег в `devDependencies`) готовится вместе с выпуском ядра — до тега ядра.
3. **«Что сломано»** ([D-UI-167](docs/decisions.md); та же форма — D-130 `dmg-core`, с `0.20.1`). CHANGELOG нет: потребитель читает `node_modules/dmg-ui/` без git. Ломающий выпуск — решение в [docs/decisions.md](docs/decisions.md): первая строка «Версия `X.Y.Z`.», разделы «Что сломано» и «Подъём». Неломающий — решения о сломе нет (новое — своим решением с версией, «Что сломано: нет»). «Что сломано» ломающего выпуска сверяется с продуктами компиляцией: копия продукта (`git archive HEAD` и его `node_modules`) с `node_modules/dmg-ui`, подменённым деревом выпуска, — `tsc --noEmit`; репо продукта только читается.
4. **Коммит релиза** `chore(release): vX.Y.Z — …` со строкой «Что сломано: ничего» или «Что сломано: см. D-UI-<n>».
5. **Тег — на коммит выпуска, не на коммит релиза main** ([D-UI-170](docs/decisions.md); D-132 ядра). До тега — `bun run smoke:release`: smoke по коммиту выпуска из закоммиченного `HEAD` (временный репо, ветки и теги не трогаются). Коммит релиза main запушен (`git push origin <sha релиза>:main`); дальше:
   ```bash
   SHA="$(bunx dmg-core release-tree --branch release <sha релиза>)"   # дерево = bun pm pack коммита релиза
   bunx dmg-core release-tree --verify "$SHA"
   git tag vX.Y.Z "$SHA" && git push origin release vX.Y.Z
   bun run smoke git+ssh://git@github.com/recode-ak/dmg-ui.git#vX.Y.Z
   ```
   Родители коммита выпуска — прошлый выпуск (ветка `release`, иначе `origin/release`) и коммит релиза; первый выпуск (`0.33.1`) заводит ветку `release` с одним родителем. Тег без `release` не пушить: следующий выпуск ищет прошлый по ветке. smoke по тегу — установка глазами потребителя: состав `node_modules/dmg-ui`, входы, версия против тега; на тегах до `v0.33.1` проверка состава красная — они ставят всё дерево репо.
6. **После push тега.** Номер версии — в заявках и запросах канала, которые выпуск закрывает («Возврат версией», `node_modules/dmg-core/docs/product/platform/processes/request.md`); строка работы в `work/index.md` — «выпущен `vX.Y.Z`».

## Состав поставки

Поле `files` в `package.json` задаёт архив пакета (`bun pm pack`; тест `checks/package-files.test.ts`): `packages/` без тестов и снимков, кроме образцов — учебного проекта `packages/example/` и сквозных сценариев каналов `packages/*/testing/*-story.test.ts`, `docs/`, `llms.txt`, `README.md`, `LICENSE`. Установка из git у Bun поле не применяет, поэтому тег стоит на коммите выпуска с деревом этого архива — тот же состав у продукта в `node_modules/dmg-ui` ([D-UI-170](docs/decisions.md)); после установки его сверяет `bun run smoke`.

# dmg-ui — репозиторий команды платформы

**Назначение:** вход команды платформы в репо `dmg-ui`: кто здесь работает, по какому процессу, с чего начать, гейт и выпуск.

Пакет `dmg-ui` — слой UI фреймворка `dmg-*` поверх `dmg-core`. Здесь работает команда платформы: её продукт — сам фреймворк, пользователи — специалисты продуктов. Документы — на русском.

## Маршрут

- **Кто мы и как работаем** — `node_modules/dmg-core/docs/product/platform/about.md`: ценности, «для кого», специалисты платформы, подмена шляп основы. Команда платформы одна на все пакеты `dmg-*`.
- **Процесс** — основа `dmg-core` (`node_modules/dmg-core/docs/product/manager.md`, `node_modules/dmg-core/docs/product/index.md`) с дополнением слоя UI — [docs/product/index.md](docs/product/index.md): специалисты ux, ui, tester. Пакет работает по ней сам.
- **Навык слоя UI** — [docs/guides/index.md](docs/guides/index.md), раздел «Навык слоя»: код и тесты, план и ревью среза, доступ.
- **Знание пакета** — вход [llms.txt](llms.txt): гайды, справочник, решения.
- **Работы** — `work/index.md`; **очереди** — [docs/roadmap/](docs/roadmap/index.md).

## Начало работы

1. **Заявки продуктов.** Менеджер сначала сверяет канал заявок — шаг «Вход» заявки платформе (`node_modules/dmg-core/docs/product/platform/processes/request.md`): открытые заявки к пакету и новые случаи в них встают в очередь по срочности. Где канал — называет настройка репо вне его самого, а не пакет.
2. **Работа** — запись `work/index.md` или новая по разработке продукта (`node_modules/dmg-core/docs/product/processes/development.md`).

## Гейт и выпуск

- `bun run check` — гейт любой правки (biome, `tsc`, `bun test`, `dmg-core docs --check` — одновременно, итог по каждому шагу; D-UI-178); правка страничного канала — ещё `bun run browser`.
- Код ядра (`packages/core`, с тестами) — без слов канала: сканер нейтральности (`checks/channel-word-scanner.ts`) не пускает `url`, `href`, `https`, `page`, `button`, «кнопк…», «сообщени…», «страниц…» в имена, тексты и тесты ядра.
- Что куда писать при правке — [docs/writing-docs.md](docs/writing-docs.md).
- Выпуск — [RELEASING.md](RELEASING.md): версия, «Что сломано» в решении выпуска (без CHANGELOG и перечня в README), коммит `chore(release): vX.Y.Z — …`, тег, `bun run smoke` по тегу, шаг после тега.

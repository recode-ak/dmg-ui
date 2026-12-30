# Подключение к проекту `single`

**Назначение:** шаги от пустого каталога до заготовок первого экрана в проекте профиля `single` на `dmg-ui`: установка, слои фронта, набор UI, поставщик графа, команды генератора — с тем, что ждать от `check` после каждого шага.

---

Пример — домашняя библиотека `@acme/library` с модулем `books` и каналом `web` (страница). Имя проекта входит в имена файлов и Def (`library.app.ts`, `LibraryAppDef`): у своего проекта подставь свои. Слои другого канала — [Виды генератора, «Подключение»](./gen-kinds.md#2-подключение).

`gen` ответил `слой «ui» не задан в .dmg/config.json (layers)` — проект есть, а UI к нему не подключён: проверь, что `dmg-ui` в зависимостях и в `.dmg/config.json` есть `"providers": ["dmg-ui"]`, и иди с [шага 2](#2-слои-набор-и-граф).

## 1. Проект

Нужны Bun ≥ 1.4.4 и ssh-доступ к репозиториям пакетов. Теги вместо `vX.Y.Z` — [README, «Установка»](../../README.md#установка).

```sh
mkdir library && cd library && echo '{ "name": "@acme/library" }' > package.json
bun add git+ssh://git@github.com/recode-ak/dmg-core.git#vX.Y.Z \
  git+ssh://git@github.com/recode-ak/dmg-ui.git#vX.Y.Z
bunx dmg-core init --profile single --provider dmg-ui
bun install && bun run docs:gen && bun run check
```

**Ждёшь:** `check` — код 0. Два предупреждения `MAN-01` о `TODO` в названии и описании приложения проверку не роняют; заполняются они в `src/platform/domain/library.app.ts`. Запуск и описание продукта, которые предлагает `init`, — [процесс продукта](../product/index.md), подключению они не нужны.

## 2. Слои, набор и граф

Четыре правки делаются одним заходом, `check` — после всех.

**Слои** — ключ `layers` в `.dmg/config.json`, рядом с тем, что там уже есть:

```json
"layers": {
  "ui": { "dir": "src/platform/ui" },
  "fe-logic": { "dir": "src/frontend/{m}/logic" },
  "fe-web": { "dir": "src/frontend/{m}/web" },
  "web-kit": { "dir": "src/frontend/web-kit" },
  "fe-app": { "dir": "src/frontend/app" }
}
```

**Вход описаний** — новый файл `src/platform/ui/index.ts`. По строке `// gen:exports` генератор дописывает реэкспорты.

```ts
// gen:exports
export { LibraryUiSetDef } from './library-ui.set';
```

**Набор UI** — новый файл `src/platform/ui/library-ui.set.ts`:

```ts
import { UiSetDef } from 'dmg-ui';
import { LibraryAppDef } from '../domain/library.app';

export const LibraryUiSetDef = UiSetDef.define({
  name: 'libraryUi',
  label: 'UI библиотеки',
  description: 'UI-модули библиотеки.',
  app: LibraryAppDef,
  modules: [],
});
```

**Поставщик графа** — замени содержимое `scripts/library.graph.ts`:

```ts
import type { GraphApp } from 'dmg-core/graph';
import { UiGraphProvider } from 'dmg-ui/graph';
import { LibraryAppDef } from '../src/platform/domain/library.app';
import { LibraryUiSetDef } from '../src/platform/ui';

export default {
  def: LibraryAppDef,
  providers: [
    new UiGraphProvider({
      set: LibraryUiSetDef,
      apps: [],
      channels: [{ name: 'web' }],
    }),
  ],
} satisfies GraphApp;
```

```sh
bun run format && bun run docs:gen && bun run check
```

**Ждёшь:** код 0. `format` приводит к форме проекта то, что вставлено руками, `docs:gen` пересобирает состояние `docs/state/`: без них красные `lint` и `docs:gen:check`.

## 3. Модуль, сторис и экраны

```sh
bunx dmg-core gen ui-module books --write
bunx dmg-core gen story books library book-list --write
bunx dmg-core gen screen books library book-card --write
```

Что создаёт каждый вид и чем отказывает — [Виды генератора](./gen-kinds.md#3-виды). Затем руками впиши модуль в набор `src/platform/ui/library-ui.set.ts`:

```ts
import { BooksUiModuleDef } from './books/books.ui-module';
```

```ts
  modules: [BooksUiModuleDef],
```

```sh
bun run docs:gen && bun run check
```

**Ждёшь: `check` красный** — `arch:check` перечисляет то, что заполняется на следующем шаге:

| Нарушение | Что значит |
|---|---|
| `UI-13: … не заполненный (TODO) label` / `description` | у модуля, сторис, экранов и выходов стоят заглушки `TODO: …` |
| `UI-04: выход done экрана libraryUi/books/bookCard не связан с исходом сторис` | у второго экрана той же сторис выход лишний |
| `ARC-13: … books не модуль этих слоёв` | модуль не вписан в `modules` набора |

Заметки `gen` про приложение UI (`*.ui-app.ts`), `AppCodeLoaders` и `AppPageViews` относятся к подключению канала — сейчас их не выполняй.

Дальше — шаг 4, [первый экран](./single-project-screen.md): он заполняет эти заготовки, и `check` снова зелёный.

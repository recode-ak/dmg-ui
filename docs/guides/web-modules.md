# Страница из модулей

**Назначение:** шаги от пустого проекта до web-страницы из модулей продукта, начало: проект и домен, установка, набор; дальше — [приложение и коды](./web-modules-app.md), [модуль и каркас](./web-modules-page.md) и [сервер и проверка](./web-modules-server.md), со входом — ещё [вход и выход](./web-modules-leave.md), об установке на телефон и сроке пропуска — [установка и пропуск](./web-modules-install.md); лист гайда [Web-канал](./web-channel.md).

---

Страница из модулей — приложение, где каждый UI-модуль приезжает отдельным куском сборки и рисуется своим способом: Svelte, React или без фреймворка. Пакет даёт клиент, провод, место модуля и правила каркаса, а каркас страницы и виды экранов — папками, которые берут к себе; вход пишет продукт. Домен — приложение на `dmg-core`, объявление экранов и их код — [Сторис, экран, уведомление](./story-screen-notification.md), заготовки — [Виды генератора](./gen-kinds.md).

Примеры ниже — домашняя библиотека `@acme/library`: модули `books` и `loans`. Ссылки ведут в учебное приложение пакета (в проекте — `node_modules/dmg-ui/packages/example/src`): часть его папок ты копируешь к себе.

## 1. Проект, домен и набор

```sh
mkdir library && cd library && echo '{ "name": "@acme/library" }' > package.json
bun add git+ssh://git@github.com/recode-ak/dmg-core.git#vX.Y.Z \
  git+ssh://git@github.com/recode-ak/dmg-ui.git#vX.Y.Z
bunx dmg-core init --profile single --provider dmg-ui
bun install && bun run docs:gen && bun run check
```

Какие брать теги — [README, «Установка»](../../README.md#установка). Что создаёт `init` и как растить домен (`gen module`, `gen aggregate`, `gen uc`) — лист `node_modules/dmg-core/docs/guides/project.md`. Для страницы реэкспортируй из `contract.ts` модуля то, что берут описания экранов: Def нужных UC, ошибки, события (`export { CreateUcDef } from './book/uc/create.uc';`). `visible: true` ставь UC вместе с экраном, который его читает или зовёт: видимый UC без экрана — `UI-11`, экран, берущий невидимый, — `UI-12`.

Дальше после правки описаний запускай `bun run docs:gen`, а после копий и вставок — `bun run format`: иначе `check` красный.

Следующие четыре вещи — одним шагом, порознь `arch:check` красный. **Слои** фронта в `.dmg/config.json`:

```json
"layers": {
  "ui": { "dir": "src/platform/ui" },
  "fe-logic": { "dir": "src/frontend/{m}/logic" },
  "fe-web-app": { "dir": "src/frontend/{m}/web-app" },
  "web-app-kit": { "dir": "src/frontend/web-app-kit" },
  "fe-app": { "dir": "src/frontend/app" }
}
```

**Вход описаний** `src/platform/ui/index.ts` — строки `// gen:exports` (по ней `gen` дописывает реэкспорты) и `export { LibraryUiSetDef } from './library-ui.set';`. **Набор** `src/platform/ui/library-ui.set.ts`, пока с `modules: []`:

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

**Поставщик графа** — `scripts/library.graph.ts` от `init`:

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
      channels: [{ name: 'web-app', views: 'optional' }],
    }),
  ],
} satisfies GraphApp;
```

`views: 'optional'` у канала — экран без своего вида рисует общий набор (здесь `web-app-kit`), и `docs gen` не считает отсутствие `*.view.ts` промахом; у уведомления так же. Ставь только такому каналу: где вид пишут на каждый экран, промах нужен (D-UI-258).

Теперь модули, сторис и экраны ([Виды генератора](./gen-kinds.md)); имена в команде — через дефис:

```sh
bunx dmg-core gen ui-module books --write
bunx dmg-core gen story books library book-list --write
bunx dmg-core gen screen books library book-card --write
```

Модуль сразу допиши в `modules` набора: иначе `ARC-13`. Подписи `TODO` заполни (пока они есть, `UI-13`) и напиши, что экран читает и умеет: `reads`, `data` и `actions` в описании, `load` в коде — [Сторис, экран, уведомление](./story-screen-notification.md), пункты «Объявление» и «Код экрана и уведомления». Готовый экран-список — [task-list.screen.ts](../../packages/example/src/platform/ui/todo/shared/task-list.screen.ts) и его код [task-list.scode.ts](../../packages/example/src/frontend/todo/logic/shared/task-list.scode.ts).

- **Выход `done`** созданного экрана нужен исходу сторис, а действия к нему нет — и не заводи его ради выхода: в соседней области «Закрыть» уже рисует каркас. Сторис на этом экране не кончается (второй экран той же сторис) — удали у него `exits`: иначе `UI-04`.
- **Раздел меню — маршрут, модуль — кусок кода:** несколько разделов могут жить в одном модуле.
- **Чтения.** `gen uc` создаёт команду; чтению нужен `type: 'query'` — чем он отличается, в `node_modules/dmg-core/docs/guides/use-case.md`, §4, образец — `list-tasks.uc.ts` в `node_modules/dmg-core/src/testing/example` (описание в `platform/domain/todo/task/uc/`, реализация в `backend/todo/task/uc/`).

## 2. Установка

Для страницы на Svelte добавь (почему пакеты ядра ставятся одной командой — [README, «Установка»](../../README.md#установка)):

```sh
bun add svelte
bun add -d typescript@^7.1 @sveltejs/ts-content-mapper
```

Пакет везёт исходники `.ts` и `.svelte`, и `tsc` проекта проверяет их по `tsconfig.json` проекта. `tsconfig.json` от `init` строже обычного — не заменяй его, а добавь в `compilerOptions.lib` `"DOM"` и `"DOM.Iterable"` и рядом с `compilerOptions` — mapper **без `include`**:

```json
{
  "compilerOptions": { "lib": ["ESNext", "DOM", "DOM.Iterable"] },
  "contentMappers": [{ "package": "@sveltejs/ts-content-mapper" }]
}
```

В `package.json` скрипт `tslint` — `tsc --noEmit --runExternalCode`. В `biome.json` первым в `overrides` добавь правило для `.svelte`: линтер не видит разметку и считает занятое в ней неиспользованным.

```json
{
  "includes": ["**/*.svelte"],
  "linter": {
    "rules": {
      "correctness": { "noUnusedVariables": "off", "noUnusedImports": "off" }
    }
  }
}
```

Проверка — `bunx tsc --noEmit --runExternalCode`. Строка `"svelte"` в `types` не нужна. Что видно при ошибке настройки (TypeScript 7.1.2, mapper 0.2.2):

| Настройка | Что выводит `tsc` |
|---|---|
| mapper не назван | `node_modules/dmg-ui/packages/web-svelte/src/svelte-module.ts(…): error TS2322: Type 'LegacyComponentType' is not assignable to type 'Component<…>'`; свои `.svelte` не проверяются, ошибок в них не видно |
| mapper с `include: ["src/**/*"]` | та же TS2322: файлы пакета не покрыты; свои `.svelte` проверяются, а где ставится `ModulePlace`, возможна ещё TS7006 на параметре `connect` |
| mapper назван, но не установлен | `error TS18075: The content mapper package '@sveltejs/ts-content-mapper' could not be resolved.` и та же TS2322 |
| запуск без `--runExternalCode` | `error TS18068: Content mappers require the '--runExternalCode' command line flag to be enabled.` |

Продукту без Svelte, который берёт только `dmg-ui` и `dmg-ui/web-ui`, ничего из этого не нужно: ни `svelte`, ни mapper, `tsc --noEmit` проходит.

Дальше — [приложение и коды экранов](./web-modules-app.md), шаги 3–4.

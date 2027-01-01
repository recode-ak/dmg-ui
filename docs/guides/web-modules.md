# Страница из модулей

**Назначение:** шаги от пустого проекта до web-страницы из модулей продукта, начало: проект и домен, установка, набор; дальше — [приложение и коды](./web-modules-app.md), [модуль и каркас](./web-modules-page.md), [сервер](./web-modules-server.md), [запуск и остановка](./web-modules-run.md), [сборка и выкатка](./web-modules-build.md) и [перечитывание и проверка](./web-modules-check.md), со входом — ещё [вход через Telegram](./web-modules-telegram.md) и [выход](./web-modules-leave.md), об установке на телефон и сроке пропуска — [установка и пропуск](./web-modules-install.md); лист гайда [Web-канал](./web-channel.md).

---

Страница из модулей — приложение, где каждый UI-модуль приезжает отдельным куском сборки и рисуется своим способом: Svelte, React или без фреймворка. Пакет даёт клиент, провод, место модуля и правила каркаса, а каркас страницы, виды экранов и вход через Telegram — папками, которые берут к себе. Домен — приложение на `dmg-core`, объявление экранов и их код — [Сторис, экран, уведомление](./story-screen-notification.md), заготовки — [Виды генератора](./gen-kinds.md).

Примеры ниже — домашняя библиотека `@acme/library`: модули `books` и `loans`. Ссылки ведут в учебное приложение пакета (в проекте — `node_modules/dmg-ui/packages/example/src`): часть его папок ты копируешь к себе.

## 1. Проект, домен и набор

Установка пакетов, `init`, вход описаний, набор UI и поставщик графа — как у любого проекта `single`: [Подключение к проекту `single`](./single-project.md), шаги 1–2; чем заполнить заготовки экранов — [первый экран](./single-project-screen.md). Отсюда берётся всё, кроме слоёв и канала: у страницы из модулей они свои.

**Слои** фронта в `.dmg/config.json`:

```json
"layers": {
  "ui": { "dir": "src/platform/ui" },
  "fe-logic": { "dir": "src/frontend/{m}/logic" },
  "fe-web-app": { "dir": "src/frontend/{m}/web-app" },
  "web-app-kit": { "dir": "src/frontend/web-app-kit" },
  "fe-app": { "dir": "src/frontend/app" }
}
```

**Канал** в `scripts/library.graph.ts` — не `web`, а:

```ts
      channels: [{ name: 'web-app', views: 'optional' }],
```

`views: 'optional'` у канала — экран без своего вида рисует общий набор (здесь `web-app-kit`), и `docs gen` не считает отсутствие `*.view.ts` промахом; у уведомления так же. Ставь только такому каналу: где вид пишут на каждый экран, промах нужен (D-UI-258). Строка `docs gen` «путь к коду найден не у всех узлов» с перечнем после итога на слоях `web-app` ожидаема: это подсказка, код выхода она не меняет.

Домен растишь как обычно (`gen module`, `gen aggregate`, `gen uc` — `node_modules/dmg-core/docs/guides/project.md`). Для страницы реэкспортируй из `contract.ts` модуля то, что берут описания экранов: Def нужных UC, ошибки, события (`export { CreateUcDef } from './book/uc/create.uc';`). `visible: true` ставь UC вместе с экраном, который его читает или зовёт: видимый UC без экрана — `UI-11`, экран, берущий невидимый, — `UI-12`.

Дальше после правки описаний запускай `bun run docs:gen`, а после копий и вставок — `bun run format`: иначе `check` красный.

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

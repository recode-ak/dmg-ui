# Страница из модулей

**Назначение:** шаги от пустого проекта до web-страницы из модулей продукта, начало: проект и домен, установка, коды экранов, набор и описание приложения; дальше — [модуль и каркас](./web-modules-page.md) и [сервер и проверка](./web-modules-server.md); лист гайда [Web-канал](./web-channel.md).

---

Страница из модулей — приложение, где каждый UI-модуль приезжает отдельным куском сборки и рисуется своим способом: Svelte, React или без фреймворка. Пакет даёт клиент, провод, место модуля и правила каркаса; разметку каркаса, меню, расстановку и вход пишет продукт. Домен — приложение на `dmg-core`, объявление экранов и их код — [Сторис, экран, уведомление](./story-screen-notification.md), заготовки — [Виды генератора](./gen-kinds.md).

Образец — учебное web-приложение в `packages/example/src` пакета (в проекте — `node_modules/dmg-ui/packages/example/src`). Пути ниже ведут туда. «Взять файлом» — скопировать в свой проект и дальше править как своё.

## 1. Проект и домен

```sh
mkdir shop && cd shop && echo '{ "name": "@acme/shop" }' > package.json
bun add git+ssh://git@github.com/recode-ak/dmg-core.git#vX.Y.Z \
  git+ssh://git@github.com/recode-ak/dmg-ui.git#vX.Y.Z
bunx dmg-core init --profile single --provider dmg-ui
bun install && bun run docs:gen && bun run check
```

Какие брать теги — [README, «Установка»](../../README.md#установка). Что создаёт `init` и как растить домен (`gen module`, `gen aggregate`, `gen uc`) — лист `dmg-core`, `node_modules/dmg-core/docs/guides/project.md`. Для страницы от домена нужно два шага руками: что берёт описание экрана — Def нужных UC, ошибки, события — реэкспортируй из `contract.ts` модуля (`export { CreateUcDef } from './item/uc/create.uc';`); command UC, который зовёт кнопка, объяви с `visible: true` (правило `UI-12`).

Затем слои фронта в `.dmg/config.json` — без них `gen` экрана не работает:

```json
"layers": {
  "ui": { "dir": "src/platform/ui" },
  "fe-logic": { "dir": "src/frontend/{m}/logic" },
  "fe-web-app": { "dir": "src/frontend/{m}/web-app" },
  "web-app-kit": { "dir": "src/frontend/web-app-kit" },
  "fe-app": { "dir": "src/frontend/app" }
}
```

Это раскладка одного пакета с каналом `web-app`; каталога `fe-app` может не быть. Вход описаний `src/platform/ui/index.ts` заведи сам, из одной строки `// gen:exports`, — тогда `gen` дописывает реэкспорты сам. Модуль, сторис и экран ([Виды генератора](./gen-kinds.md)); имена экрана в команде — через дефис:

```sh
bunx dmg-core gen ui-module purchases --write
bunx dmg-core gen story purchases shopping shopping-list --write
```

Представлений для `web-app` генератор не пишет ([шаг 5](./web-modules-page.md)). Выход `done` у созданного экрана нужен исходу сторис, а действия к нему нет. Действие «Закрыть» ради него на странице не заводи: в основной области закрывать нечего, а в соседней «Закрыть» уже рисует каркас. Нужно оно другому каналу — в представлении страницы скрой: `screenShow(Экран, () => ({ omit: ['close'] }))`.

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

## 3. Коды экранов

Реестр кода модуля (`frontend/<m>/logic/<m>-codes.ts`) пишет `gen`, реестр приложения — ты. Реестр кода модуля импортирует классы статически, загрузчик остаётся асинхронным — образец [codes.ts модуля](../../packages/example/src/runners/web-app/modules/faulty/codes.ts); реестр приложения собирает их в один `AppCodeLoaders` — [web-app-codes.ts](../../packages/example/src/runners/web-app/web-app-codes.ts). Зачем не `import()` на каждый класс: каждый такой — отдельный кусок и запрос на первом открытии экрана. Страница грузит весь реестр приложения одним `import()` ([шаг 6](./web-modules-page.md)).

```ts
export const shopWebCodes = (): AppCodeLoaders =>
  AppCodeLoaders.of(ShopWebUiAppDef, [purchasesCodes(), historyCodes()]);
```

## 4. Набор и описание приложения

Набор UI и приложение `gen` не создаёт. Набор — `src/platform/ui/shop-ui.set.ts`:

```ts
import { UiSetDef } from 'dmg-ui';
import { ShopAppDef } from '../domain/shop.app';
import { HistoryUiModuleDef } from './history/history.ui-module';
import { PurchasesUiModuleDef } from './purchases/purchases.ui-module';

export const ShopUiSetDef = UiSetDef.define({
  name: 'shopUi',
  label: 'UI покупок',
  description: 'UI-модули списка покупок.',
  app: ShopAppDef,
  modules: [PurchasesUiModuleDef, HistoryUiModuleDef],
});
```

В `src/platform/ui/index.ts` добавь `export { ShopUiSetDef } from './shop-ui.set';`. Приложение, маршруты, размещения и реестр кода кладут в `src/runners/web-app/`. Приложение страницы — `UiAppDef` с `channel: PAGE_CHANNEL` поверх набора `UiSetDef` (его `app` — `AppDef` из `dmg-core`): [пример](../../packages/example/src/runners/web-app/example-web-app.ui-app.ts). Маршруты `PageRouteDef` — [пример](../../packages/example/src/runners/web-app/example-web-app.routes.ts), разбор адреса — [Адрес в URL и маршруты](./web-channel-client.md#6-адрес-в-url-и-маршруты). Размещения — какие экраны открывать рядом или окном: [пример](../../packages/example/src/runners/web-app/example-web-app.placements.ts), [Области и окно](./web-channel-client.md#7-области-и-окно). Паспорта модулей (имя, меню) строит `ModulePassports.of(app, routes)`: в меню попадают видимые маршруты.

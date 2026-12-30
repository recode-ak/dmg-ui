# Страница из модулей

**Назначение:** шаги от пустого проекта до web-страницы из модулей продукта: установка, коды экранов, описание приложения, модуль, каркас, сервер, сборка, перечитывание экранов, проверка графа и с телефона; лист гайда [Web-канал](./web-channel.md).

---

Страница из модулей — приложение, где каждый UI-модуль приезжает отдельным куском сборки и рисуется своим способом: Svelte, React или без фреймворка. Пакет даёт клиент, провод, место модуля и правила каркаса; разметку каркаса, меню, расстановку и вход пишет продукт. Домен — приложение на `dmg-core`, объявление экранов и их код — [Сторис, экран, уведомление](./story-screen-notification.md), заготовки — [Виды генератора](./gen-kinds.md).

Образец — учебное web-приложение в `packages/example/src` пакета (в проекте — `node_modules/dmg-ui/packages/example/src`). Пути ниже ведут туда. «Взять файлом» — скопировать в свой проект и дальше править как своё.

## 1. Установка

Почему пакеты ядра ставятся одной командой и какие брать теги — [README, «Установка»](../../README.md#установка). Для страницы на Svelte к ним добавляются:

```sh
bun add valibot @valibot/to-json-schema svelte \
  git+ssh://git@github.com/recode-ak/dmg-core.git#vX.Y.Z \
  git+ssh://git@github.com/recode-ak/dmg-ui.git#vX.Y.Z
bun add -d typescript@^7.1 @sveltejs/ts-content-mapper @types/bun
```

Пакет везёт исходники `.ts` и `.svelte`, и `tsc` проекта проверяет их по `tsconfig.json` проекта. Чтобы он читал `.svelte` — и пакета, и твои, — подключи mapper **без `include`**:

```json
{
  "compilerOptions": {
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "target": "ESNext",
    "module": "Preserve",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "noEmit": true,
    "strict": true,
    "types": ["bun"]
  },
  "contentMappers": [{ "package": "@sveltejs/ts-content-mapper" }],
  "include": ["src"]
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

## 2. Коды экранов

Реестр кода модуля импортирует классы статически, загрузчик остаётся асинхронным — образец [codes.ts модуля](../../packages/example/src/runners/web-app/modules/faulty/codes.ts); реестр приложения собирает их в один `AppCodeLoaders` — [web-app-codes.ts](../../packages/example/src/runners/web-app/web-app-codes.ts). Зачем не `import()` на каждый класс: каждый такой — отдельный кусок и запрос на первом открытии экрана. Страница грузит весь реестр приложения одним `import()` (шаг 5).

## 3. Описание приложения

Приложение страницы — `UiAppDef` с `channel: PAGE_CHANNEL` поверх набора `UiSetDef` (его `app` — `AppDef` из `dmg-core`): [пример](../../packages/example/src/runners/web-app/example-web-app.ui-app.ts). Маршруты `PageRouteDef` — [пример](../../packages/example/src/runners/web-app/example-web-app.routes.ts), разбор адреса — [Адрес в URL и маршруты](./web-channel-client.md#6-адрес-в-url-и-маршруты). Размещения — какие экраны открывать рядом или окном: [пример](../../packages/example/src/runners/web-app/example-web-app.placements.ts), [Области и окно](./web-channel-client.md#7-области-и-окно). Паспорта модулей (имя, меню) строит `ModulePassports.of(app, routes)`: в меню попадают видимые маршруты.

## 4. Модуль

Модуль — код одного UI-модуля для своей области: `.ts` — правила, `.svelte` — только разметка (проверки проекта читают `.ts`). Договор модуля, `ModulePages`, `pages.of(given)`, отправка форм и черновики — [Клиент в браузере](./web-channel-client.md#5-клиент-в-браузере).

| Чем рисуешь | Код модуля | Пример |
|---|---|---|
| Svelte | `svelteModule(View, props)` из `dmg-ui/web-svelte`; вид получает ещё `given` и `host` | [модуль](../../packages/example/src/runners/web-app/modules/faulty/index.ts) и [вид](../../packages/example/src/runners/web-app/modules/faulty/FaultyView.svelte) |
| React | `react-module.ts` примера; нужны `react`, `react-dom` и их типы | [react-module.ts](../../packages/example/src/frontend/web-app-kit/react-module.ts), [модуль](../../packages/example/src/frontend/users/web-app/index.ts) |
| без фреймворка | `plain-module.ts` примера | [plain-module.ts](../../packages/example/src/frontend/web-app-kit/plain-module.ts), [модуль](../../packages/example/src/runners/web-app/modules/missing/index.ts) |

Свой вид на каждый экран писать не обязательно: `web-app-kit` примера рисует любой экран по его данным, действиям и заметкам — [ScreenView.svelte](../../packages/example/src/frontend/web-app-kit/ScreenView.svelte), что взять из данных, задаёт `screenShow` ([screen-views.ts](../../packages/example/src/frontend/web-app-kit/screen-views.ts)). Заголовок экрана — `<h1 tabindex="-1">`: на него встаёт фокус после «Повторить».

Входы модулей — `{ passport, load }` на каждый паспорт: `ModulePages` один на модуль на всю жизнь вкладки, со своим `UiModuleDef`; `load` берёт код модуля через `import()` с буквальным путём — так модуль становится отдельным куском. Образец — [web-app-entries.ts](../../packages/example/src/runners/web-app/client/web-app-entries.ts). Ленивых частей внутри модуля нет: тяжёлое выноси отдельным модулем — у него отказ загрузки уже показан.

## 5. Каркас и запуск в браузере

Из пакета: `ModuleShell` (переходы, данное модулям, полосы областей), `regionPlace` (что стоит на месте области), `retryModule` (как повторить загрузку модуля) из `dmg-ui/web-ui` и `ModulePlace` из `dmg-ui/web-svelte`. Из примера взять файлами:

| Что | Зачем |
|---|---|
| [web-app-kit](../../packages/example/src/frontend/web-app-kit/ScreenView.svelte) — папка без `*.test.ts`; `react-module.ts` — только с React, иначе `tsc` не найдёт `react` | вид экрана |
| [press-guard.ts](../../packages/example/src/runners/web-app/client/press-guard.ts) | двойной щелчок и удержанный Enter |
| [link-click.ts](../../packages/example/src/frontend/web-kit/link-click.ts) и [link-click.types.ts](../../packages/example/src/frontend/web-kit/link-click.types.ts) | какой щелчок по ссылке — переход внутри страницы |
| [theme-source.ts](../../packages/example/src/runners/web-app/client/theme-source.ts) | тема системы для модулей |
| [shell-focus.ts](../../packages/example/src/runners/web-app/client/shell-focus.ts) | фокус после «Закрыть» и «Повторить»; ждёт разметку `.app`, `data-region` и `h1` |
| [web-app-start.ts](../../packages/example/src/runners/web-app/client/web-app-start.ts) | порядок запуска: соединение и код вместе |
| [leave-mark.ts](../../packages/example/src/runners/web-app/client/leave-mark.ts) | «Выйти» доходит до соседних вкладок |
| [tab-leave.ts](../../packages/example/src/runners/web-app/client/tab-leave.ts) | порядок ухода вкладки и стирание черновиков |

Своё: меню, расстановка областей, вход, слова каркаса.

**Выход — забота продукта.** Стереть cookie мало: соседняя вкладка держит соединение по прежнему пропуску, её экраны живы, и действия идут от имени вышедшего. Сами соседние вкладки узнают о выходе только так, как в образце:

- «Выйти» — `fetch` из обработчика формы; после ответа `ok`, не раньше, — отметка в `localStorage` (ключ — с `uuid` вышедшего, у каждого своя) и уход своей вкладки. Отказ или бросок — `form.submit()`.
- Соседняя вкладка того же человека уходит по событию `storage`, по возврату на неё и вместо «Вход закончился», если отметка стоит ([tab-person.ts](../../packages/example/src/runners/web-app/client/tab-person.ts)). Уход — закрыть соединение, снять каркас, забыть состояние в истории, перезагрузить ([tab-leave.ts](../../packages/example/src/runners/web-app/client/tab-leave.ts)).
- Вышел сам — перед перезагрузкой каждая вкладка стирает свои черновики (`store.keys()` и `remove`). Пришёл другой без отметки или вход истёк — черновики остаются.
- Отметку снимает запуск вкладки, на котором `/_me` назвал того же человека; чужие отметки остаются.

Экран, которому нужен субъект, без него возвращает отказ `UNAUTHORIZED` (`CoreErrors`), а не бросает: на странице адрес открывает кто угодно, гостю каркас покажет вход, а бросок — «Внутренняя ошибка» ([profile-summary.scode.ts](../../packages/example/src/frontend/profile/logic/check-profile/profile-summary.scode.ts)).

Отметка действует в одном браузере: другие устройства по ней не уходят. Сервер продукта, кроме cookie, гасит сам пропуск. Вход, истёкший сам, отметки не ставит: экраны и набранное остаются.

**Запуск** (образец — [web-app-client.ts](../../packages/example/src/runners/web-app/client/web-app-client.ts); вход людей, гость и слежение за выпуском в нём — дело приложения):

1. `guardPresses(window)` — раньше каркаса и модулей.
2. `PageReconnector` с `PageBrowserSocket`; `pagehide` закрывает его, `pageshow` из кэша «Назад» перезагружает страницу.
3. `startWebApp`: `connect` — `reconnector.connect()`, `load` — один `import()` реестра кода, `failed` — слова и «Повторить».
4. `PageClient` с приложением, кодами, маршрутами, размещениями, `history: new PageBrowserHistory(window)`; `reconnector.follow(end, (next) => client.attach(next))`.
5. Входы модулей, `ModuleShell`, монтирование каркаса, щелчки по ссылкам — в `shell.follow`, затем `client.boot()`.

**Разметка каркаса** (образец — [Shell.svelte](../../packages/example/src/runners/web-app/client/Shell.svelte)). На каждую полосу `shell.bars()` (перемены — `shell.watch`, связь и новый выпуск — `shell.watchNotice`) — `ModulePlace` с `connect={(slot) => shell.connect(bar.region, slot)}`, `go={shell.follow}`, `faults={shell.fault}`. Место модуля из разметки не снимай, а скрывай; слова вместо него — по `bar.place.kind` ([region-place.ts](../../packages/web-ui/src/module/region-place.ts)). Стили деталей — `dmg-ui/web-ui/parts.css` ([Детали и тема](./web-channel-parts.md)), что говорить об исходе действия — [Слова области](./web-channel-words.md). Строки `notice.leftActs` (действие с покинутого экрана не выполнено или неизвестно; подписи — как в описании, с эмодзи бота, страница снимает их сама) рисуй над страницей с «Открыть» (`shell.openLeft`, без входа кнопки нет) и «Скрыть» (`shell.forgetLeft`) в постоянном `role="status"`; кнопка исчезает вместе со строкой — фокус верни на заголовок. Не нарисуешь — действие отработает, а о неудаче человек не узнает. Окно через `showModal()` полосу закрывает: покажи строки и в нём. Предел: о действии на закрытой или выгруженной странице сказать нечем.

## 6. Сервер

Сервер пишет продукт: `PageHost` поверх `UiServer` (`dmg-ui/server`, вызовы домена — `ApiAppDispatch`), `PageGate` и `PageSockets` в `Bun.serve`, HTML страницы со скриптом `type="module"` и cookie пропуска. Условия безопасной привязки, личность и заголовки — [Провод, сервер, личность, безопасность](./web-channel-wire.md#4-провод-и-привязка-сервера). Образец — [web-server.ts](../../packages/example/src/runners/web/server/web-server.ts) и [runner-web.ts](../../packages/example/src/runners/web/server/runner-web.ts): они привязаны к учебному домену, целиком их не копируют.

## 7. Сборка

Клиент собирает `Bun.build`. `.svelte` и `.svelte.ts` компилирует плагин — возьми файлом [svelte-build.ts](../../packages/example/src/runners/web-app/server/svelte-build.ts); вид компилируется в режиме рун. Настройки: `target: 'browser'`, `splitting: true`, `conditions: ['browser']`, `minify: true`, `define: { 'process.env.NODE_ENV': '"production"' }`, `plugins: [svelte.plugin()]`. Стили страницы — `parts.css`, свои и `svelte.styles()` после сборки: в нём и стили `ModulePlace`. Как это сложено в один вызов — [web-app-product.ts](../../packages/example/src/runners/web-app/server/web-app-product.ts) и [client-bundle.ts](../../packages/example/src/runners/web/server/client-bundle.ts); там же проверка, что в клиент не попал серверный код: импорт `node:` сборка для браузера не роняет. На Vite путь не проверен.

## 8. Чужая правка: `refresh`

Страница открыта долго, и сам собой экран не меняется: заново он читается по событиям из своего `refresh`. Записи экрана — [Сторис, экран, уведомление](./story-screen-notification.md), пункт «Перечитывание». Раздел чужого сервиса на твоём экране приходит вкладом, и `refresh` у него свой: ключи `params` — поля `given` места, события вклада в `refresh` экрана не переносят — [Вклад и его код](./service-module.md#3-вклад-и-его-код). Примеры: вклад [tasks-section.plug.ts](../../packages/example/src/platform/ui/todo/shared/tasks-section.plug.ts), экран [user-card.screen.ts](../../packages/example/src/platform/ui/users/view-user/user-card.screen.ts).

**Когда писать `never`.** Экран web-приложения или вклад в его месте, читающий агрегат, у которого есть события, обязан назвать записи или отказ с причиной: `refresh: { never: 'почему' }` (правило `PG-09`). Отказ верен там, где свежего не ждут: например, отчёт — снимок на момент открытия. Это ответ по существу, а не способ погасить гейт: где человек ждёт чужой правки, назови событие. `refresh: []` отказом не считается. Одна запись снимает нарушение по всем чтениям экрана, поэтому полноту событий проверяешь ты.

**Предел** — 64 подписки на соединение, экранов и вкладов вместе ([Провод](./web-channel-wire.md#4-провод-и-привязка-сервера)). Вклад подписывается на каждый свой `given`: в каждой строке длинного списка он упрётся в предел. Лишние подписки сервер не берёт, и такой раздел молча не обновляется; след — только предупреждение в журнале сервера.

**Сервис молчит.** Чтение по событию не ответило — экран остаётся на месте вместе с набранным, страница повторяет чтение сама. Повторы кончились — в заметках «Показаны прежние данные: обновить не удалось.», а в состоянии области `catchUp`: тут нужна кнопка «Обновить», нажатие — `client.check(region)`, из модуля — `page.check()`. В `web-app-kit` примера кнопка уже есть ([screen-model.ts](../../packages/example/src/frontend/web-app-kit/screen-model.ts)); свой вид рисует её сам по `state.catchUp`. Что происходит с нажатием на прежних данных — [Чтение по сигналу не ответило](./web-channel-contract.md#чтение-по-сигналу-не-ответило).

## 9. Проверка: граф и `arch`

Приложение страницы поставь в граф и `arch:check` проекта. Без этого правила графа — экранов (`UI-NN`) и страницы (`PG-NN`, в том числе `PG-09`) — его не видят, а `tsc` и тесты зелены. Нужны два поставщика — `UiGraphProvider` (`dmg-ui/graph`) и `PageGraphProvider` (`dmg-ui/web-ui`, один на все web-приложения): образец — [example-web-app.graph.ts](../../packages/example/src/runners/web-app/example-web-app.graph.ts) и `ExampleWebAppArch` в [example-web-app.arch.ts](../../packages/example/src/runners/web-app/example-web-app.arch.ts); тестом то же проверяет `ArchReport.of` из `dmg-ui/testing/fixtures`. Имя набора и имя приложения должны различаться (`exampleWebAppUi` и `exampleWebApp`): это два узла графа, при совпадении граф не соберётся (`ARC-13`). Правила — [Граф и правила](./web-channel-checks.md#11-граф-и-правила-pg-01pg-09).

## 10. Проверка с телефона

По кабелю: `adb reverse tcp:<порт> tcp:<порт>`, на телефоне открыть `http://localhost:<порт>`. По адресу домашней сети без HTTPS страница загрузится, но экраны не откроются: клиенту нужен `crypto.randomUUID`, а браузер даёт его только защищённому контексту (`https` или `localhost`). Адрес, с которого открывают, должен быть и в `origins` у `PageGate`.

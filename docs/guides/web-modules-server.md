# Страница из модулей — сервер и проверка

**Назначение:** шаги 7–11 web-страницы из модулей: сервер, сборка, перечитывание экранов, проверка графа и с телефона, чего гайд не даёт; начало — [Страница из модулей](./web-modules.md).

---

## 7. Сервер

Возьми в `src/runners/web-app/server/` [page-server.ts](../../packages/example/src/runners/web-app/server/page-server.ts), [page-assets.ts](../../packages/example/src/runners/web-app/server/page-assets.ts), [page-files.ts](../../packages/example/src/runners/web-app/server/page-files.ts), [page-install.ts](../../packages/example/src/runners/web-app/server/page-install.ts), [theme-script.ts](../../packages/example/src/runners/web-app/server/theme-script.ts) и [svelte-build.ts](../../packages/example/src/runners/web-app/server/svelte-build.ts), а рядом с `server/` — папку `sign-in`. Это наименьший сервер: страница с заголовками, сокет за `PageGate`, сборка клиента, остановка. Пропуск в cookie просит сама страница (`POST /_guest`), HTML cookie не ставит — [Установка и пропуск](./web-modules-install.md). Своё — только вход процесса.

```sh
FROM=node_modules/dmg-ui/packages/example/src
mkdir src/runners/web-app/server && cp -r $FROM/runners/web-app/sign-in src/runners/web-app/ && rm src/runners/web-app/sign-in/*.test.ts
cp $FROM/runners/web-app/server/{page-server,page-assets,page-files,page-install,theme-script,svelte-build}.ts src/runners/web-app/server/
```

`main.ts` рядом с ними. Запуск — из корня проекта, `bun src/runners/web-app/server/main.ts`: `data/` ляжет туда, откуда запущен.

```ts
import { join, resolve } from 'node:path';
import { GuestCaller, ok, UserCaller } from 'dmg-core';
import { ConsoleLogger, InProcEventBus } from 'dmg-core/app';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import type { AppUser } from '../../../platform/kernel/app-user';
import { LibraryUiSetDef } from '../../../platform/ui';
import { App } from '../../assembly/app';
import { LibraryWebUiAppDef } from '../library-web.ui-app';
import { pageAssets } from './page-assets';
import { servePage } from './page-server';

// Учебный вход: пропуск выдаётся каждому новому человеку; `Map` живёт до
// перезапуска, в продукте храни у себя. Настоящий вход — поле `signIn`.
const logger = new ConsoleLogger();
const context = { bus: new InProcEventBus(logger), logger };
const app = new App(
  { mode: 'development', dataDir: resolve('data') },
  { bus: context.bus, logger },
);
const passes = new Map<string, string>();

const server = await servePage<AppUser>({
  app: LibraryWebUiAppDef,
  server: new UiServer({
    set: LibraryUiSetDef,
    dispatch: new ApiAppDispatch(app.api),
    context,
  }),
  passes: {
    cookie: 'library_pass',
    person: async (token) => passes.get(token),
    issue: async () => {
      const token = crypto.randomUUID();
      passes.set(token, crypto.randomUUID());
      return token;
    },
  },
  callers: {
    resolve: async (uuid) =>
      ok(
        uuid === ''
          ? new GuestCaller<AppUser>()
          : new UserCaller<AppUser>({ uuid, hasRole: () => false }),
      ),
  },
  places: {
    place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Almaty' }),
  },
  assets: await pageAssets({
    entry: join(import.meta.dir, '../client/main.ts'),
    sheets: ['../page-kit/page.css', '../client/app.css'].map((path) =>
      join(import.meta.dir, path),
    ),
  }),
  logger,
  title: 'Библиотека',
  port: 3000,
  off: app.start(),
});

console.log(`Готов: ${server.origins[0]}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.stop().then(() => process.exit(0)));
}
```

**Остановка.** `server.stop()` сразу закрывает приём, а обещание разрешается, когда начатое кончилось: вызовы страницы, вход и гостевой пропуск отработали, их ответы отданы в сеть, и после этого позван `off`. Браузер ушёл посреди запроса — его всё равно дожидаются. Открытая страница получает обрыв с кодом 1001 и соединяется заново. Повтор — то же обещание, оно не отклоняется: сбой `off` — только в журнале. Срока у остановки нет, он твой: менеджеру процессов нужен срок на убийство больше самого долгого действия и не меньше 15 с: недосланный запрос держит остановку около 12 с (у pm2 это `kill_timeout`, по умолчанию 1,6 с). Останавливаешь рядом с ботом — `void server.stop()` там, где закрываешь приём, и `await server.stop()` там, где ждёшь начатое. `off` — отписка реакций приложения; есть уведомления — `UiNotifier` берёт `server.host.delivery`, а его отписку зовут из того же `off`, после `await` отписки реакций (D-UI-255). Слова и показ на странице — [Уведомление на странице](./web-modules-notes.md). Порт берёшь из окружения — добавь этот `main.ts` в исключения `ARC-09` в `biome.json`: это вход раннера, а `init` знает только `cli`. Условия привязки, личность и заголовки — [Провод, сервер, личность, безопасность](./web-channel-wire.md#4-провод-и-привязка-сервера). **Здоровье:** поле `health: () => Promise<boolean>` заводит `GET /health`: `true` — 200, `false` или бросок — 503, тело пустое. Нужно проверке после выкатки: без поля по этому адресу отдаётся страница с кодом 200, и проверка всегда зелёная. Срок ожидания — у того, кто спрашивает (`curl --max-time`).

## 8. Сборка

Клиент собирает `pageAssets` при старте сервера: `Bun.build` с кусками по `import()`, `.svelte` — плагином `svelte-build.ts` в режиме рун, стили — `parts.css`, `sheets` (сначала `page.css`, затем `app.css`) и стили компонентов. Импорт `node:` или `bun:` в клиенте — отказ: сборка для браузера сама на нём не падает. На Vite путь не проверен.

## 9. Чужая правка: `refresh`

Страница открыта долго, и сам собой экран не меняется: заново он читается по событиям из своего `refresh`. У списка — «по любому такому событию»: `refresh: [{ event: BookEvents.lent, any: true }]`; у карточки — только по своему: `params: { bookId: 'bookId' }` вместо `any`. Остальное о записях — [Сторис, экран, уведомление](./story-screen-notification.md), пункт «Перечитывание». Раздел чужого сервиса на твоём экране приходит вкладом, и `refresh` у него свой: ключи `params` — поля `given` места, события вклада в `refresh` экрана не переносят — [Вклад и его код](./service-module.md#3-вклад-и-его-код). Примеры: вклад [tasks-section.plug.ts](../../packages/example/src/platform/ui/todo/shared/tasks-section.plug.ts), экран [user-card.screen.ts](../../packages/example/src/platform/ui/users/view-user/user-card.screen.ts).

**Когда писать `never`.** Экран web-приложения или вклад в его месте, читающий агрегат, у которого есть события, обязан назвать записи или отказ с причиной: `refresh: { never: 'почему' }` (правило `PG-09`). Отказ верен там, где свежего не ждут: например, отчёт — снимок на момент открытия. Это ответ по существу, а не способ погасить гейт: где человек ждёт чужой правки, назови событие. `refresh: []` отказом не считается. Одна запись снимает нарушение по всем чтениям экрана, поэтому полноту событий проверяешь ты.

**Предел** — 64 подписки на соединение, экранов и вкладов вместе ([Провод](./web-channel-wire.md#4-провод-и-привязка-сервера)). Вклад подписывается на каждый свой `given`: в каждой строке длинного списка он упрётся в предел. Лишние подписки сервер не берёт, и такой раздел молча не обновляется; след — только предупреждение в журнале сервера.

**Сервис молчит.** Чтение по событию не ответило — экран остаётся на месте вместе с набранным, страница повторяет чтение сама. Повторы кончились — в заметках «Показаны прежние данные: обновить не удалось.», а в состоянии области `catchUp`: тут нужна кнопка «Обновить», нажатие — `client.check(region)`, из модуля — `page.check()`. В `web-app-kit` примера кнопка уже есть ([screen-model.ts](../../packages/example/src/frontend/web-app-kit/screen-model.ts)); свой вид рисует её сам по `state.catchUp`. Что происходит с нажатием на прежних данных — [Чтение по сигналу не ответило](./web-channel-contract.md#чтение-по-сигналу-не-ответило).

## 10. Проверка: граф и `arch`

Приложение страницы поставь в граф и `arch:check` проекта. Без этого правила графа — экранов (`UI-NN`) и страницы (`PG-NN`, в том числе `PG-09`) — его не видят, а `tsc` и тесты зелены. В `scripts/library.graph.ts` назови приложение в `apps` поставщика из [шага 1](./web-modules.md#1-проект-домен-и-набор) и добавь поставщика страницы, один на все web-приложения:

```ts
import { PageGraphProvider } from 'dmg-ui/web-ui';
import { libraryWebRoutes } from '../src/runners/web-app/library-web.routes';
import { LibraryWebUiAppDef } from '../src/runners/web-app/library-web.ui-app';

// providers
new UiGraphProvider({
  set: LibraryUiSetDef,
  apps: [LibraryWebUiAppDef],
  channels: [{ name: 'web-app', views: 'optional' }],
}),
new PageGraphProvider({
  apps: [{ app: LibraryWebUiAppDef, routes: libraryWebRoutes }],
}),
```

В `scripts/arch-check.ts` добавь в `runners` раннер страницы — `join(root, 'src/runners/web-app')`.

То же тестом проверяет `ArchReport.of` из `dmg-ui/testing/fixtures`. Правила — [Граф и правила](./web-channel-checks.md#11-граф-и-правила-pg-01pg-09). Тесты кода экранов — [Как тестировать](./story-screen-notification-run.md#9-как-тестировать), что проверять в UI на каком уровне — [Тесты UI](../reference/testing.md).

## 11. Проверка с телефона

По кабелю: `adb reverse tcp:<порт> tcp:<порт>`, на телефоне открыть `http://localhost:<порт>`. По адресу домашней сети без HTTPS страница загрузится, но экраны не откроются: клиенту нужен `crypto.randomUUID`, а браузер даёт его только защищённому контексту (`https` или `localhost`). Адрес, с которого открывают, должен быть и в `origins` у `PageGate` (в `page-server.ts` — `ORIGIN_HOSTS`; он слушает только `127.0.0.1`).

## Чего гайд не даёт

- В этом `main.ts` нет входа: пропуск получает любой, кто открыл страницу, и живёт он до перезапуска. Настоящий — [Вход через Telegram](./web-modules-telegram.md).
- Настройки прокси: `page-server.ts` слушает только петлю, свой домен называет поле `origin` — [что нужно от прокси](./web-modules-telegram.md#4-до-выкатки).

## Обновление взятого

С новой версией пакета копии сами не меняются. `client/` не трогай; `page-kit`, `sign-in`, `web-app-kit` и файлы сервера, которые ты не правил, копируй заново, своё в этих папках не держи:

```sh
FROM=node_modules/dmg-ui/packages/example/src
cp -r $FROM/runners/web-app/{page-kit,sign-in} src/runners/web-app/
cp -r $FROM/frontend/web-app-kit src/frontend/
rm -r src/frontend/web-app-kit/{plain,react}
rm src/runners/web-app/{page-kit,sign-in}/*.test.ts src/frontend/web-app-kit/*.test.ts
cp $FROM/runners/web-app/server/{page-server,page-assets,page-files,page-install,theme-script,svelte-build}.ts src/runners/web-app/server/
diff -r -x '*.test.ts' $FROM/runners/web-app/page-kit src/runners/web-app/page-kit
diff -r -x '*.test.ts' $FROM/frontend/web-app-kit src/frontend/web-app-kit
```

Первый `diff` пуст, второй называет только `plain` и `react`; «Только в `src/…`» — файл, убранный из пакета: удали. Свой `sign-in/sign-in-words.const.ts` копия затирает — верни из git, новые слова перенеси руками; `page-leave` и `sign-in-stand` копируй так же ([вход](./web-modules-telegram.md#1-что-взять)).

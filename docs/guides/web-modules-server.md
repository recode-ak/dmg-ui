# Страница из модулей — сервер

**Назначение:** шаг 7 web-страницы из модулей: что взять в сервер, `main.ts` и `page.ts` продукта, чего гайд не даёт, как обновить взятое; начало — [Страница из модулей](./web-modules.md).

---

## 7. Сервер

Возьми в `src/runners/web-app/server/` [page-server.ts](../../packages/example/src/runners/web-app/server/page-server.ts), [page-assets.ts](../../packages/example/src/runners/web-app/server/page-assets.ts), [page-build.ts](../../packages/example/src/runners/web-app/server/page-build.ts), [page-files.ts](../../packages/example/src/runners/web-app/server/page-files.ts), [page-install.ts](../../packages/example/src/runners/web-app/server/page-install.ts), [theme-script.ts](../../packages/example/src/runners/web-app/server/theme-script.ts) и [svelte-build.ts](../../packages/example/src/runners/web-app/server/svelte-build.ts), а рядом с `server/` — папку `sign-in`. Это наименьший сервер: страница с заголовками, сокет за `PageGate`, сборка клиента — готовая или при старте, — остановка. Пропуск в cookie просит сама страница (`POST /_guest`), HTML cookie не ставит — [Установка и пропуск](./web-modules-install.md). Свои — только `main.ts` (вход процесса) и `page.ts` (что собрать).

```sh
FROM=node_modules/dmg-ui/packages/example/src
mkdir src/runners/web-app/server && cp -r $FROM/runners/web-app/sign-in src/runners/web-app/ && rm src/runners/web-app/sign-in/*.test.ts
cp $FROM/runners/web-app/server/{page-server,page-assets,page-build,page-files,page-install,theme-script,svelte-build}.ts src/runners/web-app/server/
```

`main.ts` и `page.ts` — рядом с ними. Запуск при разработке — из корня проекта, `bun src/runners/web-app/server/main.ts --dev`: `data/` ляжет туда, откуда запущен. Без `--dev` сервер стартует только из готовой сборки — [Сборка и выкатка](./web-modules-build.md).

`main.ts`:

```ts
import { resolve } from 'node:path';
import { GuestCaller, ok, UserCaller } from 'dmg-core';
import { ConsoleLogger, InProcEventBus } from 'dmg-core/app';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import type { AppUser } from '../../../platform/kernel/app-user';
import { LibraryUiSetDef } from '../../../platform/ui';
import { App } from '../../assembly/app';
import { LibraryWebUiAppDef } from '../library-web.ui-app';
import { codeVersion, readPage } from './page-build';
import { SHELL_WORDS } from '../client/shell-texts.const';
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
// Готовая сборка этого коммита; `--dev` — собрать при старте. `page.ts` берётся
// через `import()`: иначе сервер грузил бы компилятор Svelte.
const page = process.argv.includes('--dev')
  ? await (await import('./page')).buildPage()
  : await readPage(resolve('dist/page'), await codeVersion());

const server = await servePage<AppUser>({
  app: LibraryWebUiAppDef,
  server: new UiServer({
    // То же приложение, что у страницы: без него или с другим — бросок.
    app: LibraryWebUiAppDef,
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
  ...page,
  logger,
  title: 'Библиотека',
  // Что видно, пока клиент не встал (D-UI-288).
  wait: SHELL_WORDS,
  port: 3000,
  // Проверь здесь то, без чего страница не работает.
  health: async () => true,
  off: app.start(),
});

console.log(`Готов: ${server.origins[0]}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.stop().then(() => process.exit(0)));
}
```

`wait` — слова заготовки: «загружаем», «дольше обычного» и «повторить». Она стоит в HTML и работает без скрипта — когда не принят сокет или не приехал код: через 10 секунд появляется ссылка на тот же адрес. Сроки задают классы `dmg-wait` из `parts.css`, поля — `page.css`. Клиент убирает заготовку, очищая корень перед `mount`. Без поля страница пуста, пока клиент не встал.

`UiNotifier`, доставляющий странице ([Уведомление на странице](./web-modules-notes.md)), берёт то же приложение, что страница и сервер: по нему собраны слова `PageNotes` и открыты операции экранов, на которые ведут ссылки.

`page.ts` — что собрать; он же команда сборки. Ни `.env`, ни данных он не читает: при выкатке идёт в отдельной копии, где их нет.

```ts
import { join } from 'node:path';
import { pageAssets } from './page-assets';
import { codeVersion, type PageBuild, writePage } from './page-build';

export const buildPage = async (): Promise<PageBuild> => ({
  assets: await pageAssets({
    entry: join(import.meta.dir, '../client/main.ts'),
    sheets: ['../page-kit/page.css', '../client/app.css'].map((path) =>
      join(import.meta.dir, path),
    ),
  }),
});

if (import.meta.main) {
  const [dir] = process.argv.slice(2);
  if (dir === undefined) {
    throw new Error('Куда собирать: bun …/page.ts <каталог>');
  }
  const version = await codeVersion();
  await writePage(dir, version, await buildPage());
  console.log(`Собрано: ${join(dir, `${version}.json`)}`);
}
```

Дальше: [запуск и остановка](./web-modules-run.md), [сборка и выкатка](./web-modules-build.md), [перечитывание и проверка](./web-modules-check.md).

## Чего гайд не даёт

- В этом `main.ts` нет входа: пропуск получает любой, кто открыл страницу, и живёт он до перезапуска. Настоящий — [Вход через Telegram](./web-modules-telegram.md).
- Своей ограды подписок у продукта нет: любой открывший страницу, в том числе гость, подписывается на любой экран приложения ([D-UI-284](../decisions.md) закрывает только экраны вне него). Сигнал без данных, но выдаёт, что событие случилось, — экранам не для гостя запись `refresh` нужна с `subject`.
- Настройки прокси: `page-server.ts` слушает только петлю, свой домен называет поле `origin` — [что нужно от прокси](./web-modules-telegram.md#4-до-выкатки).

## Обновление взятого

С новой версией пакета копии сами не меняются. `client/` не трогай; `page-kit`, `sign-in`, `web-app-kit` и файлы сервера, которые ты не правил, копируй заново, своё в этих папках не держи:

```sh
FROM=node_modules/dmg-ui/packages/example/src
cp -r $FROM/runners/web-app/{page-kit,sign-in} src/runners/web-app/
cp -r $FROM/frontend/web-app-kit src/frontend/
rm -r src/frontend/web-app-kit/{plain,react}
rm src/runners/web-app/{page-kit,sign-in}/*.test.ts src/frontend/web-app-kit/*.test.ts
cp $FROM/runners/web-app/server/{page-server,page-assets,page-build,page-files,page-install,theme-script,svelte-build}.ts src/runners/web-app/server/
diff -r -x '*.test.ts' $FROM/runners/web-app/page-kit src/runners/web-app/page-kit
diff -r -x '*.test.ts' $FROM/frontend/web-app-kit src/frontend/web-app-kit
```

Первый `diff` пуст, второй называет только `plain` и `react`; «Только в `src/…`» — файл, убранный из пакета: удали. Свой `sign-in/sign-in-words.const.ts` копия затирает — верни из git, новые слова перенеси руками; `page-leave` и `sign-in-stand` копируй так же ([вход](./web-modules-telegram.md#1-что-взять)).

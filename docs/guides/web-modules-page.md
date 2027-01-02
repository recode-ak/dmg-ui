# Страница из модулей — модуль и каркас

**Назначение:** шаги 5–6 web-страницы из модулей: модуль, вид экрана из `web-app-kit`, каркас и запуск в браузере; начало — [Страница из модулей](./web-modules.md), перед этим — [приложение и коды](./web-modules-app.md).

---

## 5. Модуль

Модуль — код одного UI-модуля для своей области: `.ts` — правила, `.svelte` — только разметка (проверки проекта читают `.ts`). Договор модуля, `ModulePages`, `pages.of(given)`, отправка форм и черновики — [Клиент в браузере](./web-channel-client.md#5-клиент-в-браузере).

| Чем рисуешь | Код модуля | Пример |
|---|---|---|
| Svelte | `svelteModule(View, props)` из `dmg-ui/web-svelte`; вид получает ещё `given` и `host` | [модуль](../../packages/example/src/runners/web-app/modules/faulty/index.ts) и [вид](../../packages/example/src/runners/web-app/modules/faulty/FaultyView.svelte) |
| React | `react/react-module.ts` примера; нужны `react`, `react-dom` и их типы | [react-module.ts](../../packages/example/src/frontend/web-app-kit/react/react-module.ts), [модуль](../../packages/example/src/frontend/users/web-app/index.ts) |
| без фреймворка | `plain/plain-module.ts` примера | [plain-module.ts](../../packages/example/src/frontend/web-app-kit/plain/plain-module.ts), [модуль](../../packages/example/src/runners/web-app/modules/missing/index.ts) |

Свой вид на каждый экран писать не обязательно: `web-app-kit` рисует любой экран по его данным, действиям и заметкам; что взять из данных, задаёт `screenShow`. Причину недоступности набор показывает только у главного действия экрана (`primary`; ещё — у действия без полей, которым строка открывается через `opens`): у остальных, в том числе названного `main` вида, кнопка просто пропадает — причину тогда говори данными экрана. Скопируй его без `plain/` и `react/` — это виды без фреймворка и на React:

```sh
FROM=node_modules/dmg-ui/packages/example/src
cp -r $FROM/frontend/web-app-kit src/frontend/
rm -r src/frontend/web-app-kit/{plain,react}
rm src/frontend/web-app-kit/*.test.ts
```

Модуль с ним — три файла в `src/frontend/<m>/web-app/`:

```ts
// books-lines.ts — что взять из данных экрана
import { ModuleViews } from 'dmg-ui/web-ui';
import {
  BookCardScreenDef,
  BookListScreenDef,
  BooksUiModuleDef,
} from '../../../platform/ui';
import { screenShow } from '../../web-app-kit/screen-views';

export const booksViews = ModuleViews.of(BooksUiModuleDef, [
  screenShow(BookListScreenDef, (data) => ({
    items: {
      list: 'books',
      rows: data.books.map(({ title, author, where }) => ({
        title,
        detail: `${author} · ${where}`,
      })),
      none: 'Книг пока нет',
    },
  })),
  screenShow(BookCardScreenDef, ({ title, author, where }) => ({
    title,
    below: `${author} · ${where}`,
  })),
]);
```

```ts
// index.ts — код модуля
import { svelteModule } from 'dmg-ui/web-svelte';
import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import BooksView from './BooksView.svelte';

export const booksModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  svelteModule(BooksView, { pages });
```

```svelte
<!-- BooksView.svelte -->
<script lang="ts">
import type { ModuleViewProps } from 'dmg-ui/web-svelte';
import type { ModulePages } from 'dmg-ui/web-ui';
import ScreenView from '../../web-app-kit/ScreenView.svelte';
import { drawsOf } from '../../web-app-kit/screen-views';
import { booksViews } from './books-lines';

const { pages, given }: ModuleViewProps & { pages: ModulePages } = $props();
</script>

<ScreenView page={pages.of(given)} draws={drawsOf(booksViews)} />
```

**Своё содержимое экрана** — текст урока, таблица, код: `body` у `ScreenView`, [Детали и тема](./web-channel-parts.md#своё-содержимое-экрана).

Отсутствие `*.view.ts` у экрана, который рисует `web-app-kit`, — не промах `docs gen`: это говорит `views: 'optional'` у канала ([шаг 1](./web-modules.md)). Ленивых частей внутри модуля нет: тяжёлое выноси отдельным модулем.

## 6. Каркас и запуск в браузере

`page-kit` — рамка областей, порядок запуска, страховки и раскладка: не правь. `smallest` — наименьший клиент, дальше он твой, поэтому вторую команду выполняют только в первый раз:

```sh
cp -r $FROM/runners/web-app/page-kit src/runners/web-app/
cp -r $FROM/runners/web-app/smallest src/runners/web-app/client
rm src/runners/web-app/page-kit/*.test.ts
```

`client/` ссылается на учебное приложение, поэтому `check` красный, пока не переписаны первые два файла:

| Файл в `client/` | Что сделать |
|---|---|
| `start-client.ts` | импорты `Example…` и `example…` — на свои набор, приложение, маршруты и размещения; `load` — `async () => (await import('../web-app-codes')).libraryWebCodes()`; `notes` — так же из `../web-app-notes` |
| `web-app-modules.ts` | переписать, как ниже |
| `shell-texts.const.ts` | `name` — имя приложения; остальные слова каркаса — тоже здесь |
| `main.ts` | не менять: это вход сборки; `/_socket` — адрес из `page-server.ts` |
| `Shell.svelte` | для начала не менять: здесь имя и меню, области под ними рисует `page-kit/PageFrame.svelte` |

Рядом с `web-app-codes` заведи `runners/web-app/web-app-notes.ts` — слова уведомлений приложения, [Уведомление на странице](./web-modules-notes.md). Уведомлений нет — всё равно функция с тем же именем: `export const webAppNotes = (app: AnyUiAppDef): PageNotes => PageNotes.of(app, []);` (`AnyUiAppDef` — из `dmg-ui`, `PageNotes` — из `dmg-ui/web-ui`).

```ts
import { BooksUiModuleDef, LoansUiModuleDef } from '../../../platform/ui';
import type { ModuleSource } from '../page-kit/module-entries';

/** Код раздела — отдельным куском: `import()` с буквальным путём. */
export const WEB_APP_MODULES: readonly ModuleSource[] = [
  [
    BooksUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/books/web-app')).booksModule(pages),
  ],
  [
    LoansUiModuleDef,
    async (pages) =>
      (await import('../../../frontend/loans/web-app')).loansModule(pages),
  ],
];
```

**Часть экранов модуля.** Приложение берёт из модуля не все экраны — передай его третьим аргументом: `ModuleViews.of(BooksUiModuleDef, [...], app)`. Тогда вид обязателен только экранам приложения (его сторис и входов), остальным разрешён ([D-UI-284](../decisions.md)); модуль не из набора приложения или без единого его экрана — бросок. Приложение передаёт раннер аргументом функции модуля: слой фронта раннер не импортирует. Без аргумента вид нужен каждому экрану модуля. Реестр кодов `CodeLoaders` по-прежнему требует все экраны модуля.

**Часть модулей набора.** Паспорт получает только модуль хотя бы с одним экраном приложения, поэтому загрузчик в `moduleEntries` нужен только им; модуль с таким экраном, но без маршрутов тоже паспортный. Переход на экран вне приложения — чужой экран взятого модуля или экран невзятого, будь то действие, ссылка уведомления или старая запись истории, — человек видит как «Такой страницы нет» (место `absent`), а `fault(модуль)` приходит раз на показ: это пробел состава. Так же отвечает экран приложения, чей модуль забыт в `entries`.

**Субъект.** Экрану, которому он нужен, передай `subjectToWire` в `servePage` и `reviveSubject` в `openPage` (`start-client.ts`), образец пары — [example-subject.wire.ts](../../packages/example/src/runners/web/example-subject.wire.ts). Без любого из двух субъект до кода экрана не доходит, и тот отвечает «Вызов не разрешён»: без субъекта код экрана возвращает отказ `UNAUTHORIZED` (`CoreErrors`), а не бросает.

**Заголовок и фокус.** Вкладка зовётся «`label` экрана — имя приложения», после перехода фокус идёт на `h1` раздела (`page-kit/page-turn.ts`, D-UI-263). Поэтому `label` экрана читает человек, а `h1` в разделе один.

**Тема.** Светлая, тёмная или как в системе — выбор устройства (`localStorage`, выход не стирает), модулям идёт вышедшее в `AppGiven.theme`. Список — `page-kit/ThemePick.svelte`, ему нужны `theme={page.theme}` из `openPage` и слова `theme`, `themeSystem`, `themeLight`, `themeDark`; в `smallest` его нет. Скрипт до первой отрисовки ставит сервер (`server/theme-script.ts`, D-UI-264).

**Стили.** `page-kit/page.css` раскладывает страницу. Следом идёт твой `client/app.css` — создай его; хватит темы, шрифты и цвета — по образцу [app.css](../../packages/example/src/runners/web-app/client/app.css):

```css
:root {
  --dmg-tone-h: 250;
}
```

Клиент без входа и выхода; добавляешь [настоящий вход](./web-modules-telegram.md) — сначала [Вход и выход](./web-modules-leave.md): без него соседние вкладки продолжают действовать от имени вышедшего. Свою разметку каркаса начинай с `page-kit/PageFrame.svelte`; детали — [Детали и тема](./web-channel-parts.md), слова об исходе действия — [Слова области](./web-channel-words.md).

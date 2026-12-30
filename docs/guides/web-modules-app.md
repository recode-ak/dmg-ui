# Страница из модулей — приложение и коды

**Назначение:** шаги 3–4 web-страницы из модулей: приложение, маршруты, размещения, реестр кода и действие в строке списка; начало — [Страница из модулей](./web-modules.md), дальше — [модуль и каркас](./web-modules-page.md).

---

## 3. Приложение и маршруты

Приложение, маршруты, размещения и реестр кода — в `src/runners/web-app/`. Приложение страницы — `library-web.ui-app.ts`; его `name` отличается от имени набора, иначе граф не соберётся:

```ts
import { UiAppDef } from 'dmg-ui';
import { PAGE_CHANNEL } from 'dmg-ui/web-ui';
import {
  BookListScreenDef,
  LendingStoryDef,
  LibraryStoryDef,
  LibraryUiSetDef,
  LoanListScreenDef,
} from '../../platform/ui';

export const LibraryWebUiAppDef = UiAppDef.define({
  name: 'libraryWeb',
  label: 'Библиотека',
  description: 'Домашняя библиотека в браузере.',
  set: LibraryUiSetDef,
  channel: PAGE_CHANNEL,
  stories: [LibraryStoryDef, LendingStoryDef],
  notifications: [],
  entries: {
    start: {
      label: 'Книги',
      description: 'Список книг.',
      address: BookListScreenDef.at({}),
    },
    loans: {
      label: 'На руках',
      description: 'Кто что взял.',
      address: LoanListScreenDef.at({}),
    },
  },
});
```

`library-web.routes.ts` — разделы меню; `entry` — ключ из `entries` ([Адрес в URL и маршруты](./web-channel-client.md#6-адрес-в-url-и-маршруты)):

```ts
import { PageRouteDef } from 'dmg-ui/web-ui';

export const libraryWebRoutes: readonly PageRouteDef[] = [
  PageRouteDef.define({
    name: 'books',
    label: 'Книги',
    description: 'Список книг.',
    visible: true,
    path: '/',
    entry: 'start',
  }),
  PageRouteDef.define({
    name: 'loans',
    label: 'На руках',
    description: 'Кто что взял.',
    visible: true,
    path: '/loans',
    entry: 'loans',
  }),
];
```

`library-web.placements.ts` — какие экраны открывать рядом или окном ([Области и окно](./web-channel-client.md#7-области-и-окно)); нет таких — `[]`:

```ts
import type { PagePlacement } from 'dmg-ui/web-ui';
import { BookCardScreenDef } from '../../platform/ui';

export const libraryWebPlacements: readonly PagePlacement[] = [
  { screen: BookCardScreenDef, region: 'side' },
];
```

## 4. Коды экранов

Реестр кода модуля (`frontend/<m>/logic/<m>-codes.ts`) пишет `gen`, реестр приложения — ты, `src/runners/web-app/web-app-codes.ts`. Страница грузит его одним `import()`, а не каждый экран отдельным запросом:

```ts
import { AppCodeLoaders } from 'dmg-ui';
import { booksCodes } from '../../frontend/books/logic';
import { loansCodes } from '../../frontend/loans/logic';
import { LibraryWebUiAppDef } from './library-web.ui-app';

export const libraryWebCodes = (): AppCodeLoaders =>
  AppCodeLoaders.of(LibraryWebUiAppDef, [booksCodes(), loansCodes()]);
```

## Действие в строке

Оно объявляет `row: { list, key, label }`: `list` — список из `items.list`, `key` — поле элемента, идущее в ввод, `label` — строковое поле элемента с подписью. Подпись равна названию строки — кнопкой становится название, иначе кнопка встаёт рядом:

```ts
// в actions экрана bookList: название книги открывает карточку
open: {
  label: 'Открыть книгу',
  description: 'Карточка книги из строки списка.',
  input: v.object({ bookId: F.uuid('книги') }),
  row: { list: 'books', key: 'uuid', label: 'title' },
  to: (): readonly AnyScreenDef[] => [BookCardScreenDef],
},
// в коде экрана
open: { done: ({ input }) => BookCardScreenDef.at(input) },
```

`F` в `input` — из `dmg-core`. Команда по строке — то же с `uc`; необратимой добавь `confirm`. В `web-app-kit` вопрос сам называет строку, о которой спрашивают (название из `items.list`), — в его тексты название не вставляй:

```ts
// в actions экрана loanList; returnLabel — поле элемента: «Принять книгу»
giveBack: {
  label: 'Принять книгу',
  description: 'Отмечает книгу возвращённой.',
  uc: ReturnUcDef,
  input: v.object({ loanId: F.uuid('выдачи') }),
  row: { list: 'loans', key: 'uuid', label: 'returnLabel' },
  confirm: { label: 'Принять книгу?', description: 'Отменить возврат нельзя.' },
},
// в коде экрана: без `command` в UC уходит вход действия
giveBack: { done: () => LoanListScreenDef.at({}) },
```

У действия строки ввод из одного поля — ключа, и `primary` оно не бывает (`UI-38`). Нужно ещё своё поле — строка открывает карточку рядом, поле живёт в её форме, а ключ берёт код экрана из адреса. Выбором строки в списке формы это не заменяй:

```ts
// экран bookCard
params: v.strictObject({ bookId: F.uuid('книги') }),
actions: {
  lend: {
    label: 'Отдать',
    description: 'Отдать книгу почитать.',
    uc: LendUcDef,
    fields: [{ name: 'borrower', meaning: { label: 'Кому' } }],
  },
},
// в коде экрана
lend: {
  command: ({ params, input }) => ({
    bookId: params.bookId,
    borrower: input.borrower,
  }),
  done: ({ params }) => BookCardScreenDef.at(params),
},
```

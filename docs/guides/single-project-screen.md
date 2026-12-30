# Первый экран проекта `single`

**Назначение:** шаг 4 [подключения к проекту `single`](./single-project.md): чем заполнить заготовки генератора — слова, кто открывает, переход и код экранов — чтобы `check` стал зелёным.

---

## 4. Заполнить заготовки

Реши и запиши: **слова** — `label` и `description` модуля, сторис, экранов, действий и выходов, цель `goal`: их читает человек и агент; **кто открывает** сторис — `callers` (`'user'`, `'guest'`, `'system'`); **куда ведёт** действие — без перехода `to` на карточку из списка не попасть (правило `UI-07` скажет об этом, только когда появится приложение UI).

В `src/platform/ui/books/books.ui-module.ts` замени две строки `TODO`:

```ts
  label: 'Книги',
  description: 'Домашние книги: список и карточка.',
```

Пять остальных файлов замени целиком. `src/platform/ui/books/library/library.story.ts`:

```ts
import { StoryDef } from 'dmg-ui';
import { BookCardScreenDef } from './book-card.screen';
import { BookListScreenDef } from './book-list.screen';
// gen:imports

/** Сторис `library` модуля `books`. */
export const LibraryStoryDef = StoryDef.define({
  name: 'library',
  label: 'Библиотека',
  description: 'Читатель смотрит список книг и открывает карточку.',
  callers: ['user'],
  goal: 'чтобы найти нужную книгу',
  start: BookListScreenDef,
  screens: [
    BookListScreenDef,
    BookCardScreenDef,
    // gen:screens
  ],
  outcomes: {
    done: {
      label: 'Список закрыт',
      description: 'Читатель закончил смотреть книги.',
      exits: [BookListScreenDef.exits.done],
    },
  },
});
```

`src/platform/ui/books/library/book-list.screen.ts`:

```ts
import { type AnyScreenDef, ScreenDef } from 'dmg-ui';
import * as v from 'valibot';
import { BookCardScreenDef } from './book-card.screen';

/** Экран `bookList` модуля `books`. */
export const BookListScreenDef = ScreenDef.define({
  name: 'bookList',
  label: 'Книги',
  description: 'Читатель видит список книг и открывает карточку.',
  reads: [],
  data: v.object({}),
  actions: {
    open: {
      label: 'Открыть книгу',
      description: 'Карточка книги.',
      to: (): readonly AnyScreenDef[] => [BookCardScreenDef],
    },
  },
  exits: {
    done: {
      label: 'Список закрыт',
      description: 'Читатель закончил смотреть список.',
    },
  },
});
```

`src/platform/ui/books/library/book-card.screen.ts` — без `exits`:

```ts
import { ScreenDef } from 'dmg-ui';
import * as v from 'valibot';

/** Экран `bookCard` модуля `books`. */
export const BookCardScreenDef = ScreenDef.define({
  name: 'bookCard',
  label: 'Карточка книги',
  description: 'Читатель видит сведения о книге.',
  reads: [],
  data: v.object({}),
});
```

Код экранов. Заготовка `load` бросает `TODO` — `check` этого не ловит, а экран не откроется. `src/frontend/books/logic/library/book-list.scode.ts`:

```ts
import { ok } from 'dmg-core';
import { type ActionSteps, ScreenCode } from 'dmg-ui';
import {
  BookCardScreenDef,
  type BookListScreenDef,
} from '../../../../platform/ui';

type List = typeof BookListScreenDef;

/** Код `bookList`: читать пока нечего, «Открыть книгу» ведёт на карточку. */
export class BookListScreenCode extends ScreenCode<List> {
  override readonly actions: Partial<ActionSteps<List>> = {
    open: { done: () => BookCardScreenDef.at({}) },
  };

  override async load() {
    return ok({});
  }
}
```

`src/frontend/books/logic/library/book-card.scode.ts`:

```ts
import { ok } from 'dmg-core';
import { ScreenCode } from 'dmg-ui';
import type { BookCardScreenDef } from '../../../../platform/ui';

/** Код `bookCard`: читать пока нечего. */
export class BookCardScreenCode extends ScreenCode<typeof BookCardScreenDef> {
  override async load() {
    return ok({});
  }
}
```

```sh
bun run format && bun run docs:gen && bun run check
```

**Ждёшь:** код 0. Экраны описаны, проверены и видны в `docs/state/`, но человеку их ещё никто не показывает.

## Дальше

- **Показать человеку** — подключить канал: [Web-канал](./web-channel.md), [Telegram](./telegram.md).
- **Данные из домена** (`reads`, `data`, `load`, действие по UC) — [Сторис, экран, уведомление](./story-screen-notification.md); образец списка — [описание](../../packages/example/src/platform/ui/todo/shared/task-list.screen.ts) и [код](../../packages/example/src/frontend/todo/logic/shared/task-list.scode.ts). Модуль домена, агрегат, операции и права на них — `node_modules/dmg-core/docs/guides/project.md`.

# Уведомление на странице

**Назначение:** что видит человек, когда уведомление приходит на открытую web-страницу из модулей, и что для этого пишет автор; сборка самой страницы — [Страница из модулей](./web-modules.md).

---

## Что видит человек

Строка поверх страницы: подпись (`label` уведомления) и подробности. Страница под ней не двигается, фокус и набранное на месте. Показана самая старая запись, рядом «ещё N»; нажатие раскрывает список с временем, ссылками на экраны (`def.linkLabel(screen)`, иначе `label` экрана), внешними ссылками и «Скрыть».

**Предел обещания.** Страница показывает только то, что пришло, пока она была открыта и на связи: сервер для неё ничего не копит, перезагрузка и смена человека список очищают. То, что человек обязан узнать, ждёт его на экране или приходит в мессенджер ([принципы страницы](../product/path-principles-page.md)).

Действий UC на странице нет (DEBT-UI-68): веди ссылкой на экран, где действие есть.

## Откуда слова

Уведомление должно быть в `notifications` приложения, а шлёт его на страницу `UiNotifier` — [Сервер](./web-modules-server.md). Подпись берётся из Def. Подробности — `PageNotes`: по одному представлению на каждое уведомление приложения, одним ленивым куском. Не приехал кусок или представление бросило — остаётся подпись, в журнал уходит строка.

```ts
// runners/web-app/web-app-notes.ts — один на приложение
import type { AnyUiAppDef } from 'dmg-ui';
import { PageNotePresenter, PageNotes } from 'dmg-ui/web-ui';
import { BookLentNotificationDef } from '../../platform/ui';

export const webAppNotes = (app: AnyUiAppDef): PageNotes =>
  PageNotes.of(app, [
    PageNotePresenter.for(BookLentNotificationDef, ({ title }) => title),
  ]);
```

```ts
// runners/web-app/client/start-client.ts, в openPage(…)
notes: async () => (await import('../web-app-notes')).webAppNotes(LibraryWebUiAppDef),
```

Слова всех модулей — в этом файле, модуль их не экспортирует: раннер берёт модуль только через его `index.ts`, а вход тянет вид, и вместе со словами поехал бы код раздела.

Подпись в тексте не повторяй: каркас ставит её рядом. Сказать больше нечего — `() => ''`. Тексты чата не переноси: в них «кнопкой ниже» и «в этот чат».

## Тест

Забытые слова называет отказ UI-06 ([правила](../reference/rules.md)), но только когда реестр собирают. Собери его тестом:

```ts
// runners/web-app/web-app-notes.test.ts
import { expect, test } from 'bun:test';
import { LibraryWebUiAppDef } from './library-web.ui-app';
import { webAppNotes } from './web-app-notes';

test('слова есть у каждого уведомления', () => {
  expect(() => webAppNotes(LibraryWebUiAppDef)).not.toThrow();
});
```

## Свой каркас

Взятые `page-kit` и `smallest` строку рисуют. Свой каркас поверх `ModuleShell` рисует `notice.notes` сам: не нарисуешь — никто не заметит, ни компилятор, ни гейт.

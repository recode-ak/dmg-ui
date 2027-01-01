# Страница из модулей — вход и выход

**Назначение:** что добавить к `smallest`, когда у приложения есть настоящий вход: выход во всех вкладках, чужой человек в той же вкладке, черновики; начало — [Страница из модулей](./web-modules.md), клиент — [шаг 6](./web-modules-page.md#6-каркас-и-запуск-в-браузере).

---

## Выход — забота продукта

Стереть cookie мало: соседняя вкладка держит соединение по прежнему пропуску, её экраны живы, и действия идут от имени вышедшего. Выход берут вместе со входом. Соседние вкладки узнают о нём только так, как в учебном приложении:

- «Выйти» — `fetch` из обработчика формы с `redirect: 'manual'`; после ответа (`ok` или `opaqueredirect`), не раньше, — отметка в `localStorage` (ключ с `uuid` вышедшего, у каждого свой) и уход своей вкладки. Отказ или бросок — `form.submit()`. Пока ответа нет, кнопка недоступна и говорит «Выходим…».
- Ответ мог пропасть после выхода: до запроса вкладка пишет записку в `sessionStorage`. Следующий запуск сверяет её с `/_me`: тот же человек — выхода не было; иначе отметка и черновики стираются, как при своём выходе; ответа нет — записка ждёт.
- Старые записи истории браузера не стереть: каждая помечена человеком, чужую вкладка читает пустой.
- Соседняя вкладка того же человека уходит по событию `storage`, по возврату на неё и вместо «Вход закончился», если отметка стоит. Уход — закрыть соединение, снять каркас, забыть состояние в истории, перезагрузить.
- Вышел сам — перед перезагрузкой каждая вкладка стирает свои черновики (`store.keys()` и `remove`). Пришёл другой без отметки или вход истёк — черновики остаются.
- Отметку снимает запуск вкладки, на котором `/_me` назвал того же человека; чужие отметки остаются.

Отметка действует в одном браузере: другие устройства по ней не уходят. Сервер продукта, кроме cookie, гасит сам пропуск. Вход, истёкший сам, отметки не ставит: экраны и набранное остаются — пока по возврату на вкладку (`visibilitychange`, `focus`, `online`) `/_me` не назовёт другого человека: тогда вкладка уходит и загружается заново. Тот же, никто или нет ответа — вкладка как есть. Без возврата она не спрашивает: в окне рядом экран прежнего виден, пока в его окно не переключились.

Экран, которому нужен субъект, без него возвращает отказ `UNAUTHORIZED` (`CoreErrors`), а не бросает: на странице адрес открывает кто угодно, гостю каркас покажет вход, а бросок — «Произошёл сбой» ([profile-summary.scode.ts](../../packages/example/src/frontend/profile/logic/check-profile/profile-summary.scode.ts)).

## Что взять

Папку `page-leave` учебного приложения: [who-am-i.ts](../../packages/example/src/runners/web-app/page-leave/who-am-i.ts) (кто пришёл, пропуск гостя), [tab-person.ts](../../packages/example/src/runners/web-app/page-leave/tab-person.ts) (чья вкладка), [tab-history.ts](../../packages/example/src/runners/web-app/page-leave/tab-history.ts) (история с пометкой человека), [leave-mark.ts](../../packages/example/src/runners/web-app/page-leave/leave-mark.ts) (отметка, записка, `sendLeave`), [tab-leave.ts](../../packages/example/src/runners/web-app/page-leave/tab-leave.ts) (уход вкладки).

```sh
FROM=node_modules/dmg-ui/packages/example/src
cp -r $FROM/runners/web-app/page-leave src/runners/web-app/
rm src/runners/web-app/page-leave/*.test.ts
```

Править в папке — только [leave-paths.const.ts](../../packages/example/src/runners/web-app/page-leave/leave-paths.const.ts): приставку ключей `example-web-app:` на свою. Служебные адреса в нём те же, что отвечает `page-server.ts`, — меняются только вместе со своим сервером. При обновлении пакета копируй папку заново, а этот файл верни из git.

**Сервер.** С полем `signIn` ([вход через Telegram](./web-modules-telegram.md)) `page-server.ts` отвечает на всё сам: `GET /_me` — `{ who: 'none' | 'guest' | 'user', uuid? }`, `POST /_guest` продлевает пропуск, `POST /_leave` сверяет источник, удаляет пропуск и закрывает его соединения. Без `signIn` из этих адресов есть только `/_guest`.

## Куда это встаёт

Всё — в твой `client/start-client.ts` и `client/Shell.svelte`; `page-kit` не меняется. Субъект из `hello` обязателен: передай `subjectToWire` и `reviveSubject` ([шаг 6](./web-modules-page.md#6-каркас-и-запуск-в-браузере)).

| Где | Что дать |
|---|---|
| `startPage`, `admit` | до соединения: `whoAmI`, затем `LeaveMark.seen` и `LeaveNote.settle`; ответ `who: 'none'` — `takeGuestPass`; нет ответа — бросок |
| `startPage`, `lost` | `tab.failed()`: кончился ли вход, видно только по `/_me` |
| `openPage`, `history` | `new TabHistory(env.browser, person)`, где `person` — `TabPerson.personOf(uuid из hello, ответ /_me)` |
| `openPage`, `reviveSubject` | восстановление субъекта; по нему же `uuidOf` у `TabPerson` читает `uuid` из `hello` |
| `openPage`, `stepPlace` | к выходу не относится: своё правило шага истории, без него шаг — смена экрана |
| `reconnector.follow` | вместо `client.attach` — `tab.next(next)`, следом `tab.first(end)` |
| `TabPerson`, `leave` | `leaveTab`: `reconnector.close`, `unmount`, `history.forget`, черновики, `env.reload` |
| `TabPerson`, `signOut` | `reconnector.close()` и `shell.signOut()` |
| после `mount` | `mark.watch(() => tab.checkLeft())`, `tab.checkLeft()`, затем `boot()` |
| `visibilitychange` (вкладка видима), `focus`, `online` | `tab.returned()`: после «Вход закончился» спросит, не вошёл ли другой |
| `PageFrame`, `top` | шапка: меню, имя человека, форма «Выйти» — `sendLeave` с `left: () => tab.leftHere()` |
| `PageFrame`, `enter` | кнопка входа в полосе «Вход закончился» — форма `POST /_enter` |
| `PageFrame`, `signIn` | та же форма под «Войди, чтобы открыть» |
| черновики | `store` — `PageBrowserDrafts`, `owner` — `person` или гость; до `openPage` набранное гостем передай вошедшему: `adoptDrafts(store, гость, person)` |

Слова своих кнопок («Выйти», «Выходим…») — в `shell-texts.const.ts`. Образец целиком — [web-app-client.ts](../../packages/example/src/runners/web-app/client/web-app-client.ts) и [Shell.svelte](../../packages/example/src/runners/web-app/client/Shell.svelte). `start-client.ts` и `Shell.svelte` — твои: при обновлении пакета сверяй их с образцом сам.

## Роль

У человека несколько ролей — приложение либо показывает всё доступное, либо даёт выбор само: резолвер `callers` кладёт субъекту одну роль, после смены сервер зовёт `server.host.renew(uuid)`, и открытые страницы перечитывают экраны. Место для выбора — `top` у `PageFrame`. Каркас выбора не навязывает.

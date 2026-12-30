# Страница из модулей — модуль и каркас

**Назначение:** шаги 5–6 web-страницы из модулей: модуль, вид экрана из `web-app-kit`, каркас, раскладка и стили, выход, запуск в браузере; начало — [Страница из модулей](./web-modules.md).

---

## 5. Модуль

Модуль — код одного UI-модуля для своей области: `.ts` — правила, `.svelte` — только разметка (проверки проекта читают `.ts`). Договор модуля, `ModulePages`, `pages.of(given)`, отправка форм и черновики — [Клиент в браузере](./web-channel-client.md#5-клиент-в-браузере).

| Чем рисуешь | Код модуля | Пример |
|---|---|---|
| Svelte | `svelteModule(View, props)` из `dmg-ui/web-svelte`; вид получает ещё `given` и `host` | [модуль](../../packages/example/src/runners/web-app/modules/faulty/index.ts) и [вид](../../packages/example/src/runners/web-app/modules/faulty/FaultyView.svelte) |
| React | `react/react-module.ts` примера; нужны `react`, `react-dom` и их типы | [react-module.ts](../../packages/example/src/frontend/web-app-kit/react/react-module.ts), [модуль](../../packages/example/src/frontend/users/web-app/index.ts) |
| без фреймворка | `plain/plain-module.ts` примера | [plain-module.ts](../../packages/example/src/frontend/web-app-kit/plain/plain-module.ts), [модуль](../../packages/example/src/runners/web-app/modules/missing/index.ts) |

Свой вид на каждый экран писать не обязательно: `web-app-kit` примера рисует любой экран по его данным, действиям и заметкам ([ScreenView.svelte](../../packages/example/src/frontend/web-app-kit/ScreenView.svelte), что взять из данных, задаёт `screenShow` — [screen-views.ts](../../packages/example/src/frontend/web-app-kit/screen-views.ts)). Обычному экрану его хватает целиком: скопируй папку в `src/frontend/web-app-kit` без `*.test.ts`; `react-module.ts` — только с React, иначе `tsc` не найдёт `react`. Свой модуль с ним — три файла в `src/frontend/<m>/web-app/`:

```ts
// purchases-lines.ts — что взять из данных экрана
import { ModuleViews } from 'dmg-ui/web-ui';
import { PurchasesUiModuleDef, ShoppingListScreenDef } from '../../../platform/ui';
import { screenShow } from '../../web-app-kit/screen-views';

export const purchasesViews = ModuleViews.of(PurchasesUiModuleDef, [
  screenShow(ShoppingListScreenDef, (data) => ({
    items: {
      list: 'items',
      rows: data.items.map(({ title }) => ({ title })),
      none: 'Всё куплено',
    },
  })),
]);
```

```ts
// index.ts — код модуля
import { svelteModule } from 'dmg-ui/web-svelte';
import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import PurchasesView from './PurchasesView.svelte';

export const purchasesModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  svelteModule(PurchasesView, { pages });
```

```svelte
<!-- PurchasesView.svelte -->
<script lang="ts">
import type { ModuleViewProps } from 'dmg-ui/web-svelte';
import type { ModulePages } from 'dmg-ui/web-ui';
import ScreenView from '../../web-app-kit/ScreenView.svelte';
import { drawsOf } from '../../web-app-kit/screen-views';
import { purchasesViews } from './purchases-lines';

const { pages, given }: ModuleViewProps & { pages: ModulePages } = $props();
</script>

<ScreenView page={pages.of(given)} draws={drawsOf(purchasesViews)} />
```

Входы модулей — `{ passport, load }` на каждый паспорт: `ModulePages` один на модуль на всю жизнь вкладки, со своим `UiModuleDef`; `load` берёт код модуля через `import()` с буквальным путём — так модуль становится отдельным куском. Образец — [web-app-entries.ts](../../packages/example/src/runners/web-app/client/web-app-entries.ts). Ленивых частей внутри модуля нет: тяжёлое выноси отдельным модулем — у него отказ загрузки уже показан.

## 6. Каркас и запуск в браузере

Из пакета: `ModuleShell` (переходы, данное модулям, полосы областей), `regionPlace` (что стоит на месте области), `retryModule` (как повторить загрузку модуля), `LinkClick` (какой щелчок по ссылке — переход внутри страницы) из `dmg-ui/web-ui` и `ModulePlace` из `dmg-ui/web-svelte`. `web-app-kit` — шаг 5; из примера взять файлами ещё:

| Что | Зачем |
|---|---|
| [press-guard.ts](../../packages/example/src/runners/web-app/page-kit/press-guard.ts) | двойной щелчок и удержанный Enter |
| [theme-source.ts](../../packages/example/src/runners/web-app/page-kit/theme-source.ts) | тема системы для модулей |
| [shell-focus.ts](../../packages/example/src/runners/web-app/page-kit/shell-focus.ts) | фокус после «Закрыть» и «Повторить»; ждёт разметку `.app`, `data-region` и `h1` |
| [web-app-start.ts](../../packages/example/src/runners/web-app/page-kit/web-app-start.ts) | порядок запуска: соединение и код вместе |
| [leave-mark.ts](../../packages/example/src/runners/web-app/client/leave-mark.ts) | «Выйти» доходит до соседних вкладок |
| [tab-leave.ts](../../packages/example/src/runners/web-app/client/tab-leave.ts) | порядок ухода вкладки и стирание черновиков |

Своё: меню, расстановка областей, вход, слова каркаса.

**Раскладка и стили.** `parts.css` красит только детали (кнопки, поля, строки): без своих стилей страница голая — шрифт браузера, меню слитно, области без отступов. Возьми [page.css](../../packages/example/src/runners/web-app/page-kit/page.css) целиком, а следом свой лист с темой по образцу [app.css](../../packages/example/src/runners/web-app/client/app.css): убери три `@font-face` и `"Onest"` из `--dmg-font` (или положи свои шрифты), `.app-faults` — учебное. Страницу, меню и области он раскладывает по этим классам и атрибутам — сохрани их в своей разметке:

```svelte
<div class="app">
  <header class="app-top">
    <span class="app-brand"><span>Покупки</span></span>
    <nav class="app-menu" aria-label="Разделы">
      {#each menu as item (item.href)}
        <a href={item.href} aria-current={item.href === current ? 'page' : undefined}>{item.label}</a>
      {/each}
    </nav>
  </header>
  <div class="app-strips"><!-- полосы связи и выпуска: class="dmg-strip" --></div>
  <main class="app-body" data-beside={beside ? '' : undefined} data-front={front}>
    {#each bars as bar (bar.region)}
      <div
        data-region={bar.region}
        data-empty={bar.place.kind === 'closed' ? '' : undefined}
        data-first={bar.first ? '' : undefined}
      >
        {#if bar.closable && bar.open}
          <button type="button" class="dmg-alt" data-close
            onclick={(event) => closeToMain(shell, bar.region, event.currentTarget, tick)}>Закрыть</button>
        {/if}
        <div class="app-place" data-place={bar.place.kind}>
          <div class="app-shown">
            <ModulePlace connect={(slot) => shell.connect(bar.region, slot)}
              go={shell.follow} faults={shell.fault} {drafts} />
          </div>
          <!-- слова по bar.place.kind: <div class="app-screen"><h1 class="dmg-say" tabindex="-1">… -->
        </div>
      </div>
    {/each}
  </main>
</div>
```

`menu` — пункты паспортов (`passports.flatMap((passport) => passport.menu)`), `current` — путь `href` полосы `main` без строки запроса, `beside` — открыта ли полоса с `closable`, `front` — `region` полосы с `front`. Область `side` на широком экране встаёт рядом с `main`; оформления окна (`modal`) в образце нет.

**Выход — забота продукта.** Стереть cookie мало: соседняя вкладка держит соединение по прежнему пропуску, её экраны живы, и действия идут от имени вышедшего. Сами соседние вкладки узнают о выходе только так, как в образце:

- «Выйти» — `fetch` из обработчика формы с `redirect: 'manual'`; после ответа (`ok` или `opaqueredirect`), не раньше, — отметка в `localStorage` (ключ — с `uuid` вышедшего, у каждого своя) и уход своей вкладки. Отказ или бросок — `form.submit()`. Пока ответа нет, кнопка недоступна и говорит «Выходим…».
- Ответ мог пропасть после выхода: до запроса вкладка пишет записку в `sessionStorage`. Следующий запуск сверяет её с `/_me`: тот же человек — выхода не было; иначе отметка и черновики стираются, как при своём выходе; ответа нет — записка ждёт ([leave-mark.ts](../../packages/example/src/runners/web-app/client/leave-mark.ts)).
- Старые записи истории браузера не стереть: каждая помечена человеком, чужую вкладка читает пустой ([tab-history.ts](../../packages/example/src/runners/web-app/client/tab-history.ts)).
- Соседняя вкладка того же человека уходит по событию `storage`, по возврату на неё и вместо «Вход закончился», если отметка стоит ([tab-person.ts](../../packages/example/src/runners/web-app/client/tab-person.ts)). Уход — закрыть соединение, снять каркас, забыть состояние в истории, перезагрузить ([tab-leave.ts](../../packages/example/src/runners/web-app/client/tab-leave.ts)).
- Вышел сам — перед перезагрузкой каждая вкладка стирает свои черновики (`store.keys()` и `remove`). Пришёл другой без отметки или вход истёк — черновики остаются.
- Отметку снимает запуск вкладки, на котором `/_me` назвал того же человека; чужие отметки остаются.

Отметка действует в одном браузере: другие устройства по ней не уходят. Сервер продукта, кроме cookie, гасит сам пропуск. Вход, истёкший сам, отметки не ставит: экраны и набранное остаются.

Экран, которому нужен субъект, без него возвращает отказ `UNAUTHORIZED` (`CoreErrors`), а не бросает: на странице адрес открывает кто угодно, гостю каркас покажет вход, а бросок — «Внутренняя ошибка» ([profile-summary.scode.ts](../../packages/example/src/frontend/profile/logic/check-profile/profile-summary.scode.ts)).

**Запуск** (образец — [web-app-client.ts](../../packages/example/src/runners/web-app/client/web-app-client.ts); вход людей, гость и слежение за выпуском в нём — дело приложения):

1. `guardPresses(window)` — раньше каркаса и модулей.
2. `PageReconnector` с `PageBrowserSocket`; `pagehide` закрывает его, `pageshow` из кэша «Назад» перезагружает страницу.
3. `startWebApp`: `connect` — `reconnector.connect()`, `load` — один `import()` реестра кода, `failed` — слова и «Повторить».
4. `PageClient` с приложением, кодами, маршрутами, размещениями, `history: new PageBrowserHistory(window)`; `reconnector.follow(end, (next) => client.attach(next))`.
5. Входы модулей, `ModuleShell`, монтирование каркаса, щелчки по ссылкам — в `shell.follow`, затем `client.boot()`.

**Разметка каркаса** (образец — [Shell.svelte](../../packages/example/src/runners/web-app/client/Shell.svelte)). На каждую полосу `shell.bars()` (перемены — `shell.watch`, связь и новый выпуск — `shell.watchNotice`) — `ModulePlace` с `connect={(slot) => shell.connect(bar.region, slot)}`, `go={shell.follow}`, `faults={shell.fault}`. Место модуля из разметки не снимай, а скрывай; слова вместо него — по `bar.place.kind` ([region-place.ts](../../packages/web-ui/src/module/region-place.ts)). Стили деталей — `dmg-ui/web-ui/parts.css` ([Детали и тема](./web-channel-parts.md)), что говорить об исходе действия — [Слова области](./web-channel-words.md). Строки `notice.leftActs` (действие с покинутого экрана не выполнено или неизвестно; подписи — как в описании, с эмодзи бота, страница снимает их сама) рисуй над страницей с «Открыть» (`shell.openLeft`, без входа кнопки нет) и «Скрыть» (`shell.forgetLeft`) в постоянном `role="status"`; кнопка исчезает вместе со строкой — фокус верни на заголовок. Не нарисуешь — действие отработает, а о неудаче человек не узнает. Окно через `showModal()` полосу закрывает: покажи строки и в нём. Предел: о действии на закрытой или выгруженной странице сказать нечем.

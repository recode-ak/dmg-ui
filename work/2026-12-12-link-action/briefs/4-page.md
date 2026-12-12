# Бриф Ф4. Страница

Вход — [plan.md](../plan.md) § 3 «Страница», § 4 Ф4; spec — К-6 (и К-3, К-4 для страницы). Опирается на Ф1 (`ActionView.link`; `PageFormModel`/`PageRenderer` уже пропускают ссылки), Ф2 (`DeliveredNotification.outlinks`, `NotificationLink`). Бриф — заказ исполнителю. Сдачи прошлых фаз — `briefs/1…3-*.md` § 14.

## 1. Цель и режим

Страница рисует кнопки-ссылки экрана и уведомления из вида и доставки — без правки представления под ссылку: подпись из Def, адрес из вида; `<a href>` только по безопасному адресу (`ExternalUrl`), с `rel="noopener noreferrer"` и `target="_blank"`, небезопасный — текстом (контракт D-UI-142, не меняется). Режим — новое поведение.

## 2. Границы

**Трогаем:**
- `web-ui`: `src/view/page-form.types.ts` (`PageFormSet.links`), `page-form-model.ts` (ссылки из вида с подписью из Def, в порядке вида), `page-renderer.ts` (текстовый рендер ссылки — строкой `подпись: адрес` или по образцу соседних строк рендера), провод уведомления — тип `src/wire/page-messages.types.ts` (`NotificationMessage.outlinks?`) и строгая схема `src/wire/page-messages.ts` (`outlinks: v.optional(v.array(v.strictObject({ name: PageId-подобная строка, link: v.string() })))`), `src/server/page-delivery.ts` (передаёт `outlinks` только когда есть), `src/client/page-inbox.ts`, `src/client/page-client.types.ts` (`PageInboxEntry.outlinks?` с подписью? — подпись клиент берёт из Def набора по имени, как действия формы);
- учебный набор примера: `frontend/web-kit/region-model.types.ts` (`ScreenControls.links: readonly LinkModel[]`; `UserBody.link?` удалить — карточка получает `links` как прочие тела), `frontend/web-kit/region-controls.ts` (ссылки из `PageFormSet.links` через `LinkModels.of`), `runners/web/client/body-dom.ts` и `body-freeze.ts` (рисуют ссылки тела), `frontend/users/web/view-user/user-card.view.ts` (без своей ссылки и `UserPage`), `runners/web/view/inbox-model.ts`(+`.types`) и `runners/web/client/inbox-dom.ts` (ссылки уведомления); `logic/shared/user-page.ts` — оставить только то, чем пользуется код карточки;
- браузерный сценарий — `browser/example-web-link.browser.test.ts` (ссылка карточки из Def; добавить ссылку уведомления, если образец сценария уведомления есть).

**Не трогаем:** ядро и чат (сделаны), граф (Ф3), `docs/` (Ф5) — кроме README примера web, если он описывает ссылку карточки (`packages/example/src/runners/web/README.md`) — это документ примера, правится с примером.

## 3. Было → станет

- **Было:** ссылка карточки — своя у веб-представления (`LinkModels.of(UserPage…)`); у уведомления на странице — только ссылки на экраны.
- **Станет:** `PageFormSet = { forms, links }`, `PageLink = { name, label, link }` — из `ActionView` с `link`, подпись из Def; учебный набор рисует их ссылками в теле экрана; уведомление на странице несёт `outlinks` (подпись — из Def действия уведомления по имени), inbox рисует ссылки. Связь пропала (`offline`) — ссылка активна: она не идёт на сервер.

## 4. Что уже есть

`LinkModels.of` + `h()` с повторной проверкой `ExternalUrl` перед `setAttribute('href')` — край страницы D-UI-142; перехват клика `link-click.ts`; тесты `link-model.test.ts`, `dom-element.test.ts`, `example-web-story.test.ts`, `example-gestures.test.ts`, `page-wire.test.ts`, `page-client.test.ts`.

## 5. Контракты

- `PageFormSet.links: readonly PageLink[]`, `PageLink = { readonly name: string; readonly label: string; readonly link: string }` (во входе `web-ui`).
- `NotificationMessage.outlinks?: readonly { name: string; link: string }[]` и схема провода; `PageInboxEntry.outlinks?`.

## 6. Сохраняемое поведение

Экраны и уведомления без ссылок: формы, сообщения провода, снимки страницы — побайтно прежние; старый клиент без `outlinks` в схеме — вне контракта (тихая поломка, назовёт Ф5).

## 7. Случаи

1. `PageFormModel`: вид со ссылкой → `links: [{ name, label из Def, link }]`, форм для неё нет; нет ссылки → `links: []`.
2. `PageRenderer`: ссылка в текстовом рендере.
3. Провод: уведомление с `outlinks` проходит схему; без — прежнее; лишний ключ в элементе — отказ схемы.
4. `PageDelivery`/`PageInbox`: `outlinks` доходят до записи входящих.
5. Учебный набор: тело карточки — ссылка `<a href target=_blank rel=…>`; небезопасный адрес — `span`; связь пропала — ссылка активна.
6. Inbox: ссылка уведомления.
7. Браузер: карточка — ссылка из Def (`bun run browser`).

## 8. Критерии приёмки фазы

Случаи зелёные; `flock ~/.cache/heavy-run.lock bun run check` и `flock ~/.cache/heavy-run.lock bun run browser` зелёные; `grep -rn 'UserPage\|LinkModels.of' packages/example/src/frontend/users/web` — пусто.

## 9. Документы

README примера web — если описывает ссылку; прочее — Ф5.

## 10. Доступ

`href` — только по `ExternalUrl` (двойная проверка: модель и `h()`), `rel="noopener noreferrer"`, `target="_blank"` — без изменений.

## 12. Комнаты

Одна комната исполнителя, тест раньше кода, коммиты по шагам, только свои пути. Ревью Ф3–Ф4 — отдельная комната после фазы.

## 13. Риски

Браузерный прогон тяжёлый — только под `flock`; при сбое окружения браузера — `chronicle search`, затем доклад, без обхода.

## 14. Сдача

**Сделано.** Случаи § 7 зелёные.
- `web-ui`, вид: `PageLink { name, label, link }` (во входе), `PageFormSet.links` — действия-ссылки вида в его порядке, подпись из Def (нет в Def — имя), `offline` и ожидание итога ссылку не гасят; пустой набор — `{ forms: [], links: [] }`. `PageRenderer` — действие-ссылка строкой `подпись: адрес` на её месте среди действий (без отступа формы и без скобок кнопки). Снимков с карточкой пользователя у текстового канала нет — снимки не менялись.
- `web-ui`, провод: `NotificationMessage.outlinks?: readonly PageOutlink[]` (`PageOutlink { name, link }` во входе; в проводе не `NotificationOutlink` из `dmg-ui/server` — клиентская половина его не видит), схема — `v.optional(v.array(v.strictObject({ name: PageId, link: v.string() })))`. `PageDelivery` кладёт ключ только при ссылках. `PageInbox` — подпись из Def уведомления по имени: `PageInboxEntry.outlinks?: readonly PageLink[]`, имя не ссылка Def (нет действия или оно с UC) — ссылка не показана, без броска и без `defect`; ссылок не осталось — ключа нет.
- Пример: `ScreenControls.links: readonly LinkModel[]` (`RegionControls` через `LinkModels.of`); `UserBody = Pick<ScreenControls, 'links'> & {…}`, `UserBody.link` удалён; карточка пользователя и «Мой профиль» берут `controls.links`; `BodyDom` рисует ссылки у `list`, `card`, `menu`, `user`; `BodyFreeze` ссылки не трогает (комментарий). `UserPage` — только `url` (им пользуется код карточки), `label` удалён. Входящие: `InboxItem.outlinks: readonly LinkModel[]`, `InboxDom` — `<a>` по безопасному адресу, иначе `span`.
- Тесты: `page-form-model.test.ts` (ссылки, порядок, пустая область, `offline`/ожидание), `page-renderer.test.ts` (строка ссылки; карточка примера), `page-messages.test.ts` (схема `outlinks`), `page-host.test.ts` (`PageDelivery`), `page-client.test.ts` (входящие с подписью; чужое имя), `page-story.test.ts` (сквозной путь по проводу: `outlinks` у «назначена», нет у «выполнено»), `region-controls.test.ts`, `example-web-views.test.ts` (тело карточки и профиля), `region-frame.test.ts` (обрыв и ожидание — ссылка с адресом), `example-gestures.test.ts` (`InboxModel`), браузер `example-web-link.browser.test.ts` (+ ссылка уведомления во входящих открытой вкладки Анны).
- `grep -rn 'UserPage\|LinkModels.of' packages/example/src/frontend/users/web` — пусто. README примера web ссылку карточки не описывает — не правился.

**Коммиты.** `5e2542f` feat(web-ui): ссылки экрана — PageFormSet.links и строка текстового рендера; `3b36781` feat(web-ui): кнопки-ссылки уведомления по проводу — outlinks; `522e709` feat(example)!: ссылка карточки пользователя на странице — из вида; `0181005` feat(example): кнопки-ссылки уведомления во входящих страницы; `6335190` test(browser): ссылка карточки из Def и ссылка уведомления во входящих; `daa7f75` test(browser): описание поля title — без примера (D-UI-160).

**Гейт.** `flock ~/.cache/heavy-run.lock bun run check` — зелёный: biome, `tsc` обоих проектов, `bun test` 8085 из 8085 (база 8059; в числе — и тесты правок ревью Ф1–Ф2 из параллельной комнаты), `docs --check` — нарушений нет. `flock … bun run browser` — 75 из 75. Тест `tg-bot` «сообщество на Telegram — очередь» не падал.

**Отклонения от брифа и почему.**
- `PageInboxEntry.outlinks` — `PageLink` с подписью: подпись берёт `PageInbox` (у него уже есть Def уведомления), как `PageFormModel` у экрана; представлению примера Def не нужен.
- Тело `user` получает из управления только `links`, не кнопки и формы: «без управления» карточки и профиля сохранено, показ прежний, кроме ссылки.
- `bun run browser` был красным до фазы: `example-web-fields.browser.test.ts` ждал «Пример: Купить хлеб» в описании поля `title`, а с `0.27.0` пример скрыт по умолчанию (D-UI-160, `36b5a73`); браузер в гейт не входит — не ловилось. Исправлено ожидание (`daa7f75`), кода не касается.
- Ссылка тела и ссылка входящих рисуются одинаково (`<a class="link">` или `span`) в двух местах (`BodyDom.link`, `InboxDom`) — три строки, общий помощник не заводил.

**Вне фазы (Ф5).** `checklist.md` примера web: строки о ссылке уведомления во входящих нет (Г2 о карточке верна); `PageTextPresenter` (текстовая страница) кнопки-ссылки входящих не показывает; запись D-UI о входящих (форма записи `{ notification, data, links }`) и `web-channel-contract.md` — описать `outlinks`, `PageFormSet.links`, `PageLink`, `PageOutlink`; «Что сломано» — `UserBody.link` и `UserPage.label` примера, `PageFormSet` с обязательным `links` (свой литерал набора у потребителя не компилируется).

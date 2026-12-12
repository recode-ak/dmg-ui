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

*Пишет исполнитель.*

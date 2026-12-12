# Бриф Ф5. Документы и решение выпуска

Вход — [plan.md](../plan.md) § 4 Ф5, § 7 (тихие поломки, асимметрия); spec — К-9, US-4, US-6, US-7, US-10; сдачи Ф1–Ф4 (`briefs/1…4-*.md` § 14) — что в коде на самом деле (имена, отклонения). Правила документов — [docs/writing-docs.md](../../../docs/writing-docs.md). Бриф — заказ исполнителю (documentalist).

## 1. Цель

Знание пакета описывает кнопку-ссылку как вид действия; решение выпуска D-UI-168 — в форме D-UI-167 (первая строка «Версия `0.32.0`.», разделы «Что сломано» и «Подъём»); старая модель (`kit.link`, ссылки представления) нигде не описана как действующая.

## 2. Границы

**Трогаем:** `docs/decisions.md` (D-UI-168 — черновик уже есть, дописать; D-UI-142 — пометка «где объявляется — переиграно D-UI-168», остальное D-UI-142 — край канала — действует; решение задним числом не правится по правилу файла — только пометка-ссылка, как делают соседние переигранные решения), гайды `docs/guides/channel-package-view.md`, `web-channel-contract.md`, `frontend-tasks-status.md`, `telegram.md`, `messenger-package.md`, листы сторис/экрана/уведомления (`story-screen-notification*.md`) — как объявить ссылку в Def экрана и уведомления; `docs/reference/` — `testing.md`, `naming.md`, если упоминают; `docs/roadmap/discussion.md` — DISC-UI-23 снять (решено D-UI-168), новая запись DISC-UI-<n> «кнопка-ссылка у уведомления в место» (кандидат: URL-кнопке личный диалог не нужен; триггер — заявка продукта); `llms.txt` — если меняется вход; README «Статус» — **не трогать** (версия — на коммите релиза).

**Не трогаем:** код; `docs/reference/rules.md` (UI-43 записан в Ф3; сверить, что строка UI-42 и CH-01 не противоречат — поправить точечно, если противоречат).

## 3. Что написать

**Гайды (знание для автора продукта):**
- действие-ссылка экрана: `actions: { join: { label, description, link: 'group.inviteUrl' } }`; поле адреса — строка в `data`, адрес кладёт загрузка (в том числе адрес из окружения — одной строкой); нет адреса — нет кнопки; условие показа — доступность в коде экрана (`hidden`/`disabled` — кнопки нет); шага в коде нет;
- действие-ссылка уведомления: тот же вид в `actions` уведомления; путь — по `data` уведомления; уведомление в место — без ссылок (UI-42);
- как рисуют каналы: Telegram — URL-кнопка первыми рядами; без `capabilities.links` — ссылка в конце текста; страница — `<a>` по безопасному адресу; правка на месте после нажатия действия уведомления убирает и ссылку (D-UI-150);
- представление экрана ссылку не ставит; представление, которое само строит варианты из `view.actions`, пропускает действия с `link`;
- пакет канала (дочерний): `ActionView.link`, `ComposedMessage`, `DeliveredNotification.outlinks`, `Message` из `notify` может нести `links`.
- ограничения типов (ревью Ф1–Ф2, п. 6): спека действия, расширенная до `ActionSpec` (не литерал), даёт `LinkOf = undefined` — `tsc` примет шаг у ссылки, бросит `ScreenUnit`; сочетание `link` + `uc` у экрана ловит конструктор, не `tsc` (у уведомления — `never`-ключи); поле `actions` кода без аннотации — лишний шаг ловит только `ScreenUnit`.

**Страница (из сдачи Ф4):** `web-channel-contract.md` и решение о входящих страницы — `PageFormSet.links` (`PageLink { name, label, link }`), `NotificationMessage.outlinks` (`PageOutlink { name, link }`), `PageInboxEntry.outlinks` (с подписью из Def), ссылка с чужим именем отбрасывается молча; `checklist.md` примера web — строка о ссылке во входящих; текстовая страница `PageTextPresenter` ссылки входящих не показывает — записать как ограничение.

**D-UI-168 — «Что сломано»** (для потребителя, по plan § 7):
- ловит `tsc`: `ViewKit.link`, третий аргумент `kit.message`, `ViewMessage.links` удалены; `ComposedScreen.messages` — `ComposedMessage`; элементы `NotificationSpec.actions`/`NotificationDef.actions` и `NormalizedNotificationAction` — объединение (чтение `uc`, `input`, `reply`, `catches`, `inputFrom` — после сужения `'link' in action`);
- тихо (`tsc` не ловит): пакет канала или представление, сами обходящие `view.actions`, увидят действие-ссылку; реализация `NotificationDelivery`, не читающая `outlinks`, потеряет кнопку; `MessengerPort.notify` впервые получает `Message` с `links`; строгая схема провода страницы — вкладка старой сборки отвергнет уведомление с `outlinks`; отпечаток показанного вида у экранов со ссылкой сменится один раз — после выкатки одно «Экран обновился.»;
- граф: новое правило UI-43; версии поставщиков графа — у выпуска.
- страница: `PageFormSet.links` обязательное — свой литерал набора форм у потребителя не скомпилируется; в примере удалены `UserBody.link` и `UserPage.label`.
- **Без строки о peer `dmg-core`** (расширение диапазона — не поломка; указание координатора).

**D-UI-168 — «Подъём»** (шаги продукта, US-4, US-6):
1. Признак: `tsc` (основной) и `grep -rn 'kit\.link' frontend/`; своя ссылка страницы — поиск в представлениях страницы (у примера был `LinkModels.of`).
2. В Def действия — `{ label, description, link: '<путь>' }`, в схеме `data` — строковое поле (необязательное, если адреса может не быть), в загрузке — адрес; из представления чата — убрать `kit.link` и третий аргумент `kit.message`; со страницы — свою ссылку; скрытие по условию — доступность действия.
3. Места u7-school поимённо: `frontend/streams/chat/src/view-stream/stream-card.view.ts`, `frontend/streams/chat/src/enroll-in-stream/stream-enrolled.view.ts`, `frontend/profile/chat/src/shared/contact-links.ts` (ссылка в сообщество — показ по условию «ника нет»: доступность действия). Отдельно — четыре обхода R-8 п. 1 в уведомлениях (`enrollmentApproved`, `studentReinstated`, `groupJoinApproved`, сообщение о выводе) теперь снимаются действием-ссылкой уведомления (это не поломка, а новое).
4. `tsc` и `arch:check` зелёные — старых мест нет.
5. «Прежняя версия работает — подъём можно отложить» (US-10).
Признаки поиска проверить на u7-school **только чтением**: `~/dev/gis-expert/open-school` (чужой репо — не править).

## 4. Критерии

`flock ~/.cache/heavy-run.lock bun run check` зелёный (`docs --check`, `track-references`: в docs нет локальных номеров процесса трека — Ф1, К-3 и т. п.); `grep -rn 'kit\.link' docs/` — только в D-UI-142 (история), D-UI-168 «Подъём» и записи обсуждения; DISC-UI-23 снят.

## 5. Комнаты

Одна комната documentalist; коммит `docs: …` по-русски, только свои пути, с `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## 6. Сдача

*Пишет исполнитель.*

**Сделано по файлам.**
- `docs/decisions.md`: D-UI-168 дописано в форме D-UI-167 — первая строка «Версия `0.32.0`.», разделы «Что решено», «Экран», «Уведомление», «Беседа и Telegram», «Граф», «Страница», *Почему*, *Отвергнуто*, *Сценарии* (GR-UI-05), *Цена* (асимметрия экрана и уведомления, ограничения типов из ревью п. 6), *Переиграть*; «Что сломано» (`tsc`, тихо, граф, страница; без строки о peer `dmg-core`) и «Подъём» (признак, шаги, места open-school, `tsc`/`arch:check`, «прежняя версия работает»); пометка «Черновик» снята. Вписаны и правки ревью Ф3–Ф4 из параллельной комнаты (`18dc670`, `9342d20`): пустой путь — бросок конструктора, `DataPath.malformed`, родитель `v.nullable`/`v.nullish` у UI-43. Пометки по правилу файла: D-UI-142 — «*Заменено D-UI-168 в части «где объявляется»*» (край канала действует), D-UI-75 (`PageInboxEntry.outlinks`), D-UI-79 (`PageFormSet.links`), D-UI-147 (объединение `actions`) — «*Уточнено D-UI-168*».
- Гайды: `story-screen-notification.md` (действие-ссылка экрана и уведомления, адрес в `load`, ограничения типов), `story-screen-notification-run.md`, `channel-package-view.md` (кнопка-ссылка из Def, `ComposedMessage`, обход `view.actions` пропускает ссылки, `ViewKit` без `link`), `channel-package-boundary.md` (`DeliveredNotification.outlinks`, тихая потеря кнопки), `web-channel-contract.md` (`PageFormSet.links`, `PageLink`, `PageOutlink`, `PageInboxEntry.outlinks`, чужое имя — молча; ограничение `PageTextPresenter`), `web-channel-client.md` (запись входящих), `frontend-tasks-status.md`, `telegram.md`, `messenger-package.md` (правки в строке: лист на бюджете 150), `layer-access.md` (подпись из Def).
- `docs/reference/rules.md`: CH-01 — кнопка-ссылка из Def, кнопка-ссылка уведомления и строка нарушения `ссылка <имя>: <подпись|адрес>`; UI-42 — вход ссылки не сверяется, у места — и ссылка; ограничение CH-01 о «кнопке-ссылке представления» переписано. `testing.md`, `naming.md` ссылок не упоминают — без правки.
- `docs/roadmap/discussion.md`: DISC-UI-23 снят; DISC-UI-55 «Кнопка-ссылка у уведомления в место» (триггер — заявка продукта); последний ID — 55.
- Примеры: `runners/web/checklist.md` (Г1 — ссылка «Открыть задачу» во входящих, Г5 — без неё), `runners/tg-bot/checklist.md` (В2 — URL-кнопка первым рядом). `llms.txt` и README не менялись.

**Признаки на open-school (только чтение).** `grep -rn 'kit\.link' frontend/` — три строки, все три места брифа: `stream-card.view.ts:92`, `stream-enrolled.view.ts:51`, `contact-links.ts:108`. Находка: `ContactLinks.links(kit)` зовут ещё три представления — `profile/chat/src/view-profile/profile.view.ts:47`, `streams/chat/src/enroll-in-stream/stream-enroll.view.ts:80`, `courses/chat/src/answer-invite/stream-invite.view.ts:61` — `grep` по `kit.link` их не находит (третий аргумент `kit.message` из помощника), ловит `tsc`; так и записано в «Подъёме». Своих ссылок страницы нет (web-представлений у open-school нет). Опора там — `dmg-ui#v0.30.0`.

**Отклонения.** В решении — «open-school», а не «u7-school»: имя репо сменилось, а `track-references` запрещает слово `u7-school` в `docs/`. `grep -rn 'kit\.link' docs/` даёт ещё строку D-UI-144 («Добавлено без поломки» `0.13.0`) и пометку на D-UI-142 — история, задним числом не правится. Коммит `bbec497` собран через временный индекс: в общем индексе лежали подготовленные правки `rules.md` комнаты ревью — их не захватил, индекс после коммита сведён.

**Коммиты.** `bbec497` docs: кнопка-ссылка — вид действия в гайдах и справочнике; D-UI-168 дописано; второй `docs:` — правки ревью Ф3–Ф4 в D-UI-168 и гайде; сдача — `docs(work): сдача Ф5`.

**Гейт.** `flock ~/.cache/heavy-run.lock bun run check` — зелёный: biome, `tsc`, `bun test` 8114 из 8114 (база 8085; прибавка — тесты комнаты ревью), `docs --check` — нарушений нет (55 документов), `track-references` чист.

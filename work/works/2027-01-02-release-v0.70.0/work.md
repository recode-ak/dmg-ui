# Выпуск `v0.70.0`

**Вид:** выпуск. **Процесс:** выпуск (`node_modules/dmg-core/docs/product/processes/release.md`) с дополнением платформы (`node_modules/dmg-core/docs/product/platform/processes/release.md`).

## Состав

- [Отказ словами приложения и уведомление без звука](../2027-01-02-refusal-words/work.md) — D-UI-291…294 и 301, agora R-188 и R-196.
- [Ошибки бота](../2027-01-02-bot-errors/work.md) — D-UI-295…297.
- [Адреса в web](../2027-01-02-web-addresses/work.md) — D-UI-298 и 299, agora R-200.
- [Вызовы гостя разом](../2027-01-02-guest-calls/work.md) — D-UI-300, agora R-201.
- Ядро для разработки — `v0.35.5`; peer прежний, `>=0.35.0 <0.36.0`.
- **Ломает:** D-UI-301 — видимые слова по умолчанию; типы и вызовы прежние.
- **Номер** — `0.70.0`: есть новое и слом видимого текста.

## Данные

Живых данных пакет не хранит. В снимке беседы — необязательный ключ `settled`: старые снимки читаются.

## Проверка на продуктах

Копии с подменённым пакетом. Упали только тесты, сверяющие прежние слова, — их правят продукты по «Подъёму» D-UI-301:

- **open-school, `shkola-web`:** `frontend` 2652/0; из файлов с прежними словами 854 прошли, 21 упал — `runners/web/src/open-school-web-states.test.ts` и в `runners/bot/tests/e2e/`: `questionnaire-polis-silent`, `site-and-bot`, `people-silent`, `review-polis-silent`, `learning-step`, `polis-silent`, `tasks-polis-silent`.
- **open-school, `main`:** `frontend` 2514/0; упали 19 — те же файлы бота, кроме `site-and-bot`.
- **polis:** `platform/tasks-ui` 397 прошли, 4 упали — `src/task/task.scode.words.test.ts`.
- **u7-dev:** `frontend` 288/0.
- **Типы:** `bun run tslint` на всех четырёх копиях — ошибок нет.

## Проверка

**Релиз `e7378efb`:** `check` (13 233), `browser` (294, по одному файлу), `smoke:release` — зелёные.

## «Да»

Нет: ждёт Нурболата.

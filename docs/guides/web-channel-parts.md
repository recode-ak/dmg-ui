# Web-канал — детали и тема

**Назначение:** вид web-страницы — файл стилей `dmg-ui/web-ui/parts.css`, переменные темы, классы деталей и сроки ожидания; лист гайда [Web-канал](./web-channel.md).

---

Вид экрана пакет даёт файлом стилей [parts.css](../../packages/web-ui/src/parts/parts.css): продукт подключает вход `dmg-ui/web-ui/parts.css` раньше своих стилей. Как собрать их в один файл — образец [web-app-product.ts](../../packages/example/src/runners/web-app/server/web-app-product.ts): путь берётся `import.meta.resolve`. Без скрипта тема следует системе: `color-scheme: light dark` в файле стилей (и в `<meta>` страницы), цвета — `light-dark()`.

Своё у продукта — пять переменных: `--dmg-tone-c` и `--dmg-tone-h` (насыщенность и оттенок нейтральных), `--dmg-action`, `--dmg-action-press`, `--dmg-action-ink` (цвет главного действия). Фон страницы файл не красит: продукт берёт `--dmg-paper`. Свою тему проверь на контраст — образец `checks/parts-contrast.test.ts` в репозитории пакета.

| Класс | Деталь |
|---|---|
| `dmg-say`, `dmg-sub` | заголовок экрана и пояснение |
| `dmg-go`, `dmg-even` | главное действие и равный выбор; на ссылке `<a>` выглядят и нажимаются той же кнопкой |
| `dmg-alt` | второе действие и ссылка |
| `dmg-label`, `dmg-busy` | надписи кнопки с `aria-busy` |
| `dmg-facts`, `dmg-rows` | факты и строки списка |
| `dmg-field`, `dmg-pick` | поле (`input`, `textarea`, `select` внутри) и вариант выбора |
| `dmg-note`, `dmg-strip` | слово о сделанном и полоса под шапкой |
| `dmg-slot`, `dmg-wait` | место без данных и ожидание |

Сроки держат стили, а не скрипт: очертания `dmg-wait` — через 0,3 с, слово — через 2 с, `dmg-slow` — через 10 с; надпись «ответ идёт» — через 0,3 с, `dmg-note[data-kind="late"]` — через 5 с, `dmg-strip[data-late]` — через 3 с. `ModulePlace` из `dmg-ui/web-svelte` рисует загрузку и отказ этими же классами (`dmg-wait`, `dmg-slot`, `dmg-alt`) и своих стилей не несёт.

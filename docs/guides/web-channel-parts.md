# Web-канал — детали и тема

**Назначение:** вид web-страницы — файл стилей `dmg-ui/web-ui/parts.css`, переменные темы, классы деталей и сроки ожидания; лист гайда [Web-канал](./web-channel.md).

---

Вид экрана пакет даёт файлом стилей [parts.css](../../packages/web-ui/src/parts/parts.css): продукт подключает вход `dmg-ui/web-ui/parts.css` раньше своих стилей. Как собрать их в один файл — образец [web-app-product.ts](../../packages/example/src/runners/web-app/server/web-app-product.ts): путь берётся `import.meta.resolve`. Без скрипта тема следует системе: `color-scheme: light dark` в файле стилей (и в `<meta>` страницы), цвета — `light-dark()`.

Своё у продукта — пять переменных: `--dmg-tone-c` и `--dmg-tone-h` (насыщенность и оттенок нейтральных), `--dmg-action`, `--dmg-action-press`, `--dmg-action-ink` (цвет главного действия). Шрифт деталей — `--dmg-font`, по умолчанию системный. Свой шрифт продукт везёт сам: файлы со своего адреса (`font-src` политики страницы), `font-display: swap`, диапазоны `unicode-range`, рядом текст лицензии; образец — Onest в [app.css](../../packages/example/src/runners/web-app/client/app.css), в поставку пакета его файлы не входят. Фон страницы файл не красит: продукт берёт `--dmg-paper`. Свою тему проверь на контраст — образец `checks/parts-contrast.test.ts` в репозитории пакета.

| Класс | Деталь |
|---|---|
| `dmg-say`, `dmg-sub` | заголовок экрана и пояснение; на телефоне слово до 17 букв стоит целиком, длиннее — переносится; в области уже 16rem заголовок — 1.25rem; крупнее `dmg-sub` только сразу до или после `dmg-say`, в других местах — подсказка и причина обычного размера |
| `dmg-part` | заголовок раздела внутри экрана; в области уже 16rem — 1.125rem, не крупнее заголовка экрана |
| `dmg-go`, `dmg-even` | главное действие и равный выбор; на ссылке `<a>` выглядят и нажимаются той же кнопкой |
| `dmg-alt` | второе действие и ссылка |
| `dmg-acts` | ряд из главного и второго действия: в узкой области столбиком во всю ширину, от 30rem — в ряд |
| `dmg-label`, `dmg-busy` | надписи кнопки с `aria-busy` |
| `dmg-facts`, `dmg-rows` | факты и строки списка |
| `dmg-field`, `dmg-pick` | поле (`input`, `textarea`, `select` внутри) и вариант выбора |
| `dmg-note`, `dmg-strip` | слово о сделанном и полоса под шапкой |
| `dmg-slot`, `dmg-wait` | место без данных и ожидание |
| `dmg-fold` | `details` строкой: надпись в `summary`, стрелка у края, линия снизу |

У `dmg-fold` `summary` — прямой ребёнок `details`, и `dmg-alt` на нём не ставится: черта под словом говорит «нажми — перейдёшь или сделаешь», стрелка — «раскроется».

Размеры деталей считаются от ближайшего контейнера: область страницы объявляет `container-type: inline-size`. Отсюда:

- нет контейнера — размеры считаются от окна;
- ширина такой области не зависит от содержимого: в колонке `auto` или во flex без ширины она схлопнется;
- не полагайся внутри неё на `position: fixed`: [прежняя редакция](https://www.w3.org/TR/css-contain-3/) спецификации включает для `inline-size` и `contain: layout`, [рабочая группа это отменила](https://lists.w3.org/Archives/Public/public-css-archive/2024Jul/0630.html), и часть браузеров ещё считает положение от области.

Сроки держат стили, а не скрипт: очертания `dmg-wait` — через 0,3 с, слово — через 2 с, `dmg-slow` — через 10 с; надпись «ответ идёт» — через 0,3 с, `dmg-note[data-kind="late"]` — через 5 с, `dmg-strip[data-late]` — через 3 с. `ModulePlace` из `dmg-ui/web-svelte` рисует загрузку и отказ этими же классами (`dmg-wait`, `dmg-slot`, `dmg-alt`) и своих стилей не несёт.

Кольцо фокуса — у кнопок, ссылок, отметок, полей и строки `dmg-fold`. Узлу, которому фокус ставит код (заголовок, заметка, вопрос с `tabindex="-1"`), файл кольца не рисует: нажать там нечего, а рамка выглядела бы кнопкой. Свой элемент управления с `tabindex="-1"` не из `a`, `button`, `input`, `select`, `textarea`, `summary` (ряд с бегущим фокусом) рисует кольцо своим стилем.

## Своё содержимое экрана

Текст урока, таблица или код на [странице из модулей](./web-modules-page.md). `ScreenView` из `web-app-kit` рисует экран по данным и действиям, а твоё содержимое ставит из `body`: после сведений, перед главным действием ([D-UI-289](../decisions.md)). Повторять `ScreenView` своим видом не нужно: новая часть экрана в нём пропадёт молча.

```svelte
<!-- LessonView.svelte -->
<script lang="ts">
import { sourceState } from 'dmg-ui/web-svelte';
import type { ModulePage } from 'dmg-ui/web-ui';
import ScreenView from '../../web-app-kit/ScreenView.svelte';
import { screenModel } from '../../web-app-kit/screen-model';
import type { ScreenDraws } from '../../web-app-kit/screen-model.types';
import { ScreenSession } from '../../web-app-kit/screen-session';
import LessonText from './LessonText.svelte';

const { page, draws }: { page: ModulePage; draws: ScreenDraws } = $props();

// svelte-ignore state_referenced_locally
const region = sourceState(ScreenSession.of(page).source);
const model = $derived(screenModel(region.current, draws));
</script>

{#key JSON.stringify(model.params)}
  <div class="lesson">
    <ScreenView {page} {draws}>
      {#snippet body()}
        <LessonText data={region.current.state.view?.data} />
      {/snippet}
    </ScreenView>
  </div>
{/key}
```

- **Данные бывают пустыми** — экран грузится или не открылся: `body` рисует и тогда, проверь `data` у себя.
- **`{#key}` — когда другие параметры значат другое содержимое:** следующий шаг, следующая карточка. Фокус уходит с нажатой кнопки на заголовок, и второе нажатие подряд новый шаг не отметит. Листанию и фильтру он не нужен: там кнопка остаётся под пальцем и в фокусе.
- **Заголовок мельче** — стилем приложения, в `client/app.css`: `.lesson .dmg-say { font-size: 1.5rem; }`.

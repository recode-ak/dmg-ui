import { afterEach, describe, expect, test } from 'bun:test';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';

// Вычисленные стили `dmg-ui/web-ui/parts.css` в настоящем Chrome: лист с одними
// деталями, без стилей приложения, — чужое правило поломку не прикроет.

const SECONDS = 30_000;
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const BUTTONS = ['go', 'even', 'alt'];
const CONTROLS = ['input', 'textarea', 'select'];

const MARKUP = `
${BUTTONS.map(
  (kind) => `<button id="${kind}" class="dmg-${kind}">а</button>
<button id="${kind}-idle" class="dmg-${kind}" aria-disabled="true">а</button>
<button id="${kind}-busy" class="dmg-${kind}" aria-busy="true"><span class="dmg-label">а</span><span class="dmg-busy">б</span></button>`,
).join('')}
<div class="dmg-field">
  <input id="input"><textarea id="textarea"></textarea><select id="select"></select>
  <input id="input-bad" aria-invalid="true"><textarea id="textarea-bad" aria-invalid="true"></textarea><select id="select-bad" aria-invalid="true"></select>
</div>
<label id="pick" class="dmg-pick"><input id="box" type="checkbox">а</label>
<p id="late" class="dmg-note" data-kind="late">а</p>
<p id="strip" class="dmg-strip" data-late>а</p>
<div class="dmg-wait"><i id="outline"></i></div>
<i id="muted" style="color: var(--dmg-muted)"></i>
<i id="alert" style="color: var(--dmg-alert)"></i>`;

/**
 * Заголовки в областях разной ширины и без контейнера; пояснения у заголовка
 * и `.dmg-sub` на других местах.
 */
const SIZES = `
${['narrow 240', 'side 336', 'wide 800']
  .map((entry) => {
    const [name, width] = entry.split(' ');
    return `<div style="container-type: inline-size; width: ${width}px"><h1 id="${name}" class="dmg-say">Слово</h1></div>`;
  })
  .join('')}
<h1 id="free" class="dmg-say">Слово</h1>
<div style="container-type: inline-size; width: 800px">
  <p id="before" class="dmg-sub">а</p><h1 class="dmg-say">б</h1><p id="after" class="dmg-sub">в</p>
  <div class="dmg-field"><span>Поле</span><small id="field-hint" class="dmg-sub">подсказка</small><input></div>
  <button class="dmg-go" aria-disabled="true">а</button><small id="why" class="dmg-sub">причина</small>
  <p id="lone" class="dmg-sub">а</p>
  <h2 id="part" class="dmg-part">Потом</h2>
</div>
<div style="container-type: inline-size; width: 240px"><h2 id="tight-part" class="dmg-part">Потом</h2></div>
<p id="plain">а</p>
<div style="width: 320px"><details id="fold" class="dmg-fold"><summary id="summary">Раскрыть</summary><p>а</p></details></div>
${['tight 240', 'roomy 800']
  .map((entry) => {
    const [name, width] = entry.split(' ');
    return `<div style="container-type: inline-size; width: ${width}px"><div id="${name}" class="dmg-acts"><button class="dmg-go">а</button><button class="dmg-alt">б</button></div></div>`;
  })
  .join('')}`;

/** Слова заголовков длиной до 17 букв; шрифт страницы — системный. */
const LONG = [
  'Основы программирования',
  'Администрирование',
  'Дополнительные материалы',
];
/** Области телефонов 320, 360, 390 и 430 px без полей каркаса. */
const PHONES = [280, 320, 350, 390];
const HEADINGS = `<style>body { font-family: system-ui, sans-serif }</style>${PHONES.map(
  (width) =>
    `<div style="container-type: inline-size; width: ${width}px">${LONG.map((text) => `<h1 class="dmg-say">${text}</h1>`).join('')}</div>`,
).join('')}`;

const opened = async (markup = MARKUP) => {
  const css = await Bun.file(
    Bun.fileURLToPath(import.meta.resolve('dmg-ui/web-ui/parts.css')),
  ).text();
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await page.goto(
    `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><style>${css}</style>${markup}`)}`,
  );
  return page;
};

/** Вычисленное свойство элемента по `id`. */
const style = (page: BrowserPage, id: string, property: string) =>
  page.evaluate<string>(
    `getComputedStyle(document.getElementById('${id}')).${property}`,
  );

describe('parts.css в Chrome', () => {
  test(
    'заголовок на телефоне не рвёт слово в 17 букв',
    async () => {
      const page = await opened(HEADINGS);

      const torn = await page.evaluate<string[]>(`
        [...document.querySelectorAll('.dmg-say')].flatMap((heading) =>
          [...heading.firstChild.data.matchAll(/\\S+/g)].flatMap((word) => {
            const range = document.createRange();
            range.setStart(heading.firstChild, word.index);
            range.setEnd(heading.firstChild, word.index + word[0].length);
            const lines = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
            return lines.size > 1 ? [word[0] + ' ' + heading.parentElement.style.width] : [];
          }),
        )`);
      expect(torn).toEqual([]);
    },
    SECONDS,
  );

  test(
    'недоступное, негодное, кольцо, размеры нажатия, сроки и меньше движения',
    async () => {
      const page = await opened();
      const muted = await style(page, 'muted', 'color');
      const alert = await style(page, 'alert', 'color');

      for (const kind of BUTTONS) {
        expect(await style(page, `${kind}-idle`, 'color')).toBe(muted);
        expect(await style(page, kind, 'color')).not.toBe(muted);
        // «Отправляем» — поверх надписи, оба через 0,3 с.
        const tops = await page.evaluate<number[]>(
          `[...document.querySelectorAll('#${kind}-busy > span')].map((span) => span.getBoundingClientRect().top)`,
        );
        expect(tops[0]).toBe(tops[1] ?? Number.NaN);
        expect(
          await page.evaluate<string[]>(
            `[...document.querySelectorAll('#${kind}-busy > span')].map((span) => getComputedStyle(span).animationName + ' ' + getComputedStyle(span).animationDelay)`,
          ),
        ).toEqual(['dmg-gone 0.3s', 'dmg-late 0.3s']);
      }

      for (const id of CONTROLS) {
        expect(await style(page, `${id}-bad`, 'borderTopColor')).toBe(alert);
        expect(await style(page, id, 'borderTopColor')).not.toBe(alert);
      }

      // До первого нажатия фокус из кода браузер считает клавиатурным.
      for (const id of [...BUTTONS, ...CONTROLS, 'box']) {
        await page.evaluate(`document.getElementById('${id}').focus()`);
        expect(
          [
            id,
            await style(page, id, 'outlineStyle'),
            await style(page, id, 'outlineWidth'),
          ].join(' '),
        ).toBe(`${id} solid 3px`);
      }

      for (const id of [...BUTTONS, ...CONTROLS, 'pick']) {
        const { height, width } = await page.evaluate<{
          height: number;
          width: number;
        }>(`document.getElementById('${id}').getBoundingClientRect().toJSON()`);
        expect([id, Math.min(height, width) >= 44]).toEqual([id, true]);
      }

      // Сроки: до них строка и полоса не видны.
      for (const [id, delay] of [
        ['late', '5s'],
        ['strip', '3s'],
      ] as const) {
        expect(await style(page, id, 'animationDelay')).toBe(delay);
        expect(await style(page, id, 'visibility')).toBe('hidden');
      }

      expect(await style(page, 'outline', 'animationName')).toBe('dmg-pulse');
      await page.view({
        width: 360,
        height: 740,
        theme: 'light',
        motion: 'reduce',
      });
      expect(await style(page, 'outline', 'animationName')).toBe('none');
    },
    SECONDS,
  );

  test(
    'размеры от области: заголовок, его пояснение, раздел и ряд действий',
    async () => {
      const page = await opened(SIZES);
      await page.view({ width: 1280, height: 800, theme: 'light' });
      const size = async (id: string) =>
        Number.parseFloat(await style(page, id, 'fontSize'));

      // 1.15rem + 5cqi, но не больше 8.6cqi, в пределах 1.5rem…4rem; без
      // контейнера — от окна.
      // Уже 16rem — 1.25rem.
      expect(await size('narrow')).toBe(20);
      expect(await size('side')).toBeCloseTo(28.9, 1);
      expect(await size('wide')).toBeCloseTo(58.4, 1);
      expect(await size('free')).toBe(64);
      expect(await style(page, 'narrow', 'hyphens')).toBe('auto');
      expect(await style(page, 'side', 'hyphens')).toBe('manual');

      // Крупнее только пояснение у заголовка: сразу до или после него.
      const plain = await size('plain');
      expect(await size('before')).toBeGreaterThan(plain);
      expect(await size('after')).toBeGreaterThan(plain);
      // Подсказка поля и причина под кнопкой — прежнего размера `small`,
      // пояснение не у заголовка — обычного текста.
      const small = plain / 1.2;
      expect(await size('field-hint')).toBeCloseTo(small, 1);
      expect(await size('why')).toBeCloseTo(small, 1);
      expect(await size('lone')).toBe(plain);

      expect(await size('part')).toBe(24);
      // В узкой области — мельче заголовка экрана.
      expect(await size('tight-part')).toBe(18);
      expect(await style(page, 'tight-part', 'hyphens')).toBe('auto');
      expect(await style(page, 'part', 'hyphens')).toBe('manual');
      for (const id of ['part', 'tight-part']) {
        expect(await style(page, id, 'overflowWrap')).toBe('anywhere');
      }
      expect(await style(page, 'tight', 'flexDirection')).toBe('column');
      expect(await style(page, 'roomy', 'flexDirection')).toBe('row');
    },
    SECONDS,
  );

  test(
    'свёрнутое строкой: надпись во всю ширину, стрелка у края, кольцо фокуса',
    async () => {
      const page = await opened(SIZES);
      const seen = () =>
        page.evaluate<{
          list: string;
          height: number;
          width: number;
          line: string;
          arrow: string;
          turned: string;
        }>(`(() => {
          const summary = document.getElementById('summary');
          const { width, height } = summary.getBoundingClientRect();
          const after = getComputedStyle(summary, '::after');
          return {
            list: getComputedStyle(summary).listStyleType,
            height, width,
            line: getComputedStyle(document.getElementById('fold')).borderBottomWidth,
            arrow: after.borderBottomWidth,
            turned: after.rotate,
          };
        })()`);

      expect(await seen()).toEqual({
        list: 'none',
        height: 56,
        width: 320,
        line: '1px',
        arrow: '2px',
        turned: '45deg',
      });
      await page.click('#summary');
      expect((await seen()).turned).toBe('225deg');
      await page.evaluate(`document.getElementById('summary').focus()`);
      expect(await style(page, 'summary', 'outlineWidth')).toBe('3px');
    },
    SECONDS,
  );
});

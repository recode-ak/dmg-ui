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

const opened = async () => {
  const css = await Bun.file(
    Bun.fileURLToPath(import.meta.resolve('dmg-ui/web-ui/parts.css')),
  ).text();
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await page.goto(
    `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><style>${css}</style>${MARKUP}`)}`,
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
});

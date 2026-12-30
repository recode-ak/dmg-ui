import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { setValue } from './example-web.probes';
import { ExampleWebAppFixture } from './example-web-app.fixture';
import { region, unfoldNew } from './example-web-app.probes';

// Чтение по сигналу не ответило, повтор удался: набранное и фокус на месте.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-app-behind-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const TITLE = `${region('main')} form[data-form="create"] input[name="title"]`;
const SEND = `${region('main')} form[data-form="create"] button[type="submit"]`;
const shown = (title: string) =>
  `document.querySelector('${region('main')}').textContent.includes(${JSON.stringify(title)})`;

/** Ответ сервиса, который промолчал, — как он приходит по проводу. */
const SILENCE = {
  ok: false,
  error: {
    code: 'SERVICE_UNAVAILABLE',
    kind: 'internal',
    payload: { service: 'tasks' },
  },
};

/** Чтения списка этой вкладки «не отвечают», пока стоит `__mute`. */
const mute = (page: BrowserPage) => {
  return page.evaluate(`(() => {
    const send = WebSocket.prototype.send;
    window.__muted = 0;
    window.__mute = true;
    WebSocket.prototype.send = function (data) {
      const message = JSON.parse(data);
      if (window.__mute && message.kind === 'call' && message.call.uc === 'listTasks') {
        window.__muted += 1;
        // Узел в документе будит waitUntil: молчание вид не меняет.
        setTimeout(() => document.body.dataset.muted = String(window.__muted), 50);
        const result = ${JSON.stringify(SILENCE)};
        setTimeout(() => this.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ kind: 'result', id: message.id, result }),
        })));
        return;
      }
      send.call(this, data);
    };
  })()`);
};

describe('web-приложение: сервис промолчал на чтении по сигналу', () => {
  test(
    'повтор удался — набранное и фокус на месте, заметки нет',
    async () => {
      const fixture = await ExampleWebAppFixture.start(tmp().path);
      stops.push(() => fixture.stop());
      const browser = await Browser.launch();
      stops.push(() => browser.close());
      const page = await browser.newPage();
      await fixture.open(page);
      await page.waitFor(TITLE);
      // На непустом списке: первая задача меняет раскладку, и поле переезжает.
      await setValue(page, TITLE, 'Первая');
      await page.click(SEND);
      await page.waitUntil(shown('Первая'));
      const other = await browser.newPage();
      await other.goto(fixture.origin);
      await other.waitFor(TITLE);
      await unfoldNew(page);
      await unfoldNew(other);
      await mute(page);

      await setValue(other, TITLE, 'Из другой вкладки');
      await other.click(SEND);
      await page.waitUntil('window.__muted > 0');
      await page.evaluate(
        `document.querySelector(${JSON.stringify(TITLE)}).focus()`,
      );
      await page.insertText('!');
      const typed = await page.evaluate<string>(
        `(() => { window.__field = document.activeElement; return window.__field.value; })()`,
      );
      expect(await page.evaluate<boolean>(shown('Из другой вкладки'))).toBe(
        false,
      );

      await page.evaluate('window.__mute = false');

      await page.waitUntil(shown('Из другой вкладки'));

      expect(
        await page.evaluate<unknown>(
          '({ same: document.activeElement === window.__field, value: window.__field.value })',
        ),
      ).toEqual({ same: true, value: typed });
      expect(await page.text(region('main'))).not.toContain('обновить');
    },
    SECONDS,
  );
});

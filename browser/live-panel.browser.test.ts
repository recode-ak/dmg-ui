import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { liveWalk } from 'dmg-ui/tg-bot/live';
import type { ChatCase } from 'dmg-ui/tg-bot/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { TELEGRAM_K_STUB } from './telegram-k.stub';

// Панель живого прогона (D-UI-214) в Chrome на заглушке разметки web Telegram
// `/k/`: скрипт `liveWalk` встраивается так же, как его вставит агент
// (`javascript_tool` — выражение в странице). Запускается только `bun run browser`.

const SECONDS = 30_000;
let browser: Browser;
let server: ReturnType<typeof Bun.serve>;
let origin = '';

beforeAll(async () => {
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(TELEGRAM_K_STUB, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
  });
  origin = `http://127.0.0.1:${server.port}`;
  browser = await Browser.launch();
});

afterAll(async () => {
  await browser?.close();
  await server?.stop(true);
});

const open = async (path = '/'): Promise<BrowserPage> => {
  const page = await browser.newPage();
  await page.goto(`${origin}${path}`);
  return page;
};

const embed = (page: BrowserPage, chatCase: ChatCase) =>
  page.evaluate<string>(liveWalk(chatCase));

const click = (page: BrowserPage, part: string) =>
  page.evaluate(`document.querySelector('.dmg-live-${part}').click()`);

const disabled = (page: BrowserPage, part: string) =>
  page.evaluate<boolean>(
    `document.querySelector('.dmg-live-${part}').disabled`,
  );

const until = (page: BrowserPage, n: number, state: string) =>
  page.waitUntil(
    `document.querySelector('#dmg-live [data-step="${n}"]')?.dataset.state === '${state}'`,
  );

const ready = async (page: BrowserPage) => {
  await click(page, 'ping');
  await until(page, 0, 'done');
};

describe('панель живого прогона на заглушке /k/', () => {
  test(
    'шаг 0 «бот отвечает»: до него «Дальше» выключена — и после повторного встраивания, и после перезагрузки',
    async () => {
      const chatCase: ChatCase = {
        title: 'Шаг 0',
        version: 1,
        steps: [{ who: 'anna', say: '/start' }],
      };
      const page = await open();

      expect(await embed(page, chatCase)).toBe(
        'dmg-ui/tg-bot/live: «Шаг 0», версия 1 — шагов 1, пройдено 0; начни с «Бот отвечает?»',
      );
      expect(await disabled(page, 'next')).toBe(true);
      await ready(page);
      expect(await disabled(page, 'next')).toBe(false);

      await embed(page, chatCase);
      expect(
        await page.evaluate('document.querySelectorAll("#dmg-live").length'),
      ).toBe(1);
      expect(await disabled(page, 'next')).toBe(true);

      await page.goto(origin);
      await embed(page, chatCase);
      expect(await disabled(page, 'next')).toBe(true);
      await ready(page);
      expect(await disabled(page, 'next')).toBe(false);
    },
    SECONDS,
  );

  test(
    'кейс насквозь: кнопка приходит правкой по событию заглушки, эмодзи подписи кейса, чат другой персоны; report и хук finish',
    async () => {
      const page = await open();
      await embed(page, {
        title: 'Насквозь',
        version: 1,
        steps: [
          { who: 'anna', say: '/start', expectBtn: '✅ Выполнить' },
          { who: 'anna', press: '✅ Выполнить', expectBtn: 'Назначить' },
          { who: 'anna', say: 'uuid', to: 'boris', expect: 'назначена' },
        ],
      });
      await page.evaluate(`(() => {
        dmgLive.on.finish = (report) => { window.finished = report; };
        kStub.onSend = (text) => {
          if (text === '/start') kStub.to('anna', 'Меню', [['Выполнить']]);
          if (text === 'uuid') kStub.to('boris', 'Тебе назначена задача');
        };
      })()`);
      await ready(page);

      await click(page, 'next');
      await until(page, 1, 'done');
      await click(page, 'next');
      await page.waitUntil('kStub.pressed.length === 1');
      expect(
        await page.evaluate(
          "document.querySelector('.dmg-live-status').textContent",
        ),
      ).toBe('Выполняю шаг 2…');
      await page.evaluate(
        "kStub.edit(kStub.pressed[0].mid, undefined, [['Назначить']])",
      );
      await until(page, 2, 'done');
      await click(page, 'next');
      await until(page, 3, 'done');

      expect(
        await page.evaluate(
          'dmgLive.report().steps.map((s) => [s.n, s.status, s.screen])',
        ),
      ).toEqual([
        [0, 'done', expect.stringContaining('Персоны')],
        [1, 'done', 'Меню'],
        [2, 'done', 'Меню'],
        [3, 'done', 'Тебе назначена задача'],
      ]);
      expect(await page.evaluate('window.finished.done')).toBe(3);
      expect(await page.evaluate('kStub.sent')).toEqual([
        '/persona',
        '/persona anna',
        '/start',
        'uuid',
      ]);
    },
    SECONDS,
  );

  test(
    'разметка без поля ввода — итог встраивания называет элемент, кнопки выключены, броска нет',
    async () => {
      const page = await open('/?broken=input');

      const result = await embed(page, {
        title: 'Разметка',
        version: 1,
        steps: [{ who: 'anna', say: '/start' }],
      });

      expect(result).toBe(
        'dmg-ui/tg-bot/live: разметка web Telegram сменилась — не найдено: поле ввода (.input-message-input[contenteditable="true"])',
      );
      expect(await disabled(page, 'ping')).toBe(true);
      expect(await disabled(page, 'next')).toBe(true);
      expect(
        await page.evaluate(
          "document.querySelector('.dmg-live-status').textContent",
        ),
      ).toContain('не найдено: поле ввода');
    },
    SECONDS,
  );

  test(
    '«Засчитать» и замечание к прошлому шагу: переживают перезагрузку, принадлежат версии кейса',
    async () => {
      const chatCase: ChatCase = {
        title: 'Замечания',
        version: 1,
        steps: [
          { who: 'anna', say: '/start' },
          { who: 'anna', say: 'Хлеб', expect: 'Создана' },
        ],
      };
      const page = await open();
      await embed(page, chatCase);
      await page.evaluate(
        "kStub.onSend = (t) => { if (t === '/start') kStub.to('anna', 'Меню', [['Хлеб']]); }",
      );
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await click(page, 'accept');
      await until(page, 2, 'accepted');

      await page.goto(origin);
      await embed(page, chatCase);
      await page.evaluate(`(() => {
        const select = document.querySelector('.dmg-live-note-step');
        select.value = '1';
        document.querySelector('.dmg-live-note').value = 'меню длинное';
        document.querySelector('.dmg-live-save').click();
      })()`);
      await page.goto(origin);
      await embed(page, chatCase);

      expect(await page.evaluate('dmgLive.report().notes')).toEqual([
        {
          step: 1,
          label: 'anna: пишет «/start»',
          who: 'anna',
          screen: 'Меню',
          buttons: ['Хлеб'],
          comment: 'меню длинное',
        },
      ]);
      expect(
        await page.evaluate('dmgLive.report().steps.map((s) => s.status)'),
      ).toEqual(['done', 'accepted']);
      expect(
        await page.evaluate(
          "document.querySelector('.dmg-live-notes').textContent",
        ),
      ).toBe('шаг 1 (anna): меню длинное');
      await embed(page, { ...chatCase, version: 2 });
      expect(await page.evaluate('dmgLive.report().notes')).toEqual([]);
    },
    SECONDS,
  );

  test(
    'панель перетаскивается за шапку и сворачивается; Esc в панели чат не закрывает, вне панели — закрывает',
    async () => {
      const page = await open();
      await embed(page, {
        title: 'Панель',
        version: 1,
        steps: [{ who: 'anna', say: '/start' }],
      });
      const box = () =>
        page.evaluate<{ x: number; y: number }>(
          "(() => { const r = document.querySelector('#dmg-live').getBoundingClientRect(); return { x: r.left, y: r.top }; })()",
        );
      const before = await box();

      await page.evaluate(`(() => {
        const head = document.querySelector('.dmg-live-head');
        const at = head.getBoundingClientRect();
        const x = at.left + 5;
        const y = at.top + 5;
        head.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }));
        document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x - 200, clientY: y + 100 }));
        document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x - 200, clientY: y + 100 }));
      })()`);
      const after = await box();
      await click(page, 'fold');
      const folded = await page.evaluate<boolean>(
        "document.querySelector('.dmg-live-body').hidden",
      );
      await click(page, 'fold');

      expect([after.x - before.x, after.y - before.y]).toEqual([-200, 100]);
      expect(folded).toBe(true);
      expect(
        await page.evaluate<boolean>(
          "document.querySelector('.dmg-live-body').hidden",
        ),
      ).toBe(false);

      await page.evaluate("document.querySelector('.dmg-live-note').focus()");
      await page.press('Escape');
      expect(await page.evaluate('kStub.closed')).toBe(false);
      await page.evaluate("document.querySelector('.dmg-live-note').blur()");
      await page.press('Escape');
      expect(await page.evaluate('kStub.closed')).toBe(true);
    },
    SECONDS,
  );

  test(
    'текст бота и кейса с разметкой — в панели только текстом',
    async () => {
      const hostile = '<img src=x onerror="window.xss = 1">';
      const page = await open();
      await embed(page, {
        title: hostile,
        version: 1,
        steps: [{ who: 'anna', say: hostile }],
      });
      await page.evaluate(
        `kStub.onSend = () => kStub.to('anna', ${JSON.stringify(hostile)})`,
      );
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await page.evaluate(`(() => {
        document.querySelector('.dmg-live-note').value = ${JSON.stringify(hostile)};
        document.querySelector('.dmg-live-save').click();
      })()`);

      expect(
        await page.evaluate(
          "document.querySelectorAll('#dmg-live img').length",
        ),
      ).toBe(0);
      expect(await page.evaluate('window.xss')).toBeUndefined();
      expect(
        await page.evaluate("document.querySelector('#dmg-live').textContent"),
      ).toContain(hostile);
      expect(await page.evaluate('dmgLive.report().steps[1].screen')).toBe(
        hostile,
      );
    },
    SECONDS,
  );
  test(
    'кнопка-ссылка в живом месте не нажимается: шаг не прошёл, нажатий нет',
    async () => {
      const page = await open();
      await embed(page, {
        title: 'Ссылка',
        version: 1,
        steps: [
          { who: 'anna', say: '/start' },
          { who: 'anna', press: 'Открыть' },
        ],
      });
      await page.evaluate(
        "kStub.onSend = () => kStub.to('anna', 'Меню', [['Выполнить', '↗Открыть']])",
      );
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');

      await click(page, 'next');
      await until(page, 2, 'failed');

      expect(await page.evaluate('kStub.pressed')).toEqual([]);
      expect(
        await page.evaluate('dmgLive.report().steps[2].error'),
      ).toStartWith(
        'нет кнопки «Открыть» в живом месте Анна; есть: Выполнить, Открыть',
      );
    },
    SECONDS,
  );

  test(
    'шаг часов: своё /clock не ответ — ответ бота «Часы:» засчитан',
    async () => {
      const page = await open();
      await embed(page, {
        title: 'Часы',
        version: 1,
        steps: [{ clock: '+2d', to: 'anna', expect: 'убрана' }],
      });
      await page.evaluate(`kStub.onSend = (text) => {
        if (text !== '/clock +2d') return;
        kStub.to('anna', 'Задача убрана');
        kStub.add('Часы: сдвиг +2 д.');
      }`);
      await ready(page);

      await click(page, 'next');
      await until(page, 1, 'done');

      expect(await page.evaluate('kStub.sent')).toEqual([
        '/persona',
        '/clock +2d',
      ]);
    },
    SECONDS,
  );

  test(
    'открыт другой чат — «Дальше» не действует и называет чат прогона',
    async () => {
      const page = await open();
      await embed(page, {
        title: 'Чат',
        version: 1,
        steps: [{ who: 'anna', say: '/start' }],
      });
      await ready(page);
      await page.evaluate("kStub.open('Группа школы')");

      await click(page, 'next');
      await until(page, 1, 'failed');

      expect(await page.evaluate('kStub.sent')).toEqual(['/persona']);
      expect(await page.evaluate('dmgLive.report().steps[1].error')).toBe(
        'открыт чат «Группа школы», а прогон — в чате «Учебный бот»: вернись в него, действие не выполнено',
      );
    },
    SECONDS,
  );

  test(
    'своё сообщение без класса исходящего — шаг 0 называет селекторы сообщения',
    async () => {
      const page = await open('/?broken=out');
      await embed(page, {
        title: 'Сообщения',
        version: 1,
        steps: [{ who: 'anna', say: '/start' }],
      });

      await click(page, 'ping');
      await until(page, 0, 'failed');

      expect(await page.evaluate('dmgLive.report().steps[0].error')).toBe(
        'разметка сообщений web Telegram сменилась — своего «/persona» в ленте нет: сообщение (.bubble[data-mid]), своё (.is-out), текст (.message)',
      );
    },
    SECONDS,
  );

  test(
    'кнопки под другим классом — неудача шага называет селектор кнопки',
    async () => {
      const page = await open('/?broken=button');
      await embed(page, {
        title: 'Кнопки',
        version: 1,
        steps: [{ who: 'anna', say: '/start', expectBtn: 'Хлеб' }],
      });
      await page.evaluate(
        "kStub.onSend = () => kStub.to('anna', 'Меню', [['Хлеб']])",
      );
      await ready(page);

      await click(page, 'next');
      await until(page, 1, 'failed');

      expect(await page.evaluate('dmgLive.report().steps[1].error')).toBe(
        'разметка web Telegram сменилась — не найдено: кнопка сообщения (.reply-markup-button)',
      );
    },
    SECONDS,
  );

  test(
    'встроили заново посреди шага: прежний прогон снят и не жмёт — кнопку нажимает только новый',
    async () => {
      const chatCase: ChatCase = {
        title: 'Заново',
        version: 1,
        steps: [
          { who: 'anna', say: '/start' },
          { who: 'anna', press: 'Назначить' },
        ],
      };
      const page = await open();
      await embed(page, chatCase);
      await page.evaluate(
        "kStub.onSend = () => { window.card = kStub.to('anna', 'Хлеб', [['Хлеб']]); }",
      );
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await click(page, 'next');
      await page.waitUntil(
        "document.querySelector('.dmg-live-status').textContent === 'Выполняю шаг 2…'",
      );

      await embed(page, chatCase);
      await page.evaluate(
        "kStub.edit(window.card, undefined, [['Назначить']])",
      );
      await ready(page);
      await click(page, 'next');
      await until(page, 2, 'done');

      expect(await page.evaluate('kStub.pressed.length')).toBe(1);
    },
    SECONDS,
  );
});

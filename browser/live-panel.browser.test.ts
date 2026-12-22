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

/** «Весь шаг»: путь — целиком за одно действие панели. */
const walk = (page: BrowserPage) => page.press('Enter', ['Ctrl', 'Alt']);

/** Окно выше headless-ного: панель встаёт в свои 640, и есть куда её двигать. */
const tall = (page: BrowserPage, height = 900) =>
  page.evaluate(`(() => {
    Object.defineProperty(window, 'innerHeight', { value: ${height}, configurable: true });
    dispatchEvent(new Event('resize'));
  })()`);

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
      await page.waitUntil(
        "document.querySelector('.dmg-live-status').textContent === 'Делаю шаг 2 из 3: жду ответа. Кнопки включатся, когда шаг закончится.'",
      );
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
        'dmg-ui/tg-bot/live: разметка web Telegram сменилась — не найдено: поле ввода открытого чата (.chat.active .input-message-input[contenteditable="true"])',
      );
      expect(await disabled(page, 'ping')).toBe(true);
      expect(await disabled(page, 'next')).toBe(true);
      expect(
        await page.evaluate(
          "document.querySelector('.dmg-live-status').textContent",
        ),
      ).toBe(
        'Панель не находит: поле ввода открытого чата. Открыт ли чат с ботом в web.telegram.org/k/? Открой его кликом в списке и встрой заново; не помогло — скажи агенту.',
      );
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
          { who: 'anna', say: 'Хлеб', manual: 'с телефона', expect: 'Создана' },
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
      const unstarted = await disabled(page, 'accept');
      await click(page, 'next');
      await until(page, 2, 'waiting');
      const waiting = await disabled(page, 'accept');
      await click(page, 'accept');
      await until(page, 2, 'accepted');
      expect([unstarted, waiting]).toEqual([true, false]);
      expect(
        await page.evaluate(
          "[...document.querySelectorAll('#dmg-live [data-step]')].map((li) => li.title)",
        ),
      ).toEqual(['✓ пройден', '✓ пройден', '≈ засчитан вручную']);
      expect(
        await page.evaluate(
          "document.querySelector('.dmg-live-status').textContent",
        ),
      ).toBe('Кейс пройден. Скажи агенту «готово» — он заберёт итог.');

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
          label: 'Анна пишет «/start»',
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
      ).toBe('1. Анна пишет «/start»: меню длинное');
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
      await tall(page);
      const box = () =>
        page.evaluate<{ x: number; y: number; h: number }>(
          "(() => { const r = document.querySelector('#dmg-live').getBoundingClientRect(); return { x: r.left, y: r.top, h: r.height }; })()",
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
      // На виду — одна шапка: `hidden` тело само не прячет (у него свой `display`).
      const only = await page.evaluate<boolean>(`(() => {
        const height = (s) => document.querySelector(s).getBoundingClientRect().height;
        return height('.dmg-live-body') === 0 &&
          height('#dmg-live') - height('.dmg-live-head') < 2;
      })()`);
      await click(page, 'fold');
      const opened = await box();

      expect([after.x - before.x, after.y - before.y]).toEqual([-200, 100]);
      expect(folded).toBe(true);
      expect(only).toBe(true);
      expect(opened).toEqual(after);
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
    'у открытого чата две ленты, первая пустая, впереди скрытый чат — читает, пишет и сверяет заголовок только открытый',
    async () => {
      const page = await open('/?k=two-feeds');
      await embed(page, {
        title: 'Две ленты',
        version: 1,
        steps: [
          { who: 'anna', say: '/start', expectBtn: 'Хлеб' },
          { who: 'anna', press: 'Хлеб', expect: 'Карточка' },
        ],
      });
      await page.evaluate(`kStub.onSend = () => kStub.to('anna', 'Меню', [['Хлеб']]);
        kStub.onPress = () => kStub.to('anna', 'Карточка');`);

      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await click(page, 'next');
      await until(page, 2, 'done');

      expect(await page.evaluate('kStub.pressed.length')).toBe(1);
      expect(
        await page.evaluate<string>(
          'JSON.stringify(dmgLive.report().steps.map((s) => s.screen))',
        ),
      ).not.toContain('Скрытый чат');
      expect(await page.evaluate('kStub.leaked')).toEqual([]);
      expect(await page.evaluate('kStub.sent')).toEqual([
        '/persona',
        '/persona anna',
        '/start',
      ]);
    },
    SECONDS,
  );

  test(
    'у чата нет класса открытого — встраивание называет ленту открытого чата',
    async () => {
      const page = await open('/?k=no-active');

      expect(
        await embed(page, {
          title: 'Без открытого',
          version: 1,
          steps: [{ who: 'anna', say: '/start' }],
        }),
      ).toBe(
        'dmg-ui/tg-bot/live: разметка web Telegram сменилась — не найдено: лента открытого чата (.chat.active .bubbles-inner), поле ввода открытого чата (.chat.active .input-message-input[contenteditable="true"]), кнопка отправки открытого чата (.chat.active .btn-send), заголовок открытого чата (.chat.active .chat-info .peer-title)',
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
        "document.querySelector('.dmg-live-status').textContent === 'Делаю шаг 2 из 2. Кнопки включатся, когда шаг закончится.'",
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

describe('панель живого прогона: горячие клавиши и высота', () => {
  /** Свой кейс каждому тесту: записи прогона во вкладке общие для страниц заглушки. */
  const keysCase = (title: string): ChatCase => ({
    title,
    version: 1,
    steps: [
      { who: 'anna', say: '/start', expect: 'Меню' },
      { who: 'anna', say: '/start', expect: 'Меню' },
    ],
  });
  const focusChat = (page: BrowserPage) =>
    page.evaluate("document.querySelector('.input-message-input').focus()");
  const active = (page: BrowserPage) =>
    page.evaluate<string>('document.activeElement?.className ?? ""');

  test(
    'Ctrl+Enter в поле ввода чата: «Бот отвечает?», затем «Дальше»; встроили дважды — обработчик один',
    async () => {
      const page = await open('/?keys=1');
      await page.evaluate(`(() => {
        window.keydowns = 0;
        const add = window.addEventListener.bind(window);
        const remove = window.removeEventListener.bind(window);
        window.addEventListener = (type, ...rest) => {
          if (type === 'keydown') window.keydowns += 1;
          return add(type, ...rest);
        };
        window.removeEventListener = (type, ...rest) => {
          if (type === 'keydown') window.keydowns -= 1;
          return remove(type, ...rest);
        };
      })()`);
      await embed(page, keysCase('Клавиши 1'));
      await embed(page, keysCase('Клавиши 1'));
      expect(await page.evaluate('window.keydowns')).toBe(1);
      await page.evaluate("kStub.onSend = () => kStub.to('anna', 'Меню');");
      await focusChat(page);

      await page.press('Enter', ['Ctrl']);
      await until(page, 0, 'done');
      await page.press('Enter', ['Ctrl']);
      await until(page, 1, 'done');

      expect(await page.evaluate('kStub.sent')).toEqual([
        '/persona',
        '/persona anna',
        '/start',
      ]);
      expect(
        await page.evaluate(
          "document.querySelector('.input-message-input').textContent",
        ),
      ).toBe('');
    },
    SECONDS,
  );

  test(
    'Ctrl+Shift+Enter до «Бот отвечает?» — ничего, в статусе почему',
    async () => {
      const page = await open('/?keys=2');
      await embed(page, keysCase('Клавиши 2'));
      await focusChat(page);

      await page.press('Enter', ['Ctrl', 'Shift']);

      expect(await page.text('.dmg-live-status')).toBe(
        'Сочетание недоступно: сначала «Бот отвечает?».',
      );
      expect(await page.evaluate('kStub.sent')).toEqual([]);
    },
    SECONDS,
  );

  test(
    'Ctrl+Space — в замечание и обратно; Esc в поле — выйти, текст остаётся, чат не закрыт; Ctrl+Enter в поле — сохранить',
    async () => {
      const page = await open('/?keys=3');
      await embed(page, keysCase('Клавиши 3'));
      await page.evaluate("kStub.onSend = () => kStub.to('anna', 'Меню');");
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await focusChat(page);

      await page.press('Space', ['Ctrl']);
      expect(await active(page)).toBe('dmg-live-note');
      await page.press('Space', ['Ctrl']);
      expect(await active(page)).toBe('input-message-input');

      await page.press('Space', ['Ctrl']);
      await page.evaluate(
        "document.querySelector('.dmg-live-note').value = 'Текст мелкий'",
      );
      await page.press('Escape');
      expect(await page.evaluate('kStub.closed')).toBe(false);
      expect(await active(page)).toBe('input-message-input');
      expect(
        await page.evaluate("document.querySelector('.dmg-live-note').value"),
      ).toBe('Текст мелкий');

      await page.press('Space', ['Ctrl']);
      await page.press('Enter', ['Ctrl']);
      expect(
        await page.evaluate(
          'dmgLive.report().notes.map((n) => [n.step, n.comment])',
        ),
      ).toEqual([[1, 'Текст мелкий']]);
      expect(await active(page)).toBe('input-message-input');
    },
    SECONDS,
  );

  /**
   * Синтетический `keydown` в фокусе страницы: дошёл ли он до слушателя
   * страницы и снят ли его исход по умолчанию.
   */
  const key = (page: BrowserPage, init: string) =>
    page.evaluate<{ reached: boolean; prevented: boolean }>(`(() => {
      let reached = false;
      const listen = () => { reached = true; };
      document.addEventListener('keydown', listen);
      const target = document.activeElement ?? document.body;
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...${init} });
      target.dispatchEvent(event);
      document.removeEventListener('keydown', listen);
      return { reached, prevented: event.defaultPrevented };
    })()`);

  test(
    'чужие клавиши идут чату без снятого исхода; свои — нет; после снятия панели — снова чату',
    async () => {
      const page = await open('/?keys=4');
      await embed(page, keysCase('Клавиши 4'));
      await focusChat(page);
      const passes = { reached: true, prevented: false };

      for (const init of [
        "{ key: 'a', code: 'KeyA' }",
        "{ key: 'Enter', code: 'Enter' }",
        "{ key: 'Enter', code: 'Enter', shiftKey: true }",
        "{ key: 'k', code: 'KeyK', ctrlKey: true }",
        "{ key: 'Escape', code: 'Escape' }",
        "{ key: 'ArrowUp', code: 'ArrowUp', altKey: true }",
      ]) {
        expect(await key(page, init)).toEqual(passes);
      }
      for (const init of [
        "{ key: 'Enter', code: 'Enter', ctrlKey: true }",
        "{ key: 'Enter', code: 'Enter', metaKey: true }",
        "{ key: ' ', code: 'Space', ctrlKey: true }",
        "{ key: '.', code: 'Period', ctrlKey: true }",
      ]) {
        expect(await key(page, init)).toEqual({
          reached: false,
          prevented: true,
        });
        await focusChat(page);
      }

      // Идущая отправка клавиши поля чата гасит до конца — и после снятия.
      await page.waitUntil('kStub.sent.length > 0');
      await page.evaluate('dmgLive.unmount()');
      expect(
        await key(page, "{ key: 'Enter', code: 'Enter', ctrlKey: true }"),
      ).toEqual(passes);
    },
    SECONDS,
  );

  test(
    'автоповтор зажатого Ctrl+Shift+Enter не засчитывает шаги подряд; неначатый шаг сочетание не засчитывает',
    async () => {
      const page = await open('/?keys=5');
      const step = { who: 'anna', say: '/start', manual: 'с телефона' };
      await embed(page, {
        title: 'Клавиши 5',
        version: 1,
        steps: [step, step],
      });
      await ready(page);
      await focusChat(page);
      const enter = "{ key: 'Enter', code: 'Enter', ctrlKey: true }";
      const accept =
        "{ key: 'Enter', code: 'Enter', ctrlKey: true, shiftKey: true }";

      await key(page, accept);
      expect(await page.text('.dmg-live-status')).toBe(
        'Сочетание недоступно: шаг ещё не начат — сначала «Дальше».',
      );
      await key(page, enter);
      await until(page, 1, 'waiting');
      await key(page, accept);
      await until(page, 1, 'accepted');
      // Шаг 2 начат: «Засчитать» ему доступно — зажатое его не засчитывает.
      await key(page, enter);
      await until(page, 2, 'waiting');
      for (let i = 0; i < 2; i++) {
        expect(
          await key(
            page,
            "{ key: 'Enter', code: 'Enter', ctrlKey: true, shiftKey: true, repeat: true }",
          ),
        ).toEqual({ reached: false, prevented: true });
      }

      expect(
        await page.evaluate(
          'dmgLive.report().steps.map((s) => s.n + ":" + s.status)',
        ),
      ).toEqual(['0:done', '1:accepted']);
    },
    SECONDS,
  );

  test(
    'каждое сочетание — своим действием: Ctrl+. сворачивает, Alt+↓/↑ в поле — шаг замечания, Ctrl+Alt+Enter — повтор сделанного',
    async () => {
      const page = await open('/?keys=6');
      await embed(page, keysCase('Клавиши 6'));
      await page.evaluate("kStub.onSend = () => kStub.to('anna', 'Меню');");
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await click(page, 'next');
      await until(page, 2, 'done');
      await focusChat(page);

      await key(page, "{ key: '.', code: 'Period', ctrlKey: true }");
      expect(
        await page.evaluate("document.querySelector('.dmg-live-body').hidden"),
      ).toBe(true);
      await key(page, "{ key: '.', code: 'Period', ctrlKey: true }");
      expect(
        await page.evaluate("document.querySelector('.dmg-live-body').hidden"),
      ).toBe(false);

      await key(page, "{ key: ' ', code: 'Space', ctrlKey: true }");
      const step = () =>
        page.evaluate<string>(
          "document.querySelector('.dmg-live-note-step').value",
        );
      expect(await step()).toBe('2');
      await key(page, "{ key: 'ArrowUp', code: 'ArrowUp', altKey: true }");
      expect(await step()).toBe('1');
      await key(page, "{ key: 'ArrowUp', code: 'ArrowUp', altKey: true }");
      expect(await step()).toBe('1');
      await key(page, "{ key: 'ArrowDown', code: 'ArrowDown', altKey: true }");
      expect(await step()).toBe('2');
    },
    SECONDS,
  );

  /** Тянет ручку на `dy` пикселей событиями указателя; отдаёт высоту панели. */
  const pull = (page: BrowserPage, dy: number) =>
    page.evaluate<number>(`(() => {
      const handle = document.querySelector('.dmg-live-resize');
      const y = handle.getBoundingClientRect().top;
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientY: y, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientY: y + ${dy}, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', { clientY: y + ${dy}, bubbles: true }));
      return document.querySelector('#dmg-live').getBoundingClientRect().height;
    })()`);
  const box = (page: BrowserPage) =>
    page.evaluate<number[]>(`(() => {
      const r = document.querySelector('#dmg-live').getBoundingClientRect();
      return [r.left, r.top, r.width, r.height];
    })()`);

  test(
    'нижний край тянет высоту от наименьшей до края окна; встроили заново — то же место и высота; свёрнутая — без ручки',
    async () => {
      const page = await open('/?frame=1');
      await page.evaluate("localStorage.removeItem('dmg-ui/live:panel')");
      await tall(page);
      await embed(page, keysCase('Высота 1'));
      const [, top = 0, width, start = 0] = await box(page);
      const view = await page.evaluate<number>('innerHeight');

      expect(width).toBe(340);
      expect(await pull(page, -40)).toBe(start - 40);
      expect(await pull(page, 5000)).toBe(view - top - 8);
      const least = await pull(page, -5000);
      expect(least).toBeGreaterThan(60);
      expect(least).toBeLessThan(start - 40);
      await pull(page, 100);
      const kept = await box(page);

      await embed(page, keysCase('Высота 1'));
      expect(await box(page)).toEqual(kept);

      await click(page, 'fold');
      expect(
        await page.evaluate(
          "getComputedStyle(document.querySelector('.dmg-live-resize')).display",
        ),
      ).toBe('none');
    },
    SECONDS,
  );

  test(
    'мусор в записи места — панель по умолчанию справа сверху',
    async () => {
      const page = await open('/?frame=2');
      await page.evaluate(
        'localStorage.setItem(\'dmg-ui/live:panel\', \'{"top":"x"\')',
      );
      await tall(page);
      await embed(page, keysCase('Высота 2'));
      const [left = 0, top] = await box(page);
      const width = await page.evaluate<number>('innerWidth');

      expect([left, top]).toEqual([width - 340 - 8, 8]);
    },
    SECONDS,
  );

  test(
    'прежняя клавиатура ещё стоит перед новой — нажимается новая',
    async () => {
      const page = await open('/?k=copy');
      await embed(page, {
        title: 'Две клавиатуры',
        version: 1,
        steps: [
          {
            who: 'anna',
            path: ['/start', 'След.', 'След.'],
            expect: 'Страница 3',
          },
        ],
      });
      await page.evaluate(`(() => {
        let shown = 1;
        kStub.onSend = () => kStub.to('anna', 'Страница 1', [['След.']]);
        kStub.onPress = (mid) => {
          shown += 1;
          kStub.edit(mid, 'Страница ' + shown, [['След.']]);
        };
      })()`);
      await ready(page);

      await walk(page);
      await page.waitUntil(
        `['done', 'failed'].includes(document.querySelector('#dmg-live [data-step="1"]')?.dataset.state)`,
      );

      expect(await page.evaluate('kStub.stale')).toEqual([]);
      expect(await page.evaluate('kStub.pressed.length')).toBe(2);
      expect(await page.evaluate('dmgLive.report().steps[1].status')).toBe(
        'done',
      );
    },
    SECONDS,
  );

  test(
    'снятие кнопок у `/k/`: копия клавиатуры не нажимается — `path` ждёт новый экран',
    async () => {
      const page = await open('/?k=copy');
      await embed(page, {
        title: 'Уход клавиатуры',
        version: 1,
        steps: [
          {
            who: 'anna',
            path: ['/start', 'След.', 'След.'],
            expect: 'Страница 3',
          },
        ],
      });
      await page.evaluate(`(() => {
        let shown = 1;
        kStub.onSend = () => kStub.to('anna', 'Страница 1', [['След.']]);
        kStub.onPress = (mid) => {
          kStub.edit(mid, 'Страница ' + shown + '\\nТвой выбор: След.', []);
          const next = ++shown;
          setTimeout(() => kStub.to('anna', 'Страница ' + next, [['След.']]), 600);
        };
      })()`);
      await ready(page);

      await walk(page);
      await page.waitUntil(
        `['done', 'failed'].includes(document.querySelector('#dmg-live [data-step="1"]')?.dataset.state)`,
      );

      expect(await page.evaluate('kStub.stale')).toEqual([]);
      expect(await page.evaluate('dmgLive.report().steps[1].status')).toBe(
        'done',
      );
    },
    SECONDS,
  );
});

describe('панель живого прогона: вид (R-84)', () => {
  /**
   * Вкладка без сохранённого места панели и с заглушкой по `script`; окно выше
   * headless-ного (600 px): панель встаёт в свои 640.
   */
  const start = async (name: string, chatCase: ChatCase, script = '') => {
    const page = await open(`/?view=${name}`);
    await page.evaluate('localStorage.clear()');
    await tall(page);
    await embed(page, chatCase);
    await page.evaluate(script);
    return page;
  };

  /** Тексты всех совпавших в панели. */
  const texts = (page: BrowserPage, selector: string) =>
    page.evaluate<string[]>(
      `[...document.querySelectorAll('#dmg-live ${selector}')].map((e) => e.textContent)`,
    );
  const text = async (page: BrowserPage, selector: string) =>
    (await texts(page, selector))[0];
  const row = (n: number, selector = '') => `[data-step="${n}"] ${selector}`;
  const status = (page: BrowserPage) => text(page, '.dmg-live-status');
  const says = (page: BrowserPage, words: string) =>
    page.waitUntil(
      `document.querySelector('.dmg-live-status').textContent === ${JSON.stringify(words)}`,
    );
  /** Ход пути: знак состояния и подпись плашки. */
  const hops = (page: BrowserPage, n: number) =>
    page.evaluate<string[]>(
      `[...document.querySelectorAll('#dmg-live [data-step="${n}"] .dmg-live-hop')].map((h) => h.dataset.mark + ' ' + h.textContent + ' | ' + h.title)`,
    );
  /** Следующее нажатие — правкой кнопок первого сообщения. */
  const rows = (page: BrowserPage, label: string) =>
    page.evaluate(
      `kStub.edit(kStub.pressed[0].mid, undefined, [['${label}']])`,
    );

  const pathCase: ChatCase = {
    title: 'Путь',
    version: 1,
    steps: [
      {
        who: 'anna',
        path: ['/start', 'Школа', 'Потоки', 'Поток 2'],
        expectBtn: 'Список',
      },
    ],
  };
  const menu = "kStub.onSend = () => kStub.to('anna', 'Меню', [['Школа']]);";

  test(
    'следующий шаг пути: указатель, плашки, «Ждём в конце пути»; во время пути — «нажатие 2 из 3», нажатое не зелёное; после — «Путь пройден»',
    async () => {
      const page = await start('path', pathCase, menu);
      await ready(page);

      expect(await status(page)).toBe(
        'Впереди шаг 1 из 1: /start и 3 нажатия.',
      );
      expect(await text(page, row(1, '.dmg-live-pointer'))).toBe(
        'Ctrl+Enterнапишет /start',
      );
      expect(await text(page, row(1, '.dmg-live-label'))).toBe(
        '1. Анна идёт до «Поток 2»',
      );
      expect(
        await page.evaluate(
          `document.querySelector('[data-step="1"] .dmg-live-label').title`,
        ),
      ).toBe('Анна идёт: «/start» → «Школа» → «Потоки» → «Поток 2»');
      expect(await hops(page, 1)).toEqual([
        'ahead /start | впереди',
        'ahead Школа | впереди',
        'ahead Потоки | впереди',
        'ahead Поток 2 | впереди',
      ]);
      expect(await texts(page, row(1, '.dmg-live-expect > div'))).toEqual([
        'Ждём в конце пути:',
        '○кнопка «Список»',
      ]);
      expect(
        await page.evaluate(
          "getComputedStyle(document.querySelector('.dmg-live-next')).backgroundColor",
        ),
      ).toBe('rgb(26, 102, 201)');

      await walk(page);
      await says(
        page,
        'Делаю шаг 1 из 1: нажатие 2 из 3. Кнопки включатся, когда шаг закончится.',
      );
      expect(await text(page, row(1, '.dmg-live-now'))).toBe('Идёт сейчас:');
      expect(await texts(page, row(1, '.dmg-live-pointer'))).toEqual([]);
      expect(await hops(page, 1)).toEqual([
        'done › /start | сделано',
        'done › Школа | сделано',
        'now ● Потоки | идёт сейчас',
        'ahead Поток 2 | впереди',
      ]);

      await rows(page, 'Потоки');
      await page.waitUntil('kStub.pressed.length === 2');
      await rows(page, 'Поток 2');
      await page.waitUntil('kStub.pressed.length === 3');
      await rows(page, 'Список');
      await until(page, 1, 'done');

      expect(await texts(page, row(1, '.dmg-live-more > div'))).toEqual([
        'Путь пройден: /start и 3 нажатия',
        'Ждали в конце пути:✓кнопка «Список»',
        'Пришло: «Меню» с этой кнопкой',
      ]);
      expect(await hops(page, 1)).toEqual([]);
    },
    SECONDS,
  );

  test(
    'неудача на нажатии: ✗, подозрение, «Не проверено», «только сверит экран»; без действия — «сделает этот шаг заново:»; засчитанный — ○',
    async () => {
      const page = await start(
        'failed',
        {
          title: 'Неудача',
          version: 1,
          steps: [
            {
              who: 'anna',
              path: ['/start', 'Школа', 'Потоки'],
              expectBtn: 'Список',
            },
            { who: 'anna', press: 'Нет такой', expect: 'Готово' },
            { who: 'anna', say: 'сам', manual: 'с телефона' },
          ],
        },
        menu,
      );
      await ready(page);

      await walk(page);
      await until(page, 1, 'failed');

      expect(await status(page)).toBe(
        'Шаг 1 не сошёлся. «Повторить действие» — путь заново с /start, «Засчитать» — если на экране всё верно.',
      );
      expect(await hops(page, 1)).toEqual([
        'done › /start | сделано',
        'doubt ? Школа | экран не сменился',
        'bad ✗ Потоки | не вышло',
      ]);
      expect(await text(page, row(1, '.dmg-live-pointer'))).toBe(
        'Ctrl+Enterтолько сверит экран',
      );
      expect(await texts(page, row(1, '.dmg-live-more > div'))).toEqual([
        '› /start? Школа✗ Потоки',
        'После «Школа» экран не сменился.',
        'Кнопки «Потоки» на экране нет.',
        'На экране: «Меню»',
        'Не проверено — ждём в конце пути:○кнопка «Список»',
      ]);

      await click(page, 'accept');
      await until(page, 1, 'accepted');
      expect(await texts(page, row(1, '.dmg-live-expect > div'))).toEqual([
        'Не проверено — ждали в конце пути:',
        '○кнопка «Список»',
      ]);
      expect(await hops(page, 1)).toEqual([
        'done › /start | сделано',
        'done › Школа | сделано',
        'ahead Потоки | впереди',
      ]);

      await click(page, 'next');
      await until(page, 2, 'failed');
      expect(await text(page, row(2, '.dmg-live-pointer'))).toBe(
        'Ctrl+Enterсделает этот шаг заново:',
      );

      await click(page, 'accept');
      await until(page, 2, 'accepted');
      expect(await text(page, row(3, '.dmg-live-pointer'))).toBe(
        'Ctrl+Enterсначала нажми, потом делай вручную:',
      );
    },
    SECONDS,
  );

  test(
    'замечание: текст, выбор, фокус и каретка переживают ход шага; клавиша переходит на «Сохранить» и обратно; клик «Дальше» мышью из поля — с первого раза',
    async () => {
      const page = await start(
        'note',
        {
          title: 'Замечание',
          version: 1,
          steps: [
            { who: 'anna', say: '/start' },
            { who: 'anna', path: ['x', 'Школа', 'Потоки'] },
            { who: 'anna', say: 'x' },
          ],
        },
        menu,
      );
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await walk(page);
      await says(
        page,
        'Делаю шаг 2 из 3: нажатие 1 из 2. Кнопки включатся, когда шаг закончится.',
      );
      await page.waitUntil('kStub.pressed.length === 1');
      // Поле пусто и без фокуса — выбор идёт за идущим шагом.
      expect(
        await page.evaluate(
          "[document.querySelector('.dmg-live-note-step').value, document.querySelector('.dmg-live-pin').closest('li').dataset.step]",
        ),
      ).toEqual(['2', '2']);

      await page.evaluate(`(() => {
        window.field = document.querySelector('.dmg-live-note');
        window.list = document.querySelector('.dmg-live-note-step');
        field.focus();
        list.value = '1';
        list.dispatchEvent(new Event('change'));
        field.value = 'длинное меню';
        field.setSelectionRange(3, 3);
      })()`);
      await rows(page, 'Потоки');
      await until(page, 2, 'done');

      expect(
        await page.evaluate(
          `[field === document.querySelector('.dmg-live-note'), list === document.querySelector('.dmg-live-note-step'), document.activeElement === field, field.value, field.selectionStart, list.value, field.placeholder]`,
        ),
      ).toEqual([
        true,
        true,
        true,
        'длинное меню',
        3,
        '1',
        'Замечание к шагу 1',
      ]);
      expect(await texts(page, '.dmg-live-note-step option')).toEqual([
        'К шагу 1. Анна пишет «/start»',
        'К шагу 2. Анна идёт до «Потоки»',
      ]);
      expect(await status(page)).toBe(
        'Пишешь замечание к шагу 1. Шаг 3 подождёт: «Дальше» — мышью или после Esc.',
      );
      const key = async () => [
        await text(page, '.dmg-live-go'),
        await text(page, '.dmg-live-save'),
        await text(page, '.dmg-live-keys'),
        await texts(page, '.dmg-live-pin'),
        await text(page, row(1, '.dmg-live-pin')),
      ];
      expect(await key()).toEqual([
        'Дальше',
        'Сохранить замечание · Ctrl+Enter',
        'Ctrl+Enter — сохранить · Esc — выйти из поля · Alt+↑/↓ — другой шаг',
        ['✎ замечание запишется сюда'],
        '✎ замечание запишется сюда',
      ]);

      await page.evaluate('field.blur()');
      expect(await key()).toEqual([
        'Ctrl+Enter',
        'Сохранить замечание',
        'Ctrl+Enter — дальше · Ctrl+Alt+Enter — весь шаг · Ctrl+Space — замечание · Ctrl+Shift+Enter — засчитать · Ctrl+Alt+Shift+Enter — повторить · Ctrl+. — свернуть',
        ['✎'],
        '✎',
      ]);
      expect(await page.evaluate('list.value')).toBe('1');
      expect(
        await page.evaluate(
          `['fold', 'ping', 'next', 'all', 'accept', 'repeat', 'save'].filter((part) => document.querySelector('.dmg-live-' + part).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })))`,
        ),
      ).toEqual([]);

      await page.evaluate('field.focus()');
      await page.mouseClick('.dmg-live-next');
      await until(page, 3, 'done');

      expect(await page.evaluate('document.activeElement === field')).toBe(
        false,
      );
      await click(page, 'save');
      expect(await texts(page, '.dmg-live-notes li')).toEqual([
        '1. Анна пишет «/start»: длинное меню',
      ]);
      expect(await page.evaluate('[field.value, list.value]')).toEqual([
        '',
        '3',
      ]);
    },
    SECONDS,
  );

  /** Тянет ручку по селектору на `dy`; отдаёт высоты области замечаний и списка. */
  const drag = (page: BrowserPage, part: string, dy: number) =>
    page.evaluate<number[]>(`(() => {
      const handle = document.querySelector('.dmg-live-${part}');
      const y = handle.getBoundingClientRect().top;
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientY: y, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientY: y + ${dy}, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', { clientY: y + ${dy}, bubbles: true }));
      return ['pane', 'steps'].map((p) => document.querySelector('.dmg-live-' + p).offsetHeight);
    })()`);
  const sizes = (page: BrowserPage) =>
    page.evaluate<number[]>(
      "['pane', 'steps'].map((p) => document.querySelector('.dmg-live-' + p).offsetHeight)",
    );
  const short: ChatCase = {
    title: 'Ползунок',
    version: 1,
    steps: [{ who: 'anna', say: '/start' }],
  };

  test(
    'ползунок: тяга и пределы, желаемое переживает встраивание и тесноту; ход шага его не двигает; окно 400 px — кнопки доступны',
    async () => {
      const page = await start('split', short, menu);
      const [pane = 0, list = 0] = await sizes(page);
      const room = pane + list;

      expect(pane).toBe(198);
      // Список по умолчанию — не в одну строку.
      expect(
        await page.evaluate<number>(
          "document.querySelector('.dmg-live-notes').offsetHeight",
        ),
      ).toBeGreaterThanOrEqual(80);
      expect(await drag(page, 'split', -40)).toEqual([238, room - 238]);
      expect(await drag(page, 'split', -5000)).toEqual([room - 90, 90]);
      expect(await drag(page, 'split', 5000)).toEqual([148, room - 148]);
      await drag(page, 'split', -40);

      await embed(page, short);
      await page.evaluate(menu);
      expect((await sizes(page))[0]).toBe(188);
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      expect((await sizes(page))[0]).toBe(188);

      expect(await drag(page, 'resize', -5000)).toEqual([148, 90]);
      expect((await drag(page, 'resize', 5000))[0]).toBe(188);

      await tall(page, 400);
      expect(await sizes(page)).toEqual([148, 90]);
      expect(
        await page.evaluate(`(() => {
          const panel = document.querySelector('#dmg-live').getBoundingClientRect();
          const visible = ['ping', 'next', 'all', 'accept', 'repeat', 'fold'].every((p) => {
            const box = document.querySelector('.dmg-live-' + p).getBoundingClientRect();
            return box.top >= panel.top && box.bottom <= panel.bottom;
          });
          return [panel.height <= 400, visible];
        })()`),
      ).toEqual([true, true]);
    },
    SECONDS,
  );

  /** Строка `n` целиком в видимой части списка. */
  const seen = (page: BrowserPage, n: number) =>
    page.evaluate<boolean>(`(() => {
      const list = document.querySelector('.dmg-live-steps').getBoundingClientRect();
      const row = document.querySelector('[data-step="${n}"]').getBoundingClientRect();
      return row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
    })()`);
  const scrolled = (page: BrowserPage) =>
    page.evaluate<number>(
      "document.querySelector('.dmg-live-steps').scrollTop",
    );

  test(
    'прокрутка: текущий виден целиком; прокрученный руками список перерисовка хода не дёргает; пишется замечание — предыдущий сверху',
    async () => {
      const say = { who: 'anna', say: 'x' };
      const page = await start(
        'scroll',
        {
          title: 'Прокрутка',
          version: 1,
          steps: [
            ...Array.from({ length: 14 }, () => say),
            { who: 'anna', path: ['/start', 'Школа', 'Потоки'] },
            ...Array.from({ length: 12 }, () => say),
          ],
        },
        menu,
      );
      // Область замечаний по умолчанию выше: предыдущему с текущим нужна панель повыше.
      await drag(page, 'resize', 100);
      await ready(page);
      for (let n = 1; n <= 14; n += 1) {
        await click(page, 'next');
        await until(page, n, 'done');
      }

      expect(await seen(page, 15)).toBe(true);
      expect(await seen(page, 14)).toBe(true);

      await walk(page);
      await says(
        page,
        'Делаю шаг 15 из 27: нажатие 1 из 2. Кнопки включатся, когда шаг закончится.',
      );
      await page.waitUntil('kStub.pressed.length === 1');
      expect(await seen(page, 15)).toBe(true);
      await page.evaluate(
        "document.querySelector('.dmg-live-steps').scrollTop = 0",
      );
      await rows(page, 'Потоки');
      await says(
        page,
        'Делаю шаг 15 из 27: жду ответа. Кнопки включатся, когда шаг закончится.',
      );
      expect(await scrolled(page)).toBe(0);
      await until(page, 15, 'done');
      expect(await seen(page, 16)).toBe(true);

      await page.evaluate("document.querySelector('.dmg-live-note').focus()");
      expect(
        await page.evaluate<number>(`(() => {
          const list = document.querySelector('.dmg-live-steps').getBoundingClientRect();
          return Math.round(document.querySelector('[data-step="15"]').getBoundingClientRect().top - list.top);
        })()`),
      ).toBeLessThanOrEqual(4);
    },
    SECONDS,
  );

  test(
    'клик по пройденному раскрывает и сворачивает; последний пройденный раскрыт сам; текст бота с разметкой — буквально',
    async () => {
      const page = await start(
        'open',
        {
          title: 'Раскрытие',
          version: 1,
          steps: [
            { who: 'anna', say: 'a' },
            { who: 'anna', say: 'b' },
            { who: 'anna', say: 'c' },
          ],
        },
        "kStub.onSend = () => kStub.to('anna', '<b>x</b>');",
      );
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'done');
      await click(page, 'next');
      await until(page, 2, 'done');
      const open = () =>
        page.evaluate<string[]>(
          '[...document.querySelectorAll(\'#dmg-live [data-open="true"]\')].map((li) => li.dataset.step)',
        );
      const tap = (n: number) =>
        page.evaluate(
          `document.querySelector('[data-step="${n}"] .dmg-live-line').click()`,
        );

      expect(await open()).toEqual(['2', '3']);
      await tap(1);
      expect(await open()).toEqual(['1', '2', '3']);
      expect(await text(page, row(1, '.dmg-live-came'))).toBe(
        'Пришло: «<b>x</b>»',
      );
      expect(await texts(page, 'b:not(.dmg-live-title)')).toEqual([]);
      expect(await text(page, row(1, '.dmg-live-expect'))).toBe(
        'Бот ответил. Чего ждать, кейс не говорит — сверь экран сам.',
      );
      await tap(1);
      await tap(2);
      await tap(3);
      expect(await open()).toEqual(['3']);
      expect(await status(page)).toBe('Шаг 2 прошёл. Впереди шаг 3 из 3.');
    },
    SECONDS,
  );
});

describe('панель живого прогона: неудача, замечание, фокус', () => {
  /** Вкладка без сохранённого, панель во всю высоту, заглушка по `script`. */
  const start = async (name: string, chatCase: ChatCase, script = '') => {
    const page = await open(`/?fix=${name}`);
    await page.evaluate(`(() => {
      localStorage.clear();
      Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    })()`);
    await embed(page, chatCase);
    await page.evaluate(script);
    await ready(page);
    return page;
  };
  const texts = (page: BrowserPage, selector: string) =>
    page.evaluate<string[]>(
      `[...document.querySelectorAll('#dmg-live ${selector}')].map((e) => e.textContent)`,
    );
  const status = async (page: BrowserPage) =>
    (await texts(page, '.dmg-live-status'))[0];
  const card = (page: BrowserPage, n: number) =>
    page.evaluate<string[]>(
      `(() => { const li = document.querySelector('#dmg-live [data-step="${n}"]'); return [li.dataset.state, li.title, li.querySelector('.dmg-live-sign').textContent]; })()`,
    );
  const menu = "kStub.onSend = () => kStub.to('anna', 'Меню', [['Школа']]);";

  test(
    'ручной шаг: впереди — «сначала нажми»; не сошёлся — карточка неудачная; повтор — «идёт»',
    async () => {
      const page = await start(
        'manual',
        {
          title: 'Вручную',
          version: 1,
          steps: [
            {
              who: 'anna',
              say: 'сам',
              manual: 'с телефона',
              expect: 'Создана',
            },
          ],
        },
        "kStub.to('anna', 'Старый экран')",
      );
      const pointer = () => texts(page, '[data-step="1"] .dmg-live-pointer');

      expect(await pointer()).toEqual([
        'Ctrl+Enterсначала нажми, потом делай вручную:',
      ]);
      await click(page, 'next');
      await until(page, 1, 'waiting');
      expect(await pointer()).toEqual([
        'Ctrl+Enterсверит, когда сделаешь вручную',
      ]);
      await click(page, 'next');
      await until(page, 1, 'failed');

      expect(await card(page, 1)).toEqual(['failed', '✗ не сошёлся', '✗']);
      expect(await pointer()).toEqual(['Ctrl+Enterтолько сверит экран']);
      expect(await texts(page, '[data-step="1"] .dmg-live-more > div')).toEqual(
        [
          'Сделай вручную: с телефона',
          'На экране: «Старый экран»',
          'Ждём:✗текст «Создана»',
        ],
      );
      expect(await status(page)).toBe(
        'Шаг 1 не сошёлся. «Дальше» — сверить ещё раз, «Повторить действие» — сделать вручную заново, «Засчитать» — если на экране всё верно.',
      );

      await click(page, 'next');
      expect((await card(page, 1)).slice(0, 2)).toEqual(['running', '▶ идёт']);
      expect(await texts(page, '[data-step="1"] .dmg-live-now')).toEqual([
        'Идёт сейчас:',
      ]);
      await until(page, 1, 'failed');
    },
    SECONDS,
  );

  test(
    'путь прерван и сошёлся сверкой, бот промолчал — панель не говорит о несделанном',
    async () => {
      const page = await start(
        'torn',
        {
          title: 'Прерванный путь',
          version: 1,
          steps: [
            {
              who: 'anna',
              path: ['/start', 'Школа', 'Нет'],
              expectBtn: 'Школа',
            },
          ],
        },
        menu,
      );
      await walk(page);
      await until(page, 1, 'failed');
      await click(page, 'next');
      await until(page, 1, 'done');

      expect(await texts(page, '[data-step="1"] .dmg-live-more > div')).toEqual(
        [
          'Панель дошла до «Школа», дальше только сверила экран.',
          'Ждали:✓кнопка «Школа»',
          'На экране: «Меню»',
        ],
      );
    },
    SECONDS,
  );

  test(
    'действие не сделано — статус зовёт «Дальше», а не выключенную кнопку',
    async () => {
      const page = await start('room', {
        title: 'Не сделано',
        version: 1,
        steps: [{ who: 'anna', say: '/start' }],
      });
      await page.evaluate("kStub.open('Группа школы')");

      await click(page, 'next');
      await until(page, 1, 'failed');

      expect(await disabled(page, 'repeat')).toBe(true);
      expect(await status(page)).toBe(
        'Шаг 1 не сошёлся. «Дальше» — сделать заново, «Засчитать» — если на экране всё верно.',
      );
    },
    SECONDS,
  );

  const two: ChatCase = {
    title: 'Поле',
    version: 1,
    steps: [
      { who: 'anna', say: '/start' },
      { who: 'anna', path: ['x', 'Школа'] },
    ],
  };

  test(
    'растянутое поле замечания держит высоту при фокусе, уходе и сохранении',
    async () => {
      const page = await start('height', two);

      expect(
        await page.evaluate(`(() => {
          const field = document.querySelector('.dmg-live-note');
          const seen = [];
          field.style.height = '150px';
          field.focus();
          seen.push(field.style.height);
          field.blur();
          seen.push(field.style.height);
          field.focus();
          field.style.height = '170px';
          field.value = 'крупно';
          document.querySelector('.dmg-live-save').click();
          seen.push(field.style.height);
          field.blur();
          seen.push(field.style.height);
          return seen;
        })()`),
      ).toEqual(['150px', '150px', '170px', '170px']);
    },
    SECONDS,
  );

  test(
    'выбор шага замечания держится, пока фокус в списке; начатый текст — Ctrl+Space шаг не меняет',
    async () => {
      const page = await start('select', two, menu);
      const chosen = () =>
        page.evaluate<string>(
          "document.querySelector('.dmg-live-note-step').value",
        );
      await click(page, 'next');
      await until(page, 1, 'done');
      await walk(page);
      await page.waitUntil(
        "document.querySelector('.dmg-live-note-step').value === '2'",
      );
      await page.evaluate(`(() => {
        const list = document.querySelector('.dmg-live-note-step');
        list.focus();
        list.value = '1';
        list.dispatchEvent(new Event('change'));
      })()`);
      await until(page, 2, 'done');
      expect(await chosen()).toBe('1');

      await page.evaluate(`(() => {
        document.querySelector('.dmg-live-note').value = 'начато';
        document.querySelector('.input-message-input').focus();
      })()`);
      await page.press('Space', ['Ctrl']);
      expect(await page.evaluate('document.activeElement.className')).toBe(
        'dmg-live-note',
      );
      expect(await chosen()).toBe('1');
    },
    SECONDS,
  );

  test(
    'отправка в чат возвращает фокус в поле замечания',
    async () => {
      const page = await start('focus', two, menu);

      await click(page, 'next');
      await page.evaluate("document.querySelector('.dmg-live-note').focus()");
      await until(page, 1, 'done');

      expect(await page.evaluate('kStub.sent')).toContain('/start');
      expect(await page.evaluate('document.activeElement.className')).toBe(
        'dmg-live-note',
      );
    },
    SECONDS,
  );

  const byHand: ChatCase = {
    title: 'Вручную',
    version: 2,
    steps: [
      { who: 'anna', say: 'сам', manual: 'с телефона', expect: 'Создана' },
    ],
  };
  const pointer = (page: BrowserPage) =>
    texts(page, '[data-step="1"] .dmg-live-pointer');
  const awaiting = ['Ctrl+Enterсверит, когда сделаешь вручную'] as const;
  const doIt =
    'Сделай вручную: с телефона — на своём устройстве или в другой вкладке, не здесь; затем «Дальше».';

  test(
    'ручной шаг: новое ожидание — после «Повторить действие» и после неудачи в чужом чате — неудачным не показано',
    async () => {
      const page = await start('again', byHand);
      await click(page, 'next');
      await until(page, 1, 'waiting');
      await click(page, 'next');
      await until(page, 1, 'failed');

      await click(page, 'repeat');
      await until(page, 1, 'waiting');

      expect(await pointer(page)).toEqual([...awaiting]);
      expect(await status(page)).toBe(doIt);
      expect(await page.evaluate('dmgLive.report().steps.at(-1).status')).toBe(
        'failed',
      );

      await page.evaluate('localStorage.clear()');
      await embed(page, byHand);
      await ready(page);
      await page.evaluate("kStub.open('Группа школы')");
      await click(page, 'next');
      await until(page, 1, 'failed');
      await page.evaluate("kStub.open('Учебный бот')");
      await click(page, 'next');
      await until(page, 1, 'waiting');
      expect(await status(page)).toBe(doIt);
    },
    SECONDS,
  );

  test(
    'ручной шаг после перезагрузки: без сверки — как ждущий; после несошедшейся инструкция в карточке',
    async () => {
      const page = await start('reload', byHand);
      const reload = async () => {
        await page.goto(`${origin}/?fix=reload`);
        await embed(page, byHand);
        await ready(page);
      };
      await click(page, 'next');
      await until(page, 1, 'waiting');

      await reload();

      expect(await pointer(page)).toEqual([...awaiting]);
      expect(await status(page)).toBe(doIt);

      await click(page, 'next');
      await until(page, 1, 'failed');
      await reload();

      expect(await texts(page, '[data-step="1"] .dmg-live-manual')).toEqual([
        'Сделай вручную: с телефона',
      ]);
      expect(await pointer(page)).toEqual(['Ctrl+Enterтолько сверит экран']);
    },
    SECONDS,
  );

  test(
    'отправка в чат для панели незаметна: выбор шага пустого замечания и прокрутка списка прежние',
    async () => {
      const say = (who: string, text: string) => ({ who, say: text });
      const page = await start(
        'lent',
        {
          title: 'Незаметно',
          version: 1,
          steps: [say('anna', 'a'), say('anna', 'b'), say('boris', 'c')],
        },
        "kStub.onSend = (t) => { if (t !== 'c') kStub.to('anna', t); }",
      );
      await click(page, 'next');
      await until(page, 1, 'done');
      await click(page, 'next');
      await until(page, 2, 'done');
      await page.evaluate(`(() => {
        Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true });
        dispatchEvent(new Event('resize'));
        document.querySelector('.dmg-live-next').click();
        document.querySelector('.dmg-live-note').focus();
        const list = document.querySelector('.dmg-live-note-step');
        list.value = '1';
        list.dispatchEvent(new Event('change'));
        document.querySelector('.dmg-live-steps').scrollTop = 0;
      })()`);

      await page.waitUntil("kStub.sent.includes('c')");
      const during = await page.evaluate(`[
        document.querySelector('.dmg-live-steps').scrollTop,
        document.querySelector('.dmg-live-note-step').value,
        document.querySelector('.dmg-live-note').placeholder,
        document.activeElement.className,
      ]`);
      await page.evaluate("kStub.to('boris', 'ok')");
      await until(page, 3, 'done');

      expect(during).toEqual([0, '1', 'Замечание к шагу 1', 'dmg-live-note']);
    },
    SECONDS,
  );
});

describe('панель живого прогона: путь по одному нажатию', () => {
  /** Вкладка без сохранённого, панель во всю высоту, заглушка по `script`. */
  const start = async (name: string, chatCase: ChatCase, script = '') => {
    const page = await open(`/?one=${name}`);
    await page.evaluate(`(() => {
      localStorage.clear();
      Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    })()`);
    await embed(page, chatCase);
    await page.evaluate(script);
    await ready(page);
    return page;
  };
  /** Бот пути: каждое действие — новый экран со следующей кнопкой. */
  const bot = `(() => {
    kStub.onSend = () => kStub.to('anna', 'Меню', [['Школа']]);
    kStub.onPress = (_id, label) => {
      if (label === 'Школа') kStub.to('anna', 'Школа', [['Потоки']]);
      else kStub.to('anna', 'Потоки', [['Список']]);
    };
  })()`;
  const chatCase = (title: string): ChatCase => ({
    title,
    version: 1,
    steps: [
      {
        who: 'anna',
        path: ['/start', 'Школа', 'Потоки'],
        expectBtn: 'Список',
      },
      { who: 'anna', say: 'дальше' },
    ],
  });
  const pressed = (page: BrowserPage) =>
    page.evaluate<string[]>('kStub.pressed.map((p) => p.label)');

  test(
    'три сочетания: Ctrl+Enter — одно действие и пауза, Ctrl+Alt+Shift+Enter — путь заново, Ctrl+Alt+Enter — остаток разом',
    async () => {
      const page = await start('keys', chatCase('Сочетания'), bot);

      await page.press('Enter', ['Ctrl']);
      await until(page, 1, 'paused');
      expect(await pressed(page)).toEqual([]);
      await page.press('Enter', ['Ctrl']);
      await page.waitUntil('kStub.pressed.length === 1');
      await until(page, 1, 'paused');

      await page.press('Enter', ['Ctrl', 'Alt', 'Shift']);
      await page.waitUntil(
        "kStub.sent.filter((t) => t === '/start').length === 2",
      );
      await until(page, 1, 'paused');
      expect(await pressed(page)).toEqual(['Школа']);

      await page.press('Enter', ['Ctrl', 'Alt']);
      await until(page, 1, 'done');
      expect(await pressed(page)).toEqual(['Школа', 'Школа', 'Потоки']);
    },
    SECONDS,
  );

  /** Нажимает «/», пока не выполнится `done`; сколько нажато. */
  const typeUntil = async (page: BrowserPage, done: string) => {
    let typed = 0;
    while (!(await page.evaluate<boolean>(done))) {
      await page.press('Slash');
      typed += 1;
    }
    return typed;
  };

  test(
    'набор в замечание во время отправки остаётся в замечании, боту уходит только своё',
    async () => {
      const page = await start('note', chatCase('Набор в замечание'), bot);

      // Клик «Дальше» из поля его бы покинул: сперва шаг, следом — в замечание.
      await page.evaluate(`(() => {
        document.querySelector('.dmg-live-next').click();
        document.querySelector('.dmg-live-note').focus();
      })()`);
      const typed = await typeUntil(page, "kStub.sent.includes('/start')");

      expect(typed).toBeGreaterThan(5);
      expect(
        await page.evaluate("document.querySelector('.dmg-live-note').value"),
      ).toBe('/'.repeat(typed));
      expect(await page.evaluate('kStub.sent')).toEqual([
        '/persona',
        '/persona anna',
        '/start',
      ]);
      expect(
        await page.evaluate(
          "document.querySelector('.input-message-input').textContent",
        ),
      ).toBe('');
    },
    SECONDS,
  );

  test(
    'набор в поле чата во время отправки к отправке не примешивается',
    async () => {
      const page = await start('chat', chatCase('Набор в чат'), bot);
      await page.evaluate(
        "document.querySelector('.input-message-input').focus()",
      );

      await page.press('Enter', ['Ctrl']);
      for (const text of ['/persona anna', '/start']) {
        await page.waitUntil(
          `document.querySelector('.input-message-input').textContent === ${JSON.stringify(text)}`,
        );
        await page.press('Slash');
        await page.press('Space');
        await page.press('Slash');
        expect(
          await page.evaluate(
            "document.querySelector('.input-message-input').textContent",
          ),
        ).toBe(text);
        await page.waitUntil(`kStub.sent.at(-1) === ${JSON.stringify(text)}`);
      }

      expect(await page.evaluate('kStub.sent')).toEqual([
        '/persona',
        '/persona anna',
        '/start',
      ]);
    },
    SECONDS,
  );
});

describe('панель живого прогона: пауза пути и замечания на виду', () => {
  /** Вкладка без сохранённого, панель во всю высоту, заглушка по `script`. */
  const start = async (name: string, chatCase: ChatCase, script = '') => {
    const page = await open(`/?pause=${name}`);
    await page.evaluate(`(() => {
      localStorage.clear();
      Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    })()`);
    await embed(page, chatCase);
    await page.evaluate(script);
    await ready(page);
    return page;
  };
  const bot = `(() => {
    kStub.onSend = () => kStub.to('anna', 'Меню', [['Школа']]);
    kStub.onPress = (_id, label) => {
      if (label === 'Школа') kStub.to('anna', 'Курсы', [['Потоки']]);
      else kStub.to('anna', 'Потоки курсов', [['Список']]);
    };
  })()`;
  const chatCase = (title: string): ChatCase => ({
    title,
    version: 1,
    steps: [
      {
        who: 'anna',
        path: ['/start', 'Школа', 'Потоки'],
        expectBtn: 'Список',
      },
    ],
  });
  const texts = (page: BrowserPage, selector: string) =>
    page.evaluate<string[]>(
      `[...document.querySelectorAll('#dmg-live ${selector}')].map((e) => e.textContent)`,
    );
  const text = async (page: BrowserPage, selector: string) =>
    (await texts(page, selector))[0];
  const hops = (page: BrowserPage) =>
    page.evaluate<string[]>(
      "[...document.querySelectorAll('#dmg-live .dmg-live-hop')].map((h) => h.dataset.mark + ' ' + h.textContent + ' | ' + h.title)",
    );
  const paused = async (page: BrowserPage) => {
    await click(page, 'next');
    await until(page, 1, 'paused');
  };

  test(
    'пауза: указатель двумя строками, плашка следующего пунктиром, «На экране», статус; «Засчитать» выключено, «Весь шаг» проходит остаток',
    async () => {
      const page = await start('card', chatCase('Пауза'), bot);

      expect(await texts(page, '.dmg-live-pointer')).toEqual([
        'Ctrl+Enterнапишет /start',
        'Ctrl+Alt+Enterпройдёт весь путь',
      ]);
      expect(
        await page.evaluate(
          "(() => { const b = document.querySelector('.dmg-live-all'); return [b.previousElementSibling.className, b.textContent, b.title]; })()",
        ),
      ).toEqual(['dmg-live-next', 'Весь шаг', 'Ctrl+Alt+Enter']);
      await paused(page);
      await paused(page);

      expect(await texts(page, '.dmg-live-pointer')).toEqual([
        'Ctrl+Enterнажмёт «Потоки»',
      ]);
      expect(await disabled(page, 'all')).toBe(true);
      expect(await disabled(page, 'accept')).toBe(true);
      expect(await disabled(page, 'repeat')).toBe(false);
      expect(await hops(page)).toEqual([
        'done › /start | сделано',
        'done › Школа | сделано',
        'next Потоки | следующее',
      ]);
      expect(await text(page, '[data-step="1"] .dmg-live-came')).toBe(
        'На экране: «Курсы»',
      );
      expect(await text(page, '.dmg-live-status')).toBe(
        'Пауза в шаге 1 из 1: сделано /start и 1 из 2 нажатий. Посмотри экран.',
      );

      await click(page, 'repeat');
      await until(page, 1, 'paused');
      expect(await texts(page, '.dmg-live-pointer')).toEqual([
        'Ctrl+Enterнажмёт «Школа»',
        'Ctrl+Alt+Enterпройдёт остаток пути',
      ]);
      await click(page, 'all');
      await until(page, 1, 'done');
      expect(await disabled(page, 'all')).toBe(true);
    },
    SECONDS,
  );

  test(
    'бот не ответил — плашка «?» и «экран не сменился»; чужой чат на паузе — неудача с пунктиром и путём дальше',
    async () => {
      const page = await start('stalled', chatCase('Молчит'));
      await paused(page);

      expect(await hops(page)).toEqual([
        'doubt ? /start | экран не сменился',
        'next Школа | следующее',
        'ahead Потоки | впереди',
      ]);
      expect(await text(page, '.dmg-live-doubt')).toBe(
        'После «/start» экран не сменился.',
      );

      await page.evaluate("kStub.open('Группа школы')");
      await click(page, 'next');
      await until(page, 1, 'failed');

      expect((await hops(page))[1]).toBe('next Школа | следующее');
      expect(await text(page, '.dmg-live-status')).toBe(
        'Шаг 1 не сошёлся. «Дальше» — продолжить путь после «/start», «Повторить действие» — путь заново с /start.',
      );
    },
    SECONDS,
  );

  test(
    'перезагрузка на паузе: путь и статус до «Бот отвечает?»',
    async () => {
      const chat = chatCase('Перезагрузка');
      const page = await start('reload', chat, bot);
      await paused(page);
      await page.goto(`${origin}/?pause=reload`);
      await embed(page, chat);

      expect(await text(page, '.dmg-live-status')).toBe(
        'Вкладка перезагружена. Нажми «Бот отвечает?»: путь продолжится после «/start».',
      );
      expect((await hops(page))[1]).toBe('next Школа | следующее');
    },
    SECONDS,
  );

  test(
    'замечание на паузе называет действие и держит свой экран, пока путь идёт дальше',
    async () => {
      const page = await start('note', chatCase('Замечание на паузе'), bot);
      await paused(page);
      await paused(page);
      await page.evaluate("document.querySelector('.dmg-live-note').focus()");

      expect(await text(page, '.dmg-live-note-step option')).toBe(
        'К шагу 1, после «Школа». Анна идёт до «Потоки»',
      );
      expect(
        await page.evaluate(
          "document.querySelector('.dmg-live-note').placeholder",
        ),
      ).toBe('Замечание к шагу 1, после «Школа»');
      expect(await text(page, '.dmg-live-status')).toBe(
        'Пишешь замечание к шагу 1, после «Школа». Шаг 1 подождёт: «Дальше» — мышью или после Esc.',
      );
      expect(await texts(page, '.dmg-live-pointer')).toEqual([
        'Дальшенажмёт «Потоки»',
      ]);

      await page.press('Slash');
      await page.mouseClick('.dmg-live-next');
      await until(page, 1, 'done');
      await click(page, 'save');

      expect(await page.evaluate('dmgLive.report().notes')).toEqual([
        {
          step: 1,
          label: 'Анна идёт: «/start» → «Школа» → «Потоки»',
          who: 'anna',
          after: 'Школа',
          screen: 'Курсы',
          buttons: ['Потоки'],
          comment: '/',
        },
      ]);
      expect(await texts(page, '.dmg-live-notes li')).toEqual([
        'шаг 1, после «Школа»: /',
      ]);
    },
    SECONDS,
  );

  /** Двадцать замечаний кнопкой «Сохранить». */
  const many = `(() => {
    const note = document.querySelector('.dmg-live-note');
    for (let i = 1; i <= 20; i += 1) {
      note.value = 'замечание номер ' + i;
      document.querySelector('.dmg-live-save').click();
    }
  })()`;
  /** Поле, «Сохранить» и список целиком в видимой части тела панели. */
  const inView = (page: BrowserPage) =>
    page.evaluate<boolean[]>(`(() => {
      const body = document.querySelector('.dmg-live-body').getBoundingClientRect();
      return ['note', 'save', 'notes'].map((part) => {
        const box = document.querySelector('.dmg-live-' + part).getBoundingClientRect();
        return box.height > 0 && box.top >= body.top && box.bottom <= body.bottom + 0.5;
      });
    })()`);
  const scrolls = (page: BrowserPage) =>
    page.evaluate<boolean[]>(
      "['body', 'pane', 'notes'].map((p) => { const e = document.querySelector('.dmg-live-' + p); return e.scrollHeight > e.clientHeight + 1; })",
    );
  const pull = (page: BrowserPage, part: string, dy: number) =>
    page.evaluate(`(() => {
      const handle = document.querySelector('.dmg-live-${part}');
      const y = handle.getBoundingClientRect().top;
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientY: y, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientY: y + ${dy}, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', { clientY: y + ${dy}, bubbles: true }));
    })()`);

  test(
    'двадцать замечаний при наименьшей высоте: прокручен только список, поле и «Сохранить» на виду, список — у сохранённого',
    async () => {
      const page = await start('many', chatCase('Двадцать'), bot);
      await pull(page, 'resize', -5000);
      await page.evaluate(many);

      expect(await inView(page)).toEqual([true, true, true]);
      expect(await scrolls(page)).toEqual([false, false, true]);
      expect(
        await page.evaluate(
          "(() => { const e = document.querySelector('.dmg-live-notes'); return [e.clientHeight >= 34, e.scrollTop + e.clientHeight >= e.scrollHeight - 1, e.tabIndex, e.getAttribute('aria-label')]; })()",
        ),
      ).toEqual([true, true, 0, 'Замечания']);
    },
    SECONDS,
  );

  test(
    'растянутое до предела поле не прячет список',
    async () => {
      const page = await start('field', chatCase('Поле'), bot);
      await page.evaluate(many);
      await pull(page, 'resize', -5000);
      await page.evaluate(
        "document.querySelector('.dmg-live-note').style.height = '900px'",
      );

      expect(await inView(page)).toEqual([true, true, true]);
      expect(
        await page.evaluate(
          "['note', 'notes'].map((p) => document.querySelector('.dmg-live-' + p).offsetHeight >= (p === 'note' ? 56 : 34))",
        ),
      ).toEqual([true, true]);
    },
    SECONDS,
  );
});

describe('панель живого прогона: замечание, высота и пауза на живом чате', () => {
  /** Вкладка без сохранённого, панель во всю высоту, заглушка по `script`. */
  const start = async (name: string, chatCase: ChatCase, script = '') => {
    const page = await open(`/?live=${name}`);
    await page.evaluate(`(() => {
      localStorage.clear();
      Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    })()`);
    await embed(page, chatCase);
    await page.evaluate(script);
    await ready(page);
    return page;
  };
  /** Бот отвечает через 0,8 с. */
  const slow = `(() => {
    kStub.onSend = () => setTimeout(() => kStub.to('anna', 'Меню', [['Школа']]), 800);
    kStub.onPress = () => setTimeout(() => kStub.to('anna', 'Курсы', [['Потоки']]), 800);
  })()`;
  const chatCase = (title: string): ChatCase => ({
    title,
    version: 1,
    steps: [
      { who: 'anna', path: ['/start', 'Школа', 'Потоки'] },
      { who: 'anna', say: 'x' },
    ],
  });
  /** Нажать `part` и сразу уйти в пустое поле замечания. */
  const thenNote = (page: BrowserPage, part: string) =>
    page.evaluate(`(() => {
      document.querySelector('.dmg-live-${part}').click();
      document.querySelector('.dmg-live-note').focus();
    })()`);
  const saved = async (page: BrowserPage) => {
    await page.press('Slash');
    await click(page, 'save');
    return page.evaluate<Record<string, unknown>>(
      'dmgLive.report().notes.at(-1)',
    );
  };
  const text = (page: BrowserPage, selector: string) =>
    page.evaluate<string>(
      `document.querySelector('#dmg-live ${selector}')?.textContent ?? ''`,
    );
  const says = (page: BrowserPage, selector: string, words: string) =>
    page.waitUntil(
      `(document.querySelector('#dmg-live ${selector}')?.textContent ?? '') === ${JSON.stringify(words)}`,
    );

  test(
    'вошёл в пустое поле до ответа бота — замечание получает экран и действие после ответа',
    async () => {
      const page = await start('early', chatCase('Ранний вход'), slow);
      await click(page, 'next');
      await until(page, 1, 'paused');

      await thenNote(page, 'next');
      await page.waitUntil('kStub.pressed.length === 1');
      await until(page, 1, 'paused');

      expect(await saved(page)).toMatchObject({
        after: 'Школа',
        screen: 'Курсы',
        buttons: ['Потоки'],
      });
    },
    SECONDS,
  );

  test(
    'пустое поле и «Весь шаг», затем обычный шаг: экран — тот, что виден, когда пишут',
    async () => {
      const page = await start('all', chatCase('Весь шаг из поля'), slow);

      await thenNote(page, 'all');
      await until(page, 1, 'done');
      expect(await saved(page)).toMatchObject({ screen: 'Курсы' });

      await thenNote(page, 'next');
      await until(page, 2, 'done');
      expect(await saved(page)).toMatchObject({ step: 2, screen: 'Меню' });
    },
    SECONDS,
  );

  const long: ChatCase = {
    title: 'Длинный статус',
    version: 1,
    steps: [
      { who: 'anna', say: 'a', manual: 'с телефона и долго '.repeat(30) },
      { who: 'anna', say: 'b' },
    ],
  };

  test(
    'статус вырос — «Сохранить» остаётся на виду, высота человека прежняя; статус короче — панель у неё',
    async () => {
      const page = await start('grow', long);
      await page.evaluate(`(() => {
        const handle = document.querySelector('.dmg-live-resize');
        const y = handle.getBoundingClientRect().top;
        handle.dispatchEvent(new PointerEvent('pointerdown', { clientY: y, bubbles: true }));
        document.dispatchEvent(new PointerEvent('pointermove', { clientY: y - 5000, bubbles: true }));
        document.dispatchEvent(new PointerEvent('pointerup', { clientY: y - 5000, bubbles: true }));
      })()`);
      const height = () =>
        page.evaluate<number>(
          "document.querySelector('#dmg-live').offsetHeight",
        );
      const kept = () =>
        page.evaluate<string>("localStorage.getItem('dmg-ui/live:panel')");
      const [low, stored] = [await height(), await kept()];

      await click(page, 'next');
      await until(page, 1, 'waiting');

      expect(await height()).toBeGreaterThan(low + 50);
      expect(
        await page.evaluate(`(() => {
          const body = document.querySelector('.dmg-live-body').getBoundingClientRect();
          return ['note', 'save', 'notes'].map((p) => document.querySelector('.dmg-live-' + p).getBoundingClientRect().bottom <= body.bottom + 0.5);
        })()`),
      ).toEqual([true, true, true]);
      expect(await kept()).toBe(stored);

      await click(page, 'accept');
      await until(page, 1, 'accepted');
      expect(await height()).toBeLessThanOrEqual(low + 20);
      expect(await kept()).toBe(stored);
    },
    SECONDS,
  );

  test(
    'на паузе панель видит поздний ответ и нажатие в чате; поле замечания не трогает; таймер снят вне паузы',
    async () => {
      const page = await start('watch', chatCase('Свежесть паузы'));
      await page.evaluate(`(() => {
        window.timers = new Set();
        const set = window.setInterval.bind(window);
        const clear = window.clearInterval.bind(window);
        window.setInterval = (...args) => { const id = set(...args); timers.add(id); return id; };
        window.clearInterval = (id) => { timers.delete(id); clear(id); };
      })()`);
      await embed(page, chatCase('Свежесть паузы'));
      await ready(page);
      await click(page, 'next');
      await until(page, 1, 'paused');
      expect(await text(page, '.dmg-live-doubt')).toBe(
        'После «/start» экран не сменился.',
      );
      expect(await page.evaluate('timers.size')).toBe(1);
      await page.evaluate(`(() => {
        const note = document.querySelector('.dmg-live-note');
        note.focus();
        note.value = 'пишу';
        note.setSelectionRange(2, 2);
      })()`);

      await page.evaluate("kStub.to('anna', 'Меню', [['Школа']])");
      await says(page, '.dmg-live-doubt', '');
      await says(page, '.dmg-live-came', 'На экране: «Меню»');
      await page.evaluate("kStub.to('anna', 'Нажал сам')");
      await says(page, '.dmg-live-came', 'На экране: «Нажал сам»');

      expect(
        await page.evaluate(
          '[document.activeElement.className, document.activeElement.value, document.activeElement.selectionStart]',
        ),
      ).toEqual(['dmg-live-note', 'пишу', 2]);
      await page.evaluate('dmgLive.unmount()');
      expect(await page.evaluate('timers.size')).toBe(0);
    },
    SECONDS,
  );

  test(
    'после перезагрузки бот не ответил на «Бот отвечает?» — статус зовёт ещё раз',
    async () => {
      const chat = chatCase('Молчит после перезагрузки');
      const page = await start(
        'silent',
        chat,
        "kStub.onSend = () => kStub.to('anna', 'Меню', [['Школа']]);",
      );
      await click(page, 'next');
      await until(page, 1, 'paused');
      await page.goto(`${origin}/?live=silent`);
      await embed(page, chat);
      await page.evaluate('kStub.silent = true');

      await click(page, 'ping');
      await until(page, 0, 'failed');

      expect(await text(page, '.dmg-live-status')).toBe(
        'Бот не ответил. Нажми «Бот отвечает?» ещё раз: путь продолжится после «/start».',
      );
    },
    SECONDS,
  );

  test(
    'черновик поля чата боту не уходит; Enter в поле во время отправки гасится, сочетания панели живы',
    async () => {
      const page = await start(
        'draft',
        chatCase('Черновик'),
        "kStub.onSend = () => kStub.to('anna', 'Меню', [['Школа']]);",
      );
      await page.evaluate(`(() => {
        const field = document.querySelector('.input-message-input');
        window.enters = 0;
        field.addEventListener('keydown', (e) => { if (e.key === 'Enter') enters += 1; });
        field.textContent = 'черновик';
        field.focus();
      })()`);

      await page.press('Enter', ['Ctrl']);
      await page.waitUntil(
        "document.querySelector('.input-message-input').textContent === '/persona anna'",
      );
      await page.press('Enter');
      await page.press('Slash');
      await page.evaluate(
        "document.querySelector('.input-message-input').dispatchEvent(new KeyboardEvent('keydown', { key: '.', code: 'Period', ctrlKey: true, bubbles: true, cancelable: true }))",
      );
      expect(
        await page.evaluate("document.querySelector('.dmg-live-body').hidden"),
      ).toBe(true);
      await until(page, 1, 'paused');

      expect(await page.evaluate('kStub.sent')).toEqual([
        '/persona',
        '/persona anna',
        '/start',
      ]);
      expect(await page.evaluate('enters')).toBe(0);
    },
    SECONDS,
  );
});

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

      await click(page, 'next');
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

      await click(page, 'next');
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

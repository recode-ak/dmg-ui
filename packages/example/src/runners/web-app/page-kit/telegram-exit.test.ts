import { describe, expect, it } from 'bun:test';
import { insideTelegram, TelegramExit } from './telegram-exit';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD =
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
/** iPad по умолчанию просит «компьютерный» сайт и называет себя Mac. */
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const DESK =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

type Given = {
  readonly userAgent?: string;
  readonly touches?: number;
  readonly telegram?: boolean;
  readonly url?: string;
};

const browser = ({
  userAgent = IPHONE,
  touches = 5,
  telegram = true,
  url = 'https://app.example.org/tasks',
}: Given = {}) =>
  ({
    ...(telegram ? { TelegramWebviewProxy: {} } : {}),
    navigator: { userAgent, maxTouchPoints: touches },
    location: new URL(url),
  }) as unknown as Window & { location: URL };

describe('insideTelegram', () => {
  it('по объекту окна, а не по User-Agent', () => {
    expect(insideTelegram(browser())).toBe(true);
    expect(insideTelegram(browser({ telegram: false }))).toBe(false);
  });
});

describe('TelegramExit', () => {
  it.each([
    ['iPhone', {}],
    ['iPad', { userAgent: IPAD }],
    ['iPad под видом Mac', { userAgent: MAC }],
  ] as const)('%s — в Safari', (_, given) => {
    const exit = new TelegramExit(browser(given));

    expect(exit.way).toBe('safari');
    expect(exit.address()).toBe('x-safari-https://app.example.org/tasks');
  });

  it('Android — `intent://` без запасного адреса: с ним остались бы внутри', () => {
    const exit = new TelegramExit(browser({ userAgent: ANDROID }));

    expect(exit.way).toBe('browser');
    expect(exit.address()).toBe(
      'intent://app.example.org/tasks#Intent;scheme=https;end',
    );
  });

  it.each([
    [IPHONE, 'x-safari-https://app.example.org:8443/tasks/7%3B?tab=a&q=%D0%B0'],
    [
      ANDROID,
      'intent://app.example.org:8443/tasks/7%3B?tab=a&q=%D0%B0#Intent;scheme=https;end',
    ],
  ])('порт, путь и запрос сохранены, якорь — нет', (userAgent, address) => {
    const url = 'https://app.example.org:8443/tasks/7%3B?tab=a&q=%D0%B0#top';

    expect(new TelegramExit(browser({ userAgent, url })).address()).toBe(
      address,
    );
  });

  it('адрес — нынешней страницы, а не той, с какой начали', () => {
    const window = browser();
    const exit = new TelegramExit(window);

    window.location.pathname = '/orders';

    expect(exit.address()).toBe('x-safari-https://app.example.org/orders');
  });

  it.each([
    ['компьютер', { userAgent: DESK, touches: 0 }],
    ['Mac без касаний', { userAgent: MAC, touches: 0 }],
    ['локальный http', { url: 'http://localhost:3000/' }],
    [
      'локальный http на Android',
      { userAgent: ANDROID, url: 'http://192.168.0.2:3000/' },
    ],
  ] as const)('%s — только словами про меню', (_, given) => {
    const exit = new TelegramExit(browser(given));

    expect(exit.way).toBe('menu');
    expect(exit.address()).toBeUndefined();
  });

  it('обычный браузер — выводить некуда', () => {
    const exit = new TelegramExit(browser({ telegram: false }));

    expect(exit.way).toBeUndefined();
    expect(exit.address()).toBeUndefined();
  });
});

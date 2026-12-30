import { describe, expect, it } from 'bun:test';
import { InstallOffer } from './install-offer';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
/** Chrome, Firefox и часть встроенных браузеров на iPhone: `Version/` нет. */
const INSIDE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

type Given = {
  readonly userAgent?: string;
  readonly standalone?: boolean;
  readonly coarse?: boolean;
  /** Встроенный браузер Telegram: UA — как у Safari, выдаёт его объект окна. */
  readonly telegram?: boolean;
};

const browser = ({
  userAgent = ANDROID,
  standalone,
  coarse,
  telegram,
}: Given = {}) => {
  const listeners = new Map<string, (event: unknown) => void>();
  const asked: string[] = [];
  const window = {
    ...(telegram ? { TelegramWebviewProxy: {} } : {}),
    navigator: {
      userAgent,
      ...(standalone === undefined ? {} : { standalone }),
    },
    matchMedia: (query: string) => {
      asked.push(query);
      return { matches: coarse ?? true };
    },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
  } as unknown as Window;
  const offered: string[] = [];
  /** `beforeinstallprompt`; `refuses` — окно браузера отказывает. */
  const offer = (refuses = false) =>
    listeners.get('beforeinstallprompt')?.({
      preventDefault: () => offered.push('held'),
      prompt: () => {
        offered.push('prompt');
        return refuses ? Promise.reject(new Error('нет')) : Promise.resolve();
      },
    });
  return {
    window,
    offered,
    asked,
    offer,
    installed: () => listeners.get('appinstalled')?.({}),
  };
};

const watched = (window: Window) => {
  const offer = new InstallOffer(window);
  const told: (string | undefined)[] = [];
  offer.watch(() => told.push(offer.way));
  return { offer, told };
};

describe('InstallOffer', () => {
  it('телефон: до события пусто, с ним — кнопка, событие удержано', () => {
    const phone = browser();
    const { offer, told } = watched(phone.window);

    expect(offer.way).toBeUndefined();
    phone.offer();

    expect(offer.way).toBe('button');
    expect(told).toEqual(['button']);
    expect(phone.offered).toEqual(['held']);
    expect(phone.asked).toEqual(['(pointer: coarse)']);
  });

  it('компьютер: событие не удержано, пункта нет', () => {
    const desk = browser({ coarse: false });
    const { offer } = watched(desk.window);

    desk.offer();

    expect(offer.way).toBeUndefined();
    expect(desk.offered).toEqual([]);
  });

  it('второй ask() окна не зовёт; новое событие вернёт пункт', async () => {
    const phone = browser();
    const { offer, told } = watched(phone.window);
    phone.offer();

    await offer.ask();
    await offer.ask();

    expect(phone.offered).toEqual(['held', 'prompt']);
    expect(offer.way).toBeUndefined();
    expect(told).toEqual(['button', undefined]);
    phone.offer();
    expect(offer.way).toBe('button');
  });

  it('окно браузера отказало — ask() не отклоняется', async () => {
    const phone = browser();
    const { offer } = watched(phone.window);
    phone.offer(true);

    await offer.ask();

    expect(offer.way).toBeUndefined();
  });

  it('установлено — пусто', () => {
    const phone = browser();
    const { offer } = watched(phone.window);
    phone.offer();

    phone.installed();

    expect(offer.way).toBeUndefined();
  });

  it.each([
    ['Safari на iPhone', { userAgent: IPHONE, standalone: false }, 'steps'],
    ['запуск со значка', { userAgent: IPHONE, standalone: true }, undefined],
    [
      'браузер без `Version/`',
      { userAgent: INSIDE, standalone: false },
      undefined,
    ],
    ['Safari не на iPhone', { userAgent: IPHONE }, undefined],
    [
      'Safari на Mac: курсор точный',
      { userAgent: IPHONE, standalone: false, coarse: false },
      undefined,
    ],
    [
      'браузер внутри Telegram',
      { userAgent: IPHONE, standalone: false, telegram: true },
      undefined,
    ],
  ] as const)('%s — %p', (_, given, way) => {
    expect(new InstallOffer(browser(given).window).way).toBe(
      way as 'steps' | undefined,
    );
  });
});

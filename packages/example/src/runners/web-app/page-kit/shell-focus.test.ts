import { describe, expect, it } from 'bun:test';
import {
  breakLine,
  closeToMain,
  faultLine,
  hideNote,
  hideToHeading,
  openNote,
  openToHeading,
  retryToHeading,
} from './shell-focus';

describe('closeToMain — «Закрыть» у соседней области', () => {
  it('закрывает и после отрисовки ставит фокус на заголовок main', async () => {
    const calls: string[] = [];
    const heading = { focus: () => calls.push('focus h1') };
    const from = {
      closest: () => ({
        querySelectorAll: (selector: string) => {
          calls.push(selector);
          return [heading];
        },
      }),
    } as unknown as Element;

    await closeToMain(
      { close: (region) => calls.push(`close ${region}`) },
      'side',
      from,
      async () => calls.push('drawn'),
    );

    expect(calls).toEqual([
      'close side',
      'drawn',
      '[data-region="main"] h1',
      'focus h1',
    ]);
  });
});

describe('retryToHeading — «Повторить» на месте области', () => {
  /**
   * Страница после нажатия: заголовок рисуется на кадре `drawnAt`, фокус до
   * него — на `focused`.
   */
  const pressed = async (
    focused: 'body' | 'button' | 'nothing',
    drawnAt = 1,
    stayed = true,
  ) => {
    const calls: string[] = [];
    const body = {};
    const page = {
      body,
      activeElement: { body, button: {}, nothing: null }[focused],
    };
    let frames = 0;
    const heading = {
      focus: () => {
        calls.push('focus h1');
        page.activeElement = heading as never;
      },
    };
    const from = {
      closest: () => ({
        querySelectorAll: (selector: string) => {
          expect(selector).toBe('[data-region="side"] h1');
          return frames >= drawnAt ? [heading] : [];
        },
      }),
      ownerDocument: page,
    } as unknown as Element;
    await retryToHeading(
      {
        retry: async (region) => {
          calls.push(`retry ${region}`);
          return stayed;
        },
      },
      'side',
      from,
      async () => {
        frames += 1;
      },
    );
    return { calls, frames };
  };

  it('кнопка пропала вместе с фокусом — после чтения он на заголовке области', async () => {
    for (const focused of ['body', 'nothing'] as const) {
      expect((await pressed(focused)).calls).toEqual([
        'retry side',
        'focus h1',
      ]);
    }
  });

  it('раздел рисует заголовок не сразу — его ждут', async () => {
    expect((await pressed('body', 3)).calls).toEqual([
      'retry side',
      'focus h1',
    ]);
  });

  it('ушёл на другой экран, пока старое чтение ждало, — фокус не трогают', async () => {
    const { calls, frames } = await pressed('body', 1, false);
    expect(calls).toEqual(['retry side']);
    expect(frames).toBe(0);
  });

  it('фокус не пропал — его не трогают', async () => {
    expect((await pressed('button')).calls).toEqual(['retry side']);
  });

  it('заголовка так и нет — ждать перестают', async () => {
    const { calls, frames } = await pressed('body', Number.POSITIVE_INFINITY);
    expect(calls).toEqual(['retry side']);
    expect(frames).toBe(300);
  });
});

describe('faultLine — строка журнала страницы', () => {
  it('называет раздел, если он известен, и ничего больше', () => {
    expect(faultLine('todo')).toBe('Сбой раздела todo');
    expect(faultLine()).toBe('Сбой страницы');
    expect(faultLine('')).toBe('Сбой страницы');
  });
});

describe('breakLine — обрыв своей строкой', () => {
  it('только постоянные тексты обрыва', () => {
    expect(breakLine(new Error('PageSocketEnd: сокет закрыт, код 1006'))).toBe(
      'Связь прервалась: PageSocketEnd: сокет закрыт, код 1006',
    );
    expect(breakLine(new Error('ошибка: WirePorts: внутри'))).toBeUndefined();
    expect(breakLine('WirePorts: строка')).toBeUndefined();
    expect(breakLine(undefined)).toBeUndefined();
  });
});

describe('несделанное в полосе — фокус после кнопок', () => {
  const act = {
    region: 'side' as const,
    address: { screen: 'taskCard', params: {} },
    screen: 'Задача',
    action: 'Выполнить',
    text: 'Не выполнено',
  };

  /** Кнопка строки: заголовок области и что происходило. */
  const button = () => {
    const calls: string[] = [];
    const body = {};
    const page = { body, activeElement: body as object };
    const heading = {
      focus: () => {
        calls.push('focus h1');
        page.activeElement = heading;
      },
    };
    const from = {
      closest: () => ({
        querySelectorAll: (selector: string) => {
          calls.push(selector);
          return [heading];
        },
      }),
      ownerDocument: page,
    } as unknown as Element;
    const drawn = async () => calls.push('drawn');
    return { calls, from, drawn };
  };

  it('«Открыть» — после открытия на заголовок области действия', async () => {
    const { calls, from, drawn } = button();

    await openToHeading(
      { openLeft: async () => void calls.push('open') },
      act,
      from,
      drawn,
    );

    expect(calls.slice(0, 4)).toEqual([
      'open',
      'drawn',
      '[data-region="side"] h1',
      'focus h1',
    ]);
    expect(calls.filter((call) => call === 'focus h1')).toHaveLength(1);
  });

  it('«Скрыть» — на заголовок области, что впереди', async () => {
    const { calls, from, drawn } = button();

    await hideToHeading(
      { forgetLeft: () => calls.push('forget') },
      act,
      'main',
      from,
      drawn,
    );

    expect(calls).toEqual([
      'forget',
      'drawn',
      '[data-region="main"] h1',
      'focus h1',
    ]);
  });
});

describe('уведомление — фокус после кнопок', () => {
  const address = { screen: 'taskCard', params: {} };

  /**
   * Кнопка полосы. `focused` — где фокус к перерисовке: `from` — кнопка
   * осталась, `body` — пропала, `input` — человек уже в своём поле.
   * `more` — осталась ли кнопка списка.
   */
  const pressed = (
    focused: 'from' | 'body' | 'input',
    { more = false }: { more?: boolean } = {},
  ) => {
    const calls: string[] = [];
    class Node {
      constructor(private readonly name: string) {}
      focus(options?: FocusOptions) {
        const still = options?.preventScroll ? ' без прокрутки' : '';
        calls.push(`focus ${this.name}${still}`);
        page.activeElement = this;
      }
      blur() {
        calls.push(`blur ${this.name}`);
        page.activeElement = body;
      }
    }
    const body = new Node('body');
    const page = { body, activeElement: body as Node };
    const heading = new Node('h1');
    const list = new Node('more');
    const app = {
      querySelector: (selector: string) =>
        selector === '[data-front]'
          ? { getAttribute: () => 'side' }
          : more
            ? list
            : null,
      querySelectorAll: (selector: string) => {
        calls.push(selector);
        return [heading];
      },
    };
    const button = Object.assign(new Node('button'), {
      closest: () => app,
      ownerDocument: page,
    });
    page.activeElement = {
      from: button,
      body,
      input: new Node('input'),
    }[focused];
    return {
      calls,
      from: button as unknown as Element,
      drawn: async () => calls.push('drawn'),
    };
  };

  const open = async (focused: 'from' | 'body' | 'input') => {
    const { calls, from, drawn } = pressed(focused);
    await openNote(
      { openNote: async (key) => void calls.push(`open ${key}`) },
      '1',
      address,
      from,
      drawn,
    );
    return calls;
  };

  const hide = async (focused: 'from' | 'body', more: boolean) => {
    const { calls, from, drawn } = pressed(focused, { more });
    await hideNote(
      { forgetNote: (key) => calls.push(`forget ${key}`) },
      ['1', '2'],
      'main',
      from,
      drawn,
    );
    return calls.filter((call) => call !== 'drawn');
  };

  it('«Открыть» — на заголовок области, что встала впереди', async () => {
    for (const focused of ['from', 'body'] as const) {
      const calls = await open(focused);
      expect(calls).toContain('[data-region="side"] h1');
      expect(calls.filter((call) => call === 'focus h1')).toHaveLength(1);
    }
  });

  it('«Открыть»: кнопка осталась под следующее — фокус с неё уходит', async () => {
    const calls = await open('from');

    expect(calls.indexOf('blur button')).toBeGreaterThan(
      calls.indexOf('open 1'),
    );
  });

  it('«Открыть»: человек уже в своём поле — фокус не трогают', async () => {
    expect(await open('input')).toEqual(['open 1', 'drawn', 'drawn']);
  });

  it('«Открыть» без связи: заголовок сразу, открытия не ждут', async () => {
    const { calls, from, drawn } = pressed('from');
    let asked = 0;

    await openNote(
      {
        openNote: () => {
          asked += 1;
          return new Promise<void>(() => {});
        },
      },
      '1',
      address,
      from,
      drawn,
      true,
    );

    expect(asked).toBe(1);
    expect(calls).toContain('blur button');
    expect(calls).toContain('focus h1');
  });

  it('«Скрыть»: фокус пропал, записи есть — на кнопку списка', async () => {
    expect(await hide('body', true)).toEqual([
      'forget 1',
      'forget 2',
      'focus more без прокрутки',
    ]);
  });

  it('последний «Скрыть» — на заголовок области, что впереди', async () => {
    expect(await hide('body', false)).toEqual([
      'forget 1',
      'forget 2',
      '[data-region="main"] h1',
      'focus h1 без прокрутки',
    ]);
  });

  it('«Скрыть»: фокус не пропал — его не трогают', async () => {
    expect(await hide('from', true)).toEqual(['forget 1', 'forget 2']);
  });
});

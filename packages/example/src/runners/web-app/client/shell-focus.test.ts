import { describe, expect, it } from 'bun:test';
import {
  closeToMain,
  faultLine,
  hideToHeading,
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

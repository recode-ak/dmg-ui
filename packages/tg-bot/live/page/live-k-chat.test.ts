import { describe, expect, test } from 'bun:test';
import { KChat } from './live-k-chat';

/** Документ, где есть только элементы по селекторам с началом `prefix`. */
const only = (prefix: string) =>
  ({
    querySelector: (selector: string) =>
      selector.startsWith(prefix) ? {} : null,
  }) as unknown as Document;

describe('KChat — части открытого чата', () => {
  test('лента, поле, кнопка отправки, заголовок — все внутри .chat.active', () => {
    expect(KChat.missing(only('.chat.active '))).toEqual([]);
  });

  test('без открытого чата самопроверка называет каждую часть', () => {
    expect(KChat.missing(only('.bubbles-inner')).map(KChat.describe)).toEqual([
      'лента открытого чата (.chat.active .bubbles-inner)',
      'поле ввода открытого чата (.chat.active .input-message-input[contenteditable="true"])',
      'кнопка отправки открытого чата (.chat.active .btn-send)',
      'заголовок открытого чата (.chat.active .chat-info .peer-title)',
    ]);
  });
});

describe('KChat — отправка', () => {
  test('после отправки лента открытого чата прокручена вниз, скрытого — нет', async () => {
    const open = { scrollTop: 0, scrollHeight: 500 };
    const hidden = { scrollTop: 0, scrollHeight: 300 };
    let sent = 0;
    const doc = {
      querySelector: (selector: string) => {
        if (selector.endsWith('.scrollable-y')) {
          return selector.startsWith('.chat.active ') ? open : hidden;
        }
        if (selector.includes('.input-message-input')) return { focus() {} };
        if (selector.includes('.btn-send')) {
          return {
            click() {
              sent += 1;
            },
          };
        }
        return null;
      },
      execCommand: () => true,
    } as unknown as Document;
    const chat = new KChat(doc, { now: () => 0, sleep: async () => {} });

    await chat.send('/start');

    expect([sent, open.scrollTop, hidden.scrollTop]).toEqual([1, 500, 0]);
  });
});

/** Клавиатура заглушки: ряды подписей; клик пишется в `clicks` как `<имя>:<подпись>`. */
const keyboard = (name: string, rows: string[][], clicks: string[]) => {
  const lines = rows.map((row) => {
    const buttons = row.map((label) => ({
      textContent: label,
      querySelector: () => null,
      click: () => {
        clicks.push(`${name}:${label}`);
      },
    }));
    return { buttons, querySelectorAll: () => buttons };
  });
  const buttons = lines.flatMap((line) => line.buttons);
  return {
    lines,
    buttons,
    querySelector: () => buttons[0] ?? null,
    querySelectorAll: (selector: string) =>
      selector === '.reply-markup-row' ? lines : buttons,
  };
};

/** Клавиатура сообщения: ряды; `inert` — копия уходящей, как у `/k/`. */
type Keys = string[][] | { inert: string[][] };

/**
 * Чат из одного сообщения с клавиатурами по порядку; поиск по сообщению, как
 * в DOM, находит ряды и кнопки всех клавиатур.
 */
const chatWith = (...keyboards: Keys[]) => {
  const clicks: string[] = [];
  const marks = keyboards.map((keys, i) =>
    keyboard(
      i === keyboards.length - 1 ? 'new' : 'old',
      Array.isArray(keys) ? keys : keys.inert,
      clicks,
    ),
  );
  const all: Record<string, unknown[]> = {
    '.reply-markup': marks,
    '.reply-markup:not([inert])': marks.filter((_, i) =>
      Array.isArray(keyboards[i]),
    ),
    '.reply-markup-row': marks.flatMap((m) => m.lines),
    '.reply-markup-button': marks.flatMap((m) => m.buttons),
  };
  const bubble = {
    dataset: { mid: '1' },
    classList: { contains: () => false },
    querySelector: (selector: string) => all[selector]?.[0] ?? null,
    querySelectorAll: (selector: string) => all[selector] ?? [],
  };
  const doc = {
    querySelector: () => ({}),
    querySelectorAll: () => [bubble],
  } as unknown as Document;
  const chat = new KChat(doc, { now: () => 0, sleep: async () => {} });
  return { chat, clicks, rows: () => chat.messages()[0]?.rows };
};

describe('KChat — две клавиатуры сообщения', () => {
  test('ряды и нажатие — только на последней', () => {
    const { chat, clicks, rows } = chatWith([['След.', 'Старая']], [['След.']]);

    expect(rows()).toEqual([[{ label: 'След.', link: false }]]);
    expect(chat.press('1', 'След.')).toBe(true);
    expect(clicks).toEqual(['new:След.']);
  });

  test('подпись только на уходящей — не нажимается', () => {
    const { chat, clicks } = chatWith([['Старая']], [['След.']]);

    expect(chat.press('1', 'Старая')).toBe(false);
    expect(clicks).toEqual([]);
  });

  test('последняя пустая, в прежней кнопки — рядов нет, без броска, нажатия нет', () => {
    const { chat, clicks, rows } = chatWith([['След.']], []);

    expect(rows()).toEqual([]);
    expect(chat.press('1', 'След.')).toBe(false);
    expect(clicks).toEqual([]);
  });

  test('одна клавиатура, и она inert, — рядов нет, без броска, нажатия нет', () => {
    const { chat, clicks, rows } = chatWith({ inert: [['След.']] });

    expect(rows()).toEqual([]);
    expect(chat.press('1', 'След.')).toBe(false);
    expect(clicks).toEqual([]);
  });

  test('клавиатуры нет — рядов нет, нажатия нет', () => {
    const { chat, rows } = chatWith();

    expect(rows()).toEqual([]);
    expect(chat.press('1', 'След.')).toBe(false);
  });
});

describe('KChat — фокус после отправки', () => {
  const sendFrom = async (inPanel: boolean) => {
    const calls: string[] = [];
    const active = {
      closest: (selector: string) =>
        inPanel && selector === '#dmg-live' ? {} : null,
      focus: () => calls.push('назад'),
    };
    const doc = {
      activeElement: active,
      querySelector: (selector: string) =>
        selector.includes('.scrollable-y')
          ? null
          : {
              focus: () => calls.push('в чат'),
              click: () => calls.push('отправлено'),
            },
      execCommand: () => true,
    } as unknown as Document;
    await new KChat(doc, { now: () => 0, sleep: async () => {} }).send(
      '/start',
    );
    return calls;
  };

  test('был в панели — возвращён сразу после ввода и после клика «Отправить»', async () => {
    expect(await sendFrom(true)).toEqual([
      'в чат',
      'назад',
      'отправлено',
      'назад',
    ]);
  });

  test('был вне панели — остаётся в чате', async () => {
    expect(await sendFrom(false)).toEqual(['в чат', 'отправлено']);
  });
});

describe('KChat — фокус возвращается, только пока он в поле чата', () => {
  /**
   * Поле замечания в фокусе; пока идёт пауза отправки — `meanwhile`, на клике
   * «Отправить» — `onClick`.
   */
  const sendWith = async (
    meanwhile: (move: () => void, drop: () => void) => void,
    broken = false,
    onClick: (move: () => void, drop: () => void) => void = () => {},
  ) => {
    const body = {};
    const doc = { activeElement: undefined as unknown, body };
    const element = () => {
      const node = {
        dataset: {},
        closest: (selector: string) => (selector === '#dmg-live' ? {} : null),
        focus: () => {
          doc.activeElement = node;
        },
        click: () => {},
        dispatchEvent: () => true,
      };
      return node;
    };
    const [note, input, other] = [element(), element(), element()];
    const drop = () => {
      doc.activeElement = body;
    };
    input.click = () => onClick(other.focus, drop);
    doc.activeElement = note;
    Object.assign(doc, {
      querySelector: (selector: string) => {
        if (selector.includes('.scrollable-y')) return null;
        return broken && selector.includes('.btn-send') ? null : input;
      },
      execCommand: () => true,
    });
    const chat = new KChat(doc as unknown as Document, {
      now: () => 0,
      sleep: async () => meanwhile(other.focus, drop),
    });
    const failure = await chat.send('/start').then(
      () => undefined,
      (error: Error) => error.message,
    );
    return { back: doc.activeElement === note, failure, marks: note.dataset };
  };

  test('человек ушёл в другое поле — фокус не забирается', async () => {
    expect(await sendWith((move) => move())).toEqual({
      back: false,
      failure: undefined,
      marks: {},
    });
  });

  test('человек вышел из поля во время паузы (Esc) — фокус не возвращается', async () => {
    expect(await sendWith((_, drop) => drop())).toEqual({
      back: false,
      failure: undefined,
      marks: {},
    });
  });

  test('чат снял фокус сам на клике «Отправить», его никто не занял — возвращён', async () => {
    expect(
      await sendWith(
        () => {},
        false,
        (_, drop) => drop(),
      ),
    ).toEqual({
      back: true,
      failure: undefined,
      marks: {},
    });
  });

  test('кнопки отправки нет — бросок, а фокус возвращён', async () => {
    expect(await sendWith(() => {}, true)).toEqual({
      back: true,
      failure: expect.stringContaining('кнопка отправки открытого чата'),
      marks: {},
    });
  });
});

describe('KChat — набранное в чат во время отправки', () => {
  /** Отправка при фокусе вне панели или в ней; `calls` — по порядку. */
  const send = async (inPanel: boolean) => {
    const calls: string[] = [];
    let guard: ((event: Event) => void) | undefined;
    let keys: ((event: Event) => void) | undefined;
    const typed = () => {
      let blocked = false;
      guard?.({
        preventDefault: () => {
          blocked = true;
        },
      } as Event);
      calls.push(blocked ? 'набор погашен' : 'набор прошёл');
    };
    const child = {};
    const input = {
      focus() {},
      contains: (node: unknown) => node === child,
      click() {
        calls.push('отправлено');
      },
      addEventListener: (
        type: string,
        listener: (event: Event) => void,
        capture: boolean,
      ) => {
        calls.push(`слушает ${type} ${capture}`);
        guard = listener;
      },
      removeEventListener: (
        type: string,
        listener: (event: Event) => void,
        capture: boolean,
      ) => {
        calls.push(`снят ${type} ${capture}`);
        // Как в DOM: снимается только тот же слушатель той же фазы.
        if (capture && guard === listener) guard = undefined;
      },
    };
    const doc = {
      activeElement: {
        closest: () => (inPanel ? {} : null),
        focus() {},
      },
      querySelector: (selector: string) =>
        selector.includes('.scrollable-y') ? null : input,
      execCommand: (command: string) => {
        if (command === 'insertText') typed();
        else calls.push(command);
        return true;
      },
      addEventListener: (
        type: string,
        listener: (event: Event) => void,
        capture: boolean,
      ) => {
        calls.push(`документ слушает ${type} ${capture}`);
        keys = listener;
      },
      removeEventListener: (
        type: string,
        listener: (event: Event) => void,
        capture: boolean,
      ) => {
        calls.push(`документ снял ${type} ${capture}`);
        if (capture && keys === listener) keys = undefined;
      },
    } as unknown as Document;
    /** Нажатие клавиши при фокусе в `target`. */
    const key = (target: unknown) => {
      const seen: string[] = [];
      keys?.({
        target,
        preventDefault: () => seen.push('погашено'),
        stopImmediatePropagation: () => seen.push('остановлено'),
      } as unknown as Event);
      const where =
        target === input ? 'в поле' : target === child ? 'внутри поля' : 'мимо';
      calls.push(`клавиша ${where}: ${seen.join(' и ') || 'прошла'}`);
    };
    const chat = new KChat(doc, {
      now: () => 0,
      sleep: async () => {
        typed();
        key(input);
        key(child);
        key({});
      },
    });
    await chat.send('/start');
    typed();
    key(input);
    return calls;
  };

  test.each([
    ['вне панели', false],
    ['в панели, а человек перешёл в чат', true],
  ])(
    'фокус %s: ввод панели проходит, набор в паузу погашен, слушатель снят',
    async (_, inPanel) => {
      expect(await send(inPanel)).toEqual([
        'selectAll',
        'набор прошёл',
        'слушает beforeinput true',
        'документ слушает keydown true',
        'набор погашен',
        'клавиша в поле: погашено и остановлено',
        'клавиша внутри поля: погашено и остановлено',
        'клавиша мимо: прошла',
        'отправлено',
        'снят beforeinput true',
        'документ снял keydown true',
        'набор прошёл',
        'клавиша в поле: прошла',
      ]);
    },
  );
});

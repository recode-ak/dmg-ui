import { describe, expect, it } from 'bun:test';
import type { ModuleSendOutcome, PageForm, PageRowButton } from 'dmg-ui/web-ui';
import {
  checkScreen,
  confirmYes,
  declineQuestion,
  pickRow,
  pressRow,
  sendForm,
  toggleChoice,
} from './screen-acts';
import type { PickModel } from './screen-model.types';

const sent = async (outcome: ModuleSendOutcome | undefined) => {
  const calls: string[] = [];
  const element = {
    closest: () => null,
    dataset: {},
    querySelector: (selector: string) => ({
      dataset: {},
      focus: () => calls.push(`focus ${selector}`),
    }),
  } as unknown as Element;
  await sendForm(
    { send: async () => outcome },
    {} as PageForm,
    element,
    async () => calls.push('drawn'),
  );
  return calls;
};

describe('sendForm — отправка формы экрана', () => {
  it('форма не готова — фокус в первое поле с замечанием, после отрисовки', async () => {
    expect(await sent({ kind: 'incomplete' })).toEqual([
      'drawn',
      'focus [aria-invalid="true"]',
    ]);
  });

  it('нажатие не принято — фокус на месте', async () => {
    expect(await sent(undefined)).toEqual([]);
  });
});

/** Область с названными узлами: что получило фокус и прокрутку. */
const area = (...present: string[]) => {
  const calls: string[] = [];
  const body = {};
  /** Где фокус: по умолчанию — на чём-то своём, человек его не терял. */
  const document = { body, activeElement: {} as unknown };
  const nodes = new Map<string, unknown>();
  const node = (name: string) => {
    let found = nodes.get(name);
    if (found === undefined) {
      found = {
        isConnected: true,
        dataset: {},
        focus: () => calls.push(`focus ${name}`),
        scrollIntoView: (options: unknown) =>
          calls.push(`scroll ${name} ${JSON.stringify(options)}`),
        closest: () => region,
        querySelector: () => node('кнопка формы'),
      };
      nodes.set(name, found);
    }
    return found as HTMLElement;
  };
  const region = {
    ownerDocument: document,
    contains: () => true,
    querySelector: (selector: string) =>
      present.includes(selector) ? node(selector) : null,
  };
  return {
    calls,
    node,
    drawn: async () => calls.push('drawn'),
    /** Нажатая кнопка исчезла с отрисовкой: фокус на `body` или нигде. */
    drop: (to: 'body' | 'none') => {
      document.activeElement = to === 'body' ? body : null;
    },
  };
};

const source: PageRowButton = {
  action: 'complete',
  label: 'Выполнить',
  input: {},
  available: true,
};
const asks = { kind: 'confirm' } as ModuleSendOutcome as never;
const stayed = { kind: 'stayed', revision: 2 } as const;

describe('ответ на нажатие — виден', () => {
  it('спросили — фокус на вопросе, после отрисовки', async () => {
    const page = area('[data-question]', '[data-answer]');

    await pressRow(
      { press: async () => asks },
      source,
      page.node('строка'),
      page.drawn,
    );

    expect(page.calls).toEqual(['drawn', 'focus [data-question]']);
  });

  it('заметка или замечание — в окно, фокус не трогается', async () => {
    const page = area('[data-answer]');

    await sendForm(
      { send: async () => stayed },
      {} as PageForm,
      page.node('форма'),
      page.drawn,
    );
    await confirmYes(
      { confirm: async () => stayed },
      page.node('да'),
      page.drawn,
    );

    const shown = ['drawn', 'scroll [data-answer] {"block":"nearest"}'];
    expect(page.calls).toEqual([...shown, ...shown]);
  });

  it.each(['body', 'none'] as const)(
    'фокус пропал (%s) — на заметку, а без неё на заголовок',
    async (to) => {
      const noted = area('[data-answer]', 'h1');
      const bare = area('h1');
      for (const page of [noted, bare]) {
        page.drop(to);
        await confirmYes(
          { confirm: async () => stayed },
          page.node('да'),
          page.drawn,
        );
      }

      expect(noted.calls).toEqual([
        'drawn',
        'focus [data-answer]',
        'scroll [data-answer] {"block":"nearest"}',
      ]);
      expect(bare.calls).toEqual(['drawn', 'focus h1']);
    },
  );

  it('нажатие не принято — ничего не двигается', async () => {
    const page = area('[data-question]', '[data-answer]');

    await pressRow(
      { press: async () => undefined },
      source,
      page.node('строка'),
      page.drawn,
    );

    expect(page.calls).toEqual([]);
  });
});

describe('«Проверить» (D-UI-248)', () => {
  const checked = async () => ({ kind: 'changed' }) as const;

  it('кнопка осталась — фокус на ней, заметка в окне', async () => {
    const page = area('[data-answer]');

    await checkScreen({ check: checked }, page.node('проверить'), page.drawn);

    expect(page.calls).toEqual([
      'drawn',
      'scroll [data-answer] {"block":"nearest"}',
    ]);
  });

  it('кнопка исчезла вместе с экраном — фокус на ответ', async () => {
    const page = area('[data-answer]');
    page.drop('body');

    await checkScreen({ check: checked }, page.node('проверить'), page.drawn);

    expect(page.calls).toContain('focus [data-answer]');
  });
});

describe('нажатая кнопка помечена', () => {
  // Задержку «Отправляем» получает только нажатая: перерисованная и так ждёт.
  it('строки, формы и «Да» — до ответа', () => {
    const never = () => new Promise<undefined>(() => {});
    const page = area();
    const form = page.node('форма');
    const sent = form.querySelector('button') as HTMLElement;
    const row = page.node('строка');
    const yes = page.node('да');

    void pressRow({ press: never }, source, row, page.drawn);
    void sendForm({ send: never }, {} as PageForm, form, page.drawn);
    void confirmYes({ confirm: never }, yes, page.drawn);

    expect([row, sent, yes].map((node) => node.dataset.pressed)).toEqual([
      '',
      '',
      '',
    ]);
  });
});

describe('declineQuestion — «Отмена»', () => {
  const session = () => ({
    press: async () => asks,
    send: async () => asks,
    decline: () => true,
  });

  it('фокус — на кнопку, что спросила: строки или формы', async () => {
    const page = area('h1');
    const row = session();
    await pressRow(row, source, page.node('строка'), page.drawn);
    await declineQuestion(row, page.node('отмена'), page.drawn);
    const form = session();
    await sendForm(form, {} as PageForm, page.node('форма'), page.drawn);
    await declineQuestion(form, page.node('отмена'), page.drawn);

    expect(page.calls.filter((call) => call.startsWith('focus'))).toEqual([
      'focus строка',
      'focus кнопка формы',
    ]);
  });

  it('отмена не принята — фокус на месте', async () => {
    const page = area('h1');

    await declineQuestion(
      { decline: () => false },
      page.node('отмена'),
      page.drawn,
    );

    expect(page.calls).toEqual([]);
  });

  it('пока стоял вопрос, кнопку перерисовали — фокус на новой', async () => {
    const calls: string[] = [];
    const redrawn = {
      dataset: { ask: 'complete' },
      focus: () => calls.push('новая'),
    };
    const region = {
      contains: () => false,
      querySelectorAll: () => [redrawn],
      querySelector: () => null,
      ownerDocument: { activeElement: null, body: null },
    };
    const gone = {
      dataset: { ask: 'complete' },
      isConnected: false,
      closest: () => region,
    } as unknown as HTMLElement;
    const asked = session();

    await pressRow(asked, source, gone, async () => {});
    await declineQuestion(asked, gone, async () => {});

    expect(calls).toEqual(['новая']);
  });

  it('кнопки нет — на заголовок экрана', async () => {
    const page = area('h1');
    const asked = session();
    await pressRow(asked, source, page.node('строка'), page.drawn);
    Object.assign(page.node('строка'), { isConnected: false });

    await declineQuestion(asked, page.node('отмена'), page.drawn);
    await declineQuestion(session(), page.node('отмена'), page.drawn);

    expect(page.calls.filter((call) => call.startsWith('focus'))).toEqual([
      'focus h1',
      'focus h1',
    ]);
  });
});

describe('pickRow — отметка строки', () => {
  const picked = (busy: boolean) => {
    const calls: unknown[] = [];
    const pick = {
      value: 'a',
      busy,
      field: 'taskId',
      form: { form: { enter: (...args: unknown[]) => calls.push(args) } },
    } as unknown as PickModel;
    // Флажок уже переключён браузером.
    const box = { checked: true };
    pickRow(
      {
        send: async (_form, value) => {
          calls.push(['send', value]);
          return undefined;
        },
      },
      pick,
      box,
    );
    return { calls, box };
  };

  it('значение — в форму и в отправку', () => {
    expect(picked(false)).toEqual({
      calls: [
        ['taskId', 'a'],
        ['send', 'a'],
      ],
      box: { checked: true },
    });
  });

  it('повтор до ответа не уходит, флажок — как был', () => {
    expect(picked(true)).toEqual({ calls: [], box: { checked: false } });
  });
});

describe('toggleChoice — флажок набора', () => {
  const toggled = (blocked: string | undefined) => {
    const calls: unknown[] = [];
    // Флажок уже переключён браузером.
    const box = { checked: true } as HTMLInputElement;
    toggleChoice(
      { onToggle: (value: unknown) => calls.push(value) } as never,
      { label: 'б', value: 'b', chosen: false, blocked },
      box,
    );
    return { calls, checked: box.checked };
  };

  it('вариант сверх предела не отмечается: флажок — как был', () => {
    expect(toggled('Не больше одного')).toEqual({
      calls: ['b'],
      checked: false,
    });
    expect(toggled(undefined)).toEqual({ calls: ['b'], checked: true });
  });
});

import { describe, expect, test } from 'bun:test';
import {
  type ModuleEntry,
  ModuleSlot,
  type ModuleSlotGiven,
  type PageCallOutcome,
  type PageClient,
  PageMemoryDrafts,
} from 'dmg-ui/web-ui';
import { ManualPageClock } from 'dmg-ui/web-ui/testing';
import { announcementsModule } from './announcements-module';

// Модуль «Объявлений» в настоящем `ModuleSlot`: что переживает уход и
// перезагрузку. Узлы — подставка: модулю хватает этих полей.

class FakeNode {
  readonly children: FakeNode[] = [];
  textContent = '';
  className = '';
  value = '';
  hidden = false;
  disabled = false;
  oninput: (() => void) | null = null;
  onsubmit: ((event: { preventDefault(): void }) => void) | null = null;
  readonly ownerDocument = {
    createElement: (tag: string) => new FakeNode(tag),
  };
  private parent: FakeNode | undefined;
  constructor(readonly tag = 'div') {}

  append(...nodes: FakeNode[]): void {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  }
  remove(): void {
    const siblings = this.parent?.children ?? [];
    const at = siblings.indexOf(this);
    if (at >= 0) siblings.splice(at, 1);
  }
  /** Первый потомок с этим тегом, в порядке разметки. */
  find(tag: string): FakeNode | undefined {
    for (const child of this.children) {
      const found = child.tag === tag ? child : child.find(tag);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  replaceChildren(): void {}
  private readonly attributes = new Map<string, string>();
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
}

const GIVEN: ModuleSlotGiven = {
  app: {
    locale: 'ru-RU',
    timeZone: 'Asia/Oral',
    theme: 'light',
    link: 'online',
    readOnly: false,
    own: { subject: { uuid: 'anna' }, delegate: false },
  },
  at: { kind: 'page', region: 'main', href: '/announcements' },
};

const turns = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

type Outcome = PageCallOutcome<never>;

/** Вкладка: черновики и вызовы общие на все показы — как после перезагрузки. */
const tab = () => {
  const drafts = { store: new PageMemoryDrafts(), owner: () => 'anna' };
  const calls: {
    readonly title: string;
    readonly requestId: string | undefined;
    answer(outcome: Outcome): Promise<void>;
  }[] = [];
  const client = {
    call: (
      _uc: unknown,
      input: { readonly title: string },
      meta?: { readonly requestId?: string },
    ) =>
      new Promise<Outcome>((resolve) => {
        calls.push({
          title: input.title,
          requestId: meta?.requestId,
          answer: async (outcome) => {
            resolve(outcome);
            await turns();
          },
        });
      }),
  } as unknown as Pick<PageClient, 'call'>;
  let ids = 0;
  const module = announcementsModule(
    {
      of: () => ({ source: { subscribe: () => () => {} } }),
    } as unknown as Parameters<typeof announcementsModule>[0],
    client,
    () => {
      ids += 1;
      return `r-${ids}`;
    },
  );
  const entry: ModuleEntry<HTMLElement> = {
    passport: {
      contract: 1,
      name: 'announcements',
      label: 'Объявления',
      routes: [],
      menu: [],
    },
    load: async () => module,
  };

  const show = async (given: ModuleSlotGiven = GIVEN) => {
    const nodes: FakeNode[] = [];
    const slot = new ModuleSlot<HTMLElement>(
      {
        open: () => {
          const node = new FakeNode();
          nodes.push(node);
          return node as unknown as HTMLElement;
        },
        close: () => {},
      },
      {
        clock: new ManualPageClock(),
        limitMs: 10_000,
        go: () => {},
        faults: (_module, error) => {
          throw error;
        },
        drafts,
      },
    );
    slot.put(entry, given);
    await turns();
    const root = nodes[0];
    const heading = root?.find('h1');
    const form = root?.find('form');
    const field = root?.find('textarea');
    const send = root?.find('button');
    const note = root?.find('p');
    if (!root || !heading) throw new Error('модуль не показан');
    // У гостя формы нет: тест, которому она нужна, споткнётся на первом же шаге.
    const shown = <T>(node: T | undefined): T => {
      if (node === undefined) throw new Error('формы нет');
      return node;
    };
    return {
      root,
      heading,
      get field() {
        return shown(field);
      },
      get send() {
        return shown(send);
      },
      get note() {
        return shown(note);
      },
      link: async (link: 'online' | 'offline') => {
        slot.put(entry, { ...given, app: { ...given.app, link } });
        await turns();
      },
      type: (text: string) => {
        shown(field).value = text;
        shown(field).oninput?.();
      },
      press: async () => {
        shown(form).onsubmit?.({ preventDefault: () => {} });
        await turns();
      },
      leave: async () => {
        slot.clear();
        await turns();
      },
    };
  };
  return { show, calls };
};

const DONE = { kind: 'done', value: {} } as unknown as Outcome;
const UNKNOWN_NOTE = 'Не знаем, записано ли';

describe('модуль «Объявления» — ключ отправки', () => {
  test('ушёл до ответа и нажал ещё раз — тот же ключ, заметка сразу', async () => {
    const t = tab();
    const first = await t.show();
    first.type('Хлеб');
    await first.press();
    await first.leave();

    const again = await t.show();
    expect(again.field.value).toBe('Хлеб');
    expect(again.note.textContent).toBe(UNKNOWN_NOTE);
    await again.press();

    expect(t.calls.map((call) => call.requestId)).toEqual(['r-1', 'r-1']);
  });

  test('другой текст — другой ключ; записанное ключ забывает', async () => {
    const t = tab();
    const page = await t.show();
    page.type('Хлеб');
    await page.press();
    await t.calls[0]?.answer(DONE);
    page.type('Хлеб');
    await page.press();
    await t.calls[1]?.answer(DONE);
    page.type('Молоко');
    await page.press();

    expect(t.calls.map((call) => call.requestId)).toEqual([
      'r-1',
      'r-2',
      'r-3',
    ]);
  });

  test('не отправлено — сохранено то, что было до нажатия', async () => {
    const t = tab();
    const page = await t.show();
    page.type('Хлеб');
    await page.press();
    await t.calls[0]?.answer({ kind: 'unknown', requestId: 'r-1' });
    page.type('Молоко');
    await page.press();
    await t.calls[1]?.answer({ kind: 'unsent' });
    page.type('Хлеб');
    await page.press();

    expect(t.calls[2]?.requestId).toBe('r-1');
  });

  test('связь вернулась — «не отправлено» больше не стоит', async () => {
    const t = tab();
    const page = await t.show();
    page.type('Хлеб');
    await page.press();
    await page.link('offline');
    await t.calls[0]?.answer({ kind: 'unsent' });
    expect(page.note.textContent).toBe('Нет связи, не отправлено');

    await page.link('online');

    expect(page.note.textContent).toBe('');
  });

  test('поздний ответ снятому показу не трогает набранное в новом', async () => {
    const t = tab();
    const first = await t.show();
    first.type('Хлеб');
    await first.press();
    await first.leave();
    const second = await t.show();
    second.type('Молоко');

    await t.calls[0]?.answer(DONE);
    await second.leave();

    expect((await t.show()).field.value).toBe('Молоко');
  });

  test('дописанное во время ответа остаётся, кнопка на время вызова погашена', async () => {
    const t = tab();
    const page = await t.show();
    page.type('Хлеб');
    await page.press();
    expect(page.send.getAttribute('aria-disabled')).toBe('true');
    await page.press();
    page.type('Хлеб и молоко');

    await t.calls[0]?.answer(DONE);

    expect(t.calls).toHaveLength(1);
    expect(page.send.getAttribute('aria-disabled')).toBeNull();
    expect(page.field.value).toBe('Хлеб и молоко');
    await page.leave();
    expect((await t.show()).field.value).toBe('Хлеб и молоко');
  });
});

describe('announcementsModule — заголовок', () => {
  test('у экрана есть свой заголовок первым', async () => {
    const { heading } = await tab().show();

    expect(heading).toMatchObject({
      textContent: 'Объявления',
      className: 'dmg-say',
    });
  });
});

describe('announcementsModule — форма', () => {
  const GUEST: ModuleSlotGiven = {
    ...GIVEN,
    app: { ...GIVEN.app, own: { delegate: false } },
  };

  test('у поля видимая подпись, раздел назван делом', async () => {
    const { root } = await tab().show();

    expect(root.find('h2')?.textContent).toBe('Записать себе');
    expect(root.find('label')?.find('span')?.textContent).toBe('Что не забыть');
    expect(root.find('button')?.textContent).toBe('Записать в задачи');
  });

  test('у гостя формы нет и войти ему тут не предлагают', async () => {
    const { root } = await tab().show(GUEST);

    expect([root.find('form'), root.find('h2')]).toEqual([
      undefined,
      undefined,
    ]);
  });
});

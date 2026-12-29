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
  readonly ownerDocument = { createElement: () => new FakeNode() };

  append(...nodes: FakeNode[]): void {
    this.children.push(...nodes);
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

  const show = async () => {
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
    slot.put(entry, GIVEN);
    await turns();
    const [heading, , form] = nodes[0]?.children ?? [];
    const [field, send, , note] = form?.children ?? [];
    if (!heading || !form || !field || !send || !note) {
      throw new Error('модуль не показан');
    }
    return {
      heading,
      field,
      send,
      note,
      type: (text: string) => {
        field.value = text;
        field.oninput?.();
      },
      press: async () => {
        form.onsubmit?.({ preventDefault: () => {} });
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

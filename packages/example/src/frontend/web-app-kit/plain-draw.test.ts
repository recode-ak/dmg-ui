import { describe, expect, it } from 'bun:test';
import type { PageRowButton } from 'dmg-ui/web-ui';
import { drawScreen } from './plain-draw';
import type { RegionStore } from './region-store';
import type { FieldModel, ScreenModel } from './region-store.types';

/** Узел разметки: ровно то, чем пользуется отрисовка. */
class Element {
  readonly childNodes: Element[] = [];
  readonly dataset: Record<string, string> = {};
  /** Сколько раз узел вынимали: вынутое поле теряет фокус. */
  removed = 0;
  textContent = '';
  name = '';
  type = '';
  href = '';
  value = '';
  defaultValue = '';
  disabled = false;
  oninput: (() => void) | null = null;
  onclick: (() => void) | null = null;
  onsubmit: ((event: { preventDefault(): void }) => void) | null = null;
  private parent: Element | undefined;

  constructor(
    readonly tag: string,
    readonly ownerDocument: unknown,
  ) {}

  insertBefore(node: Element, before: Element | null): void {
    node.remove();
    const at = before === null ? -1 : this.childNodes.indexOf(before);
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    node.parent = this;
  }

  remove(): void {
    if (this.parent === undefined) return;
    this.parent.childNodes.splice(this.parent.childNodes.indexOf(this), 1);
    this.parent = undefined;
    this.removed += 1;
  }

  all(tag: string): Element[] {
    return this.childNodes.flatMap((child) => [
      ...(child.tag === tag ? [child] : []),
      ...child.all(tag),
    ]);
  }
}

const target = () => {
  const document = {
    createElement: (tag: string): Element => new Element(tag, document),
  };
  return new Element('div', document);
};

const field = (key: string, value = ''): FieldModel =>
  ({
    key,
    name: 'title',
    label: 'Название',
    value,
    issues: [],
    form: {},
  }) as unknown as FieldModel;

const button = (action: string): PageRowButton => ({
  action,
  label: action,
  input: {},
  available: true,
});

const model = (over: Partial<ScreenModel> = {}): ScreenModel =>
  ({
    screen: 'app/profile/summary',
    note: undefined,
    issues: [],
    confirm: undefined,
    lines: ['строка'],
    rows: [],
    forms: [
      { name: 'add', label: 'Добавить', disabled: false, fields: [field('1')] },
    ],
    links: [{ label: 'дальше', href: '/next' }],
    ...over,
  }) as unknown as ScreenModel;

const setup = () => {
  const root = target();
  const calls: string[] = [];
  const store = {
    enter: (_field: unknown, text: string) => calls.push(`enter ${text}`),
    send: () => calls.push('send'),
    press: (item: PageRowButton) => calls.push(`press ${item.action}`),
    confirm: () => calls.push('confirm'),
  } as unknown as RegionStore;
  const draw = (next: ScreenModel) =>
    drawScreen(root as unknown as HTMLElement, next, store);
  const one = (tag: string) => {
    const [found] = root.all(tag);
    if (found === undefined) throw new Error(`нет ${tag}`);
    return found;
  };
  return { root, calls, draw, one };
};

describe('drawScreen — разметка без фреймворка', () => {
  it('набор уходит в форму на input', () => {
    const t = setup();
    t.draw(model());
    const input = t.one('input');

    input.value = 'Молоко';
    input.oninput?.();

    expect(t.calls).toEqual(['enter Молоко']);
  });

  it('обновление сохраняет поле и кнопки: меняется остальное', () => {
    const t = setup();
    t.draw(model());
    const input = t.one('input');
    const submit = t.one('button');
    input.value = 'Молоко';

    t.draw(
      model({
        note: 'сохранено',
        lines: ['другая', 'вторая'],
        rows: [[button('done')]],
      }),
    );

    expect(t.root.all('input')).toEqual([input]);
    expect(t.root.all('button')).toContain(submit);
    expect([input.removed, input.value]).toEqual([0, 'Молоко']);
    expect(t.root.all('p').map((p) => p.textContent)).toEqual([
      'сохранено',
      'другая',
      'вторая',
    ]);
  });

  it('новая живая форма — новое поле; ушедшее убрано', () => {
    const t = setup();
    t.draw(model());
    const input = t.one('input');

    t.draw(
      model({
        forms: [
          {
            name: 'add',
            label: 'Добавить',
            disabled: true,
            fields: [field('2', 'заново')],
          },
        ] as unknown as ScreenModel['forms'],
        links: [],
      }),
    );

    expect(t.one('input')).not.toBe(input);
    expect(t.one('input').defaultValue).toBe('заново');
    expect(t.one('button').disabled).toBe(true);
    expect(t.root.all('a')).toEqual([]);
  });

  it('сохранённая кнопка зовёт жест новой модели', () => {
    const t = setup();
    t.draw(model({ rows: [[button('done')]] }));
    const [first] = t.root.all('button');
    t.draw(model({ rows: [[button('done')]] }));

    first?.onclick?.();
    t.one('form').onsubmit?.({ preventDefault: () => {} });

    expect(t.calls).toEqual(['press done', 'send']);
  });
});

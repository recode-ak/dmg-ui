import { describe, expect, it } from 'bun:test';
import type { PageForm, PageRowButton } from 'dmg-ui/web-ui';
import { screenModel } from '../screen-model';
import type {
  FieldModel,
  FormModel,
  RowButtonModel,
  ScreenModel,
} from '../screen-model.types';
import type { SessionRegion } from '../screen-session';
import { drawScreen, type ScreenActions } from './plain-draw';

/** Узел разметки: ровно то, чем пользуется отрисовка. */
class Element {
  readonly childNodes: Element[] = [];
  readonly dataset: Record<string, string> = {};
  /** Сколько раз узел вынимали: вынутое поле теряет фокус. */
  removed = 0;
  private own = '';
  get textContent(): string {
    return this.childNodes.length === 0
      ? this.own
      : this.childNodes.map((child) => child.textContent).join('');
  }
  set textContent(value: string) {
    for (const child of [...this.childNodes]) child.remove();
    this.own = value;
  }
  name = '';
  type = '';
  href = '';
  value = '';
  defaultValue = '';
  disabled = false;
  oninput: (() => void) | null = null;
  onclick: (() => void) | null = null;
  onsubmit: ((event: { preventDefault(): void }) => void) | null = null;
  onchange: (() => void) | null = null;
  checked = false;
  readonly attributes: Record<string, string> = {};
  private parent: Element | undefined;

  constructor(
    readonly tag: string,
    readonly ownerDocument: unknown,
  ) {}

  closest(): Element | null {
    return null;
  }

  querySelector(): Element | null {
    return null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
  }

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

/** Поле с привязкой, записывающей набранное в `calls`. */
const field = (key: string, value = '', calls: string[] = []): FieldModel =>
  ({
    key,
    name: 'title',
    label: 'Название',
    value,
    issues: [],
    disabled: false,
    binding: { onInput: (raw: string) => calls.push(`input ${raw}`) },
  }) as unknown as FieldModel;

const button = (name: string): RowButtonModel => ({
  key: name,
  name,
  label: name,
  idle: false,
  busy: false,
  why: undefined,
  source: { action: name } as unknown as PageRowButton,
});

const adding = (fields: FieldModel[], busy = false): FormModel => ({
  name: 'add',
  place: 'primary',
  weight: 'alt',
  button: { ...button('add'), label: 'Добавить', idle: busy, busy },
  whyId: 'why-s0-add',
  fields,
  open: false,
  source: {} as PageForm,
});

const model = (over: Partial<ScreenModel> = {}): ScreenModel =>
  ({
    screen: 'app/profile/summary',
    title: undefined,
    hint: undefined,
    note: undefined,
    issues: [],
    confirm: undefined,
    facts: [{ label: 'Учётная запись', text: 'строка' }],
    items: undefined,
    rows: [],
    forms: [adding([field('1')])],
    links: [{ label: 'дальше', href: '/next' }],
    ...over,
  }) as unknown as ScreenModel;

const setup = () => {
  const root = target();
  const calls: string[] = [];
  const page = {
    send: async () => calls.push('send'),
    press: async (item: PageRowButton) => calls.push(`press ${item.action}`),
    confirm: async () => calls.push('confirm'),
    decline: () => calls.push('decline'),
    check: async () => {
      calls.push('check');
      return undefined;
    },
  } as unknown as ScreenActions;
  const draw = (next: ScreenModel) =>
    drawScreen(root as unknown as HTMLElement, next, page);
  const one = (tag: string) => {
    const [found] = root.all(tag);
    if (found === undefined) throw new Error(`нет ${tag}`);
    return found;
  };
  return { root, calls, draw, one };
};

describe('drawScreen — разметка без фреймворка', () => {
  it('«Отмена», пока «Да» в пути, — aria-disabled', () => {
    const t = setup();
    const confirm = (busy: boolean) => ({
      label: 'Да?',
      description: '',
      yes: { ...button('complete'), key: 'yes', idle: busy, busy },
      no: { idle: busy },
    });
    const no = () => t.root.all('button')[1]?.attributes['aria-disabled'];

    t.draw(model({ confirm: confirm(false), forms: [] }));
    expect(no()).toBeUndefined();
    t.draw(model({ confirm: confirm(true), forms: [] }));
    expect(no()).toBe('true');
  });

  it('причина и замечания связаны с кнопкой и полем', () => {
    const { root, draw } = setup();
    const form = adding([{ ...field('r-1:title'), issues: ['Заполни'] }]);

    draw(
      model({
        forms: [
          {
            ...form,
            whyId: 'why-s1-add',
            button: { ...form.button, why: 'Нельзя' },
          },
        ],
      }),
    );

    const [input] = root.all('input');
    const [submit] = root.all('button');
    const byId = new Map(
      root.all('p').map((found) => [found.attributes.id, found.textContent]),
    );
    expect(byId.get(input?.attributes['aria-describedby'])).toBe('Заполни');
    expect(submit?.attributes['aria-describedby']).toBe('why-s1-add');
    expect(byId.get('why-s1-add')).toBe('Нельзя');
  });

  it('отметка, которую страница не приняла, откатывается следующей отрисовкой', () => {
    const t = setup();
    const pick = {
      label: 'Отметить: Хлеб',
      value: 'a',
      chosen: false,
      idle: false,
      busy: false,
      field: 'taskId',
      form: {} as PageForm,
    };
    const rows = [
      {
        key: 'a',
        title: 'Хлеб',
        detail: undefined,
        open: undefined,
        actions: [],
        pick,
      },
    ];
    const listed = model({ items: { none: '', rows }, forms: [] });
    t.draw(listed);
    const box = t.one('input');
    // Человек отметил, а выбор не принят: вид прежний.
    box.checked = true;

    t.draw(listed);

    expect(box.checked).toBe(false);
  });

  it('набор уходит в живую форму на input', () => {
    const t = setup();
    t.draw(model({ forms: [adding([field('1', '', t.calls)])] }));
    const input = t.one('input');

    input.value = 'Молоко';
    input.oninput?.();

    expect(t.calls).toEqual(['input Молоко']);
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
        facts: [{ label: 'Номер', text: 'другая' }],
        rows: [[button('done')]],
      }),
    );

    expect(t.root.all('input')).toEqual([input]);
    expect(t.root.all('button')).toContain(submit);
    expect([input.removed, input.value]).toEqual([0, 'Молоко']);
    expect(t.root.all('p').map((p) => p.textContent)).toEqual(['сохранено']);
    expect(t.root.all('dd').map((dd) => dd.textContent)).toEqual(['другая']);
  });

  it('кнопка, ставшая занятой, остаётся тем же узлом: «Отправляем» внутри', () => {
    const t = setup();
    t.draw(model());
    const submit = t.one('button');

    t.draw(model({ forms: [adding([field('1')], true)] }));

    expect(t.one('button')).toBe(submit);
    expect(submit.removed).toBe(0);
    expect(submit.attributes).toMatchObject({
      'aria-disabled': 'true',
      'aria-busy': 'true',
    });
    expect(submit.childNodes.map((part) => part.textContent)).toEqual([
      'Добавить',
      'Отправляем',
    ]);
    expect(t.root.all('p').map((p) => p.textContent)).toEqual([
      'Ответа пока нет, ждём',
    ]);

    t.draw(model());

    expect(t.one('button')).toBe(submit);
    expect([submit.textContent, submit.childNodes]).toEqual(['Добавить', []]);
    expect(submit.attributes['aria-busy']).toBeUndefined();
    expect(t.root.all('p')).toEqual([]);
  });

  it('новая живая форма — новое поле; ушедшее убрано', () => {
    const t = setup();
    t.draw(model());
    const input = t.one('input');

    t.draw(model({ forms: [adding([field('2', 'заново')])], links: [] }));

    expect(t.one('input')).not.toBe(input);
    expect(t.one('input').defaultValue).toBe('заново');
    expect(t.root.all('a')).toEqual([]);
  });

  it('сохранённая кнопка зовёт жест новой модели', () => {
    const t = setup();
    t.draw(model({ rows: [[button('done')]] }));
    const first = () =>
      t.root.all('button').find((found) => found.textContent === 'done');
    const kept = first();
    t.draw(model({ rows: [[button('done')]] }));

    expect(first()).toBe(kept);
    kept?.onclick?.();
    t.one('form').onsubmit?.({ preventDefault: () => {} });

    expect(t.calls).toEqual(['press done', 'send']);
  });

  it('вопрос — своим блоком с фокусом и именем из его слов', () => {
    const t = setup();
    t.draw(
      model({
        title: 'Мои задачи',
        note: 'Заметка',
        issues: ['Замечание'],
        confirm: {
          label: 'Выполнить выбранные задачи?',
          description: 'Нельзя вернуть.',
          yes: button('completeSelected'),
          no: { idle: false },
        },
      }),
    );

    const [question] = t.root
      .all('div')
      .filter((found) => 'data-question' in found.attributes);
    expect(question?.attributes).toMatchObject({
      tabindex: '-1',
      role: 'group',
      'aria-label': 'Выполнить выбранные задачи?',
    });
    expect(question?.all('button')).toHaveLength(2);
    // Надпись вопроса — заголовок раздела: от пояснения её видно.
    expect(question?.all('p')[0]?.attributes.class).toBe('dmg-part');
    expect(t.one('h1').attributes.tabindex).toBe('-1');
    expect(
      t.root.all('p').filter((found) => 'data-answer' in found.attributes),
    ).toHaveLength(2);
  });

  it('название строки — между вопросом и пояснением и в имени группы', () => {
    const t = setup();
    const asked = (about?: string) =>
      model({
        confirm: {
          label: 'Закрыть заявку?',
          ...(about === undefined ? {} : { about }),
          description: 'Нельзя вернуть.',
          yes: button('close'),
          no: { idle: false },
        },
      });
    const question = () => {
      const [found] = t.root
        .all('div')
        .filter((div) => 'data-question' in div.attributes);
      return [
        found?.attributes['aria-label'],
        found?.all('p').map((p) => p.textContent),
      ];
    };

    t.draw(asked('Течёт кран'));
    expect(question()).toEqual([
      'Закрыть заявку? Течёт кран',
      ['Закрыть заявку?', 'Течёт кран', 'Нельзя вернуть.'],
    ]);

    t.draw(asked());
    expect(question()).toEqual([
      'Закрыть заявку?',
      ['Закрыть заявку?', 'Нельзя вернуть.'],
    ]);
  });
});

const act = (
  name: string,
  place: FormModel['place'],
  weight: FormModel['weight'] = 'alt',
): FormModel => ({
  name,
  place,
  weight,
  button: button(name),
  whyId: `why-s0-${name}`,
  fields: [],
  open: false,
  source: {} as PageForm,
});

describe('drawScreen — расстановка из модели', () => {
  const classes = (found: Element[]) =>
    found.map((item) => item.attributes.class);

  it('свёрнутая — справа строкой `.dmg-fold`, действия — по весу; `.dmg-go` одна', () => {
    const t = setup();

    t.draw(
      model({
        forms: [
          adding([field('1')]),
          act('plan', 'folded'),
          act('next', 'action'),
          act('wipe', 'action', 'even'),
          act('gone', 'none'),
        ],
      }),
    );

    expect(classes(t.root.all('button'))).toEqual([
      'dmg-go',
      'dmg-even',
      'dmg-alt',
      'dmg-even',
    ]);
    expect(classes(t.root.all('details'))).toEqual(['dmg-fold']);
    expect(
      t.root.all('div').find((item) => item.attributes.class === 'app-aside'),
    ).toBeDefined();
  });

  it('справа нечего — колонки нет', () => {
    const t = setup();

    t.draw(model());

    expect(classes(t.root.all('div'))).not.toContain('app-aside');
    expect(classes(t.root.all('div'))).not.toContain('app-beside');
  });
});

describe('drawScreen — «Проверить» (D-UI-248)', () => {
  it('кнопка сразу после заметки, вне role="status", и переживает обновление', () => {
    const t = setup();
    const next = (idle: boolean) =>
      model({ note: 'заметка', check: { idle }, forms: [], links: [] });

    t.draw(next(false));
    const [section] = t.root.childNodes;
    const main = section?.childNodes[0]?.childNodes[0];
    const [note, check] = main?.childNodes ?? [];
    expect(note?.attributes.role).toBe('status');
    expect(note?.textContent).toBe('заметка');
    expect(check?.textContent).toBe('Проверить');
    expect(check?.attributes['aria-disabled']).toBeUndefined();
    check?.onclick?.();
    expect(t.calls).toEqual(['check']);

    t.draw(next(true));
    expect(main?.childNodes[1]).toBe(check as never);
    expect(check?.attributes['aria-disabled']).toBe('true');
    expect(check?.removed).toBe(0);
  });

  it('своя подпись кнопки — «Обновить»', () => {
    const t = setup();

    t.draw(
      model({
        note: 'заметка',
        check: { idle: false, label: 'Обновить' },
        forms: [],
        links: [],
      }),
    );
    const [button] = t.root.all('button');
    expect(button?.textContent).toBe('Обновить');
    button?.onclick?.();
    expect(t.calls).toEqual(['check']);
  });

  it('без check кнопки нет', () => {
    const t = setup();

    t.draw(model({ note: 'заметка', forms: [], links: [] }));

    expect(t.root.all('button')).toEqual([]);
  });
});

describe('drawScreen — строка с недоступным открывающим действием', () => {
  it('название текстом, причина — в ряду строки', () => {
    const card = {
      kind: 'action',
      name: 'card',
      key: 'action:card',
      label: 'Карточка',
      primary: false,
      available: false,
      reason: 'Нет доступа',
    } as unknown as PageForm;
    const region = {
      state: {
        status: 'ready',
        address: { screen: 'set/mod/list', params: {} },
        view: { data: {} },
        refreshing: false,
        issues: [],
      },
      forms: { forms: [card], links: [], rows: [] },
      past: false,
      busy: new Set(),
      scope: 's0',
    } as unknown as SessionRegion;
    const t = setup();

    t.draw(
      screenModel(region, () => ({
        title: 'Задачи',
        show: () => ({
          items: {
            list: 'none',
            none: '',
            rows: [{ title: 'Хлеб', opens: 'card' }],
          },
        }),
      })),
    );

    expect(t.one('span').textContent).toBe('Хлеб');
    const acts = t.root
      .all('div')
      .find((found) => found.attributes.class === 'app-acts');
    expect(acts?.all('small').map((found) => found.textContent)).toEqual([
      'Нет доступа',
    ]);
    expect(t.root.all('button')).toEqual([]);
  });
});

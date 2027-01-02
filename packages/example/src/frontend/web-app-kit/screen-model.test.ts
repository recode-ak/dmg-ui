import { describe, expect, it } from 'bun:test';
import { InputForm } from 'dmg-ui';
import type { PageForm, PageRowButton } from 'dmg-ui/web-ui';
import * as v from 'valibot';
import {
  formClass,
  pageLabel,
  screenLayout,
  screenModel,
} from './screen-model';
import type { ScreenDraws } from './screen-model.types';
import { ScreenSession, type SessionRegion } from './screen-session';
import type { ScreenShow } from './screen-views';

const ADDRESS = { screen: 'set/mod/list', params: { page: 0 } };

const titleForm = (): InputForm =>
  InputForm.of(v.object({ title: v.pipe(v.string(), v.minLength(3)) }), {
    fields: [
      {
        name: 'title',
        label: 'Название',
        hint: 'Коротко',
        kind: 'string',
        required: true,
        secret: false,
      } as never,
    ],
  });

const action = (name: string, over: Partial<PageForm> = {}): PageForm => ({
  kind: 'action',
  name,
  key: `action:${name}`,
  label: name,
  description: '',
  primary: false,
  available: true,
  ...over,
});

const button = (
  name: string,
  label: string,
  id: string,
  over: Partial<PageRowButton> = {},
): PageRowButton => ({
  action: name,
  label,
  input: { taskId: id },
  available: true,
  ...over,
});

const ROWS = [
  [
    button('open', 'Хлеб', 'a'),
    button('complete', '✅ Выполнить', 'a', {
      available: false,
      reason: 'Нельзя',
    }),
  ],
  [button('open', '✅ Молоко', 'b'), button('complete', 'Выполнить', 'b')],
];

const SHOW: ScreenShow = {
  facts: [{ label: 'Состояние', text: 'Открыта' }],
  items: {
    list: 'tasks',
    none: 'Задач пока нет',
    pick: { form: 'toggle', field: 'taskId' },
    rows: [
      { title: 'Хлеб', detail: 'Открыта', pick: { value: 'a', chosen: false } },
      { title: 'Молоко', detail: 'Выполнена', actions: ['open'] },
    ],
  },
};

const draws =
  (show: ScreenShow = SHOW): ScreenDraws =>
  () => ({ title: 'Мои задачи', show: () => show });

const region = (
  forms: readonly PageForm[],
  over: Partial<SessionRegion['state']> = {},
  more: Partial<SessionRegion> = {},
): SessionRegion => ({
  state: {
    status: 'ready',
    address: ADDRESS,
    view: { data: {}, hint: 'Подсказка' } as never,
    refreshing: false,
    issues: [],
    ...over,
  },
  forms: {
    forms,
    links: [
      { name: 'a', label: 'Свой', link: 'https://example.org/a' },
      { name: 'b', label: 'Чужой', link: 'javascript:alert(1)' },
    ],
    rows: [{ list: 'tasks', rows: ROWS }],
  },
  past: false,
  busy: new Set(),
  scope: 's1',
  ...more,
});

const create = (over: Partial<PageForm> = {}) =>
  action('create', {
    key: 'r-1',
    primary: true,
    form: titleForm(),
    ...over,
  });

describe('screenModel — область глазами разметки', () => {
  it('заголовок, подсказка, заметка, факты и безопасные ссылки', () => {
    const model = screenModel(region([], { note: 'заметка' }), draws());

    expect(model.screen).toBe('set/mod/list');
    expect([model.title, model.hint, model.note]).toEqual([
      'Мои задачи',
      'Подсказка',
      'заметка',
    ]);
    expect(model.facts).toEqual([{ label: 'Состояние', text: 'Открыта' }]);
    expect(model.links.map((link) => link.href)).toEqual([
      'https://example.org/a',
    ]);
  });

  it('id причины — свой у каждой области: тот же экран стоит дважды', () => {
    const why = (scope: string) =>
      screenModel(region([create()], {}, { scope }), draws()).forms[0]?.whyId;

    expect(why('s1')).toBe('why-s1-create');
    expect(why('s2')).toBe('why-s2-create');
  });

  it('кнопка с названием встаёт на место названия; выполненная — без «Выполнить»', () => {
    const [bread, milk] = screenModel(region([]), draws()).items?.rows ?? [];

    expect(bread?.open?.label).toBe('Хлеб');
    // Правило 1: недоступное действие строки не показывается, даже с причиной.
    expect(bread?.actions).toEqual([]);
    expect(milk?.open?.label).toBe('Молоко');
    expect(milk?.actions).toEqual([]);
  });

  it('блок строк списка не повторяется вторым рядом; чужой — остаётся', () => {
    expect(screenModel(region([]), draws()).rows).toEqual([]);
    expect(screenModel(region([]), draws({})).rows).toHaveLength(2);
  });

  it('пустой список — слово вместо него', () => {
    const show = { items: { list: 'tasks', none: 'Пусто', rows: [] } };

    expect(screenModel(region([]), draws(show)).items).toEqual({
      none: 'Пусто',
      rows: [],
    });
  });

  it('формы по местам: главная, без полей и свёрнутые; отметка и действия строк — не формы', () => {
    const forms = [
      create(),
      action('plan', { key: 'r-2', form: titleForm() }),
      action('next'),
      action('toggle', { kind: 'local', form: titleForm() }),
      action('complete', { row: true }),
    ];

    const model = screenModel(region(forms), draws());

    expect(model.forms.map((form) => [form.name, form.place])).toEqual([
      ['create', 'primary'],
      ['plan', 'folded'],
      ['next', 'action'],
    ]);
  });

  it('main: названное действие без полей — главная, недоступное им не становится', () => {
    const place = (over: Partial<PageForm>) =>
      screenModel(
        region([action('complete', over)]),
        draws({ main: 'complete' }),
      ).forms.map((form) => form.place);

    expect(place({})).toEqual(['primary']);
    expect(place({ available: false, reason: 'Уже выполнена' })).toEqual([
      'none',
    ]);
  });

  it('форма в модели — та же ссылка: по ней пакет узнаёт, что отправлять', () => {
    const complete = action('complete');

    const [model] = screenModel(
      region([complete]),
      draws({ main: 'complete' }),
    ).forms;

    expect(model?.source).toBe(complete);
  });

  it('omit: действие экрана не рисуется ни формой, ни кнопкой строки', () => {
    const show = { omit: ['close', 'complete'] };

    const model = screenModel(region([action('close')]), draws(show));

    expect(model.forms).toEqual([]);
    expect(model.rows.flat().map((item) => item.name)).toEqual([
      'open',
      'open',
    ]);
  });

  it('idle — без связи, при ожидании, при прежнем экране и при причине; причина только у последней', () => {
    const one = (
      over: Partial<PageForm>,
      state: Partial<SessionRegion['state']> = {},
      more: Partial<SessionRegion> = {},
    ) => {
      const model = screenModel(region([create(over)], state, more), draws());
      const found = model.forms[0]?.button;
      return [found?.idle, found?.busy, found?.why];
    };
    const busy = new Set([ScreenSession.key(ADDRESS, 'create')]);

    expect(one({})).toEqual([false, false, undefined]);
    expect(one({}, { stale: 'offline' })).toEqual([true, false, undefined]);
    expect(one({}, {}, { busy })).toEqual([true, true, undefined]);
    expect(one({}, {}, { past: true })).toEqual([true, false, undefined]);
    expect(one({ available: false, reason: 'Много' })).toEqual([
      true,
      false,
      'Много',
    ]);
  });

  it('кнопка строки занята своим входом', () => {
    const busy = new Set([
      ScreenSession.key(ADDRESS, 'complete', { taskId: 'b' }),
    ]);

    const model = screenModel(region([], {}, { busy }), draws({}));

    expect(model.rows.flat().map((item) => item.busy)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('отметка строки — локальное действие с подписью по названию', () => {
    const toggle = action('toggle', { kind: 'local', form: titleForm() });

    const [bread, milk] =
      screenModel(region([toggle]), draws()).items?.rows ?? [];

    expect(bread?.pick).toMatchObject({
      label: 'Отметить: Хлеб',
      value: 'a',
      chosen: false,
      field: 'taskId',
    });
    expect(bread?.pick?.form).toBe(toggle);
    expect(milk?.pick).toBeUndefined();
  });

  it('вопрос перед действием: «Да» занята ответом этого действия', () => {
    const confirm = { action: 'wipe', label: 'Точно?', description: 'Совсем' };
    const busy = new Set([ScreenSession.key(ADDRESS, 'wipe')]);

    const model = screenModel(region([], { confirm }, { busy }), draws());

    expect(model.confirm).toMatchObject({
      label: 'Точно?',
      description: 'Совсем',
      yes: { label: 'Да', busy: true, idle: true },
    });
  });

  it('поле: виджет, подсказка, значение и замечания из живой формы', () => {
    const form = titleForm();
    form.enter('title', 'ab');
    form.submit();

    const field = screenModel(region([create({ form })]), draws()).forms[0]
      ?.fields[0];

    expect(field).toMatchObject({
      widget: 'text',
      label: 'Название',
      hint: 'Коротко',
      value: 'ab',
    });
    expect(field?.issues.length).toBeGreaterThan(0);
  });

  it('ключ поля — от ключа формы: новая форма — новое поле', () => {
    const form = titleForm();
    const keyOf = (key: string) =>
      screenModel(region([create({ form, key })]), draws()).forms[0]?.fields[0]
        ?.key;

    expect(keyOf('r-1')).toBe(keyOf('r-1'));
    expect(keyOf('r-2')).not.toBe(keyOf('r-1'));
  });

  it('без данных вида фактов и строк нет', () => {
    const model = screenModel(
      region([], { status: 'loading', view: undefined }),
      draws(),
    );

    expect([model.facts, model.items]).toEqual([[], undefined]);
  });

  it('секрет читается только, пока ответ идёт; поля недоступной формы не правятся', () => {
    const fieldOf = (over: Partial<PageForm>, busy: string[] = []) => {
      const form = InputForm.of(v.object({ code: v.string() }), {
        fields: [
          {
            name: 'code',
            label: 'Код',
            kind: 'string',
            required: true,
            secret: true,
          } as never,
        ],
      });
      const model = screenModel(
        region([create({ form, ...over })], {}, { busy: new Set(busy) }),
        draws(),
      );
      const found = model.forms[0]?.fields[0];
      return [found?.widget, found?.readonly, found?.disabled];
    };

    expect(fieldOf({})).toEqual(['secret', false, false]);
    expect(fieldOf({}, [ScreenSession.key(ADDRESS, 'create')])).toEqual([
      'secret',
      true,
      false,
    ]);
    expect(fieldOf({ available: false, reason: 'Нельзя' })).toEqual([
      'secret',
      false,
      true,
    ]);
    // Без связи причины нет — поле работает.
    expect(fieldOf({ available: false })).toEqual(['secret', false, false]);
  });
});

describe('screenModel — вопрос перед действием', () => {
  const question = {
    action: 'completeSelected',
    label: 'Да?',
    description: '',
  };
  const asked = (more: Partial<SessionRegion> = {}, stale?: 'offline') =>
    screenModel(
      region(
        [],
        { confirm: question, ...(stale === undefined ? {} : { stale }) },
        more,
      ),
      draws(),
    ).confirm;

  it('«Да» в пути — «Отмену» не нажать; без связи — можно', () => {
    const busy = new Set([ScreenSession.key(ADDRESS, question.action)]);

    expect(asked()?.no).toEqual({ idle: false });
    expect(asked({ busy })?.no).toEqual({ idle: true });
    expect(asked({}, 'offline')?.no).toEqual({ idle: false });
  });

  const about = (
    input: unknown,
    action = 'complete',
    show: ScreenShow = SHOW,
  ) =>
    screenModel(
      region([], {
        confirm: {
          action,
          label: 'Точно?',
          description: '',
          ...(input === undefined ? {} : { input }),
        },
      }),
      draws(show),
    ).confirm?.about;

  it('действие строки: вопрос называет строку — по вводу, а не по действию', () => {
    expect([about({ taskId: 'b' }), about({ taskId: 'a' })]).toEqual([
      'Молоко',
      'Хлеб',
    ]);
  });

  it('строки нет, действие не строки, списка строк нет — вопрос без названия', () => {
    expect([
      about({ taskId: 'ушла' }),
      about({ taskId: 'b' }, 'wipe'),
      about(undefined),
      about({ taskId: 'b' }, 'complete', {}),
      about({ taskId: 'b' }, 'complete', {
        items: { list: 'другой', none: '', rows: [{ title: 'Чужая' }] },
      }),
    ]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('screenModel — отметка, ждущая ответа', () => {
  it('занята только своя строка, и флажок не гаснет', () => {
    const toggle = action('toggle', { kind: 'local' });
    const value = region(
      [toggle],
      {},
      {
        busy: new Set([ScreenSession.key(ADDRESS, 'toggle', 'a')]),
        forms: { forms: [toggle], links: [], rows: [] },
      },
    );

    const [bread] = screenModel(value, draws()).items?.rows ?? [];

    expect(bread?.pick).toMatchObject({ busy: true, idle: false });
  });
});

describe('screenModel — «Проверить» (D-UI-248)', () => {
  const at = (
    over: Partial<SessionRegion['state']>,
    more: Partial<SessionRegion> = {},
  ) => screenModel(region([], over, more), draws()).check;

  it('есть, пока у состояния есть check; без него — нет', () => {
    expect(at({ note: 'заметка' })).toBeUndefined();
    expect(at({ note: 'заметка', check: true })).toEqual({ idle: false });
  });

  it('повторы чтения кончились — кнопка «Обновить» на том же месте', () => {
    expect(at({ note: 'заметка', catchUp: true })).toEqual({
      idle: false,
      label: 'Обновить',
    });
    expect(at({ catchUp: true, refreshing: true })?.idle).toBe(true);
  });

  it('пока читается и на прежнем экране — не нажать', () => {
    expect(at({ check: true, refreshing: true })).toEqual({ idle: true });
    expect(at({ check: true }, { past: true })).toEqual({ idle: true });
  });
});

/** Действие с вопросом: выполнить или удалить. */
const asking = (name: string, over: Partial<PageForm> = {}) =>
  action(name, { confirm: { label: 'Точно?', description: '' }, ...over });

/** Список с отметками; `chosen` — стоит ли хоть одна. */
const picking = (chosen: boolean): ScreenShow => ({
  items: {
    list: 'tasks',
    none: '',
    pick: { form: 'toggle', field: 'taskId' },
    rows: [{ title: 'Хлеб', pick: { value: 'a', chosen } }],
  },
});

const toggle = action('toggle', { kind: 'local', form: titleForm() });

describe('screenModel — недоступное не показываем', () => {
  const placed = (forms: readonly PageForm[]) =>
    screenModel(region(forms), draws()).forms.map((form) => form.place);

  it('с причиной не главное — нигде; главное с причиной остаётся', () => {
    const gone = { available: false, reason: 'Нельзя' };

    expect(
      placed([
        action('next', gone),
        action('plan', { ...gone, form: titleForm() }),
        create(gone),
      ]),
    ).toEqual(['none', 'none', 'primary']);
  });

  it('без связи остаётся всё: причины нет', () => {
    const model = screenModel(
      region([action('next'), action('plan', { form: titleForm() })], {
        stale: 'offline',
      }),
      draws(),
    );

    expect(model.forms.map((form) => form.place)).toEqual(['action', 'folded']);
  });

  it('строку открывают действием без полей с причиной: название остаётся, действие — в ряду строки', () => {
    const inRow = (over: Partial<PageForm>) => {
      const model = screenModel(
        region([action('card', over)]),
        draws({
          items: {
            list: 'none',
            none: '',
            rows: [{ title: 'Хлеб', opens: 'card' }],
          },
        }),
      );
      const [row] = model.items?.rows ?? [];
      return [
        row?.opens?.name,
        row?.forms?.map((form) => [form.name, form.button.why]),
        model.forms,
      ];
    };

    expect(inRow({})).toEqual(['card', undefined, []]);
    expect(inRow({ available: false, reason: 'Нет доступа' })).toEqual([
      undefined,
      [['card', 'Нет доступа']],
      [],
    ]);
  });

  it('строку открывает её действие: название целиком, хотя подпись короче', () => {
    const rowOf = (opens: string | undefined, actions?: readonly string[]) => {
      const [row] =
        screenModel(
          region([]),
          draws({
            items: {
              list: 'tasks',
              none: '',
              rows: [
                {
                  title: 'Хлеб ржаной, две буханки',
                  ...(opens === undefined ? {} : { opens }),
                  ...(actions === undefined ? {} : { actions }),
                },
                { title: 'Молоко' },
              ],
            },
          }),
        ).items?.rows ?? [];
      return [row?.open?.label, row?.actions.map((item) => item.label)];
    };

    expect(rowOf(undefined)).toEqual([undefined, ['Хлеб']]);
    expect(rowOf('open')).toEqual(['Хлеб ржаной, две буханки', []]);
    expect(rowOf('open', [])).toEqual(['Хлеб ржаной, две буханки', []]);
  });

  it('действие строки с причиной не попадает и в чужие блоки', () => {
    const names = screenModel(region([]), draws({}))
      .rows.flat()
      .map((item) => item.name);

    expect(names).toEqual(['open', 'open', 'complete']);
  });
});

describe('screenModel — вес действия без полей', () => {
  const weights = (forms: readonly PageForm[], show: ScreenShow) => {
    const model = screenModel(region(forms), draws(show));
    return screenLayout(model).actions.map((form) => [
      form.name,
      formClass(form),
    ]);
  };
  const next = action('next');

  it('отметок нет — «Выполнить выбранные» с причиной не выходит вовсе', () => {
    const none = asking('wipe', { available: false, reason: 'Отметь' });

    expect(weights([none, next, toggle], picking(false))).toEqual([
      ['next', 'dmg-alt'],
    ]);
  });

  it('отметка стоит — контур и первым, прочее — черта', () => {
    const model = screenModel(
      region([next, asking('wipe'), asking('drop'), toggle]),
      draws(picking(true)),
    );

    expect(screenLayout(model).actions.map((form) => formClass(form))).toEqual([
      'dmg-even',
      'dmg-alt',
      'dmg-alt',
    ]);
    expect(screenLayout(model).actions[0]?.name).toBe('wipe');
    expect(screenLayout(model).acts).toBe('dmg-acts');
  });

  it('действие с вопросом без отмеченного — черта', () => {
    const facts = { facts: [{ label: 'a', text: 'b' }] };

    expect(weights([asking('wipe')], facts)).toEqual([['wipe', 'dmg-alt']]);
    expect(weights([asking('wipe'), toggle], picking(false))).toEqual([
      ['wipe', 'dmg-alt'],
    ]);
    expect(screenLayout(screenModel(region([next]), draws())).acts).toBe(
      'app-acts',
    );
  });
});

describe('screenModel — колонка справа', () => {
  const plan = action('plan', { form: titleForm() });
  const beside = (forms: readonly PageForm[], show: ScreenShow) =>
    screenLayout(
      screenModel(
        region(forms, {}, { forms: { forms, links: [], rows: [] } }),
        draws(show),
      ),
    );
  const empty = { items: { list: 'tasks', none: 'Пусто', rows: [] } };

  it('свёрнутая форма — справа, действие без полей — никогда', () => {
    const layout = beside([create(), plan, action('next')], empty);

    expect(layout.beside).toBe(true);
    expect(layout.folded.map((form) => form.name)).toEqual(['plan']);
    expect(layout.actions.map((form) => form.name)).toEqual(['next']);
  });

  it('есть строки — справа; нет ни главной, ни строк — слева', () => {
    expect(beside([plan], picking(false)).beside).toBe(true);
    expect(beside([plan], empty).beside).toBe(false);
    expect(beside([create()], picking(false)).beside).toBe(false);
  });
});

describe('screenModel — надписи страницы', () => {
  it('pageLabel снимает эмодзи в начале, и только там', () => {
    expect(
      ['✅ Выполнить', '➕ Добавить', 'ℹ️ Часть', 'Итог ✅', '3 задачи'].map(
        pageLabel,
      ),
    ).toEqual(['Выполнить', 'Добавить', 'Часть', 'Итог ✅', '3 задачи']);
  });

  it('pageLabel снимает эмодзи и у подписи внутри «»', () => {
    expect(
      pageLabel('«✅ Выполнить». Не выполнено. «➕ Создать». Итог ✅'),
    ).toBe('«Выполнить». Не выполнено. «Создать». Итог ✅');
  });

  it('эмодзи снят с кнопки и заметки, отмеченная строка по-прежнему открывается', () => {
    const model = screenModel(
      region([action('all', { label: '✅ Все' })], { note: '✅ Готово' }),
      draws(),
    );

    expect([model.forms[0]?.button.label, model.note]).toEqual([
      'Все',
      'Готово',
    ]);
    expect(model.items?.rows[1]?.open?.label).toBe('Молоко');
  });

  it('отметка выбора в чужом блоке строк остаётся', () => {
    const forms = [action('open', { kind: 'local' })];
    const labels = screenModel(region(forms), draws({}))
      .rows.flat()
      .map((item) => item.label);

    expect(labels).toContain('✅ Молоко');
  });

  it('заголовок и строка над ним — из данных; нет — имя экрана', () => {
    const own = screenModel(
      region([]),
      draws({ title: 'Хлеб', before: 'Сейчас' }),
    );
    const plain = screenModel(region([]), draws());

    expect([own.title, own.before]).toEqual(['Хлеб', 'Сейчас']);
    expect([plain.title, plain.before]).toEqual(['Мои задачи', undefined]);
  });
});

describe('screenModel — пока стоит вопрос', () => {
  const asked = () => {
    const forms = [
      create(),
      asking('complete', { label: '✅ Выполнить все' }),
      toggle,
    ];
    return screenModel(
      region(forms, {
        confirm: { action: 'complete', label: 'Точно?', description: '' },
      }),
      draws(picking(true)),
    );
  };

  it('кнопка названа действием', () => {
    expect(asked().confirm?.yes.label).toBe('Выполнить все');
  });

  it('форм, ссылок и действий строк нет, отметки не нажать', () => {
    const model = asked();

    expect([model.forms, model.links, model.rows]).toEqual([[], [], []]);
    expect(model.items?.rows[0]).toMatchObject({
      open: undefined,
      actions: [],
      pick: { chosen: true, idle: true },
    });
  });
});

describe('screenModel — действия экрана в строке (вклад раздела)', () => {
  const show: ScreenShow = {
    below: 'под заголовком',
    items: {
      list: 'sections',
      none: '',
      rows: [
        { title: 'Дела', forms: ['all', 'add', 'full'] },
        { title: 'Запись', opens: 'card' },
      ],
    },
    omit: ['page'],
  };
  const found = region([
    action('all'),
    action('add', { form: titleForm() }),
    action('full', { available: false, reason: 'На пределе' }),
    action('card'),
    action('other'),
  ]);
  const links = [
    { name: 'page', label: 'Страница', link: 'https://example.org/a' },
    { name: 'site', label: 'Сайт', link: 'https://example.org/b' },
  ];
  const model = screenModel(
    { ...found, forms: { ...found.forms, links } },
    draws(show),
  );
  const [things, account] = model.items?.rows ?? [];

  it('стоят в своей строке, с полями — первыми; недоступного нет', () => {
    expect(things?.forms?.map((form) => form.name)).toEqual(['add', 'all']);
    expect(account?.opens?.name).toBe('card');
  });

  it('внизу экрана их нет; ссылка из `omit` не рисуется', () => {
    expect(model.forms.map((form) => form.name)).toEqual(['other']);
    expect(model.links.map((link) => link.label)).toEqual(['Сайт']);
    expect(model.below).toBe('под заголовком');
  });
});

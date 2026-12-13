import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  GetUserUcDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  type ActionField,
  type ActionOutcome,
  type ActionView,
  type InputForm,
  type LocalOutcome,
  type ScreenInstance,
  ScreenPreview,
} from 'dmg-ui';
import {
  ExampleUiSetDef,
  exampleCodes,
  OWNER,
  ProfileSummaryScreenDef,
  TASK_A,
  TASK_B,
  taskState,
  UserCardScreenDef,
} from 'dmg-ui/example';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import { PAGE_FORM_LIMITS } from './page-form.const';
import type { PageForm, PageFormSpec } from './page-form.types';
import { PageFormModel } from './page-form-model';
import type { PageViewState } from './page-view-state.types';

// Модель формы области — стейтфул-потребитель ядра: на каждое действие или
// локальное действие с полями держит живую `InputForm`, переиспользует её,
// пока адрес области прежний, пересчитывает по новым полям (`rebase`),
// забывает по смене адреса и по исходу (`settle`). Подписи — из Def, доступность
// и причина — из вида (код `availability()` не менялся). Состояния — вид
// экземпляра списка на заглушках портов исполнителя: клиент и провод не нужны.

/** Ключи формы `r-1`, `r-2`, … — по порядку создания форм. */
const counter = () => {
  let n = 0;
  return () => `r-${++n}`;
};

const model = (spec: PageFormSpec = { requestIds: counter() }) =>
  new PageFormModel(ExampleUiSetDef, spec);

const AT = Date.UTC(2026, 0, 1);
const LIMIT_TEXT = 'Слишком много открытых задач';

/** Открытая задача как строка выхода query UC — state целиком. */
const stateRow = (uuid: string, title: string) => ({
  uuid,
  createdAt: AT,
  updatedAt: AT,
  version: 1,
  ownerId: testUuid(1),
  title,
  status: 'open' as const,
});

/** Состояние `ready` по виду экземпляра; отметки — поверх. */
const ready = (
  instance: ScreenInstance,
  marks: Partial<PageViewState> = {},
): PageViewState => {
  const view = instance.view();
  return {
    status: view.status,
    address: view.address,
    view,
    refreshing: false,
    issues: [],
    ...marks,
  };
};

const listed = async (
  kit = new RuntimeKit(),
  context: Parameters<RuntimeKit['openList']>[0] = {},
) => {
  const instance = await kit.openList(context);
  return { kit, instance, state: ready(instance) };
};

const pageOf = (
  forms: { readonly forms: readonly PageForm[] },
  name: string,
): PageForm => {
  const page = forms.forms.find((f) => f.name === name);
  if (page === undefined) throw new Error(`нет формы ${name}`);
  return page;
};

/** Форма `name` из набора модели для состояния. */
const formOf = (
  m: PageFormModel,
  state: PageViewState,
  name: string,
): PageForm => pageOf(m.of(state), name);

/** Живая форма ядра у формы страницы. */
const liveOf = (page: PageForm): InputForm => {
  if (page.form === undefined) throw new Error(`у ${page.name} нет формы`);
  return page.form;
};

const requestIdOf = (page: PageForm): string => liveOf(page).toJSON().requestId;

const viewOf = (state: PageViewState) => {
  if (state.view === undefined) throw new Error('нет вида');
  return state.view;
};

/** Состояние, в котором у действия `name` подменены части вида. */
const patchAction = (
  state: PageViewState,
  name: string,
  patch: Partial<ActionView>,
): PageViewState => ({
  ...state,
  view: {
    ...viewOf(state),
    actions: viewOf(state).actions.map((action) =>
      action.name === name ? { ...action, ...patch } : action,
    ),
  },
});

/** Состояние, в котором у действия `name` подменены поля вида. */
const withFields = (
  state: PageViewState,
  name: string,
  fields: readonly ActionField[],
): PageViewState => patchAction(state, name, { fields });

const titleOf = (state: PageViewState): ActionField => {
  const found = viewOf(state)
    .actions.find((action) => action.name === 'create')
    ?.fields.find((field) => field.name === 'title');
  if (found === undefined) throw new Error('нет поля title');
  return found;
};

const extra = (name: string, rest: Partial<ActionField> = {}): ActionField => ({
  name,
  label: `Поле ${name}`,
  kind: 'string',
  optional: true,
  ...rest,
});

/** Название и `count - 1` необязательных полей: всего `count`. */
const manyFields = (state: PageViewState, count: number) => [
  titleOf(state),
  ...Array.from({ length: count - 1 }, (_, i) => extra(`f${i + 1}`)),
];

/** Тот же экран, другие параметры: адрес области сменился. */
const elsewhere = (state: PageViewState): PageViewState => {
  const current = viewOf(state);
  const address = { ...current.address, params: { page: 7 } };
  return { ...state, address, view: { ...current, address } };
};

/** Состояние, в котором у действия `name` вид сообщает доступность `availability`. */
const withAvailability = (
  state: PageViewState,
  name: string,
  availability: ActionView['availability'],
): PageViewState => patchAction(state, name, { availability });

describe('PageFormModel.of — формы вида экземпляра', () => {
  test('подписи действия и поля — из Def; primary — у основного действия', async () => {
    const { state } = await listed();
    const m = model();

    const create = formOf(m, state, 'create');

    expect(create).toMatchObject({
      kind: 'action',
      name: 'create',
      label: 'Создать задачу',
      description: 'Новая задача в списке.',
      primary: true,
    });
    expect(liveOf(create).field('title').label).toBe('Название задачи');
    expect(formOf(m, state, 'close').primary).toBe(false);
    expect(formOf(m, state, 'open').primary).toBe(false);
  });

  test('порядок — действия в порядке вида, затем локальные действия', async () => {
    const { state } = await listed();

    const forms = model().of(state).forms;

    expect(forms.map((form) => [form.kind, form.name])).toEqual([
      ['action', 'open'],
      ['action', 'complete'],
      ['action', 'create'],
      ['action', 'plan'],
      ['action', 'completeSelected'],
      ['action', 'jumpTo'],
      ['action', 'next'],
      ['action', 'prev'],
      ['action', 'close'],
      ['local', 'toggle'],
    ]);
  });

  test('действие-ссылка — не форма: в формах её нет (D-UI-168)', async () => {
    const { state } = await listed();
    const view = state.view;
    if (view === undefined) throw new Error('вида нет');
    const link: ActionView = {
      name: 'join',
      availability: { kind: 'available' },
      fields: [],
      link: 'https://example.org/join',
    };
    const linked = {
      ...state,
      view: { ...view, actions: [link, ...view.actions] },
    };

    const names = model()
      .of(linked)
      .forms.map((form) => form.name);

    expect(names).not.toContain('join');
    expect(names).toEqual(
      model()
        .of(state)
        .forms.map((form) => form.name),
    );
  });

  test('локальное действие — подпись и описание из Def, не primary, живая форма', async () => {
    const { state } = await listed();

    const toggle = formOf(model(), state, 'toggle');

    expect(toggle).toMatchObject({
      kind: 'local',
      label: 'Отметить задачу',
      description: 'Добавляет задачу в выбор или убирает из него.',
      primary: false,
      available: true,
    });
    expect(
      liveOf(toggle)
        .fields()
        .map((f) => f.name),
    ).toEqual(['taskId']);
  });

  test('действие без входа — формы ядра и степпера нет: остаётся кнопка', async () => {
    const { state } = await listed();

    for (const name of ['close', 'next']) {
      const page = formOf(model(), state, name);
      expect(page.form).toBeUndefined();
      expect(page.stepper).toBeUndefined();
    }
  });

  test('схема входа есть, показанных полей нет — живой формы нет: кнопка', async () => {
    const { state } = await listed();

    const page = formOf(model(), withFields(state, 'create', []), 'create');

    expect(page.form).toBeUndefined();
    expect(page.stepper).toBeUndefined();
  });

  test('зона времени входит в ключ: смена зоны на том же адресе — новая форма', async () => {
    const { state } = await listed();
    const m = model();
    const first = liveOf(formOf(m, state, 'create'));
    const other: PageViewState = {
      ...state,
      view: {
        ...viewOf(state),
        context: { ...viewOf(state).context, timeZone: 'Europe/Berlin' },
      },
    };

    const second = liveOf(formOf(m, other, 'create'));

    expect(second).not.toBe(first);
    expect(requestIdOf(formOf(m, other, 'create'))).not.toBe(
      requestIdOf(formOf(m, state, 'create')),
    );
  });

  test.each([
    [
      'empty',
      (): PageViewState => ({
        status: 'empty',
        refreshing: false,
        issues: [],
      }),
    ],
    [
      'loading',
      (): PageViewState => ({
        status: 'loading',
        address: { screen: 'exampleUi/todo/taskList', params: { page: 0 } },
        refreshing: false,
        issues: [],
      }),
    ],
  ])('статус %s — пустой набор', (_status, make) => {
    expect(model().of(make())).toEqual({ forms: [], links: [], rows: [] });
  });

  test('refused — пустой набор', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(
      ListTasksUcDef,
      err(
        ErrorDef.serialize(
          CoreErrors.ACCESS_DENIED.make({
            rule: 'canManageAll',
            denyMessage: 'Нет доступа.',
          }),
        ),
      ),
    );
    const state = ready(await kit.openList());

    expect(state.status).toBe('refused');
    expect(model().of(state)).toEqual({ forms: [], links: [], rows: [] });
  });
});

describe('PageFormModel.of — поля живой формы из вида', () => {
  test('начальное значение — из кода экрана; без начального поле пусто', async () => {
    const { state } = await listed();
    const m = model();

    expect(liveOf(formOf(m, state, 'create')).field('title')).toMatchObject({
      value: 'Новая задача',
      source: 'initial',
    });
    expect(liveOf(formOf(m, state, 'open')).field('taskId')).toMatchObject({
      source: 'empty',
    });
  });

  test('варианты — из данных страницы по порядку кода экрана: значения и подписи', async () => {
    const { state } = await listed();

    const choices = liveOf(formOf(model(), state, 'open')).bind(
      'taskId',
    ).choices;

    expect(choices?.map((c) => [c.value, c.label])).toEqual([
      [TASK_A, 'Хлеб'],
      [TASK_B, 'Молоко'],
    ]);
  });

  test('зона ввода момента времени — из контекста вида', async () => {
    const { state } = await listed();
    const at: ActionField = {
      name: 'at',
      label: 'Когда',
      kind: 'date',
      optional: false,
      format: 'timestamp',
    };
    const patched = withFields(state, 'create', [at]);
    const zoned: PageViewState = {
      ...patched,
      view: {
        ...viewOf(patched),
        context: { ...viewOf(state).context, timeZone: 'Asia/Oral' },
      },
    };

    const form = liveOf(formOf(model(), zoned, 'create'));
    form.enter('at', '01.02.2026 10:30');

    expect(form.field('at').value).toBe('2026-02-01T05:30:00.000Z');
  });
});

describe('PageFormModel.of — доступность и подтверждение', () => {
  test.each<[string, Partial<PageViewState>, boolean, boolean]>([
    [
      'нет связи — гасит и формы действий, и локальные',
      { stale: 'offline' },
      false,
      false,
    ],
    ['устаревшая ревизия — не гасит', { stale: 'revision' }, true, true],
    [
      'показан ожидаемый итог — гасит действия, локальные нет',
      { expected: true },
      false,
      true,
    ],
  ])('%s', async (_name, marks, action, local) => {
    const { state } = await listed();

    const forms = model().of({ ...state, ...marks }).forms;

    expect(forms.find((f) => f.name === 'create')?.available).toBe(action);
    expect(forms.find((f) => f.name === 'toggle')?.available).toBe(local);
  });

  test('available и reason — из вида: отключённое — false и текст отказа, доступное — без причины', async () => {
    const { state } = await listed();
    const off = { kind: 'disabled', text: LIMIT_TEXT } as const;
    const m = model();

    const create = formOf(m, withAvailability(state, 'create', off), 'create');
    const close = formOf(
      m,
      withAvailability(state, 'close', { kind: 'available' }),
      'close',
    );

    expect(create).toMatchObject({ available: false, reason: LIMIT_TEXT });
    expect(close.available).toBe(true);
    expect(close).not.toHaveProperty('reason');
  });

  test('пауза (нет связи, ожидание итога): у отключённого по виду — текст вида, у доступного причины нет', async () => {
    const { state } = await listed();
    const off = { kind: 'disabled', text: LIMIT_TEXT } as const;

    for (const marks of [{ stale: 'offline' }, { expected: true }] as const) {
      const disabled = formOf(
        model(),
        { ...withAvailability(state, 'create', off), ...marks },
        'create',
      );
      const available = formOf(model(), { ...state, ...marks }, 'create');

      expect(disabled.reason).toBe(LIMIT_TEXT);
      expect(available.available).toBe(false);
      expect(available).not.toHaveProperty('reason');
    }
  });

  test('локальное действие: отключённое по виду — available false и текст вида', async () => {
    const { state } = await listed();
    const current = viewOf(state);
    const off: PageViewState = {
      ...state,
      view: {
        ...current,
        locals: current.locals.map((local) => ({
          ...local,
          availability: { kind: 'disabled', text: 'Пока нельзя' } as const,
        })),
      },
    };

    expect(formOf(model(), off, 'toggle')).toMatchObject({
      available: false,
      reason: 'Пока нельзя',
    });
  });

  test('причина «Выполнить выбранные» без выбора — текст кода экрана', async () => {
    const { state } = await listed();

    expect(formOf(model(), state, 'completeSelected')).toMatchObject({
      available: false,
      reason: 'Отметь открытые задачи',
    });
  });

  test('подтверждение — свойство действия: тексты Def у completeSelected, у прочих нет', async () => {
    const { state } = await listed();
    const set = model().of(state);

    expect(pageOf(set, 'completeSelected').confirm).toEqual({
      label: 'Выполнить выбранные задачи?',
      description: 'Выполненную задачу нельзя вернуть в работу.',
    });
    for (const page of set.forms) {
      if (page.name !== 'completeSelected') {
        expect(page.confirm).toBeUndefined();
      }
    }
  });
});

describe('PageFormModel.of — жизнь формы между пересчётами', () => {
  test('тот же адрес и те же поля — та же форма со введённым, тот же степпер и ключ', async () => {
    const { instance, state } = await listed();
    const m = model();
    const many = manyFields(state, 8);
    const first = formOf(m, withFields(state, 'create', many), 'create');
    liveOf(first).enter('title', 'Хлеб');

    const again = formOf(
      m,
      withFields(ready(instance), 'create', many),
      'create',
    );

    expect(liveOf(again)).toBe(liveOf(first));
    expect(again.stepper).toBe(first.stepper);
    expect(liveOf(again).field('title').value).toBe('Хлеб');
    expect(requestIdOf(again)).toBe(requestIdOf(first));
  });

  test('поля вида изменились — форма та же: введённое цело, нетронутые берут свежие начальные', async () => {
    const { state } = await listed();
    const m = model();
    const page = formOf(
      m,
      withFields(state, 'create', [
        titleOf(state),
        extra('about', { initial: 'старое' }),
      ]),
      'create',
    );
    liveOf(page).enter('title', 'Хлеб');

    const after = formOf(
      m,
      withFields(state, 'create', [
        titleOf(state),
        extra('about', { initial: 'новое' }),
      ]),
      'create',
    );

    expect(liveOf(after)).toBe(liveOf(page));
    expect(liveOf(after).field('title').value).toBe('Хлеб');
    expect(liveOf(after).field('about').value).toBe('новое');
    expect(requestIdOf(after)).toBe(requestIdOf(page));
  });

  test('после перечитывания с новыми данными — те же формы и новые варианты', async () => {
    const kit = new RuntimeKit();
    const { instance } = await listed(kit);
    const m = model();
    const open = formOf(m, ready(instance), 'open');
    kit.ucs.answer(
      ListTasksUcDef,
      ok([stateRow(TASK_B, 'Сыр'), stateRow(TASK_A, 'Яйца')]),
    );

    kit.refresh.emit({
      event: TaskEvents.created.name,
      eventId: 'e-1',
      trace: { cause: { kind: 'event', eventId: 'e-1' }, correlationId: 'e-1' },
    });
    await instance.settled();
    const reread = formOf(m, ready(instance), 'open');

    expect(liveOf(reread)).toBe(liveOf(open));
    expect(
      liveOf(reread)
        .bind('taskId')
        .choices?.map((c) => c.label),
    ).toEqual(['Сыр', 'Яйца']);
  });

  test('режим правки вида — в форме: версия уходит с отправкой, смена версии не теряет введённого', async () => {
    const { state } = await listed();
    const m = model();
    const page = formOf(
      m,
      patchAction(state, 'create', { editing: { version: 3 } }),
      'create',
    );
    liveOf(page).enter('title', 'Хлеб');
    const first = liveOf(page).submit();

    const next = formOf(
      m,
      patchAction(state, 'create', { editing: { version: 4 } }),
      'create',
    );
    const second = liveOf(next).submit();

    expect(first.ok && first.value.expectedVersion).toBe(3);
    expect(liveOf(next)).toBe(liveOf(page));
    expect(liveOf(next).field('title').value).toBe('Хлеб');
    expect(second.ok && second.value.expectedVersion).toBe(4);
  });

  test('смена адреса области — все формы забыты: введённого нет, ключи новые', async () => {
    const { state } = await listed();
    const m = model();
    const page = formOf(m, state, 'create');
    const open = formOf(m, state, 'open');
    liveOf(page).enter('title', 'Хлеб');

    const moved = elsewhere(state);

    const create = formOf(m, moved, 'create');
    expect(liveOf(create)).not.toBe(liveOf(page));
    expect(liveOf(create).field('title').value).toBe('Новая задача');
    expect(requestIdOf(create)).not.toBe(requestIdOf(page));
    expect(liveOf(formOf(m, moved, 'open'))).not.toBe(liveOf(open));
  });

  test('loading и refused между двумя ready формы не сбрасывают, пустая область — сбрасывает', async () => {
    const { state } = await listed();
    const m = model();
    const page = formOf(m, state, 'create');
    liveOf(page).enter('title', 'Хлеб');

    m.of({ ...state, status: 'loading', view: undefined });
    m.of({ ...state, status: 'refused', view: undefined });
    const kept = formOf(m, state, 'create');
    m.of({ status: 'empty', refreshing: false, issues: [] });
    const dropped = formOf(m, state, 'create');

    expect(liveOf(kept)).toBe(liveOf(page));
    expect(liveOf(dropped)).not.toBe(liveOf(page));
    expect(liveOf(dropped).field('title').value).toBe('Новая задача');
  });

  test('forget() — все формы забыты: следующий пересчёт создаёт новые', async () => {
    const { state } = await listed();
    const m = model();
    const page = formOf(m, state, 'create');
    liveOf(page).enter('title', 'Хлеб');

    m.forget();

    const created = formOf(m, state, 'create');
    expect(liveOf(created)).not.toBe(liveOf(page));
    expect(liveOf(created).field('title').value).toBe('Новая задача');
    expect(requestIdOf(created)).not.toBe(requestIdOf(page));
  });
});

describe('PageFormModel — шаговый режим', () => {
  test('порог по умолчанию — PAGE_FORM_LIMITS.stepAfter (шесть): на шести полях степпера нет, на семи есть', async () => {
    const { state } = await listed();
    const limit = PAGE_FORM_LIMITS.stepAfter;

    const flat = formOf(
      model(),
      withFields(state, 'create', manyFields(state, limit)),
      'create',
    );
    const stepped = formOf(
      model(),
      withFields(state, 'create', manyFields(state, limit + 1)),
      'create',
    );

    expect(limit).toBe(6);
    expect(flat.stepper).toBeUndefined();
    expect(stepped.stepper).toBeDefined();
  });

  test('stepAfter из spec: больше порога — степпер, не больше — нет', async () => {
    const { state } = await listed();
    const spec = { requestIds: counter(), stepAfter: 1 };

    const one = formOf(model(spec), state, 'create');
    const two = formOf(
      model(spec),
      withFields(state, 'create', manyFields(state, 2)),
      'create',
    );

    expect(one.stepper).toBeUndefined();
    expect(two.stepper).toBeDefined();
  });

  test('stepAfter: Infinity — форма всегда целиком', async () => {
    const { state } = await listed();
    const m = model({
      requestIds: counter(),
      stepAfter: Number.POSITIVE_INFINITY,
    });

    const page = formOf(
      m,
      withFields(state, 'create', manyFields(state, 40)),
      'create',
    );

    expect(page.stepper).toBeUndefined();
  });

  test('скрытые условные поля считаются: режим не мигает при их появлении', async () => {
    const { state } = await listed();
    const ghost = extra('ghost', {
      when: { field: 'title', in: ['никогда'] },
    });
    const m = model({ requestIds: counter(), stepAfter: 2 });

    const page = formOf(
      m,
      withFields(state, 'create', [titleOf(state), extra('f1'), ghost]),
      'create',
    );

    expect(
      liveOf(page)
        .fields()
        .filter((f) => f.visible),
    ).toHaveLength(2);
    expect(page.stepper).toBeDefined();
  });

  test('степпер начинает с первого поля и помнит шаг между пересчётами', async () => {
    const { state } = await listed();
    const m = model({ requestIds: counter(), stepAfter: 1 });
    const fields = manyFields(state, 3);
    const page = formOf(m, withFields(state, 'create', fields), 'create');
    expect(page.stepper?.current()).toBe('title');

    page.stepper?.go('f2');

    const again = formOf(m, withFields(state, 'create', fields), 'create');
    expect(again.stepper?.current()).toBe('f2');
  });
});

describe('PageFormModel.settle — исход действия и форма', () => {
  const STAYED: ActionOutcome = { kind: 'stayed', revision: 2 };
  const MOVED: ActionOutcome = {
    kind: 'moved',
    address: { screen: 'exampleUi/todo/taskCard', params: { taskId: TASK_A } },
  };
  const EXITED: ActionOutcome = { kind: 'exited', exit: 'created' };

  /** Форма `create` со введённым названием. */
  const typed = async (spec?: PageFormSpec) => {
    const { state } = await listed();
    const m = model(spec);
    const page = formOf(m, state, 'create');
    liveOf(page).enter('title', 'Хлеб');
    return { m, state, page };
  };

  test.each<[string, ActionOutcome]>([
    ['stayed', STAYED],
    ['moved', MOVED],
    ['exited', EXITED],
  ])(
    '%s — форма забыта: следующая новая, с новым ключом; прочие формы целы',
    async (_kind, outcome) => {
      const { m, state, page } = await typed();
      const open = formOf(m, state, 'open');

      m.settle(page, outcome);

      const next = formOf(m, state, 'create');
      expect(liveOf(next)).not.toBe(liveOf(page));
      expect(liveOf(next).field('title').value).toBe('Новая задача');
      expect(requestIdOf(next)).not.toBe(requestIdOf(page));
      expect(liveOf(formOf(m, state, 'open'))).toBe(liveOf(open));
    },
  );

  test('локальное действие: rejected — замечание у поля, введённое цело; changed — форма забыта', async () => {
    const { state } = await listed();
    const m = model();
    const page = formOf(m, state, 'toggle');
    liveOf(page).enter('taskId', TASK_A);
    const rejected: LocalOutcome = {
      kind: 'rejected',
      issues: [{ field: 'taskId', text: 'Задача уже выбрана' }],
    };

    m.settle(page, rejected);

    expect(liveOf(page).bind('taskId').issues).toEqual(['Задача уже выбрана']);
    expect(liveOf(page).field('taskId').value).toBe(TASK_A);
    expect(liveOf(formOf(m, state, 'toggle'))).toBe(liveOf(page));

    m.settle(page, { kind: 'changed' });

    expect(liveOf(formOf(m, state, 'toggle'))).not.toBe(liveOf(page));
  });

  test('rejected — замечание ложится на поле и раскрыто, введённое цело, ключ прежний', async () => {
    const { m, state, page } = await typed();
    const before = requestIdOf(page);

    m.settle(page, {
      kind: 'rejected',
      issues: [{ field: 'title', text: 'Название не может быть пустым' }],
    });

    const same = formOf(m, state, 'create');
    expect(liveOf(same)).toBe(liveOf(page));
    expect(liveOf(same).field('title').value).toBe('Хлеб');
    expect(liveOf(same).bind('title').issues).toEqual([
      'Название не может быть пустым',
    ]);
    expect(requestIdOf(same)).toBe(before);
  });

  test('rejected в шаговой форме — шаг на первом поле с замечанием', async () => {
    const { state } = await listed();
    const m = model({ requestIds: counter(), stepAfter: 1 });
    const page = formOf(
      m,
      withFields(state, 'create', manyFields(state, 3)),
      'create',
    );
    expect(page.stepper?.current()).toBe('title');

    m.settle(page, {
      kind: 'rejected',
      issues: [
        { field: 'f2', text: 'Слишком длинно' },
        { field: 'f1', text: 'Нет такого' },
      ],
    });

    expect(page.stepper?.current()).toBe('f1');
  });

  test('refused с полем — текст отказа у поля, введённое цело, ключ прежний', async () => {
    const { m, state, page } = await typed();
    const before = requestIdOf(page);

    m.settle(page, {
      kind: 'refused',
      refusal: {
        code: 'TASK_TOO_MANY_OPEN',
        text: LIMIT_TEXT,
        caught: true,
        field: 'title',
      },
    });

    const same = formOf(m, state, 'create');
    expect(liveOf(same)).toBe(liveOf(page));
    expect(liveOf(same).field('title').value).toBe('Хлеб');
    expect(liveOf(same).bind('title').issues).toEqual([LIMIT_TEXT]);
    expect(requestIdOf(same)).toBe(before);
  });

  test.each<[string, ActionOutcome]>([
    [
      'refused без поля',
      {
        kind: 'refused',
        refusal: { code: 'ACCESS_DENIED', text: 'Нет доступа', caught: false },
      },
    ],
    [
      'VERSION_CONFLICT',
      {
        kind: 'refused',
        refusal: {
          code: CoreErrors.VERSION_CONFLICT.code,
          text: 'Данные изменились',
          caught: false,
        },
      },
    ],
    [
      'REQUEST_CONFLICT: первый запрос ещё идёт',
      {
        kind: 'refused',
        refusal: {
          code: CoreErrors.REQUEST_CONFLICT.code,
          text: 'Запрос уже принят',
          caught: false,
          reason: 'in_progress',
        },
      },
    ],
    ['unavailable', { kind: 'unavailable', reason: 'disabled' }],
    ['stale', { kind: 'stale', revision: 3 }],
    [
      'confirm',
      { kind: 'confirm', label: 'Выполнить?', description: 'Необратимо.' },
    ],
  ])(
    '%s — форма цела: введённое, ключ прежний, замечаний нет',
    async (_name, outcome) => {
      const { m, state, page } = await typed();
      const before = requestIdOf(page);

      m.settle(page, outcome);

      const same = formOf(m, state, 'create');
      expect(liveOf(same)).toBe(liveOf(page));
      expect(liveOf(same).field('title').value).toBe('Хлеб');
      expect(liveOf(same).bind('title').issues).toEqual([]);
      expect(liveOf(same).snapshot().notes).toEqual([]);
      expect(requestIdOf(same)).toBe(before);
    },
  );

  test('VERSION_CONFLICT: форма цела, а новые поля вида потом пересчитываются — введённое цело, нетронутое свежее', async () => {
    const { state } = await listed();
    const m = model();
    const page = formOf(
      m,
      withFields(state, 'create', [
        titleOf(state),
        extra('about', { initial: 'старое' }),
      ]),
      'create',
    );
    liveOf(page).enter('title', 'Хлеб');

    m.settle(page, {
      kind: 'refused',
      refusal: {
        code: CoreErrors.VERSION_CONFLICT.code,
        text: 'Данные изменились',
        caught: false,
      },
    });
    const fresh = formOf(
      m,
      withFields(state, 'create', [
        titleOf(state),
        extra('about', { initial: 'свежее' }),
      ]),
      'create',
    );

    expect(liveOf(fresh)).toBe(liveOf(page));
    expect(liveOf(fresh).field('title').value).toBe('Хлеб');
    expect(liveOf(fresh).field('about').value).toBe('свежее');
  });

  test.each(['input', 'executed'])(
    'REQUEST_CONFLICT с reason %s — запрос уже исполнен: форма забыта',
    async (reason) => {
      const { m, state, page } = await typed();

      m.settle(page, {
        kind: 'refused',
        refusal: {
          code: CoreErrors.REQUEST_CONFLICT.code,
          text: 'Запрос уже принят',
          caught: false,
          reason,
        },
      });

      const next = formOf(m, state, 'create');
      expect(liveOf(next)).not.toBe(liveOf(page));
      expect(requestIdOf(next)).not.toBe(requestIdOf(page));
    },
  );
});

describe('PageFormModel.of — ссылки вида (D-UI-168)', () => {
  const CONTEXT = {
    locale: 'ru-RU',
    timeZone: 'Asia/Oral',
    delegate: false,
    readOnly: false,
  };

  /** Карточка пользователя примера `active`: у вида — действие-ссылка `page`. */
  const userCard = async (): Promise<PageViewState> => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(UserCardScreenDef, 'active', CONTEXT);
    return {
      status: 'ready',
      address: view.address,
      view,
      refreshing: false,
      issues: [],
    };
  };

  const PAGE = `https://example.org/users/${OWNER}`;

  test('вид со ссылкой — links: { name, label из Def, link из вида }; формы для неё нет', async () => {
    const set = model().of(await userCard());

    expect(set.links).toStrictEqual([
      { name: 'page', label: 'Страница пользователя', link: PAGE },
    ]);
    expect(set.forms.map((form) => form.name)).not.toContain('page');
  });

  test('варианты вклада места — формы с подписью и описанием варианта из набора', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(GetUserUcDef, ok({ userId: OWNER, active: true }));
    kit.ucs.answer(
      ListTasksUcDef,
      ok([taskState({ uuid: TASK_A, title: 'Хлеб', status: 'open' })]),
    );
    const profile = await kit.runtime.open(
      ProfileSummaryScreenDef.at({}),
      RuntimeKit.options({ subject: { uuid: OWNER, hasRole: () => false } }),
    );

    expect(
      model()
        .of(ready(profile))
        .forms.filter((form) => form.name.startsWith('tasksSection.'))
        .map(({ name, label, description }) => ({ name, label, description })),
    ).toEqual([
      {
        name: 'tasksSection.completeAll',
        label: '✅ Выполнить все',
        description: 'Отмечает все открытые задачи владельца выполненными.',
      },
      {
        name: 'tasksSection.add',
        label: '➕ Добавить задачу',
        description: 'Новая задача в списке владельца.',
      },
    ]);
  });

  test('вид без ссылок — links: []', async () => {
    const { state } = await listed();

    expect(model().of(state).links).toStrictEqual([]);
  });

  test('пустая область и загрузка — links: []', async () => {
    const state = await userCard();

    expect(
      model().of({ status: 'empty', refreshing: false, issues: [] }).links,
    ).toStrictEqual([]);
    expect(model().of({ ...state, status: 'loading' }).links).toStrictEqual([]);
  });

  test('ссылки — в порядке вида; подписи нет в Def — имя', async () => {
    const { state } = await listed();
    const view = viewOf(state);
    const link = (name: string): ActionView => ({
      name,
      availability: { kind: 'available' },
      fields: [],
      link: `https://example.org/${name}`,
    });
    const linked: PageViewState = {
      ...state,
      view: {
        ...view,
        actions: [link('b'), ...view.actions, link('a')],
      },
    };

    expect(model().of(linked).links).toStrictEqual([
      { name: 'b', label: 'b', link: 'https://example.org/b' },
      { name: 'a', label: 'a', link: 'https://example.org/a' },
    ]);
  });

  test('связь пропала и ожидание итога — ссылка остаётся: на сервер она не идёт', async () => {
    const state = await userCard();

    for (const marks of [{ stale: 'offline' }, { expected: true }] as const) {
      expect(model().of({ ...state, ...marks }).links).toStrictEqual([
        { name: 'page', label: 'Страница пользователя', link: PAGE },
      ]);
    }
  });
});

describe('PageFormModel.of — блоки строк (действия строки)', () => {
  const OFF = { kind: 'disabled', text: 'Задач нет' } as const;

  /** Кнопка строки задачи примера: вход — `taskId` строки. */
  const button = (action: string, label: string, taskId: string) => ({
    action,
    label,
    input: { taskId },
    available: true,
  });

  /** Состояние без действия `name` в виде: скрыто. */
  const without = (state: PageViewState, name: string): PageViewState => ({
    ...state,
    view: {
      ...viewOf(state),
      actions: viewOf(state).actions.filter((action) => action.name !== name),
    },
  });

  test('пара на одном списке — блок строк: у строки кнопки действий в порядке Def, подпись строки, вход { поле: ключ }', async () => {
    const { state } = await listed();

    expect(model().of(state).rows).toStrictEqual([
      {
        list: 'tasks',
        rows: [
          [
            button('open', 'Хлеб', TASK_A),
            button('complete', '✅ Выполнить', TASK_A),
          ],
          [
            button('open', 'Молоко', TASK_B),
            button('complete', '✅ Выполнить', TASK_B),
          ],
        ],
      },
    ]);
  });

  test('одиночное действие строки — тот же блок с одной кнопкой у строки', async () => {
    const { state } = await listed();

    expect(model().of(without(state, 'complete')).rows).toStrictEqual([
      {
        list: 'tasks',
        rows: [
          [button('open', 'Хлеб', TASK_A)],
          [button('open', 'Молоко', TASK_B)],
        ],
      },
    ]);
  });

  test('формы действий строки остаются с признаком row; у прочих форм признака нет', async () => {
    const { state } = await listed();
    const set = model().of(state);

    expect(
      set.forms.filter((page) => page.row === true).map((page) => page.name),
    ).toEqual(['open', 'complete']);
    expect(pageOf(set, 'create')).not.toHaveProperty('row');
    expect(pageOf(set, 'toggle')).not.toHaveProperty('row');
    expect(liveOf(pageOf(set, 'complete')).field('taskId').name).toBe('taskId');
  });

  test('отключённое действие — у каждой строки его кнопка отключена с причиной вида; доступное — без причины', async () => {
    const { state } = await listed();

    const [block] = model().of(withAvailability(state, 'complete', OFF)).rows;

    expect(block?.rows.map((row) => row.map((b) => b.action))).toEqual([
      ['open', 'complete'],
      ['open', 'complete'],
    ]);
    for (const [open, complete] of block?.rows ?? []) {
      expect(open?.available).toBe(true);
      expect(open).not.toHaveProperty('reason');
      expect(complete).toMatchObject({ available: false, reason: 'Задач нет' });
    }
  });

  test('все действия строки отключены — строки есть, все кнопки отключены', async () => {
    const { state } = await listed();
    const off = withAvailability(
      withAvailability(state, 'open', OFF),
      'complete',
      OFF,
    );

    const [block] = model().of(off).rows;

    expect(block?.rows).toHaveLength(2);
    expect(
      block?.rows.flat().map(({ available, reason }) => [available, reason]),
    ).toEqual([
      [false, 'Задач нет'],
      [false, 'Задач нет'],
      [false, 'Задач нет'],
      [false, 'Задач нет'],
    ]);
  });

  test.each<[string, Partial<PageViewState>, boolean]>([
    ['нет связи — кнопки погашены', { stale: 'offline' }, false],
    ['показан ожидаемый итог — кнопки погашены', { expected: true }, false],
    ['устаревшая ревизия — не гасит', { stale: 'revision' }, true],
  ])(
    '%s; своей причины канал не придумывает',
    async (_name, marks, available) => {
      const { state } = await listed();

      const buttons = model()
        .of({ ...state, ...marks })
        .rows.flatMap((block) => block.rows.flat());

      expect(buttons).toHaveLength(4);
      for (const each of buttons) {
        expect(each.available).toBe(available);
        expect(each).not.toHaveProperty('reason');
      }
    },
  );

  test('пауза у отключённого по виду — причина вида остаётся', async () => {
    const { state } = await listed();

    const [block] = model().of({
      ...withAvailability(state, 'complete', OFF),
      stale: 'offline',
    }).rows;

    expect(block?.rows[0]?.[1]).toMatchObject({
      available: false,
      reason: 'Задач нет',
    });
  });

  test('подтверждение — свойство действия: у каждой кнопки действия тексты из вида, у прочих нет', async () => {
    const { state } = await listed();
    const confirm = {
      label: 'Выполнить задачу?',
      description: 'Без возврата.',
    };

    const [block] = model().of(
      patchAction(state, 'complete', { confirm }),
    ).rows;

    for (const [open, complete] of block?.rows ?? []) {
      expect(complete?.confirm).toEqual(confirm);
      expect(open).not.toHaveProperty('confirm');
    }
  });

  test('отмеченная строка (chosen) — «✅ » перед подписью; не отмеченная и без отметки — подпись как есть', async () => {
    const { state } = await listed();
    const rows = viewOf(state).actions.find((a) => a.name === 'open')?.rows;
    const [bread, milk] = rows ?? [];
    if (bread === undefined || milk === undefined) throw new Error('строк нет');
    const marked = patchAction(state, 'open', {
      rows: [
        { ...bread, chosen: true },
        { ...milk, chosen: false },
      ],
      many: true,
    });

    const [block] = model().of(marked).rows;

    expect(block?.rows.map((row) => row.map((b) => b.label))).toEqual([
      ['✅ Хлеб', '✅ Выполнить'],
      ['Молоко', '✅ Выполнить'],
    ]);
    expect(block?.rows[0]?.[0]?.input).toEqual({ taskId: TASK_A });
  });

  test('строк нет — блока нет; форм действий строки это не убирает', async () => {
    const { state } = await listed();
    const empty = patchAction(
      patchAction(state, 'open', { rows: [] }),
      'complete',
      {
        rows: [],
      },
    );

    const set = model().of(empty);

    expect(set.rows).toStrictEqual([]);
    expect(pageOf(set, 'complete').row).toBe(true);
  });

  test('экран без действий строки — rows: []', async () => {
    const kit = new RuntimeKit();
    const card = await kit.openCard();

    expect(model().of(ready(card)).rows).toStrictEqual([]);
  });
});

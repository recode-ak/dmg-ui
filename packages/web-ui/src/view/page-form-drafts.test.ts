import { describe, expect, spyOn, test } from 'bun:test';
import { CoreErrors, F } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  type ActionField,
  type ActionOutcome,
  InputForm,
  type InputSchema,
  RefusalText,
} from 'dmg-ui';
import { ExampleUiSetDef } from 'dmg-ui/example';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import type { DraftStore } from './page-drafts.types';
import type { PageForm, PageFormSpec } from './page-form.types';
import { PageFormDrafts } from './page-form-drafts';
import { PageFormModel } from './page-form-model';
import { PageFormSent } from './page-form-sent';
import { PageFormSets } from './page-form-sets';
import { PageMemoryDrafts } from './page-memory-drafts';
import type { PageViewState } from './page-view-state.types';
import { ViewCell } from './view-cell';

const counter = () => {
  let n = 0;
  return () => `r-${++n}`;
};

/** Хранилище и видимые записи. */
const storage = () => {
  const memory = new PageMemoryDrafts();
  const records = new Map<string, string>();
  const store: DraftStore = {
    lasting: false,
    keys: () => memory.keys(),
    read: (key) => memory.read(key),
    write: (key, text) => {
      memory.write(key, text);
      records.set(key, text);
    },
    remove: (key) => {
      memory.remove(key);
      records.delete(key);
    },
  };
  return { store, records };
};

const setup = async () => {
  const { store, records } = storage();
  const instance = await new RuntimeKit().openList({});
  const view = instance.view();
  const state: PageViewState = {
    status: view.status,
    address: view.address,
    view,
    refreshing: false,
    issues: [],
  };
  const person = { name: testUuid(1) };
  const requestIds = counter();
  const spec: PageFormSpec = {
    requestIds,
    drafts: { store, owner: () => person.name },
  };
  return {
    state,
    records,
    store,
    person,
    spec,
    sets: () => new PageFormSets(ExampleUiSetDef, spec),
    // Перезагрузка: записи те же, хранилище — новый экземпляр, ключи свободны.
    reload: () =>
      new PageFormSets(ExampleUiSetDef, {
        ...spec,
        drafts: { store: { ...store }, owner: () => person.name },
      }),
  };
};

/** Тот же экран, другие параметры. */
const elsewhere = (state: PageViewState): PageViewState => {
  if (state.view === undefined) throw new Error('нет вида');
  const address = { ...state.view.address, params: { page: 7 } };
  return { ...state, address, view: { ...state.view, address } };
};

const createOf = (sets: PageFormSets, state: PageViewState): PageForm => {
  const found = sets.of(state).forms.find((f) => f.name === 'create');
  if (found === undefined) throw new Error('нет формы create');
  return found;
};

const liveOf = (page: PageForm): InputForm => {
  if (page.form === undefined) throw new Error('нет живой формы');
  return page.form;
};

const titleOf = (page: PageForm) => liveOf(page).field('title').value;

const EXITED: ActionOutcome = { kind: 'exited', exit: 'created' };

describe('черновики формы области', () => {
  test('ушёл и вернулся — текст на месте, и после перезагрузки', async () => {
    const { state, sets, reload } = await setup();
    const first = sets();
    liveOf(createOf(first, state)).enter('title', 'Хлеб');

    createOf(first, elsewhere(state));
    expect(titleOf(createOf(first, state))).toBe('Хлеб');
    expect(titleOf(createOf(reload(), state))).toBe('Хлеб');
  });

  test('пустая и чужая область запись не стирают', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    liveOf(createOf(first, state)).enter('title', 'Хлеб');

    first.of({ status: 'empty', refreshing: false, issues: [] });
    first.forget();

    expect(records.size).toBe(1);
  });

  test('поздний ввод в забытую форму черновик не меняет', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    first.settle(page, EXITED);

    liveOf(page).enter('title', 'Поздно');

    expect(records.size).toBe(0);
  });

  test('исполнено — записи нет и форма чистая; отказ схемы — запись есть', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');

    first.settle(page, {
      kind: 'rejected',
      issues: [{ field: 'title', text: 'Занято' }],
    });
    expect(records.size).toBe(1);

    first.settle(page, EXITED);
    expect(records.size).toBe(0);
    expect(titleOf(createOf(first, state))).toBe('Новая задача');
  });

  test('исход пришёл после смены вида — запись всё равно стёрта', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    first.forget();

    first.settle(page, EXITED);

    expect(records.size).toBe(0);
  });

  test('вернулся до ответа: копия с тем же ключом забыта вместе с отправленной', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    createOf(first, elsewhere(state));
    const copy = createOf(first, state);

    first.settle(page, EXITED);

    expect(records.size).toBe(0);
    expect(createOf(first, state).key).not.toBe(copy.key);
    expect(titleOf(createOf(first, state))).toBe('Новая задача');
  });

  test('вернулся до ответа и набрал другое — текст остаётся под новым ключом', async () => {
    const { state, sets } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    createOf(first, elsewhere(state));
    const copy = createOf(first, state);
    liveOf(copy).enter('title', 'Молоко');

    first.settle(page, EXITED);

    const after = createOf(first, state);
    expect(titleOf(after)).toBe('Молоко');
    expect(after.key).not.toBe(page.key);
  });

  test('ключ запроса после возврата прежний', async () => {
    const { state, sets, reload } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');

    expect(createOf(reload(), state).key).toBe(page.key);
  });

  test('возврат черновика — одно оповещение и без перезаписи', async () => {
    const { state, spec, records, store } = await setup();
    liveOf(createOf(new PageFormSets(ExampleUiSetDef, spec), state)).enter(
      'title',
      'Хлеб',
    );
    const written = [...records.values()];
    let writes = 0;
    const watched: DraftStore = {
      ...store,
      write: (key, text) => {
        writes += 1;
        store.write(key, text);
      },
    };
    const model = new PageFormModel(ExampleUiSetDef, {
      ...spec,
      drafts: { store: watched, owner: spec.drafts?.owner ?? (() => '') },
    });
    const source = model.source(new ViewCell(state));
    const seen: unknown[] = [];

    source.subscribe((value) => seen.push(value));

    expect(seen).toHaveLength(1);
    expect(writes).toBe(0);
    expect([...records.values()]).toEqual(written);
  });

  test('другой owner чужого не видит, вернувшийся первый свой видит', async () => {
    const { state, sets, person } = await setup();
    const first = sets();
    liveOf(createOf(first, state)).enter('title', 'Хлеб');

    person.name = testUuid(2);
    expect(titleOf(createOf(first, state))).toBe('Новая задача');
    expect(titleOf(createOf(sets(), state))).toBe('Новая задача');

    person.name = testUuid(1);
    expect(titleOf(createOf(first, state))).toBe('Хлеб');
  });

  test.each([
    ['мусор', 'не JSON'],
    ['чужая версия формата', JSON.stringify({ form: 99 })],
    ['не тот вид значения', 'null'],
  ])('%s — форма открывается чистой, запись стёрта', async (_name, text) => {
    const { state, sets, reload, records, store } = await setup();
    liveOf(createOf(sets(), state)).enter('title', 'Хлеб');
    const [key] = records.keys();
    store.write(key ?? '', text);

    expect(titleOf(createOf(reload(), state))).toBe('Новая задача');
    expect(records.size).toBe(0);
  });

  test('исчезнувшее поле в записи — форма открывается, поле не пишется дальше', async () => {
    const { state, sets, reload, records, store } = await setup();
    liveOf(createOf(sets(), state)).enter('title', 'Хлеб');
    const [key = '', text = ''] = [...records][0] ?? [];
    const saved = JSON.parse(text);
    saved.values.gone = 'старое';
    saved.entered.push('gone');
    store.write(key, JSON.stringify(saved));

    const form = liveOf(createOf(reload(), state));
    expect(form.field('title').value).toBe('Хлеб');
    form.enter('title', 'Молоко');

    expect(records.get(key)).not.toContain('gone');
    expect(records.get(key)).not.toContain('старое');
  });

  test('очищенная форма текст не возвращает: reset стирает запись', async () => {
    const { state, sets, reload, records } = await setup();
    const form = liveOf(createOf(sets(), state));
    form.enter('title', 'Хлеб');

    form.reset();

    expect(records.size).toBe(0);
    expect(titleOf(createOf(reload(), state))).toBe('Новая задача');
  });

  test('нетронутая форма того же адреса чужую запись не стирает', async () => {
    const { state, sets, records } = await setup();
    liveOf(createOf(sets(), state)).enter('title', 'Хлеб');
    const untouched = createOf(sets(), state);

    liveOf(untouched).rebase({ fields: liveOf(untouched).toJSON().fields });

    expect(records.size).toBe(1);
  });

  // Один адрес в двух областях (`/?_side=%2F`): две модели, одна запись.
  test('две области на одном адресе: копия — чистая, со своим ключом запроса', async () => {
    const { state, sets, records } = await setup();
    const main = sets();
    const mainPage = createOf(main, state);
    liveOf(mainPage).enter('title', 'Хлеб');
    const [record] = records.values();
    const side = sets();
    const sidePage = createOf(side, state);
    expect(sidePage.key).not.toBe(mainPage.key);
    expect(titleOf(sidePage)).toBe('Новая задача');

    liveOf(sidePage).enter('title', 'Молоко');
    expect([...records.values()]).toEqual([record ?? '']);
    side.settle(sidePage, EXITED);

    expect(titleOf(createOf(main, state))).toBe('Хлеб');
    expect([...records.values()]).toEqual([record ?? '']);
  });

  test('поправленный текст копии уходит своим ключом, а не отправленным', async () => {
    const { state, sets } = await setup();
    const main = sets();
    liveOf(createOf(main, state)).enter('title', 'Хлеб');
    const side = sets();
    liveOf(createOf(side, state)).enter('title', 'Молоко');
    const sent = liveOf(createOf(main, state)).toJSON().requestId;

    main.settle(createOf(main, state), EXITED);

    const other = createOf(side, state);
    expect(titleOf(other)).toBe('Молоко');
    expect(other.key).not.toBe(sent);
  });

  test('держатель забыт — ключ свободен: копия с вводом пишет свою запись', async () => {
    const { state, sets, records } = await setup();
    const main = sets();
    createOf(main, state);
    const side = sets();
    const copy = liveOf(createOf(side, state));
    copy.enter('title', 'Раз');
    expect(records.size).toBe(0);

    main.forget();
    copy.enter('title', 'Два');

    expect([...records.values()][0]).toContain('Два');
  });

  test('свободный ключ занимает форма, в которую вводят, и пишет поверх', async () => {
    const { state, sets, records } = await setup();
    const main = sets();
    const held = liveOf(createOf(main, state));
    const side = sets();
    const copy = liveOf(createOf(side, state));
    held.enter('title', 'Хлеб');

    main.forget();
    copy.enter('title', 'Молоко');

    expect([...records.values()][0]).toContain('Молоко');
    expect(titleOf(createOf(main, state))).toBe('Новая задача');
  });

  test('перечитывание копии без ввода чужую запись не переписывает', async () => {
    const { state, sets, records } = await setup();
    const main = sets();
    const held = liveOf(createOf(main, state));
    const side = sets();
    const copy = liveOf(createOf(side, state));
    copy.enter('title', 'Молоко');
    held.enter('title', 'Хлеб');
    main.forget();

    copy.rebase({ fields: copy.toJSON().fields });

    expect([...records.values()][0]).toContain('Хлеб');
  });

  test('нетронутая копия при свободном ключе чужую запись не стирает', async () => {
    const { state, sets, records } = await setup();
    const main = sets();
    const held = liveOf(createOf(main, state));
    const side = sets();
    const copy = liveOf(createOf(side, state));
    held.enter('title', 'Хлеб');
    main.forget();

    copy.rebase({ fields: copy.toJSON().fields });

    expect([...records.values()][0]).toContain('Хлеб');
  });

  test.each(['loading', 'refused'] as const)(
    '%s другого адреса освобождает ключ: копия на прежнем открывает запись',
    async (status) => {
      const { state, sets } = await setup();
      const main = sets();
      liveOf(createOf(main, state)).enter('title', 'Хлеб');

      main.of(away(state, status));

      expect(titleOf(createOf(sets(), state))).toBe('Хлеб');
    },
  );

  test('loading того же адреса форму не забывает', async () => {
    const { state, sets } = await setup();
    const main = sets();
    const form = liveOf(createOf(main, state));

    main.of({ ...state, status: 'loading', view: undefined });

    expect(liveOf(createOf(main, state))).toBe(form);
  });

  test('без черновиков loading другого адреса форму не забывает', async () => {
    const { state } = await setup();
    const main = new PageFormSets(ExampleUiSetDef);
    const form = liveOf(createOf(main, state));

    main.of(away(state, 'loading'));

    expect(liveOf(createOf(main, state))).toBe(form);
  });
});

/** Область ждёт или отказала на другом адресе: вида для форм нет. */
const away = (
  state: PageViewState,
  status: 'loading' | 'refused',
): PageViewState => ({
  ...elsewhere(state),
  status,
  view: undefined,
});

/** Отправка, как у `ModulePage`: набранное в этот миг запомнено. */
const send = (page: PageForm) => {
  PageFormSent.remember(liveOf(page), liveOf(page).toJSON());
};

/** Вид с правкой записи версии `version`. */
const editingAt = (state: PageViewState, version: number): PageViewState => {
  if (state.view === undefined) throw new Error('нет вида');
  const actions = state.view.actions.map((action) =>
    action.name === 'create' ? { ...action, editing: { version } } : action,
  );
  return { ...state, view: { ...state.view, actions } };
};

test('владелец в ключе черновика закодирован', () => {
  const drafts = new PageFormDrafts({
    store: new PageMemoryDrafts(),
    owner: () => 'a|b',
  });

  expect(drafts.key('адрес', 'action', 'create')).toBe(
    'dmg:draft:a%7Cb|адрес|action|create',
  );
});

describe('дописанное, пока ответ в пути', () => {
  test('та же форма и тот же key, requestId новый, запись с дописанным', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    send(page);
    liveOf(page).enter('title', 'Хлеб и молоко');

    first.settle(page, EXITED);

    const after = createOf(first, state);
    expect(after.form).toBe(liveOf(page));
    expect(after.key).toBe(page.key);
    expect(titleOf(after)).toBe('Хлеб и молоко');
    const requestId = liveOf(after).toJSON().requestId;
    expect(requestId).not.toBe(page.key);
    const [record = ''] = records.values();
    expect(JSON.parse(record)).toMatchObject({
      requestId,
      values: { title: 'Хлеб и молоко' },
    });

    send(after);
    first.settle(after, EXITED);
    expect(records.size).toBe(0);
    expect(createOf(first, state).key).not.toBe(page.key);
  });

  test('reset после этого даёт новый key', async () => {
    const { state, sets } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    send(page);
    liveOf(page).enter('title', 'Молоко');
    first.settle(page, EXITED);

    liveOf(page).reset();

    expect(createOf(first, state).key).not.toBe(page.key);
  });

  test('повторный исход той же отправки дописанное не трогает', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    send(page);
    liveOf(page).enter('title', 'Молоко');
    first.settle(page, EXITED);
    const renewed = liveOf(page).toJSON().requestId;

    send({ ...page, form: InputForm.of(CARD, { fields: [] }) });
    first.settle(page, EXITED);

    expect(liveOf(page).toJSON().requestId).toBe(renewed);
    expect(records.size).toBe(1);
  });

  test('форма ушла с экрана: запись остаётся под новым ключом', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    send(page);
    liveOf(page).enter('title', 'Молоко');
    first.of(away(state, 'loading'));

    first.settle(page, {
      kind: 'moved',
      address: elsewhere(state).view!.address,
    });

    const [record = ''] = records.values();
    expect(JSON.parse(record).requestId).not.toBe(page.key);
    expect(titleOf(createOf(first, state))).toBe('Молоко');
  });

  test('форма ушла с экрана без дописанного — записи нет', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    send(page);
    first.of(away(state, 'loading'));

    first.settle(page, EXITED);

    expect(records.size).toBe(0);
  });

  test('форма правки: после ответа — новая версия, оставленное уходит с ней', async () => {
    const { state, sets } = await setup();
    const first = sets();
    const page = createOf(first, editingAt(state, 1));
    liveOf(page).enter('title', 'Хлеб');
    send(page);
    liveOf(page).enter('title', 'Молоко');
    createOf(first, editingAt(state, 2));

    first.settle(page, { kind: 'stayed', revision: 2 });

    expect(titleOf(createOf(first, editingAt(state, 2)))).toBe('Молоко');
    const sent = liveOf(page).submit();
    expect(sent.ok && sent.value.expectedVersion).toBe(2);
  });
});

const CARD = v.object({
  title: v.string(),
  card: F.sensitive(v.string()),
  password: F.secret(v.string()),
});
const described = (name: string, rest: Partial<ActionField> = {}) => ({
  name,
  label: name,
  kind: 'string' as const,
  optional: false,
  ...rest,
});
const CARD_FIELDS: readonly ActionField[] = [
  described('title'),
  described('card', { initial: 'начальная-карта' }),
  described('password', { secret: true }),
  described('unknown', { initial: 'неизвестное' }),
];

describe('выжимка черновика', () => {
  const written = (input: InputSchema = CARD) => {
    const { store, records } = storage();
    const drafts = new PageFormDrafts({ store, owner: () => 'o' });
    const form = InputForm.of(input, {
      fields: CARD_FIELDS,
      requestIds: () => 'r-1',
    });
    drafts.follow('k', form, input);
    form.enter('card', '4000-0000');
    form.enter('password', 'п4роль');
    form.enter('unknown', 'что-то');
    form.enter('title', 'Оплата');
    return { drafts, records, form };
  };

  test('sensitive и поле без схемы: ни имени, ни значения; у секрета — только имя', () => {
    const { records } = written();
    const text = records.get('k') ?? '';

    expect(JSON.parse(text)).toEqual({
      form: 1,
      requestId: 'r-1',
      fields: [],
      values: { title: 'Оплата' },
      entered: ['title'],
      secrets: ['password'],
      cleared: [],
      issues: [],
    });
    for (const hidden of [
      'card',
      '4000',
      'начальная',
      'п4роль',
      'unknown',
      'неизвестное',
    ]) {
      expect(text).not.toContain(hidden);
    }
  });

  // «Оставить как есть» у секрета — пустое поле: без имени в записи форма
  // правки после возврата сохранилась бы с прежним кодом и ответила успехом.
  test('введён только секрет: после возврата форма просит ввести его заново', () => {
    const { store, records } = storage();
    const input = v.object({ code: v.optional(F.secret(v.string())) });
    const spec = {
      fields: [
        described('code', { secret: true, optional: true, assigned: true }),
      ],
      editing: { version: 1 },
    };
    const drafts = new PageFormDrafts({ store, owner: () => 'o' });
    const form = InputForm.of(input, spec);
    drafts.follow('k', form, input);
    form.enter('code', 'новый-код');
    expect(records.get('k')).not.toContain('новый-код');

    const restored = new PageFormDrafts({
      store: { ...store },
      owner: () => 'o',
    }).restore('k', input, spec);

    expect(restored?.toJSON().secrets).toEqual(['code']);
    expect(restored?.submit().ok).toBe(false);
  });

  test.each([
    ['схемой', F.sensitive(CARD)],
    [
      'внутри v.pipe',
      v.pipe(
        F.sensitive(CARD),
        v.check(() => true),
      ),
    ],
  ])(
    'помечен весь вход %s — ни одного значения, только имя секрета',
    (_name, input) => {
      const { records } = written(input);

      expect(JSON.parse(records.get('k') ?? '')).toMatchObject({
        values: {},
        entered: [],
        secrets: ['password'],
      });
      expect(records.get('k')).not.toContain('Оплата');
      expect(records.get('k')).not.toContain('4000');
    },
  );

  test('режима правки в виде нет — из старой записи он не берётся', () => {
    const { store } = storage();
    const drafts = new PageFormDrafts({ store, owner: () => 'o' });
    store.write(
      'k',
      JSON.stringify({
        form: 1,
        requestId: 'r-1',
        editing: { version: 3 },
        fields: [],
        values: { title: 'Оплата' },
        entered: ['title'],
        cleared: [],
        issues: [],
      }),
    );

    const form = drafts.restore('k', CARD, { fields: CARD_FIELDS });

    expect(form?.isEditing()).toBe(false);
    expect(form?.field('title').value).toBe('Оплата');
  });

  test('помеченное значение из старой записи в форму не возвращается', () => {
    const { store } = storage();
    const drafts = new PageFormDrafts({ store, owner: () => 'o' });
    store.write(
      'k',
      JSON.stringify({
        form: 1,
        requestId: 'r-1',
        fields: [],
        values: { title: 'Оплата', card: '4000' },
        entered: ['title', 'card'],
        cleared: [],
        issues: [],
      }),
    );

    const form = drafts.restore('k', CARD, { fields: CARD_FIELDS });

    expect(form?.field('title').value).toBe('Оплата');
    expect(form?.field('card').value).toBe('начальная-карта');
  });
});

const conflict = (reason: string): ActionOutcome => ({
  kind: 'refused',
  refusal: {
    code: CoreErrors.REQUEST_CONFLICT.code,
    text: 'Запрос уже принят',
    caught: false,
    reason,
  },
});

const requestIdOf = (page: PageForm) => liveOf(page).toJSON().requestId;

/** Набранное формы в миг отправки — как перед `settle` у `ModulePage`. */
const settleAs = (
  sets: PageFormSets,
  page: PageForm,
  json: ReturnType<InputForm['toJSON']>,
  outcome: ActionOutcome,
) => {
  PageFormSent.remember(liveOf(page), json);
  sets.settle(page, outcome);
};

describe('конфликт входа: прошлая отправка могла записаться', () => {
  test('та же форма и key, текст цел, requestId новый у формы и записи', async () => {
    const { state, sets, records, reload } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    const sent = requestIdOf(page);
    send(page);

    first.settle(page, conflict('input'));

    const after = createOf(first, state);
    expect(after.form).toBe(liveOf(page));
    expect(after.key).toBe(page.key);
    expect(titleOf(after)).toBe('Хлеб');
    expect(requestIdOf(after)).not.toBe(sent);
    const [record = ''] = records.values();
    expect(JSON.parse(record).requestId).toBe(requestIdOf(after));
    const restored = createOf(reload(), state);
    expect(titleOf(restored)).toBe('Хлеб');
    expect(requestIdOf(restored)).toBe(requestIdOf(after));
  });

  test('без запомненной отправки набранное тоже остаётся', async () => {
    const { state, sets } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    const sent = requestIdOf(page);

    first.settle(page, conflict('input'));

    expect(titleOf(createOf(first, state))).toBe('Хлеб');
    expect(requestIdOf(createOf(first, state))).not.toBe(sent);
  });

  test('копия после ухода и возврата получает новый ключ', async () => {
    const { state, sets } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    const sent = requestIdOf(page);
    send(page);
    createOf(first, elsewhere(state));
    const copy = createOf(first, state);
    expect(requestIdOf(copy)).toBe(sent);

    first.settle(page, conflict('input'));

    expect(titleOf(createOf(first, state))).toBe('Хлеб');
    expect(requestIdOf(createOf(first, state))).not.toBe(sent);
  });

  test('запись без живой формы: новый ключ, текст цел', async () => {
    const { state, sets, records } = await setup();
    const first = sets();
    const page = createOf(first, state);
    liveOf(page).enter('title', 'Хлеб');
    const sent = requestIdOf(page);
    send(page);
    first.of(away(state, 'loading'));

    first.settle(page, conflict('input'));

    const [record = ''] = records.values();
    expect(JSON.parse(record)).toMatchObject({ values: { title: 'Хлеб' } });
    expect(JSON.parse(record).requestId).not.toBe(sent);
  });

  test.each(['stayed раньше', 'input раньше'])(
    'двойная отправка с правкой, %s: текст цел, ключ новый',
    async (order) => {
      const { state, sets } = await setup();
      const first = sets();
      const page = createOf(first, state);
      liveOf(page).enter('title', 'Хлеб');
      const one = liveOf(page).toJSON();
      liveOf(page).enter('title', 'Хлеб и молоко');
      const two = liveOf(page).toJSON();
      const done = () =>
        settleAs(first, page, one, { kind: 'stayed', revision: 2 });
      const refused = () => settleAs(first, page, two, conflict('input'));

      for (const step of order === 'stayed раньше'
        ? [done, refused]
        : [refused, done]) {
        step();
      }

      const after = createOf(first, state);
      expect(after.form).toBe(liveOf(page));
      expect(after.key).toBe(page.key);
      expect(titleOf(after)).toBe('Хлеб и молоко');
      expect(requestIdOf(after)).not.toBe(one.requestId);
    },
  );

  test.each(['executed', 'revoked'])(
    'прочая причина внутри spent (%s) — форма сброшена',
    async (reason) => {
      const spent = spyOn(RefusalText, 'spent').mockReturnValue(true);
      try {
        const { state, sets, records } = await setup();
        const first = sets();
        const page = createOf(first, state);
        liveOf(page).enter('title', 'Хлеб');
        send(page);

        first.settle(page, conflict(reason));

        expect(records.size).toBe(0);
        expect(createOf(first, state).form).not.toBe(page.form);
      } finally {
        spent.mockRestore();
      }
    },
  );

  test('форма правки: версия — та, что пришла до исхода, иначе прежняя', async () => {
    const { state, sets } = await setup();
    const first = sets();
    const page = createOf(first, editingAt(state, 1));
    liveOf(page).enter('title', 'Хлеб');
    send(page);
    first.settle(page, conflict('input'));
    expect(liveOf(page).toJSON().editing).toEqual({ version: 1 });

    createOf(first, editingAt(state, 2));
    send(page);
    first.settle(page, conflict('input'));

    const sent = liveOf(page).submit();
    expect(sent.ok && sent.value.expectedVersion).toBe(2);
  });

  /** Карточка задачи: у `edit` есть секрет — код доступа. */
  const card = async () => {
    const { spec, records } = await setup();
    const view = (await new RuntimeKit().openCard()).view();
    const state: PageViewState = {
      status: view.status,
      address: view.address,
      view,
      refreshing: false,
      issues: [],
    };
    const sets = new PageFormSets(ExampleUiSetDef, spec);
    const edit = () => {
      const found = sets.of(state).forms.find((f) => f.name === 'edit');
      if (found === undefined) throw new Error('нет формы edit');
      return found;
    };
    return { state, sets, edit, records };
  };

  test('секрет: форма просит ввести его заново, key прежний', async () => {
    const { sets, edit, records } = await card();
    const page = edit();
    liveOf(page).enter('title', 'Хлеб');
    liveOf(page).enter('accessCode', 'код-1');
    const sent = requestIdOf(page);
    send(page);

    sets.settle(page, conflict('input'));

    const after = edit();
    expect(after.key).toBe(page.key);
    expect(titleOf(after)).toBe('Хлеб');
    expect(requestIdOf(after)).not.toBe(sent);
    expect(liveOf(after).submit().ok).toBe(false);
    const [record = ''] = records.values();
    expect(JSON.parse(record)).toMatchObject({
      requestId: requestIdOf(after),
      secrets: ['accessCode'],
    });

    liveOf(after).enter('accessCode', 'код-2');
    expect(liveOf(after).submit().ok).toBe(true);
    // Замена экземпляра не отрывает ни черновик, ни следующий исход.
    liveOf(after).enter('title', 'Молоко');
    expect([...records.values()][0]).toContain('Молоко');
    send(after);
    sets.settle(after, { kind: 'stayed', revision: 2 });
    expect(records.size).toBe(0);
  });

  test('секрет: копия без живой формы хранит имя', async () => {
    const { sets, edit, records, state } = await card();
    const page = edit();
    liveOf(page).enter('accessCode', 'код-1');
    send(page);
    sets.of(away(state, 'loading'));

    sets.settle(page, conflict('input'));

    const [record = ''] = records.values();
    expect(JSON.parse(record).secrets).toEqual(['accessCode']);
    expect(JSON.parse(record).requestId).not.toBe(requestIdOf(page));
  });
});

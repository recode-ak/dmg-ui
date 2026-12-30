import { describe, expect, test } from 'bun:test';
import type { ActionField, InputForm, ScreenInstance } from 'dmg-ui';
import { ExampleUiSetDef } from 'dmg-ui/example';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import type { ModuleRegion, PageForm } from './page-form.types';
import { PageFormModel } from './page-form-model';
import type { PageViewState } from './page-view-state.types';
import { ViewCell } from './view-cell';

// Источник формы области: состояние и формы одним значением; оповещает о
// смене области, вводе в живую форму и исходе — по разу на событие. Набор
// форм и его правила — `page-form-sets.test.ts`.

const ready = (instance: ScreenInstance): PageViewState => {
  const view = instance.view();
  return {
    status: view.status,
    address: view.address,
    view,
    refreshing: false,
    issues: [],
  };
};

/** Подписанный источник над областью-ячейкой; `log` — все оповещения. */
const setup = async () => {
  const instance = await new RuntimeKit().openList({});
  const region = new ViewCell(ready(instance));
  let n = 0;
  const model = new PageFormModel(ExampleUiSetDef, {
    requestIds: () => `r-${++n}`,
  });
  const source = model.source(region);
  const log: ModuleRegion[] = [];
  source.subscribe((value) => log.push(value));
  return { model, region, source, log };
};

const pageOf = (value: ModuleRegion, name: string): PageForm => {
  const page = value.forms.forms.find((form) => form.name === name);
  if (page === undefined) throw new Error(`нет формы ${name}`);
  return page;
};

const liveOf = (value: ModuleRegion, name: string): InputForm => {
  const form = pageOf(value, name).form;
  if (form === undefined) throw new Error(`у ${name} нет формы`);
  return form;
};

/** Те же данные новым объектом; `label` — новые поля названия у `create`. */
const refreshed = (state: PageViewState, label?: string): PageViewState => {
  const view = state.view;
  if (view === undefined) throw new Error('нет вида');
  if (label === undefined) return { ...state, view: { ...view } };
  const relabel = (field: ActionField): ActionField =>
    field.name === 'title' ? { ...field, label } : field;
  return {
    ...state,
    view: {
      ...view,
      actions: view.actions.map((action) =>
        action.name === 'create'
          ? { ...action, fields: action.fields.map(relabel) }
          : action,
      ),
    },
  };
};

describe('PageFormModel.source', () => {
  test('подписка даёт состояние и формы сразу; get() дважды — тот же объект', async () => {
    const { region, source, log } = await setup();

    expect(log).toHaveLength(1);
    expect(log[0]?.state).toBe(region.get());
    expect(liveOf(source.get(), 'create')).toBeDefined();
    expect(source.get()).toBe(source.get());
    expect(source.get()).toBe(log[0] as ModuleRegion);
  });

  test('обновление данных — одно оповещение, та же InputForm, введённое цело', async () => {
    const { region, source, log } = await setup();
    const form = liveOf(source.get(), 'create');
    form.enter('title', 'Молоко');
    const before = log.length;

    region.set(refreshed(region.get()));

    expect(log).toHaveLength(before + 1);
    expect(liveOf(source.get(), 'create')).toBe(form);
    expect(form.field('title').value).toBe('Молоко');
  });

  test('settle с исходом stayed — новая чистая форма и одно оповещение', async () => {
    const { model, source, log } = await setup();
    const form = liveOf(source.get(), 'create');
    form.enter('title', 'Молоко');
    const before = log.length;

    model.settle(pageOf(source.get(), 'create'), {
      kind: 'stayed',
      revision: 2,
    });

    expect(log).toHaveLength(before + 1);
    expect(log.at(-1)).toBe(source.get());
    expect(liveOf(source.get(), 'create')).not.toBe(form);
    expect(liveOf(source.get(), 'create').field('title').value).not.toBe(
      'Молоко',
    );
  });

  test('ввод — одно оповещение, новый объект, та же InputForm', async () => {
    const { source, log } = await setup();
    const first = source.get();
    const form = liveOf(first, 'create');

    form.enter('title', 'М');

    expect(log).toHaveLength(2);
    expect(source.get()).not.toBe(first);
    expect(log[1]).toBe(source.get());
    expect(source.get().state).toBe(first.state);
    expect(liveOf(source.get(), 'create')).toBe(form);
  });

  test('rebase при новых полях — тоже одно оповещение', async () => {
    const { region, source, log } = await setup();
    const form = liveOf(source.get(), 'create');
    form.enter('title', 'Молоко');
    const before = log.length;

    region.set(refreshed(region.get(), 'Имя дела'));

    expect(log).toHaveLength(before + 1);
    expect(liveOf(source.get(), 'create')).toBe(form);
    expect(form.field('title').label).toBe('Имя дела');
  });

  test('отказ схемы из settle — одно оповещение с замечанием у поля', async () => {
    const { model, source, log } = await setup();
    liveOf(source.get(), 'create').enter('title', 'Молоко');
    const before = log.length;

    model.settle(pageOf(source.get(), 'create'), {
      kind: 'rejected',
      issues: [{ field: 'title', text: 'Занято' }],
    });

    expect(log).toHaveLength(before + 1);
    expect(liveOf(source.get(), 'create').field('title').issues).toEqual([
      'Занято',
    ]);
  });

  test('key — requestId живой формы: не меняется от ввода, новый после settle', async () => {
    const { model, source } = await setup();
    const key = pageOf(source.get(), 'create').key;
    expect(key).toBe(liveOf(source.get(), 'create').toJSON().requestId);

    liveOf(source.get(), 'create').enter('title', 'Молоко');
    expect(pageOf(source.get(), 'create').key).toBe(key);

    model.settle(pageOf(source.get(), 'create'), { kind: 'changed' });
    expect(pageOf(source.get(), 'create').key).not.toBe(key);
    expect(pageOf(source.get(), 'close').key).toBe('action:close');
  });

  test('забытая форма источник не будит', async () => {
    const { model, source, log } = await setup();
    const old = liveOf(source.get(), 'create');
    model.settle(pageOf(source.get(), 'create'), { kind: 'changed' });
    const before = log.length;

    old.enter('title', 'поздно');

    expect(log).toHaveLength(before);
  });

  test('forget — чистые формы и одно оповещение; прежние отписаны', async () => {
    const { model, source, log } = await setup();
    const old = liveOf(source.get(), 'create');

    model.forget();

    expect(log).toHaveLength(2);
    expect(liveOf(source.get(), 'create')).not.toBe(old);
    old.enter('title', 'поздно');
    expect(log).toHaveLength(2);
  });

  test('get() без оповещения от области читает её текущее состояние', async () => {
    const instance = await new RuntimeKit().openList({});
    let state: PageViewState = {
      status: 'empty',
      refreshing: false,
      issues: [],
    };
    const source = new PageFormModel(ExampleUiSetDef).source({
      get: () => state,
      subscribe: (listener) => {
        listener(state);
        return () => {};
      },
    });
    expect(source.get().forms.forms).toEqual([]);

    state = ready(instance);

    expect(source.get().state).toBe(state);
    expect(source.get().forms.forms.length).toBeGreaterThan(0);
  });

  test('второй источник той же модели — ошибка программиста', async () => {
    const { model, region } = await setup();

    expect(() => model.source(region)).toThrow(/источник/);
  });
});

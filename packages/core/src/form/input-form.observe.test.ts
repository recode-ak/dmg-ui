import { describe, expect, spyOn, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { fieldOf, fieldsOf, formOf } from '../../testing/ui-form-bench.fixture';
import type { FormSnapshot } from '../index';
import { fieldWhen } from '../schema/field-when';
import { ActionInput } from '../screen/action-input';
import type { InputForm } from './input-form';

// Наблюдение за формой (D-UI-138): `subscribe` и `snapshot` — единая точка для
// фреймворков (React `useSyncExternalStore`, Svelte store, Angular signal).
// Фреймворков нет: алгоритмы подписки повторены маленькими моделями ниже.
// Готовность и раскрытие замечаний — `input-form.shown.test.ts`, привязка
// поля — `input-form.bind.test.ts`.

const task = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
    qty: v.optional(
      v.pipe(
        v.number('Введите количество'),
        v.integer('Только целое'),
        v.minValue(1, 'Не меньше одного'),
        v.title('Количество'),
      ),
    ),
    note: v.optional(v.pipe(v.string(), v.title('Комментарий'))),
  }),
);

const login = new ActionInput(
  v.object({
    login: v.pipe(v.string(), v.nonEmpty('Нужен логин'), v.title('Логин')),
    password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
  }),
);

const lead = new ActionInput(
  v.object({
    kind: v.pipe(v.picklist(['person', 'org'], 'Выберите вид'), v.title('Вид')),
    org: v.optional(
      v.pipe(
        v.string(),
        v.nonEmpty('Нужно название'),
        v.title('Организация'),
        fieldWhen({ field: 'kind', in: ['org'] }),
      ),
    ),
    note: v.optional(v.pipe(v.string(), v.title('Заметка'))),
  }),
);

const tags = new ActionInput(
  v.object({
    tags: v.optional(v.pipe(v.array(v.picklist(['a', 'b'])), v.title('Метки'))),
  }),
);

const taskOf = () => formOf(task, { initial: { title: 'Хлеб' } });

const tagsOf = () =>
  formOf(tags, {
    initial: { tags: ['a'] },
    choices: {
      tags: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    },
  });

/** Пути функций внутри значения: для снимка — пусто. */
const functionsIn = (value: unknown, path = '$'): string[] => {
  if (typeof value === 'function') return [path];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    functionsIn(item, `${path}.${key}`),
  );
};

/** Раскрытые имена по порядку алфавита: порядок внутри `shown` не контракт. */
const shownOf = (form: InputForm): string[] =>
  [...form.snapshot().shown].sort();

/** Все снимки, которые получил слушатель, по порядку. */
const watch = (form: InputForm): FormSnapshot[] => {
  const seen: FormSnapshot[] = [];
  form.subscribe((snapshot) => {
    seen.push(snapshot);
  });
  return seen;
};

describe('InputForm.subscribe — контракт подписки', () => {
  test('слушатель зовётся сразу, один раз, текущим снимком', () => {
    const form = taskOf();
    const seen: FormSnapshot[] = [];

    form.subscribe((snapshot) => seen.push(snapshot));

    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(form.snapshot());
  });

  test('после изменения — новый снимок слушателю; после отписки — тишина', () => {
    const form = taskOf();
    const seen: FormSnapshot[] = [];
    const off = form.subscribe((snapshot) => seen.push(snapshot));

    form.enter('title', 'Масло');
    expect(seen.at(-1)).toBe(form.snapshot());
    const calls = seen.length;
    expect(calls).toBeGreaterThan(1);

    off();
    form.enter('title', 'Сыр');

    expect(seen).toHaveLength(calls);
  });

  test('отписка идемпотентна и не снимает других слушателей', () => {
    const form = taskOf();
    const first: FormSnapshot[] = [];
    const second: FormSnapshot[] = [];
    const off = form.subscribe((snapshot) => first.push(snapshot));
    form.subscribe((snapshot) => second.push(snapshot));

    off();
    off();
    form.enter('title', 'Масло');

    expect(first).toHaveLength(1);
    expect(second.at(-1)).toBe(form.snapshot());
    expect(second).toHaveLength(2);
  });

  test('все слушатели получают одну и ту же ссылку', () => {
    const form = taskOf();
    const one = watch(form);
    const two = watch(form);

    form.enter('title', 'Масло');

    expect(one.at(-1)).toBe(two.at(-1));
    expect(one.at(-1)).toBe(form.snapshot());
  });

  test('из слушателя snapshot() — та же ссылка, что пришла аргументом', () => {
    const form = taskOf();
    const pairs: (readonly [FormSnapshot, FormSnapshot])[] = [];
    form.subscribe((snapshot) => pairs.push([snapshot, form.snapshot()]));

    form.enter('title', 'Масло');
    form.enter('title', 'Сыр');

    expect(pairs.length).toBeGreaterThan(1);
    for (const [given, read] of pairs) expect(read).toBe(given);
  });

  test('бросок слушателя: остальные вызваны, состояние изменено, первый бросок поднят', () => {
    const form = taskOf();
    const after: FormSnapshot[] = [];
    let armed = false;
    form.subscribe(() => {
      if (armed) throw new Error('первый');
    });
    form.subscribe(() => {
      if (armed) throw new Error('второй');
    });
    form.subscribe((snapshot) => after.push(snapshot));
    armed = true;

    expect(() => form.enter('title', 'Масло')).toThrow('первый');

    expect(after.at(-1)).toBe(form.snapshot());
    expect(fieldOf(form, 'title').value).toBe('Масло');
  });

  test('бросок при немедленном вызове: бросок поднимается, слушатель не подписан', () => {
    const form = taskOf();
    const after: FormSnapshot[] = [];
    let calls = 0;
    const bomb = () => {
      calls += 1;
      throw new Error('сразу');
    };

    expect(() => form.subscribe(bomb)).toThrow('сразу');
    form.subscribe((snapshot) => after.push(snapshot));
    expect(() => form.enter('title', 'Масло')).not.toThrow();

    expect(calls).toBe(1);
    expect(after.at(-1)).toBe(form.snapshot());
    expect(fieldOf(form, 'title').value).toBe('Масло');
  });
});

describe('InputForm.snapshot — снимок как данные', () => {
  test('та же ссылка между вызовами, пока форма не менялась', () => {
    const form = taskOf();
    const first = form.snapshot();

    expect(form.snapshot()).toBe(first);
    form.subscribe(() => undefined)();
    form.bind('title');
    form.field('title');
    form.readiness();
    expect(form.snapshot()).toBe(first);
  });

  const doomed = () => {
    const form = taskOf();
    form.enter('title', 'Масло');
    return form;
  };

  const ops: readonly (readonly [
    string,
    () => InputForm,
    (form: InputForm) => void,
  ])[] = [
    ['enter', () => formOf(task), (form) => form.enter('title', 'Хлеб')],
    ['toggle', tagsOf, (form) => form.toggle('tags', 'b')],
    ['clear', taskOf, (form) => form.clear('title')],
    ['restore', doomed, (form) => form.restore('title')],
    ['reset', doomed, (form) => form.reset()],
    [
      'reject',
      taskOf,
      (form) =>
        form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] }),
    ],
    [
      'rebase',
      () =>
        formOf(task, { initial: { title: 'Хлеб' }, editing: { version: 1 } }),
      (form) =>
        form.rebase({
          fields: fieldsOf(task, { initial: { title: 'Хлеб-2' } }),
          editing: { version: 2 },
        }),
    ],
    [
      'submit с отказом',
      () => formOf(task),
      (form) => {
        expect(form.submit().ok).toBe(false);
      },
    ],
    [
      'leave по тронутому',
      () => {
        const form = taskOf();
        form.enter('title', '');
        return form;
      },
      (form) => form.leave('title'),
    ],
  ];

  test.each(ops)(
    '%s: новая ссылка снимка и вызов слушателя',
    (_name, make, run) => {
      const form = make();
      const seen = watch(form);
      const before = form.snapshot();

      run(form);

      const after = form.snapshot();
      expect(seen[0]).toBe(before);
      expect(after).not.toBe(before);
      expect(after.revision).toBeGreaterThan(before.revision);
      expect(seen.at(-1)).toBe(after);
      expect(form.snapshot()).toBe(after);
    },
  );

  test('состав: поля, видимые шаги по порядку, замечания формы', () => {
    const form = formOf(lead);
    form.reject({ issues: [{ text: 'Общее' }] });

    const snapshot = form.snapshot();

    expect(snapshot.fields).toEqual(form.fields());
    expect(snapshot.fields.map((field) => field.name)).toEqual([
      'kind',
      'org',
      'note',
    ]);
    expect(snapshot.steps).toEqual(form.route().steps);
    expect(snapshot.steps.map((step) => step.name)).toEqual(['kind', 'note']);
    expect(snapshot.notes).toEqual(['Общее']);

    form.enter('kind', 'org');

    expect(form.snapshot().steps.map((step) => step.name)).toEqual([
      'kind',
      'org',
      'note',
    ]);
  });

  test('снимок следует за формой: значение и готовность', () => {
    const form = formOf(task);
    expect(form.snapshot().ready).toBe(false);

    form.enter('title', 'Хлеб');

    const snapshot = form.snapshot();
    expect(snapshot.fields.find((field) => field.name === 'title')?.value).toBe(
      'Хлеб',
    );
    expect(snapshot.ready).toBe(true);
  });

  test('JSON-круг: данные без функций, круг возвращает тот же снимок', () => {
    const form = formOf(lead);
    form.enter('kind', 'org');
    form.reject({ issues: [{ text: 'Общее' }] });
    form.leave('kind');
    const snapshot = form.snapshot();

    expect(functionsIn(snapshot)).toEqual([]);
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  test('без слушателей и без snapshot() изменение формы снимок не считает', () => {
    const form = taskOf();
    const fields = spyOn(form, 'fields');
    const route = spyOn(form, 'route');
    const readiness = spyOn(form, 'readiness');

    form.enter('title', 'Масло');
    form.clear('note');
    form.restore('title');
    form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] });
    form.rebase({ fields: fieldsOf(task) });
    form.reset();

    expect(fields).not.toHaveBeenCalled();
    expect(route).not.toHaveBeenCalled();
    expect(readiness).not.toHaveBeenCalled();
  });

  test('submit() с отказом готовности — прежние причины, fields() раскрытием не затронуты', () => {
    const form = formOf(task);
    const before = form.fields();

    const res = form.submit();

    expect(res.ok).toBe(false);
    expect(!res.ok && res.error.reasons).toEqual([
      { kind: 'required', field: 'title' },
    ]);
    expect(form.fields()).toEqual(before);
    expect(form.snapshot().fields).toEqual(before);
  });
});

describe('InputForm.snapshot — секрет', () => {
  const SECRET = 'S3cr3t-Pass-9Q';
  const typed = () => {
    const form = formOf(login);
    form.enter('login', 'ivan');
    form.enter('password', SECRET);
    return form;
  };

  test('значения секрета нет в снимке; поле — введено, но без value', () => {
    const form = typed();
    const snapshot = form.snapshot();

    expect(JSON.stringify(snapshot)).not.toContain(SECRET);
    expect(
      snapshot.fields.find((field) => field.name === 'password'),
    ).toMatchObject({
      source: 'entered',
      assigned: true,
      value: undefined,
    });
  });

  test('ни один снимок, пришедший слушателю, не содержит секрета', () => {
    const form = formOf(login);
    const seen = watch(form);

    form.enter('password', SECRET);
    form.enter('login', 'ivan');
    form.leave('password');
    form.submit();

    expect(seen.length).toBeGreaterThan(3);
    for (const snapshot of seen) {
      expect(JSON.stringify(snapshot)).not.toContain(SECRET);
    }
  });
});

describe('InputForm — три модели потребителей подписки', () => {
  /** `useSyncExternalStore(form.subscribe, form.snapshot)`: рендер читает снимок дважды. */
  const reactOf = (form: InputForm) => {
    let current = form.snapshot();
    let renders = 0;
    const render = () => {
      const first = form.snapshot();
      if (!Object.is(first, form.snapshot())) {
        throw new Error('getSnapshot вернул разные ссылки');
      }
      current = first;
      renders += 1;
    };
    render();
    const off = form.subscribe(() => {
      if (!Object.is(form.snapshot(), current)) render();
    });
    return { off, renders: () => renders, current: () => current };
  };

  /** Svelte store: `subscribe(run)`, первый вызов синхронный, значение — аргумент. */
  const storeOf = (form: InputForm) => {
    let value: FormSnapshot | undefined;
    let calls = 0;
    const off = form.subscribe((next) => {
      value = next;
      calls += 1;
    });
    return { off, calls: () => calls, value: () => value };
  };

  /** Angular `signal(form.snapshot())` и `form.subscribe(set)`: set той же ссылки — не изменение. */
  const signalOf = (form: InputForm) => {
    let value = form.snapshot();
    let version = 0;
    const off = form.subscribe((next) => {
      if (Object.is(next, value)) return;
      value = next;
      version += 1;
    });
    return { off, version: () => version, read: () => value };
  };

  test('React: немедленный вызов не перерисовывает, изменение — ровно один рендер', () => {
    const form = taskOf();
    const model = reactOf(form);
    expect(model.renders()).toBe(1);

    form.enter('title', 'Масло');
    expect(model.renders()).toBe(2);
    expect(model.current()).toBe(form.snapshot());

    form.leave('qty');
    expect(model.renders()).toBe(2);
  });

  test('React: после отписки рендеров больше нет', () => {
    const form = taskOf();
    const model = reactOf(form);

    model.off();
    form.enter('title', 'Масло');

    expect(model.renders()).toBe(1);
  });

  test('Svelte: значение есть сразу после subscribe и следует за формой', () => {
    const form = taskOf();
    const store = storeOf(form);

    expect(store.calls()).toBe(1);
    expect(store.value()).toBe(form.snapshot());

    form.enter('title', 'Масло');
    expect(store.value()).toBe(form.snapshot());
    expect(store.calls()).toBeGreaterThan(1);

    const calls = store.calls();
    store.off();
    form.enter('title', 'Сыр');
    expect(store.calls()).toBe(calls);
  });

  test('Svelte get(store): подписка и сразу отписка отдаёт текущий снимок', () => {
    const form = taskOf();
    let got: FormSnapshot | undefined;

    form.subscribe((snapshot) => {
      got = snapshot;
    })();

    expect(got).toBe(form.snapshot());
  });

  test('Angular signal: немедленный set той же ссылки не меняет сигнал, изменение — меняет', () => {
    const form = taskOf();
    const signal = signalOf(form);
    expect(signal.version()).toBe(0);

    form.enter('title', 'Масло');
    expect(signal.version()).toBe(1);
    expect(signal.read()).toBe(form.snapshot());

    form.leave('note');
    expect(signal.version()).toBe(1);
  });

  test('три модели на одной форме согласны: все видят один и тот же снимок', () => {
    const form = taskOf();
    const react = reactOf(form);
    const store = storeOf(form);
    const signal = signalOf(form);

    form.enter('title', 'Масло');
    form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] });

    const snapshot = form.snapshot();
    expect(react.current()).toBe(snapshot);
    expect(store.value()).toBe(snapshot);
    expect(signal.read()).toBe(snapshot);
  });
});

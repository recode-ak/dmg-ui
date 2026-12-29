import { describe, expect, test } from 'bun:test';
import {
  type ActionField,
  type ActionView,
  FORM_TEXTS,
  type ScreenInstance,
} from 'dmg-ui';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import {
  PAGE_TEXTS,
  type PageForm,
  PageFormModel,
  type PageFormSet,
  type PageFormSpec,
  type PageViewState,
} from 'dmg-ui/web-ui';
import { ExampleUiSetDef } from '../../platform/ui';
import { RegionControls } from './region-controls';
import type { ActionModel, FieldModel, FormModel } from './region-model.types';
import { PERSON_FIELD } from './view-texts.const';

// Что решает модель, а не DOM: причина отключённого, ключ виджета из реестра,
// значение и замечания поля из привязки ядра, пределы числа, строка подсказки,
// клавиша поля, шаговый режим, «структура» формы (когда DOM её пересобирает).
// Выбор виджета по виду поля — `widget-keys.test.ts` пакета `web-ui`: здесь
// только то, что ключ берётся из реестра, а `person` — через `forField`.
// Входы — набор форм `PageFormModel` по настоящему виду экземпляра (живые
// `InputForm`), клиент и сервер не нужны.

const controls = new RegionControls(['open']);

/** Состояние `ready` по виду экземпляра. */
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

const listed = async () => ready(await new RuntimeKit().openList());
const carded = async () => ready(await new RuntimeKit().openCard());

const viewOf = (state: PageViewState) => {
  if (state.view === undefined) throw new Error('нет вида');
  return state.view;
};

/** Состояние, в котором у действия `name` подменены части вида. */
const patched = (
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

/** Обязательное поле-строка; нужное переопределяется. */
const extra = (name: string, rest: Partial<ActionField> = {}): ActionField => ({
  name,
  label: `Поле ${name}`,
  kind: 'string',
  optional: false,
  ...rest,
});

const setOf = (state: PageViewState, spec?: PageFormSpec): PageFormSet =>
  new PageFormModel(ExampleUiSetDef, spec)
    .source({
      get: () => state,
      subscribe: (listener) => {
        listener(state);
        return () => {};
      },
    })
    .get().forms;

const pageOf = (set: PageFormSet, name: string): PageForm => {
  const found = set.forms.find((form) => form.name === name);
  if (found === undefined) throw new Error(`нет формы ${name}`);
  return found;
};

const formModel = (set: PageFormSet, name: string): FormModel => {
  const found = controls.of(set).forms.find((form) => form.name === name);
  if (found === undefined) throw new Error(`нет формы ${name} в модели`);
  return found;
};

const actionOf = (set: PageFormSet, name: string): ActionModel => {
  const found = controls.of(set).actions.find((action) => action.name === name);
  if (found === undefined) throw new Error(`нет действия ${name} в модели`);
  return found;
};

const fieldModel = (form: FormModel, name: string): FieldModel => {
  const found = form.fields.find((field) => field.name === name);
  if (found === undefined) throw new Error(`нет поля ${name}`);
  return found;
};

const namesOf = (form: FormModel): string[] =>
  form.fields.map((field) => field.name);

/** Живая форма ядра у формы страницы. */
const liveOf = (page: PageForm) => {
  if (page.form === undefined) throw new Error(`у ${page.name} нет формы`);
  return page.form;
};

/** Список, где у формы `create` подменены поля: живая форма — по ним. */
const createWith = async (...fields: ActionField[]) =>
  setOf(patched(await listed(), 'create', { fields }));

const OFF = { kind: 'disabled', text: 'Слишком много открытых задач' } as const;

const YES_NO = [
  { value: true, label: FORM_TEXTS.yes },
  { value: false, label: FORM_TEXTS.no },
];

describe('RegionControls — причина отключённого', () => {
  test('действие без полей: недоступное с причиной — enabled false и тот же reason', async () => {
    const set = setOf(await listed());

    const action = actionOf(set, 'completeSelected');

    expect(action.enabled).toBe(false);
    expect(action.reason).toBe('Отметь открытые задачи');
  });

  test('форма с полями: недоступная видом — enabled false и reason вида', async () => {
    const set = setOf(patched(await listed(), 'create', { availability: OFF }));

    const model = formModel(set, 'create');

    expect(model.enabled).toBe(false);
    expect(model.available).toBe(false);
    expect(model.reason).toBe(OFF.text);
  });

  test('доступное действие и готовая доступная форма — ключа reason нет', async () => {
    const set = setOf(await listed());

    expect(actionOf(set, 'close')).not.toHaveProperty('reason');
    expect(formModel(set, 'create').enabled).toBe(true);
    expect(formModel(set, 'create')).not.toHaveProperty('reason');
  });

  test('пауза (нет связи, ожидание итога): у готовой формы и у кнопки enabled false и ключа reason нет', async () => {
    const state = await listed();
    const set = setOf({ ...state, stale: 'offline' });

    const model = formModel(set, 'create');

    expect(model.enabled).toBe(false);
    expect(model.available).toBe(false);
    expect(model).not.toHaveProperty('reason');
    expect(actionOf(set, 'close').enabled).toBe(false);
    expect(actionOf(set, 'close')).not.toHaveProperty('reason');
  });

  test('форма неготова, вид доступен: кнопка выключена (enabled false) с причиной снимка ядра («Заполни: …»), а поля вводимы (available true)', async () => {
    const set = setOf(await listed());

    const model = formModel(set, 'jumpTo');

    expect(model.enabled).toBe(false);
    expect(model.available).toBe(true);
    expect(model.reason).toBe(liveOf(pageOf(set, 'jumpTo')).snapshot().reason);
    expect(model.reason).toBe(`${FORM_TEXTS.required}: Часть`);
  });

  test('причина вида идёт раньше причины снимка: недоступная и неготовая форма — текст вида', async () => {
    const set = setOf(patched(await listed(), 'jumpTo', { availability: OFF }));

    expect(formModel(set, 'jumpTo').reason).toBe(OFF.text);
  });

  test('форма становится готовой — модель из того же набора обновляется: enabled true, причины нет', async () => {
    const set = setOf(await listed());
    expect(formModel(set, 'jumpTo').enabled).toBe(false);

    liveOf(pageOf(set, 'jumpTo')).bind('part').onInput('2');

    const model = formModel(set, 'jumpTo');
    expect(model.enabled).toBe(true);
    expect(model).not.toHaveProperty('reason');
  });

  test('RegionControls.form(page) пересобирает одну форму после ввода: значение и готовность — новые', async () => {
    const set = setOf(await listed());
    const page = pageOf(set, 'jumpTo');
    const before = controls.form(page);

    liveOf(page).bind('part').onInput('2');
    const after = controls.form(page);

    expect(before.enabled).toBe(false);
    expect(after.enabled).toBe(true);
    expect(fieldModel(after, 'part').value).toBe('2');
  });
});

describe('RegionControls — ключ виджета из реестра', () => {
  test('виды учебного набора: строка — text, число — number, дата — date, обязательное да/нет без начального значения — radio', async () => {
    const list = setOf(await listed());
    const card = setOf(await carded());

    expect(fieldModel(formModel(list, 'create'), 'title').widget).toBe('text');
    expect(fieldModel(formModel(list, 'jumpTo'), 'part').widget).toBe('number');
    expect(fieldModel(formModel(card, 'remind'), 'remindOn').widget).toBe(
      'date',
    );
    expect(fieldModel(formModel(card, 'remind'), 'urgent').widget).toBe(
      'radio',
    );
  });

  test('исполнитель (assigneeId) — ключ person через forField реестра, а не по виду', async () => {
    const card = setOf(await carded());

    expect(PERSON_FIELD).toBe('assigneeId');
    expect(fieldModel(formModel(card, 'assign'), PERSON_FIELD).widget).toBe(
      'person',
    );
  });

  test('имя assigneeId побеждает вид поля: число с этим именем — тоже person', async () => {
    const set = await createWith(extra(PERSON_FIELD, { kind: 'number' }));

    expect(fieldModel(formModel(set, 'create'), PERSON_FIELD).widget).toBe(
      'person',
    );
  });

  test('виджет — строка-ключ реестра: поле с вариантами и длинный текст', async () => {
    const set = await createWith(
      extra('level', {
        kind: 'choice',
        choices: [
          { value: 'low', label: 'Низкий' },
          { value: 'high', label: 'Высокий' },
        ],
      }),
      extra('note', { long: true }),
    );
    const model = formModel(set, 'create');

    expect(fieldModel(model, 'level').widget).toBe('radio');
    expect(fieldModel(model, 'note').widget).toBe('textarea');
  });
});

describe('RegionControls — значение, варианты и замечания из привязки', () => {
  test('значение поля — FieldBinding.text: начальное значение формы; пустое — пустая строка', async () => {
    const set = setOf(await listed());

    expect(fieldModel(formModel(set, 'create'), 'title').value).toBe(
      'Новая задача',
    );
    expect(fieldModel(formModel(set, 'jumpTo'), 'part').value).toBe('');
  });

  test('ввод в форму ядра виден в модели: значение — введённое', async () => {
    const set = setOf(await listed());

    liveOf(pageOf(set, 'create')).bind('title').onInput('Хлеб');

    expect(fieldModel(formModel(set, 'create'), 'title').value).toBe('Хлеб');
  });

  test('варианты — привязка ядра как есть: значение, подпись, выбран; у поля без вариантов ключа нет', async () => {
    const set = setOf(await carded());

    const urgent = fieldModel(formModel(set, 'remind'), 'urgent');

    expect(urgent.choices).toEqual([
      { value: true, label: FORM_TEXTS.yes, chosen: false },
      { value: false, label: FORM_TEXTS.no, chosen: false },
    ]);
    expect(fieldModel(formModel(set, 'remind'), 'remindOn')).not.toHaveProperty(
      'choices',
    );
  });

  test('выбор в форме ядра: chosen у выбранного варианта', async () => {
    const set = setOf(await carded());

    liveOf(pageOf(set, 'remind')).bind('urgent').onInput(true);

    const chosen = fieldModel(formModel(set, 'remind'), 'urgent').choices?.map(
      (choice) => choice.chosen,
    );
    expect(chosen).toEqual([true, false]);
  });

  test('замечания: до ухода с поля пусто, после — причина ядра первой', async () => {
    const set = setOf(await listed());
    const bind = liveOf(pageOf(set, 'create')).bind('title');

    bind.onInput('');
    const before = fieldModel(formModel(set, 'create'), 'title').issues;
    bind.onBlur();
    const after = fieldModel(formModel(set, 'create'), 'title').issues;

    expect(before).toEqual([]);
    expect(after[0]).toBe(`${FORM_TEXTS.required}: Название задачи`);
  });

  test('замечания всей формы — snapshot.notes', async () => {
    const set = setOf(await listed());
    const page = pageOf(set, 'create');

    expect(formModel(set, 'create').issues).toEqual([
      ...liveOf(page).snapshot().notes,
    ]);
  });

  test('скрытые условные поля в модель не идут; появляются, когда условие выполнено', async () => {
    const set = await createWith(
      extra('kind', {
        kind: 'choice',
        choices: [
          { value: 'person', label: 'Человек' },
          { value: 'org', label: 'Организация' },
        ],
      }),
      extra('org', { when: { field: 'kind', in: ['org'] } }),
    );
    expect(namesOf(formModel(set, 'create'))).toEqual(['kind']);

    liveOf(pageOf(set, 'create')).bind('kind').onInput('org');

    expect(namesOf(formModel(set, 'create'))).toEqual(['kind', 'org']);
  });
});

describe('RegionControls — секрет, длинный текст, набор, момент времени', () => {
  test('секрет: ключ secret, значение в модели всегда пусто, «не задано» → «задано» после ввода; введённого нет ни в модели, ни в JSON', async () => {
    const set = await createWith(
      extra('token', { label: 'Токен', secret: true }),
    );
    const bind = liveOf(pageOf(set, 'create')).bind('token');

    const before = fieldModel(formModel(set, 'create'), 'token');
    bind.onInput('s3cret-value');
    const after = fieldModel(formModel(set, 'create'), 'token');

    expect(before.widget).toBe('secret');
    expect(before.value).toBe('');
    expect(before.secretState).toBe(FORM_TEXTS.secretUnset);
    expect(after.value).toBe('');
    expect(after.secretState).toBe(FORM_TEXTS.secretSet);
    expect(JSON.stringify(controls.of(set))).not.toContain('s3cret-value');
  });

  test('обычное поле: ключа secretState нет', async () => {
    const set = setOf(await listed());

    expect(fieldModel(formModel(set, 'create'), 'title')).not.toHaveProperty(
      'secretState',
    );
  });

  test('длинный текст с пределом: ключ textarea и счётчик «n / max», растёт с вводом', async () => {
    const set = await createWith(
      extra('note', { long: true, limits: { maxLength: 10 } }),
    );
    const bind = liveOf(pageOf(set, 'create')).bind('note');

    const before = fieldModel(formModel(set, 'create'), 'note');
    bind.onInput('abc');
    const after = fieldModel(formModel(set, 'create'), 'note');

    expect(before.widget).toBe('textarea');
    expect(before.counter).toBe(PAGE_TEXTS.counter(0, 10));
    expect(after.counter).toBe(PAGE_TEXTS.counter(3, 10));
  });

  test('длинный текст без предела — счётчика нет', async () => {
    const set = await createWith(extra('note', { long: true }));

    expect(fieldModel(formModel(set, 'create'), 'note')).not.toHaveProperty(
      'counter',
    );
  });

  test('набор вариантов: ключ checkboxes, счётчик «выбрано k из m», сверх предела — choices[].blocked', async () => {
    const days = ['mon', 'tue', 'wed', 'thu'].map((value) => ({
      value,
      label: value,
    }));
    const set = await createWith(
      extra('days', {
        kind: 'choices',
        choices: days,
        limits: { maxLength: 2 },
      }),
    );
    const bind = liveOf(pageOf(set, 'create')).bind('days');

    const before = fieldModel(formModel(set, 'create'), 'days');
    bind.onToggle('mon');
    bind.onToggle('tue');
    const full = fieldModel(formModel(set, 'create'), 'days');

    expect(before.widget).toBe('checkboxes');
    expect(before.counter).toBe(PAGE_TEXTS.chosen(0, 4));
    expect(full.counter).toBe(PAGE_TEXTS.chosen(2, 4));
    expect(full.choices?.map((choice) => choice.chosen)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(full.choices?.[2]?.blocked).toBe(FORM_TEXTS.many(2));
    expect(full.choices?.[0]).not.toHaveProperty('blocked');
  });

  test('момент (datetime): ключ datetime, подсказка формата в help; значение — показ человека из привязки', async () => {
    const set = await createWith(
      extra('at', { kind: 'date', format: 'datetime' }),
    );
    const live = liveOf(pageOf(set, 'create'));
    live.bind('at').onInput('31.12.2026 09:30');

    const model = fieldModel(formModel(set, 'create'), 'at');

    expect(model.widget).toBe('datetime');
    expect(model.help).toContain(FORM_TEXTS.format('datetime'));
    expect(model.value).toBe(live.bind('at').text);
  });
});

describe('RegionControls — границы числа', () => {
  const numberOf = async (limits: ActionField['limits'] | undefined) => {
    const set = await createWith(
      extra('qty', {
        kind: 'number',
        ...(limits === undefined ? {} : { limits }),
      }),
    );
    return fieldModel(formModel(set, 'create'), 'qty');
  };

  test('jumpTo.part из схемы: bounds { min 1, max 99 } с шагом 1', async () => {
    const set = setOf(await listed());

    expect(fieldModel(formModel(set, 'jumpTo'), 'part').bounds).toEqual({
      min: 1,
      max: 99,
      step: 1,
    });
  });

  test('без integer — шаг any', async () => {
    expect((await numberOf({ min: 1, max: 99 })).bounds).toEqual({
      min: 1,
      max: 99,
      step: 'any',
    });
  });

  test('только нижний предел — max не задан', async () => {
    const model = await numberOf({ min: 0, integer: true });

    expect(model.bounds).toEqual({ min: 0, step: 1 });
    expect(model.bounds).not.toHaveProperty('max');
  });

  test('число без limits — ключа bounds нет', async () => {
    expect(await numberOf(undefined)).not.toHaveProperty('bounds');
  });

  test('не число: пределы длины строки в bounds не идут', async () => {
    const set = await createWith(
      extra('code', { limits: { minLength: 2, maxLength: 8 } }),
    );

    expect(fieldModel(formModel(set, 'create'), 'code')).not.toHaveProperty(
      'bounds',
    );
  });
});

describe('RegionControls — help: подсказка, пример и пределы одной строкой', () => {
  const helpOf = async (rest: Partial<ActionField>) => {
    const set = await createWith(extra('value', rest));
    return fieldModel(formModel(set, 'create'), 'value');
  };

  test('подсказка, пример и пределы — через «; »', async () => {
    const set = setOf(await listed());

    expect(fieldModel(formModel(set, 'jumpTo'), 'part').help).toBe(
      'Номер части списка, с первой; Пример: 2; Пределы: от 1 до 99, целое',
    );
  });

  test('подсказка и пример у даты', async () => {
    const set = setOf(await carded());

    expect(fieldModel(formModel(set, 'remind'), 'remindOn').help).toBe(
      'День напоминания; Пример: 2026-12-31',
    );
  });

  test('только пример и только пределы — без подсказки', async () => {
    expect((await helpOf({ example: 'AB-1' })).help).toBe('Пример: AB-1');
    expect(
      (await helpOf({ limits: { minLength: 2, maxLength: 8 } })).help,
    ).toBe('Пределы: от 2 до 8 символов');
  });

  test('ничего нет — ключа help нет; пределы без видимых границ — тоже', async () => {
    expect(await helpOf({})).not.toHaveProperty('help');
    expect(await helpOf({ kind: 'number', limits: {} })).not.toHaveProperty(
      'help',
    );
  });

  test('у чекбокса пример не показывается: подсказка остаётся, одного примера — help нет', async () => {
    const set = setOf(await carded());

    expect(fieldModel(formModel(set, 'remind'), 'urgent').help).toBe(
      'Срочное напоминание придёт сразу',
    );
    expect(
      await helpOf({ kind: 'boolean', choices: YES_NO, example: true }),
    ).not.toHaveProperty('help');
  });
});

describe('RegionControls — клавиша поля основной формы', () => {
  test('основная форма: у первого поля клавиша «/», у остальных ключа hotkey нет', async () => {
    const set = await createWith(extra('title'), extra('note'));
    const model = formModel(set, 'create');

    expect(model.primary).toBe(true);
    expect(fieldModel(model, 'title').hotkey).toBe('/');
    expect(fieldModel(model, 'note')).not.toHaveProperty('hotkey');
  });

  test('не основная форма — ключа hotkey нет ни у одного поля', async () => {
    const set = setOf(await listed());

    expect(formModel(set, 'jumpTo').primary).toBe(false);
    expect(fieldModel(formModel(set, 'jumpTo'), 'part')).not.toHaveProperty(
      'hotkey',
    );
  });
});

describe('RegionControls — структура формы (shape): когда DOM пересобирает форму', () => {
  test('ввод в текстовое поле структуру не меняет: DOM обновляет производные, а не пересобирает', async () => {
    const set = setOf(await listed());
    const page = pageOf(set, 'create');
    const before = controls.form(page).shape;

    liveOf(page).bind('title').onInput('Хлеб');
    liveOf(page).bind('title').onBlur();

    expect(controls.form(page).shape).toBe(before);
  });

  test('ввод в число и дату структуру не меняет', async () => {
    const list = setOf(await listed());
    const card = setOf(await carded());
    const jump = pageOf(list, 'jumpTo');
    const remind = pageOf(card, 'remind');
    const shapes = [controls.form(jump).shape, controls.form(remind).shape];

    liveOf(jump).bind('part').onInput('2');
    liveOf(remind).bind('remindOn').onInput('2026-12-31');

    expect([controls.form(jump).shape, controls.form(remind).shape]).toEqual(
      shapes,
    );
  });

  test('выбор у флажка меняет структуру (chosen)', async () => {
    const card = setOf(await carded());
    const remind = pageOf(card, 'remind');
    const before = controls.form(remind).shape;

    liveOf(remind).bind('urgent').onInput(true);

    expect(controls.form(remind).shape).not.toBe(before);
  });

  test('выбор из списка (select) структуру не меняет: значение держит сам элемент', async () => {
    const set = await createWith(
      extra('level', {
        kind: 'choice',
        optional: true,
        choices: [
          { value: 'low', label: 'Низкий' },
          { value: 'high', label: 'Высокий' },
        ],
      }),
    );
    const page = pageOf(set, 'create');
    expect(fieldModel(controls.form(page), 'level').widget).toBe('select');
    const before = controls.form(page).shape;

    liveOf(page).bind('level').onInput('high');

    expect(controls.form(page).shape).toBe(before);
  });

  test('появилось условное поле — структура другая', async () => {
    const set = await createWith(
      extra('kind', {
        kind: 'choice',
        choices: [
          { value: 'person', label: 'Человек' },
          { value: 'org', label: 'Организация' },
        ],
      }),
      extra('org', { when: { field: 'kind', in: ['org'] } }),
    );
    const page = pageOf(set, 'create');
    const before = controls.form(page).shape;

    liveOf(page).bind('kind').onInput('org');

    expect(controls.form(page).shape).not.toBe(before);
  });

  test('структура — строка: круг через JSON её не меняет', async () => {
    const set = setOf(await carded());

    const { shape } = controls.form(pageOf(set, 'remind'));

    expect(typeof shape).toBe('string');
    expect(JSON.parse(JSON.stringify({ shape }))).toEqual({ shape });
  });
});

describe('RegionControls — шаговый режим', () => {
  test('полей больше порога: в модели одно поле текущего шага, чипы, «Шаг N/M», первый и последний', async () => {
    const set = setOf(await carded(), { stepAfter: 1 });
    const page = pageOf(set, 'remind');

    const model = controls.form(page);

    expect(namesOf(model)).toEqual(['urgent']);
    expect(model.stepper).toMatchObject({
      current: 'urgent',
      text: page.stepper?.text(),
      first: true,
      last: false,
    });
    expect(model.stepper?.chips.map((chip) => chip.name)).toEqual([
      'urgent',
      'remindOn',
    ]);
  });

  test('«Дальше» на готовом шаге: текущий — следующий, поле другое, структура другая; на последнем шаге last true', async () => {
    const set = setOf(await carded(), { stepAfter: 1 });
    const page = pageOf(set, 'remind');
    const before = controls.form(page);
    liveOf(page).bind('urgent').onInput(true);

    expect(page.stepper?.next()).toEqual({ ok: true, last: false });
    const after = controls.form(page);

    expect(namesOf(after)).toEqual(['remindOn']);
    expect(after.stepper).toMatchObject({
      current: 'remindOn',
      first: false,
      last: true,
    });
    expect(after.shape).not.toBe(before.shape);
  });

  test('без шагового режима (полей не больше порога): ключа stepper нет, все видимые поля в модели', async () => {
    const set = setOf(await carded());

    const model = formModel(set, 'remind');

    expect(model).not.toHaveProperty('stepper');
    expect(namesOf(model)).toEqual(['urgent', 'remindOn']);
  });
});

describe('RegionControls — состав и круг JSON', () => {
  test('круг через JSON ничего не меняет: ни одного undefined-ключа, ни функции', async () => {
    const list = setOf(await listed());
    const card = setOf(await carded(), { stepAfter: 1 });
    const rich = await createWith(
      extra('token', { secret: true }),
      extra('note', { long: true, limits: { maxLength: 50 } }),
      extra('days', {
        kind: 'choices',
        choices: [
          { value: 'mon', label: 'Пн' },
          { value: 'tue', label: 'Вт' },
        ],
      }),
      extra('at', { kind: 'date', format: 'timestamp' }),
    );

    for (const set of [list, card, rich]) {
      const model = controls.of(set);

      expect(JSON.parse(JSON.stringify(model))).toStrictEqual(model);
    }
  });

  test('жесты строк (open), действия строки и локальные действия в кнопки и формы не идут', async () => {
    const model = controls.of(setOf(await listed()));
    const names = [...model.actions, ...model.forms].map((item) => item.name);

    expect(names).not.toContain('open');
    expect(names).not.toContain('complete');
    expect(names).not.toContain('toggle');
    expect(model.forms.map((form) => form.name).sort()).toEqual([
      'create',
      'jumpTo',
      'plan',
    ]);
  });
});

describe('RegionControls — блоки строк (действия строки)', () => {
  test('действие строки — кнопкой у каждой строки блока; жест строки (open) — не кнопка', async () => {
    const state = await listed();
    const tasks = (viewOf(state).data as { tasks: { uuid: string }[] }).tasks;

    const { blocks } = controls.of(setOf(state));

    expect(blocks).toStrictEqual([
      {
        list: 'tasks',
        rows: tasks.map(({ uuid }) => [
          {
            action: 'complete',
            label: '✅ Выполнить',
            key: uuid,
            input: { taskId: uuid },
            enabled: true,
          },
        ]),
      },
    ]);
  });

  test('без жестов — у строки кнопки всех действий строки списка', async () => {
    const { blocks } = new RegionControls([]).of(setOf(await listed()));

    expect(
      blocks[0]?.rows.map((row) => row.map((each) => each.action)),
    ).toEqual([
      ['open', 'complete'],
      ['open', 'complete'],
    ]);
  });

  test('отключённое действие строки — кнопка каждой строки с причиной вида', async () => {
    const off = { kind: 'disabled', text: 'Задач нет' } as const;

    const { blocks } = controls.of(
      setOf(patched(await listed(), 'complete', { availability: off })),
    );

    for (const [complete] of blocks[0]?.rows ?? []) {
      expect(complete).toMatchObject({ enabled: false, reason: 'Задач нет' });
    }
  });

  test('экран без действий строки — blocks: []', async () => {
    expect(controls.of(setOf(await carded())).blocks).toStrictEqual([]);
  });
});

describe('RegionControls — ссылки экрана (D-UI-168)', () => {
  const link = (name: string, url: string) => ({
    name,
    label: `Подпись ${name}`,
    link: url,
  });

  test('ссылки набора — LinkModel в порядке набора: безопасный адрес — href, небезопасный — только подпись', () => {
    const model = controls.of({
      forms: [],
      rows: [],
      links: [
        link('page', 'https://example.org/users/1'),
        link('bad', 'javascript:alert(1)'),
      ],
    });

    expect(model.links).toStrictEqual([
      { label: 'Подпись page', href: 'https://example.org/users/1' },
      { label: 'Подпись bad' },
    ]);
    expect(model.actions).toEqual([]);
    expect(model.forms).toEqual([]);
  });

  test('ссылок нет — links: []', async () => {
    expect(controls.of(setOf(await listed())).links).toStrictEqual([]);
  });
});

describe('RegionControls — формы учебного набора: plan и edit', () => {
  /** Шагового режима нет: все видимые поля формы в модели сразу. */
  const wide = { stepAfter: 99 };
  const planOf = async () => formModel(setOf(await listed(), wide), 'plan');
  const editOf = async () => formModel(setOf(await carded(), wide), 'edit');
  const widgetsOf = (form: FormModel) =>
    form.fields.map((field) => [field.name, field.widget]);

  test('plan: ключи виджетов по виду поля; условное reason пока скрыто', async () => {
    const model = await planOf();

    expect(widgetsOf(model)).toEqual([
      ['title', 'text'],
      ['priority', 'radio'],
      ['labels', 'checkboxes'],
      ['dueOn', 'date'],
      ['effort', 'scale'],
      ['remindMe', 'checkbox'],
    ]);
  });

  test('plan: «Высокий» открывает reason — textarea со счётчиком против предела 500; структура другая', async () => {
    const set = setOf(await listed(), wide);
    const page = pageOf(set, 'plan');
    const before = controls.form(page);

    liveOf(page).bind('priority').onInput('high');
    const after = controls.form(page);
    liveOf(page).bind('reason').onInput('Горит');

    expect(namesOf(after)).toEqual([
      'title',
      'priority',
      'reason',
      'labels',
      'dueOn',
      'effort',
      'remindMe',
    ]);
    expect(fieldModel(after, 'reason')).toMatchObject({
      widget: 'textarea',
      counter: PAGE_TEXTS.counter(0, 500),
    });
    expect(fieldModel(controls.form(page), 'reason').counter).toBe(
      PAGE_TEXTS.counter('Горит'.length, 500),
    );
    expect(after.shape).not.toBe(before.shape);
  });

  test('plan: при «Высоком» без причины ворота закрыты, с причиной — открыты', async () => {
    const set = setOf(await listed(), wide);
    const page = pageOf(set, 'plan');
    liveOf(page).bind('title').onInput('Хлеб');
    liveOf(page).toggle('labels', 'work');
    const normal = controls.form(page).enabled;

    liveOf(page).bind('priority').onInput('high');
    const without = controls.form(page).enabled;
    liveOf(page).bind('reason').onInput('Горит');

    expect(normal).toBe(true);
    expect(without).toBe(false);
    expect(controls.form(page).enabled).toBe(true);
  });

  test('plan: возврат к «Обычному» прячет reason, введённое в нём не уходит во вход', async () => {
    const set = setOf(await listed(), wide);
    const page = pageOf(set, 'plan');
    liveOf(page).bind('priority').onInput('high');
    liveOf(page).bind('reason').onInput('Горит');

    liveOf(page).bind('priority').onInput('normal');
    liveOf(page).bind('title').onInput('Хлеб');
    liveOf(page).toggle('labels', 'work');
    const submitted = liveOf(page).submit();

    expect(namesOf(controls.form(page))).not.toContain('reason');
    expect(submitted.ok && submitted.value.input).not.toHaveProperty('reason');
  });

  test('plan: набор меток — счётчик «выбрано из»; на пределе два остальные варианты blocked', async () => {
    const set = setOf(await listed(), wide);
    const page = pageOf(set, 'plan');
    const values = (
      fieldModel(controls.form(page), 'labels').choices ?? []
    ).map((choice) => choice.value);

    liveOf(page).toggle('labels', values[0] ?? '');
    liveOf(page).toggle('labels', values[1] ?? '');
    const labels = fieldModel(controls.form(page), 'labels');

    expect(labels.counter).toBe(PAGE_TEXTS.chosen(2, values.length));
    expect(labels.choices?.map((choice) => choice.chosen)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(
      labels.choices?.map((choice) => choice.blocked !== undefined),
    ).toEqual([false, false, true, true]);
  });

  test('plan: remindMe — флажок с начальным «Нет», шкала effort — пять вариантов без выбранного', async () => {
    const model = await planOf();

    expect(fieldModel(model, 'remindMe')).toMatchObject({
      widget: 'checkbox',
      value: 'false',
    });
    expect(
      fieldModel(model, 'effort').choices?.map((choice) => choice.label),
    ).toEqual(['1', '2', '3', '4', '5']);
    expect(
      fieldModel(model, 'effort').choices?.some((choice) => choice.chosen),
    ).toBe(false);
  });

  test('plan: 7 полей — по умолчанию шаговый режим, в модели одно поле текущего шага', async () => {
    const model = formModel(setOf(await listed()), 'plan');

    expect(namesOf(model)).toEqual(['title']);
    expect(model.stepper).toMatchObject({ current: 'title', first: true });
  });

  test('edit: ключи виджетов; секрет — «задано», значения нет; reason скрыто', async () => {
    const model = await editOf();

    expect(widgetsOf(model)).toEqual([
      ['title', 'text'],
      ['priority', 'radio'],
      ['labels', 'checkboxes'],
      ['accessCode', 'secret'],
    ]);
    expect(fieldModel(model, 'accessCode')).toMatchObject({
      value: '',
      secretState: FORM_TEXTS.secretSet,
    });
  });

  test('edit: 5 полей — шагового режима нет, все видимые поля в модели', async () => {
    const model = formModel(setOf(await carded()), 'edit');

    expect(model).not.toHaveProperty('stepper');
    expect(namesOf(model)).toEqual([
      'title',
      'priority',
      'labels',
      'accessCode',
    ]);
  });

  test('edit: начальные значения из данных; форма нетронута — ворота закрыты причиной «Ничего не изменилось»', async () => {
    const model = await editOf();

    expect(fieldModel(model, 'title').value).not.toBe('');
    expect(
      fieldModel(model, 'priority').choices?.find((c) => c.chosen),
    ).toMatchObject({
      value: 'normal',
    });
    expect(model.enabled).toBe(false);
    expect(model.reason).toBe(FORM_TEXTS.unchanged);
  });

  test('edit: правка названия открывает ворота; версия записи уходит с отправкой', async () => {
    const set = setOf(await carded(), wide);
    const page = pageOf(set, 'edit');

    liveOf(page).bind('title').onInput('Другое название');
    const submitted = liveOf(page).submit();

    expect(controls.form(page).enabled).toBe(true);
    expect(submitted.ok && submitted.value.expectedVersion).toEqual(
      expect.any(Number),
    );
  });

  test('edit: секрет в итоге отправки не появляется, пока человек его не ввёл', async () => {
    const set = setOf(await carded(), wide);
    const page = pageOf(set, 'edit');
    liveOf(page).bind('title').onInput('Другое название');

    const submitted = liveOf(page).submit();

    expect(submitted.ok && submitted.value.input).not.toHaveProperty(
      'accessCode',
    );
  });
});

import { describe, expect, test } from 'bun:test';
import { AppDef, F, ModuleDef, ok, toJsonSchema, UseCaseDef } from 'dmg-core';
import { type ExampleUser, ListTasksUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { MemoryUiObserver } from '../../testing/memory-ui-observer';
import {
  RuntimeKit,
  requestTrace,
  StubRefreshPort,
  StubUcPort,
} from '../../testing/ui-runtime.fixture';
import { InputForm } from '../form/input-form';
import { AppCodeLoaders } from '../runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../runtime/code-loaders';
import { ScreenRuntime } from '../runtime/screen-runtime';
import { FieldDescription } from '../schema/field-description';
import { fieldLayout } from '../schema/field-layout';
import { fieldLong } from '../schema/field-long';
import { fieldSkip } from '../schema/field-skip';
import { fieldWhen } from '../schema/field-when';
import { ActionInput } from '../screen/action-input';
import { ScreenCode } from '../screen/screen-code';
import type { ActionSteps } from '../screen/screen-code.types';
import { type ActionSpec, ScreenDef } from './screen-def';
import { UiModuleDef } from './ui-module-def';
import { UiSetDef } from './ui-set-def';

// Форма действия из входа UC: `fields` в спеке действия. Форма строится при
// определении экрана, остальной код читает `action.input` как схему.

const SCREEN = 'bookingForm';
const ACTION = 'book';

const ENTITY_TITLE = F.string('Название', {
  label: 'Название сущности',
  hint: 'Подсказка сущности',
  example: 'Пример сущности',
});

/** Вход UC: смысл поля — в домене; чувствительные поля и необязательная заметка. */
const BookUc = UseCaseDef.define({
  name: 'bookVisit',
  label: 'Записать визит',
  description: 'Записывает визит: место, время и вид.',
  type: 'command',
  aggregate: ListTasksUcDef.aggregate,
  callers: ['user'],
  policy: ListTasksUcDef.policy,
  input: v.object({
    title: F.meaning(ENTITY_TITLE, { hint: 'Подсказка UC' }),
    venue: v.pipe(
      F.string('Место проведения', {
        label: 'Место',
        hint: 'Где пройдёт визит',
        example: 'Офис',
      }),
      v.maxLength(8, 'Место длиннее восьми знаков'),
    ),
    kind: F.picklist(['visit', 'call'], 'Вид визита'),
    at: F.timestamp('визита', {
      label: 'Время визита',
      hint: 'Когда состоится визит',
    }),
    note: v.optional(F.string('Заметка к визиту')),
    contact: F.sensitive(F.string('Контакт гостя')),
    pin: F.secret(F.string('Код входа')),
  }),
  output: v.object({}),
  errors: [],
});

const VariantUc = UseCaseDef.define({
  name: 'bookVariant',
  label: 'Записать вариант',
  description: 'UC с входом-объединением: не объект полей.',
  type: 'command',
  aggregate: ListTasksUcDef.aggregate,
  callers: ['user'],
  policy: ListTasksUcDef.policy,
  input: v.variant('kind', [
    v.object({ kind: v.literal('a') }),
    v.object({ kind: v.literal('b') }),
  ]),
  output: v.object({}),
  errors: [],
});

/** Вход UC с чувствительными полями под обёрткой необязательности. */
const WrappedUc = UseCaseDef.define({
  name: 'bookWrapped',
  label: 'Записать с кодом',
  description: 'UC с необязательными чувствительными полями.',
  type: 'command',
  aggregate: ListTasksUcDef.aggregate,
  callers: ['user'],
  policy: ListTasksUcDef.policy,
  input: v.object({
    code: v.optional(F.secret(F.string('Код гостя'))),
    phone: v.optional(F.sensitive(F.string('Телефон гостя'))),
  }),
  output: v.object({}),
  errors: [],
});

const UC_NAMES = ['title', 'venue', 'kind', 'at', 'note', 'contact', 'pin'];

const screenOf = (action: Partial<ActionSpec>, name = SCREEN) =>
  ScreenDef.define({
    name,
    label: 'Запись визита',
    description: 'Экран с действием по входу UC.',
    reads: [],
    data: v.object({}),
    actions: {
      [ACTION]: {
        label: 'Записать',
        description: 'Записывает визит.',
        uc: BookUc,
        ...action,
      },
    },
  });

/** Схема входа действия `book` как объект полей. */
const inputOf = (screen: { actions: Record<string, { input?: unknown }> }) => {
  const input = screen.actions[ACTION]?.input as
    | v.ObjectSchema<Record<string, v.GenericSchema>, undefined>
    | undefined;
  if (input === undefined) throw new Error('у действия нет входа');
  return input;
};

const fieldOf = (action: Partial<ActionSpec>, name: string) => {
  const entry = inputOf(screenOf(action)).entries[name];
  if (entry === undefined) throw new Error(`нет поля ${name}`);
  return new FieldDescription(name, entry).describe();
};

const messageOf = (action: Partial<ActionSpec>): string => {
  try {
    screenOf(action);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('определение не бросило');
};

describe('fields — сборка формы из входа UC', () => {
  test('список имён — форма из этих полей в порядке списка, схемы входа UC', () => {
    const input = inputOf(screenOf({ fields: ['venue', 'title'] }));

    expect(Object.keys(input.entries)).toEqual(['venue', 'title']);
    expect(input.entries.venue).toBe(BookUc.input.entries.venue);
    expect(input.entries.title).toBe(BookUc.input.entries.title);
  });

  test('остальные поля UC в форму не попадают, разбор принимает подмножество', () => {
    const input = inputOf(screenOf({ fields: ['title', 'venue'] }));
    const checked = new ActionInput(input).check({
      title: 'Визит',
      venue: 'Офис',
    });

    expect(input.entries).not.toHaveProperty('pin');
    expect(input.entries).not.toHaveProperty('at');
    expect(checked.ok).toBe(true);
  });

  test("'all' — все поля входа UC в его порядке", () => {
    const input = inputOf(screenOf({ fields: 'all' }));

    expect(Object.keys(input.entries)).toEqual(UC_NAMES);
    expect(input.entries.kind).toBe(BookUc.input.entries.kind);
  });

  test('uc без fields и без input — действие без полей', () => {
    expect(screenOf({}).actions[ACTION]?.input).toBeUndefined();
  });
});

describe('fields — смысл поля: экран, вход UC, сущность', () => {
  test.each([
    [
      'без правки — слои сущности и UC',
      undefined,
      {
        label: 'Название сущности',
        hint: 'Подсказка UC',
        example: 'Пример сущности',
      },
    ],
    [
      'правка hint не стирает label и example',
      { hint: 'Подсказка экрана' },
      {
        label: 'Название сущности',
        hint: 'Подсказка экрана',
        example: 'Пример сущности',
      },
    ],
    [
      'правка label',
      { label: 'Заголовок экрана' },
      {
        label: 'Заголовок экрана',
        hint: 'Подсказка UC',
        example: 'Пример сущности',
      },
    ],
    [
      'правка example',
      { example: 'Пример экрана' },
      {
        label: 'Название сущности',
        hint: 'Подсказка UC',
        example: 'Пример экрана',
      },
    ],
    [
      'правка всех трёх ключей',
      { label: 'Л', hint: 'П', example: 'Э' },
      { label: 'Л', hint: 'П', example: 'Э' },
    ],
  ])('%s', (_, meaning, expected) => {
    const edit = meaning === undefined ? 'title' : { name: 'title', meaning };

    expect(fieldOf({ fields: [edit] }, 'title')).toMatchObject(expected);
  });
});

describe('fields — своя схема поля (schema)', () => {
  const ISO = v.pipe(v.string(), v.isoDateTime(), v.description('Когда'));

  test('тип и проверка — от своей схемы: строка ISO вместо числа', () => {
    const input = inputOf(screenOf({ fields: [{ name: 'at', schema: ISO }] }));
    const check = new ActionInput(input);

    expect(check.check({ at: '2026-12-31T10:00' }).ok).toBe(true);
    expect(check.check({ at: 1790000000000 }).ok).toBe(false);
  });

  test('смысл поля UC доходит до своей схемы без собственного смысла', () => {
    const described = fieldOf({ fields: [{ name: 'at', schema: ISO }] }, 'at');

    expect(described).toMatchObject({
      label: 'Время визита',
      hint: 'Когда состоится визит',
    });
    expect(described).not.toHaveProperty('example');
  });

  test('пример домена доходит до своей схемы без метки', () => {
    const own = v.pipe(v.string(), v.description('Своё название'));

    expect(
      fieldOf({ fields: [{ name: 'title', schema: own }] }, 'title'),
    ).toMatchObject({
      label: 'Название сущности',
      hint: 'Подсказка UC',
      example: 'Пример сущности',
    });
  });

  test.each([
    ['F.sensitive', F.sensitive(v.pipe(v.string(), v.description('Своё')))],
    ['F.secret', F.secret(v.pipe(v.string(), v.description('Своё')))],
  ])(
    'своя схема под %s: пример домена не переносится, подпись и подсказка — да',
    (_, own) => {
      const described = fieldOf(
        { fields: [{ name: 'title', schema: own }] },
        'title',
      );

      expect(described).toMatchObject({
        label: 'Название сущности',
        hint: 'Подсказка UC',
      });
      expect(described).not.toHaveProperty('example');
    },
  );

  test('смысл своей схемы главнее поля UC, правка экрана главнее обоих', () => {
    const own = F.meaning(ISO, {
      label: 'Своя подпись',
      example: '2026-12-31T10:00',
    });

    expect(
      fieldOf({ fields: [{ name: 'at', schema: own }] }, 'at'),
    ).toMatchObject({
      label: 'Своя подпись',
      hint: 'Когда состоится визит',
      example: '2026-12-31T10:00',
    });
    expect(
      fieldOf(
        {
          fields: [
            { name: 'at', schema: own, meaning: { label: 'Подпись экрана' } },
          ],
        },
        'at',
      ),
    ).toMatchObject({ label: 'Подпись экрана', hint: 'Когда состоится визит' });
  });
});

describe('fields — показ поверх поля (show)', () => {
  test('long, layout и when читаются у поля UC; тип и пределы прежние', () => {
    const edits = [
      {
        name: 'note',
        show: [fieldLong(), fieldWhen({ field: 'kind', in: ['call'] })],
      },
      { name: 'kind', show: [fieldLayout('row')] },
    ];
    const screen = screenOf({ fields: edits });
    const input = inputOf(screen);
    const described = (name: string) => {
      const entry = input.entries[name];
      if (entry === undefined) throw new Error(`нет поля ${name}`);
      return new FieldDescription(name, entry).describe();
    };

    expect(described('note')).toMatchObject({
      kind: 'string',
      optional: true,
      long: true,
      when: { field: 'kind', in: ['call'] },
      limits: { minLength: 1 },
    });
    expect(described('kind')).toMatchObject({
      kind: 'choice',
      layout: 'row',
      options: ['visit', 'call'],
    });
  });
  test('skip — подпись пропуска у необязательного поля UC (D-UI-164)', () => {
    const screen = screenOf({
      fields: [{ name: 'note', show: [fieldSkip('Без заметки')] }],
    });
    const entry = inputOf(screen).entries.note;
    if (entry === undefined) throw new Error('нет поля note');

    expect(new FieldDescription('note', entry).describe()).toMatchObject({
      optional: true,
      skip: 'Без заметки',
    });
  });
});

describe('fields — show несёт только показ', () => {
  test.each([
    ['v.title', v.title('Подпись')],
    ['v.description', v.description('Описание')],
    ['v.examples', v.examples(['Пример'])],
    ['metadata label', v.metadata({ label: 'Подпись' })],
    ['metadata hint', v.metadata({ hint: 'Подсказка' })],
    ['metadata example', v.metadata({ example: 'Пример' })],
    ['metadata title', v.metadata({ title: 'Подпись' })],
    ['metadata examples', v.metadata({ examples: ['Пример'] })],
  ])('%s в show — бросок с экраном, действием и полем', (_, mark) => {
    const message = messageOf({ fields: [{ name: 'venue', show: [mark] }] });

    expect(message).toContain(SCREEN);
    expect(message).toContain(ACTION);
    expect(message).toContain('venue');
  });
});

describe('fields — защита чувствительного поля', () => {
  const OWN = (text: string) => v.pipe(v.string(), v.description(text));

  test.each(['contact', 'pin'])(
    'своя схема поля %s без метки — бросок с именем поля',
    (name) => {
      const message = messageOf({
        fields: [{ name, schema: OWN('Своё') }],
      });

      expect(message).toContain(name);
      expect(message).toContain(SCREEN);
    },
  );

  test('поле UC F.secret, своя схема F.sensitive — бросок с советом F.secret', () => {
    const message = messageOf({
      fields: [{ name: 'pin', schema: F.sensitive(OWN('Код')) }],
    });

    expect(message).toContain('pin');
    expect(message).toContain('F.secret');
  });

  test.each([
    ['code', 'F.secret'],
    ['phone', 'F.sensitive'],
  ])(
    'метка под обёрткой поля UC (%s): своя схема без метки — бросок',
    (name, advice) => {
      const message = messageOf({
        uc: WrappedUc,
        fields: [{ name, schema: v.optional(OWN('Своё')) }],
      });

      expect(message).toContain(name);
      expect(message).toContain(advice);
    },
  );

  test('своя схема с F.sensitive и F.secret проходит, секрет остаётся секретом', () => {
    const screen = screenOf({
      fields: [
        { name: 'contact', schema: F.sensitive(OWN('Контакт')) },
        { name: 'pin', schema: F.secret(OWN('Код')) },
      ],
    });
    const input = inputOf(screen);

    expect(
      new FieldDescription('pin', input.entries.pin!).describe(),
    ).toMatchObject({
      secret: true,
    });
    expect(
      new FieldDescription('contact', input.entries.contact!).describe(),
    ).not.toHaveProperty('secret');
  });

  test('поле UC без правки: секрет и скрытый пример — как у домена', () => {
    const pin = fieldOf({ fields: ['pin'] }, 'pin');
    const contact = fieldOf({ fields: ['contact'] }, 'contact');

    expect(pin.secret).toBe(true);
    expect(contact).not.toHaveProperty('example');
  });

  test('meaning с example над чувствительным полем — бросок ядра с экраном, действием и полем', () => {
    const message = messageOf({
      fields: [{ name: 'contact', meaning: { example: 'ivan@example.org' } }],
    });

    expect(message).toContain('не бывает примера');
    expect(message).toContain(SCREEN);
    expect(message).toContain(ACTION);
    expect(message).toContain('contact');
  });
});

describe('fields — ошибки определения', () => {
  const cases: readonly (readonly [string, Partial<ActionSpec>, string[]])[] = [
    ['fields без uc', { uc: undefined, fields: ['title'] }, []],
    [
      'fields вместе с input',
      { fields: ['title'], input: v.object({ a: v.string() }) },
      [],
    ],
    ['пустой список', { fields: [] }, []],
    ['повтор имени', { fields: ['title', 'title'] }, ['title']],
    ['имя вне входа UC', { fields: ['nope'] }, ['nope', ...UC_NAMES]],
    ['вход UC — не объект полей', { uc: VariantUc, fields: ['kind'] }, []],
    ['правка из одного name', { fields: [{ name: 'title' }] }, ['title']],
  ];

  test.each(cases)('%s — бросок с экраном и действием', (_, action, parts) => {
    const message = messageOf(action);

    expect(message).toContain(SCREEN);
    expect(message).toContain(ACTION);
    for (const part of parts) expect(message).toContain(part);
  });

  test('тексты всех ошибок разные', () => {
    const messages = cases.map(([, action]) => messageOf(action));

    expect(new Set(messages).size).toBe(cases.length);
  });

  test('пустой смысл правки — ошибка ядра с экраном, действием и полем', () => {
    const message = messageOf({ fields: [{ name: 'title', meaning: {} }] });

    expect(message).toContain('Смысл поля пуст');
    expect(message).toContain(SCREEN);
    expect(message).toContain(ACTION);
    expect(message).toContain('title');
  });
});

describe('fields — манифест и исполнитель', () => {
  const screen = () =>
    screenOf({
      fields: [
        'title',
        { name: 'venue', meaning: { hint: 'Подсказка экрана' } },
      ],
    });

  test('normalize: input — JSON Schema формы с title, hint и examples из смысла', () => {
    const normalized = screen().normalize().actions[0];
    const schema = normalized?.input as {
      properties: Record<string, unknown>;
    };
    const props = schema.properties;

    expect(normalized?.input).toEqual(toJsonSchema(inputOf(screen())));
    expect(Object.keys(props)).toEqual(['title', 'venue']);
    expect(props.title).toMatchObject({
      title: 'Название сущности',
      hint: 'Подсказка UC',
      examples: ['Пример сущности'],
    });
    expect(props.venue).toMatchObject({
      title: 'Место',
      hint: 'Подсказка экрана',
    });
  });

  test('структура нормализованного действия прежняя', () => {
    const normalized = screen().normalize().actions[0];

    expect(Object.keys(normalized ?? {}).sort()).toEqual(
      [
        'name',
        'label',
        'description',
        'visible',
        'input',
        'uc',
        'to',
        'confirm',
      ].sort(),
    );
    expect(normalized?.uc).toBe('bookVisit');
  });

  test('InputForm показывает подпись и подсказку домена и правки; пример скрыт (D-UI-160)', () => {
    const input = inputOf(screen());
    const form = InputForm.of(input, {
      fields: new ActionInput(input).fields(),
    });

    expect(form.field('title')).toMatchObject({
      label: 'Название сущности',
      hint: 'Подсказка UC',
    });
    expect(form.field('venue')).toMatchObject({
      label: 'Место',
      hint: 'Подсказка экрана',
    });
    expect(form.field('title')).not.toHaveProperty('example');
    expect(form.field('venue')).not.toHaveProperty('example');
  });

  describe('исполнение', () => {
    const Def = screen();
    type Booking = typeof Def;
    // UC вызывается только из модуля приложения набора: локальному UC — свой
    // модуль и своё приложение.
    const BookingAppDef = AppDef.define({
      name: 'booking',
      label: 'Запись визитов',
      description: 'Приложение с локальным UC записи визита.',
      modules: [
        ModuleDef.define({
          name: 'booking',
          label: 'Визиты',
          description: 'Модуль локального UC записи визита.',
          dependsOn: [],
          aggregates: [ListTasksUcDef.aggregate],
          useCases: [BookUc],
          reactions: [],
          jobs: [],
        }),
      ],
    });
    const module = UiModuleDef.define({
      name: 'booking',
      label: 'Визиты',
      description: 'Модуль UI записи визита.',
      screens: [Def],
      stories: [],
      notifications: [],
    });
    const set = UiSetDef.define({
      name: 'bookingUi',
      label: 'Запись визитов',
      description: 'Набор UI записи визита.',
      app: BookingAppDef,
      modules: [module],
    });

    class BookingCode extends ScreenCode<Booking, ExampleUser> {
      override readonly actions: Partial<ActionSteps<Booking, ExampleUser>> = {
        book: { done: () => Def.at({}) },
      };

      override async load() {
        return ok({});
      }
    }

    const open = async () => {
      const ucs = new StubUcPort().answer(BookUc, ok({}));
      const codes = AppCodeLoaders.ofSet(set, [
        CodeLoaders.of(module, [
          CodeLoader.screen(Def, async () => new BookingCode()),
        ]),
      ]);
      const runtime = new ScreenRuntime({
        set,
        codes,
        ucs,
        refresh: new StubRefreshPort(),
        observer: new MemoryUiObserver(),
      });
      return {
        ucs,
        instance: await runtime.open(Def.at({}), RuntimeKit.options()),
      };
    };

    const trace = requestTrace('r-book');

    test('в UC уходит ровно выбранное подмножество полей', async () => {
      const { ucs, instance } = await open();

      await instance.act({
        action: ACTION,
        input: { title: 'Визит', venue: 'Офис' },
        revision: 1,
        trace,
      });

      expect(ucs.calls.map((call) => call.input)).toEqual([
        { title: 'Визит', venue: 'Офис' },
      ]);
    });

    test('отказ — замечание по полю с текстом проверки домена, UC не вызван', async () => {
      const { ucs, instance } = await open();

      const outcome = await instance.act({
        action: ACTION,
        input: { title: 'Визит', venue: 'Очень длинное место' },
        revision: 1,
        trace,
      });

      expect(outcome).toEqual({
        kind: 'rejected',
        issues: [{ field: 'venue', text: 'Место длиннее восьми знаков' }],
      });
      expect(ucs.calls).toEqual([]);
    });
  });
});

describe('fields — типы входа шага кода экрана', () => {
  const Def = ScreenDef.define({
    name: 'typedBooking',
    label: 'Запись визита',
    description: 'Экран для проверки типов шага.',
    reads: [],
    data: v.object({}),
    actions: {
      book: {
        label: 'Записать',
        description: 'Записывает визит.',
        uc: BookUc,
        fields: [
          'title',
          {
            name: 'at',
            schema: v.pipe(v.string(), v.isoDateTime(), v.description('Когда')),
          },
        ],
      },
    },
  });
  type Booking = typeof Def;

  test('ctx.input — выбранные поля; у правки со schema — тип своей схемы', () => {
    const steps: Partial<ActionSteps<Booking, ExampleUser>> = {
      book: {
        command: ({ input }) => {
          const title: string = input.title;
          const at: string = input.at;
          // @ts-expect-error поле вне списка в ctx.input не собирается
          input.venue;
          // @ts-expect-error у правки со schema тип своей схемы, не число
          const asNumber: number = input.at;
          return {
            title,
            venue: 'Офис',
            kind: 'visit' as const,
            at: Number(at) + asNumber,
            contact: 'x',
            pin: 'y',
          };
        },
        done: () => Def.at({}),
      },
    };

    expect(steps.book?.command).toBeInstanceOf(Function);
  });

  test("'all' — ctx.input с типами всех полей входа UC", () => {
    const AllDef = ScreenDef.define({
      name: 'typedAll',
      label: 'Запись визита',
      description: 'Экран со всеми полями входа UC.',
      reads: [],
      data: v.object({}),
      actions: {
        book: {
          label: 'Записать',
          description: 'Записывает визит.',
          uc: BookUc,
          fields: 'all',
        },
      },
    });
    const steps: Partial<ActionSteps<typeof AllDef, ExampleUser>> = {
      book: {
        command: ({ input }) => {
          const at: number = input.at;
          const note: string | undefined = input.note;
          const kind: 'visit' | 'call' = input.kind;
          // @ts-expect-error поля вне входа UC нет
          input.nope;
          return { ...input, at, note, kind };
        },
        done: () => AllDef.at({}),
      },
    };

    expect(steps.book?.command).toBeInstanceOf(Function);
  });
});

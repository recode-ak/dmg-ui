import { describe, expect, test } from 'bun:test';
import {
  CompleteTasksUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { PlugAction } from './plug-action';
import { PlugDef } from './plug-def';
import type { PlugSpec } from './plug-def.types';
import { ScreenDef } from './screen-def';
import type { AnyScreenDef } from './screen-def.types';
import { SocketDef } from './socket-def';
import type { VariantKind } from './socket-def.types';

const SectionSocketDef = SocketDef.define({
  name: 'section',
  label: 'Раздел',
  description: 'Раздел сводки от другого модуля.',
  given: v.object({ userId: v.string() }),
  texts: {
    title: { label: 'Заголовок', description: 'Строка.', required: true },
    lines: { label: 'Строки', description: 'Сведения.', many: true },
  },
  variants: 'any',
});

const COMPLETE_ALL = {
  label: 'Выполнить все',
  description: 'Выполняет открытые задачи.',
  effect: 'Выполнит открытые задачи: {open}',
  uc: CompleteTasksUcDef,
  confirm: { label: 'Выполнить все?', description: 'Вернуть нельзя.' },
  done: 'Выполнено задач: {open}',
  catches: [{ error: TaskErrors.ALREADY_DONE, note: 'Уже выполнены' }],
} as const;

const TasksPlugSpec = {
  name: 'tasksSection',
  label: 'Мои задачи',
  description: 'Открытые задачи владельца в его сводке.',
  socket: SectionSocketDef,
  key: 'tasks',
  reads: [ListTasksUcDef],
  data: v.object({ open: v.number(), ids: v.array(v.string()) }),
  texts: { title: 'Мои задачи', lines: ['Открытых задач: {open}'] },
  variants: { completeAll: COMPLETE_ALL },
} as const satisfies PlugSpec;

const TasksPlugDef = PlugDef.define(TasksPlugSpec);

/** Вариант без заметок и подтверждения. */
const BARE = {
  label: COMPLETE_ALL.label,
  description: COMPLETE_ALL.description,
  effect: COMPLETE_ALL.effect,
  uc: CompleteTasksUcDef,
};

/** Спека вклада с одним вариантом `go`: `BARE` и поверх — `variant`. */
const plugWith = (variant: Record<string, unknown>): PlugSpec => ({
  name: 'broken',
  label: 'Сломанный',
  description: 'Вклад с ошибкой спеки.',
  socket: SectionSocketDef,
  key: 'broken',
  reads: [],
  data: v.object({}),
  texts: { title: 'Сломанный' },
  variants: { go: { ...BARE, ...variant } as PlugSpec['variants'][string] },
});

describe('PlugDef', () => {
  test('вариант — действие PlugAction с именем <вклад>.<вариант> и полями варианта', () => {
    const action = TasksPlugDef.variants.completeAll;

    expect(action).toBeInstanceOf(PlugAction);
    expect(action.name).toBe('tasksSection.completeAll');
    expect(action.plug).toBe(TasksPlugDef);
    expect(action.variant).toBe('completeAll');
    expect(action.effect).toBe(COMPLETE_ALL.effect);
    expect(action.done).toBe(COMPLETE_ALL.done);
    expect(action.catches).toEqual(COMPLETE_ALL.catches);
    expect(action.uc).toBe(CompleteTasksUcDef);
    expect(action.confirm).toEqual(COMPLETE_ALL.confirm);
    expect(action.input).toBeUndefined();
    expect(action.targets()).toEqual([]);
  });

  test('текст заметки исхода: done — после успеха, код из catches — при отказе, прочее — нет', () => {
    const action = TasksPlugDef.variants.completeAll;

    expect(action.noteOf('done')).toBe('Выполнено задач: {open}');
    expect(action.noteOf(TaskErrors.ALREADY_DONE.code)).toBe('Уже выполнены');
    expect(action.noteOf(TaskErrors.NOT_FOUND.code)).toBeUndefined();
  });

  test('fields из входа UC — вход варианта', () => {
    const def = PlugDef.define(plugWith({ fields: ['taskIds'] }));

    const go: PlugAction | undefined = def.variants.go;
    expect(Object.keys(go?.input?.entries ?? {})).toEqual(['taskIds']);
  });

  test('ошибка спеки варианта — бросок с именем вклада', () => {
    expect(() =>
      PlugDef.define(plugWith({ fields: ['taskIds'], input: v.object({}) })),
    ).toThrow('Вклад broken, действие broken.go: fields и input вместе');
  });

  test('код в catches варианта дважды — бросок', () => {
    expect(() =>
      PlugDef.define(
        plugWith({
          catches: [
            { error: TaskErrors.ALREADY_DONE, note: 'а' },
            { error: TaskErrors.ALREADY_DONE, note: 'б' },
          ],
        }),
      ),
    ).toThrow('Вклад broken, вариант go: ошибка TASK_ALREADY_DONE');
  });

  test('примеры: без них — пусто, в форме — имена примеров', () => {
    const sample = {
      label: 'Две задачи',
      description: 'Открыты две задачи.',
      given: { userId: 'u-1' },
      data: { open: 2, ids: ['a', 'b'] },
    };
    const withExamples = PlugDef.define({
      ...TasksPlugSpec,
      examples: { two: sample },
    });

    expect(TasksPlugDef.examples).toEqual({});
    expect(TasksPlugDef.normalize().examples).toEqual([]);
    expect(withExamples.examples).toEqual({ two: sample });
    expect(withExamples.normalize().examples).toEqual(['two']);
  });

  test('форма: место и чтения — именами, тексты как есть, варианты с полями варианта', () => {
    expect(TasksPlugDef.normalize()).toMatchObject({
      dmg: 'plug',
      name: 'tasksSection',
      visible: false,
      socket: 'section',
      key: 'tasks',
      reads: ['listTasks'],
      data: { type: 'object' },
      texts: { title: 'Мои задачи', lines: ['Открытых задач: {open}'] },
      variants: [
        {
          name: 'tasksSection.completeAll',
          variant: 'completeAll',
          kind: 'press',
          uc: 'completeTasks',
          effect: COMPLETE_ALL.effect,
          done: COMPLETE_ALL.done,
          catches: [{ error: 'TASK_ALREADY_DONE', note: 'Уже выполнены' }],
        },
      ],
    });
    expect(TasksPlugDef.schemas().map(([name]) => name)).toEqual(['data']);
  });

  test('вариант без done и catches — без ключей в форме', () => {
    const def = PlugDef.define(plugWith({}));
    const [variant] = def.normalize().variants;

    expect(variant).not.toHaveProperty('done');
    expect(variant).not.toHaveProperty('catches');
    expect(def.variants.go?.catches).toEqual([]);
  });

  test('вид варианта — у действия: решение — press', () => {
    expect(TasksPlugDef.variants.completeAll.kind).toBe('press');
  });
});

/** Экран потребителя — цель варианта-перехода. */
const TaskScreenDef = ScreenDef.define({
  name: 'task',
  label: 'Задача',
  description: 'Экран потребителя.',
  reads: [],
  data: v.object({}),
});

/** Вклад с переходом (с вводом и подтверждением) и ссылкой. */
const MovesPlugDef = PlugDef.define({
  name: 'moves',
  label: 'Переходы',
  description: 'Вклад с переходом и ссылкой.',
  socket: SectionSocketDef,
  key: 'moves',
  reads: [],
  data: v.object({ invite: v.string() }),
  texts: { title: 'Переходы' },
  variants: {
    open: {
      label: 'Открыть',
      description: 'Открывает экран потребителя.',
      effect: 'откроет задачу',
      to: (): readonly AnyScreenDef[] => [TaskScreenDef],
      input: v.object({ title: v.string() }),
      confirm: { label: 'Открыть?', description: 'Уйдёшь с экрана.' },
    },
    site: {
      label: 'Сайт',
      description: 'Ссылка наружу.',
      effect: 'откроет сайт',
      link: 'invite',
    },
  },
});

describe('PlugDef — переход и ссылка', () => {
  test('переход — вид go: цели to, вход и подтверждение, без UC и заметок', () => {
    const open = MovesPlugDef.variants.open;

    expect(open.kind).toBe('go');
    expect(open.targets()).toEqual([TaskScreenDef]);
    expect(open.uc).toBeUndefined();
    expect(open.link).toBeUndefined();
    expect(Object.keys(open.input?.entries ?? {})).toEqual(['title']);
    expect(open.confirm?.label).toBe('Открыть?');
    expect(open.noteOf('done')).toBeUndefined();
  });

  test('ссылка — вид link: путь в данных вклада, без входа и целей', () => {
    const site = MovesPlugDef.variants.site;

    expect(site.kind).toBe('link');
    expect(site.link).toBe('invite');
    expect(site.input).toBeUndefined();
    expect(site.targets()).toEqual([]);
  });

  test('форма: у перехода — to именами, у ссылки — link', () => {
    expect(MovesPlugDef.normalize().variants).toMatchObject([
      { variant: 'open', kind: 'go', to: ['task'], uc: undefined },
      { variant: 'site', kind: 'link', link: 'invite', to: [] },
    ]);
  });

  /** Спека вклада с одним вариантом `go` из ключей `variant` (без `BARE`). */
  const plugOf = (variant: Record<string, unknown>): PlugSpec => ({
    ...plugWith({}),
    variants: {
      go: {
        label: 'В',
        description: 'Вариант.',
        effect: 'что-то',
        ...variant,
      } as PlugSpec['variants'][string],
    },
  });
  const TO = (): readonly AnyScreenDef[] => [TaskScreenDef];

  test.each([
    // ключи варианта → бросок (подстрока)
    [
      { to: TO, uc: CompleteTasksUcDef },
      'Вклад broken, вариант go: to и uc вместе',
    ],
    [{ to: TO, done: 'Готово' }, 'Вклад broken, вариант go: to и done вместе'],
    [
      { to: TO, catches: [{ error: TaskErrors.ALREADY_DONE, note: 'а' }] },
      'Вклад broken, вариант go: to и catches вместе',
    ],
    [
      { link: 'invite', done: 'Готово' },
      'Вклад broken, вариант go: link и done вместе',
    ],
    [
      { link: 'invite', uc: CompleteTasksUcDef },
      'Вклад broken, действие broken.go: link и uc вместе',
    ],
    [
      { link: 'invite', to: TO },
      'Вклад broken, действие broken.go: link и to вместе',
    ],
    [
      { link: 'invite', confirm: { label: 'Да?', description: 'Точно.' } },
      'Вклад broken, действие broken.go: link и confirm вместе',
    ],
    [
      { to: TO, fields: ['taskIds'] },
      'Вклад broken, действие broken.go: fields без uc',
    ],
    [{}, 'Вклад broken, вариант go: нет uc, to или link — вид не задан'],
  ] as const)('вариант %o → бросок %s', (variant, error) => {
    expect(() => PlugDef.define(plugOf(variant))).toThrow(error);
  });
});

/** Место с одним текстом `t` по договору `spec` и свободными вариантами. */
const textSocket = (spec: { required?: true; many?: true }) =>
  SocketDef.define({
    name: 'slot',
    label: 'Место',
    description: 'Место с одним текстом.',
    given: v.object({}),
    texts: { t: { label: 'Текст', description: 'Текст.', ...spec } },
    variants: 'any',
  });

/** Вклад в `socket` с текстами `texts` и вариантами по именам из `variants`. */
const plugInto = (
  socket: ReturnType<typeof SocketDef.define>,
  texts: PlugSpec['texts'],
  variants: readonly string[] = [],
): PlugSpec => ({
  name: 'probe',
  label: 'Проба',
  description: 'Вклад для сверки с договором.',
  socket,
  key: 'probe',
  reads: [],
  data: v.object({}),
  texts,
  variants: Object.fromEntries(variants.map((name) => [name, BARE])),
});

const ONE = 'строка';
const MANY = ['строка'];

describe('PlugDef — сверка шаблонов с договором места', () => {
  test.each([
    // required × many × что дал вклад → бросок (подстрока) или нет
    [{}, undefined, null],
    [{}, ONE, null],
    [{}, MANY, 'Вклад probe: текст «t» — одна строка по договору места slot'],
    [{ many: true }, undefined, null],
    [{ many: true }, MANY, null],
    [
      { many: true },
      ONE,
      'Вклад probe: текст «t» — список строк по договору места slot',
    ],
    [
      { required: true },
      undefined,
      'Вклад probe: нет обязательного текста «t» места slot',
    ],
    [{ required: true }, ONE, null],
    [
      { required: true },
      MANY,
      'Вклад probe: текст «t» — одна строка по договору места slot',
    ],
    [
      { required: true, many: true },
      undefined,
      'Вклад probe: нет обязательного текста «t» места slot',
    ],
    [{ required: true, many: true }, MANY, null],
    [
      { required: true, many: true },
      ONE,
      'Вклад probe: текст «t» — список строк по договору места slot',
    ],
  ] as const)('текст %o, дан %o → %s', (spec, given, error) => {
    const texts: PlugSpec['texts'] = given === undefined ? {} : { t: given };
    const define = () => PlugDef.define(plugInto(textSocket(spec), texts));

    if (error === null) expect(define).not.toThrow();
    else expect(define).toThrow(error);
  });

  test.each([
    // ветка (R-63): годная форма — без броска; иная — бросок с именами
    [{ when: 'a', text: 'есть' }, null],
    [{ when: 'a', text: 'есть', else: 'нет' }, null],
    [{ by: 'a', cases: { x: 'икс' } }, null],
    [{ by: 'a', cases: { x: 'икс' }, else: 'иначе' }, null],
    [{ when: 'a' }, 'ветка'],
    [{ when: 'a', text: 1 }, 'ветка'],
    [{ when: 'a', text: 'есть', else: 1 }, 'ветка'],
    [{ by: 'a' }, 'ветка'],
    [{ by: 1, cases: { x: 'икс' } }, 'ветка'],
    [{ by: 'a', cases: { x: 1 } }, 'ветка'],
    [{ by: 'a', cases: { x: 'икс' }, else: 1 }, 'ветка'],
    [{ text: 'есть' }, 'ветка'],
    [{ when: 'a', text: 'есть', esle: 'нет' }, 'ветка'],
    [{ by: 'a', cases: { x: 'икс' }, default: 'иначе' }, 'ветка'],
    [7, 'ветка'],
    [null, 'ветка'],
  ] as const)('строка текста %o → %s', (line, error) => {
    const define = () =>
      PlugDef.define(
        plugInto(textSocket({}), { t: line as unknown as string }),
      );

    if (error === null) expect(define).not.toThrow();
    else expect(define).toThrow('Вклад probe: текст «t» — строка или ветка');
  });

  test('ветка у текста many — список строк; список веток у одиночного — одна строка', () => {
    const branch = { when: 'a', text: 'есть' } as const;

    expect(() =>
      PlugDef.define(plugInto(textSocket({ many: true }), { t: branch })),
    ).toThrow('Вклад probe: текст «t» — список строк по договору места slot');
    expect(() =>
      PlugDef.define(plugInto(textSocket({}), { t: [branch] })),
    ).toThrow('Вклад probe: текст «t» — одна строка по договору места slot');
    expect(() =>
      PlugDef.define(plugInto(textSocket({ many: true }), { t: [branch] })),
    ).not.toThrow();
  });

  test('текст вне договора — бросок с именами вклада, текста и места', () => {
    expect(() =>
      PlugDef.define(plugInto(textSocket({}), { t: ONE, extra: ONE })),
    ).toThrow('Вклад probe: текст «extra» вне договора места slot');
  });

  /** Место без текстов с вариантами `variants`. */
  const variantSocket = (
    variants: 'any' | Record<string, { kind: VariantKind; required?: true }>,
  ) =>
    SocketDef.define({
      name: 'slot',
      label: 'Место',
      description: 'Место с вариантами.',
      given: v.object({}),
      texts: {},
      variants,
    });

  test.each([
    // договор × варианты вклада (все — press) → бросок (подстрока) или нет
    ['any', [], null],
    ['any', ['free', 'other'], null],
    [{ pick: { kind: 'press' } }, [], null],
    [{ pick: { kind: 'press' } }, ['pick'], null],
    [
      { pick: { kind: 'press' } },
      ['pick', 'free'],
      'Вклад probe: вариант «free» вне договора места slot',
    ],
    [{ pick: { kind: 'press', required: true } }, ['pick'], null],
    [
      { pick: { kind: 'press', required: true } },
      [],
      'Вклад probe: нет обязательного варианта «pick» места slot',
    ],
    [
      { jump: { kind: 'go' } },
      ['jump'],
      'Вклад probe: вариант «jump» — вид press, договор места slot ждёт go',
    ],
    [
      { open: { kind: 'link', required: true } },
      ['open'],
      'Вклад probe: вариант «open» — вид press, договор места slot ждёт link',
    ],
  ] as const)('варианты %o, дано %o → %s', (contract, names, error) => {
    const define = () =>
      PlugDef.define(plugInto(variantSocket(contract), {}, names));

    if (error === null) expect(define).not.toThrow();
    else expect(define).toThrow(error);
  });

  /** Вариант вида `kind`: решение — `BARE`, переход и ссылка — свои ключи. */
  const VARIANT_OF = {
    press: BARE,
    go: {
      label: 'Открыть',
      description: 'Переход.',
      effect: 'откроет задачу',
      to: (): readonly AnyScreenDef[] => [TaskScreenDef],
    },
    link: {
      label: 'Сайт',
      description: 'Ссылка.',
      effect: 'откроет сайт',
      link: 'invite',
    },
  } as const satisfies Record<VariantKind, PlugSpec['variants'][string]>;

  const KINDS = ['press', 'go', 'link'] as const;

  test.each(
    // вид в договоре × вид варианта вклада → бросок или нет
    KINDS.flatMap((expected) =>
      KINDS.map((given) => [expected, given] as const),
    ),
  )('договор ждёт %s, вклад даёт %s', (expected, given) => {
    const spec: PlugSpec = {
      ...plugInto(variantSocket({ pick: { kind: expected } }), {}),
      data: v.object({ invite: v.string() }),
      variants: { pick: VARIANT_OF[given] },
    };
    const define = () => PlugDef.define(spec);

    if (expected === given) expect(define).not.toThrow();
    else
      expect(define).toThrow(
        `Вклад probe: вариант «pick» — вид ${given}, договор места slot ждёт ${expected}`,
      );
  });

  test.each(KINDS)('при variants: any — вариант вида %s принят', (kind) => {
    expect(() =>
      PlugDef.define({
        ...plugInto(variantSocket('any'), {}),
        variants: { free: VARIANT_OF[kind] },
      }),
    ).not.toThrow();
  });
});

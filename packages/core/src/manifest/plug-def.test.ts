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

const TasksPlugDef = PlugDef.define({
  name: 'tasksSection',
  label: 'Мои задачи',
  description: 'Открытые задачи владельца в его сводке.',
  socket: SectionSocketDef,
  key: 'tasks',
  reads: [ListTasksUcDef],
  data: v.object({ open: v.number(), ids: v.array(v.string()) }),
  texts: { title: 'Мои задачи', lines: ['Открытых задач: {open}'] },
  variants: { completeAll: COMPLETE_ALL },
});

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
});

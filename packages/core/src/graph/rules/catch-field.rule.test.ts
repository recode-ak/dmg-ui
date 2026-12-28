import { describe, expect, test } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import { DomainIds } from 'dmg-core/graph';
import {
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { ActionSpec } from '../../manifest/screen-def';

// Привязка перехваченной ошибки к полю (D-UI-135): поле есть во входе
// действия экрана, чей UC объявляет эту ошибку; для базовой ошибки ядра — во
// входе любого действия с UC.

const run = (over: Parameters<typeof UiScene.screen>[1]) =>
  new UiScene({ screens: [UiScene.screen('a', over)] }).report();

const domain = new DomainIds(ExampleAppDef);

/** Действие над UC создания, у которого во входе — только поля `fields`. */
const createWith = (...fields: readonly string[]) => ({
  ...UiScene.call(CreateTaskUcDef),
  input: v.object(Object.fromEntries(fields.map((name) => [name, v.string()]))),
});

const message = (error: string, field: string) =>
  `UI-39: экран miniUi/todo/a привязывает ошибку ${error} к полю ${field}, которого нет во входе действий с этой ошибкой`;

describe('UI-39: поле перехваченной ошибки есть во входе действия', () => {
  const tooMany = domain.error(TaskErrors.TOO_MANY_OPEN);

  test('нарушение: поля нет во входе действия с этим UC', () => {
    const report = run({
      reads: [ListTasksUcDef],
      actions: { create: createWith('title') },
      catches: [{ error: TaskErrors.TOO_MANY_OPEN, field: 'startDate' }],
    });

    expect(report.code).toBe(1);
    expect(report.rule('UI-39')).toEqual([message(tooMany, 'startDate')]);
  });

  test('без нарушения: поле есть у одного из двух действий с этим UC', () => {
    const report = run({
      reads: [ListTasksUcDef],
      actions: { create: createWith('title'), other: createWith('note') },
      catches: [{ error: TaskErrors.TOO_MANY_OPEN, field: 'note' }],
    });

    expect(report.rule('UI-39')).toEqual([]);
  });

  test('без нарушения: у кода нет привязки к полю', () => {
    const report = run({
      reads: [ListTasksUcDef],
      actions: { create: createWith('title') },
      catches: [TaskErrors.TOO_MANY_OPEN],
    });

    expect(report.rule('UI-39')).toEqual([]);
  });

  test('без нарушения: у кода нет привязки, а у действия — полей', () => {
    const report = run({
      actions: { create: UiScene.call(CreateTaskUcDef) },
      catches: [TaskErrors.TOO_MANY_OPEN],
    });

    expect(report.rule('UI-39')).toEqual([]);
  });

  test('без нарушения: базовая ошибка ядра — поле есть у любого действия с UC', () => {
    const report = run({
      reads: [ListTasksUcDef],
      actions: { create: createWith('title') },
      catches: [{ error: CoreErrors.UNAUTHORIZED, field: 'title' }],
    });

    expect(report.rule('UI-39')).toEqual([]);
  });

  test('нарушение: базовая ошибка ядра — поля нет ни у одного действия с UC', () => {
    const report = run({
      reads: [ListTasksUcDef],
      actions: { create: createWith('title') },
      catches: [{ error: CoreErrors.UNAUTHORIZED, field: 'ghost' }],
    });

    expect(report.rule('UI-39')).toEqual([
      message(domain.error(CoreErrors.UNAUTHORIZED), 'ghost'),
    ]);
  });
});

describe('UI-39: у кода на форме есть действие с формой и этой ошибкой', () => {
  const onForm = [{ error: TaskErrors.TOO_MANY_OPEN, form: true }] as const;
  const tooMany = domain.error(TaskErrors.TOO_MANY_OPEN);
  const noForm = (error: string) =>
    `UI-39: экран miniUi/todo/a оставляет ошибку ${error} на форме, а действия с формой и этой ошибкой нет`;
  const rowAction = {
    ...createWith('uuid'),
    row: { list: 'tasks', key: 'uuid', label: 'title' },
  };

  test.each<[string, Record<string, ActionSpec>]>([
    ['без входа', { create: UiScene.call(CreateTaskUcDef) }],
    ['вход без полей', { create: createWith() }],
    ['только действие строки', { create: rowAction }],
    [
      'форма есть у действия с другим UC',
      { done: { ...createWith('title'), uc: ListTasksUcDef } },
    ],
  ])('нарушение: %s', (_, actions) => {
    const report = run({
      reads: [ListTasksUcDef],
      data: v.object({
        tasks: v.array(v.object({ uuid: v.string(), title: v.string() })),
      }),
      actions,
      catches: onForm,
    });

    expect(report.rule('UI-39')).toEqual([noForm(tooMany)]);
  });

  test('без нарушения: есть действие с формой и этим UC', () => {
    const report = run({
      reads: [ListTasksUcDef],
      actions: { create: createWith('title') },
      catches: onForm,
    });

    expect(report.rule('UI-39')).toEqual([]);
  });

  test('базовая ошибка ядра: хватает любого действия с UC и формой, без формы — нарушение', () => {
    const base = [
      { error: CoreErrors.SERVICE_UNAVAILABLE, form: true },
    ] as const;

    expect(
      run({ actions: { create: createWith('title') }, catches: base }).rule(
        'UI-39',
      ),
    ).toEqual([]);
    expect(
      run({
        actions: { create: UiScene.call(CreateTaskUcDef) },
        catches: base,
      }).rule('UI-39'),
    ).toEqual([noForm(domain.error(CoreErrors.SERVICE_UNAVAILABLE))]);
  });
});

import { describe, expect, test } from 'bun:test';
import {
  AggregateDef,
  AppDef,
  allowAll,
  BaseEntityFields,
  ModuleDef,
  UseCaseDef,
} from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing';
import {
  AssignTaskUcDef,
  CompleteTasksUcDef,
  CompleteTaskUcDef,
  CreateTaskUcDef,
  GetUserUcDef,
  ListAssignedTasksUcDef,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';

const VendorArDef = AggregateDef.define({
  name: 'part',
  label: 'Деталь',
  description: 'Агрегат внешнего модуля.',
  state: v.object({ ...BaseEntityFields }),
  events: {},
  errors: {},
});

/** UC внешнего сервиса: `visible` решает его договор, а не приложение. */
const vendorUc = (name: string, visible: boolean) =>
  UseCaseDef.define({
    name,
    label: `Операция ${name}`,
    description: `Операция ${name} внешнего сервиса.`,
    type: 'query',
    aggregate: VendorArDef,
    callers: ['user'],
    visible,
    policy: allowAll,
    input: v.object({}),
    output: v.object({}),
    errors: [],
  });

const OpenPartUcDef = vendorUc('openPart', true);
const HiddenPartUcDef = vendorUc('hiddenPart', false);

const VendorAppDef = AppDef.define({
  name: ExampleAppDef.name,
  label: ExampleAppDef.label,
  description: ExampleAppDef.description,
  modules: [
    ...ExampleAppDef.modules,
    ModuleDef.define({
      name: 'vendor',
      label: 'Поставщик',
      description: 'Внешний модуль: известен только контракт.',
      external: true,
      dependsOn: [],
      aggregates: [VendorArDef],
      useCases: [OpenPartUcDef, HiddenPartUcDef],
      reactions: [],
      jobs: [],
    }),
  ],
});

describe('UI-11: UC для человека вызывает хотя бы один экран', () => {
  test('нарушение: шесть visible-UC без экрана, по id', () => {
    const screen = UiScene.screen('a', { reads: [ListTasksUcDef] });

    const report = new UiScene({ screens: [screen] }).report();

    expect(report.code).toBe(1);
    expect(report.rule('UI-11')).toEqual([
      'UI-11: UC example/todo/assignTask предназначен человеку (visible), но ни один экран его не вызывает',
      'UI-11: UC example/todo/completeTask предназначен человеку (visible), но ни один экран его не вызывает',
      'UI-11: UC example/todo/completeTasks предназначен человеку (visible), но ни один экран его не вызывает',
      'UI-11: UC example/todo/createTask предназначен человеку (visible), но ни один экран его не вызывает',
      'UI-11: UC example/todo/listAssignedTasks предназначен человеку (visible), но ни один экран его не вызывает',
      'UI-11: UC example/users/getUser предназначен человеку (visible), но ни один экран его не вызывает',
    ]);
  });

  test('без нарушения: UC вызваны действиями и загрузкой экрана', () => {
    const screen = UiScene.screen('a', {
      reads: [ListTasksUcDef],
      actions: {
        assign: UiScene.call(AssignTaskUcDef),
        complete: UiScene.call(CompleteTaskUcDef),
        completeAll: UiScene.call(CompleteTasksUcDef),
        create: UiScene.call(CreateTaskUcDef),
      },
    });
    const assigned = UiScene.screen('b', { reads: [ListAssignedTasksUcDef] });
    const user = UiScene.screen('c', { reads: [GetUserUcDef] });

    const report = new UiScene({ screens: [screen, assigned, user] }).report();

    expect(report.rule('UI-11')).toEqual([]);
  });

  test('без нарушения: UC читает только уведомление, UC вне visible не требует экрана', () => {
    const screen = UiScene.screen('a', { reads: [] });
    const n = UiScene.notification('n', { reads: [ListTasksUcDef] });

    const lines = new UiScene({ screens: [screen], notifications: [n] })
      .report()
      .rule('UI-11');

    expect(lines.join('\n')).not.toContain('listTasks');
    expect(lines.join('\n')).not.toContain('getTask');
  });

  test('внешний модуль: его visible-UC экрана не требует, свой требует; служебный UC сервиса экрану закрыт', () => {
    const screen = UiScene.screen('a', { reads: [HiddenPartUcDef] });

    const report = new UiScene({
      screens: [screen],
      app: VendorAppDef,
    }).report();

    expect(report.rule('UI-11').join('\n')).not.toContain('vendor/');
    expect(report.rule('UI-11')).toContain(
      'UI-11: UC example/todo/createTask предназначен человеку (visible), но ни один экран его не вызывает',
    );
    expect(report.rule('UI-12')).toEqual([
      'UI-12: miniUi/todo/a вызывает UC example/vendor/hiddenPart, не предназначенный человеку (visible: false)',
    ]);
  });
});

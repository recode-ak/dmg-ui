import { describe, expect, test } from 'bun:test';
import { TaskListScreenDef, TodoUiModuleDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { PlugDef } from './plug-def';
import { SocketDef } from './socket-def';
import { UiModuleDef } from './ui-module-def';

describe('UiModuleDef', () => {
  test('форма: экраны, сторис, уведомления и вклады — именами', () => {
    expect(TodoUiModuleDef.normalize()).toEqual({
      dmg: 'uiModule',
      name: 'todo',
      label: 'Задачи',
      description: 'Экраны, сторис и уведомления модуля задач.',
      visible: false,
      screens: ['taskList', 'taskCard', 'assignedTasks', 'mainMenu'],
      stories: ['planTasks', 'finishTasks', 'followAssigned', 'startWork'],
      notifications: ['taskAssigned', 'taskCompleted'],
      plugs: ['tasksSection'],
      help: ['assigned'],
    });
  });

  test('без уведомлений — пустой список', () => {
    const def = UiModuleDef.define({
      name: 'bare',
      label: 'Без уведомлений',
      description: 'Модуль из одного экрана.',
      screens: [TaskListScreenDef],
      stories: [],
    });

    expect(def.notifications).toEqual([]);
    expect(def.normalize().notifications).toEqual([]);
  });
});

describe('UiModuleDef — места и вклады', () => {
  const SectionSocketDef = SocketDef.define({
    name: 'section',
    label: 'Раздел',
    description: 'Раздел сводки.',
    given: v.object({}),
    texts: {},
    variants: 'any',
  });
  const SectionPlugDef = PlugDef.define({
    name: 'tasksSection',
    label: 'Задачи',
    description: 'Раздел задач.',
    socket: SectionSocketDef,
    key: 'tasks',
    reads: [],
    data: v.object({}),
    texts: {},
    variants: {},
  });

  test('места и вклады — именами в форме; без них — пусто и ключей нет', () => {
    const def = UiModuleDef.define({
      name: 'mixed',
      label: 'Модуль',
      description: 'Место и вклад.',
      screens: [],
      stories: [],
      sockets: [SectionSocketDef],
      plugs: [SectionPlugDef],
    });
    const bare = UiModuleDef.define({
      name: 'bare',
      label: 'Модуль',
      description: 'Без мест.',
      screens: [],
      stories: [],
    });

    expect(def.sockets).toEqual([SectionSocketDef]);
    expect(def.plugs).toEqual([SectionPlugDef]);
    expect(def.normalize()).toMatchObject({
      sockets: ['section'],
      plugs: ['tasksSection'],
    });
    expect(bare.sockets).toEqual([]);
    expect(bare.plugs).toEqual([]);
    expect(bare.normalize()).not.toHaveProperty('sockets');
    expect(bare.normalize()).not.toHaveProperty('plugs');
  });
});

describe('UiModuleDef — модуль из пакета', () => {
  const spec = {
    name: 'agent',
    label: 'Агент',
    description: 'Модуль из пакета.',
    screens: [TaskListScreenDef],
    stories: [],
  } as const;

  test('отметка пакета доходит до формы; без неё ключа нет', () => {
    const supplied = UiModuleDef.define({ ...spec, suppliedBy: 'dmg-ui' });
    const own = UiModuleDef.define(spec);

    expect(supplied.suppliedBy).toBe('dmg-ui');
    expect(supplied.normalize()).toMatchObject({ suppliedBy: 'dmg-ui' });
    expect(own.suppliedBy).toBeUndefined();
    expect('suppliedBy' in own.normalize()).toBe(false);
  });
});

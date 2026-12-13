import { describe, expect, test } from 'bun:test';
import { CompleteTasksUcDef, ExampleAppDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { type AnyPlugDef, PlugDef } from './plug-def';
import { PlugShow } from './plug-show';
import { ScreenDef } from './screen-def';
import { SocketDef } from './socket-def';
import { type AnyUiModuleDef, UiModuleDef } from './ui-module-def';
import { UiSetDef } from './ui-set-def';

/** Модуль сцены без экранов и сторис: форме набора нужно только имя. */
const moduleOf = (name: string) =>
  UiModuleDef.define({
    name,
    label: `Модуль ${name}`,
    description: 'Модуль сцены формы набора.',
    screens: [],
    stories: [],
  });

describe('UiSetDef', () => {
  test('форма: доменное приложение и UI-модули — именами, в порядке набора', () => {
    const set = UiSetDef.define({
      name: 'deskUi',
      label: 'UI стола',
      description: 'Набор из двух модулей.',
      app: ExampleAppDef,
      modules: [moduleOf('tasks'), moduleOf('people')],
    });

    expect(set.normalize()).toEqual({
      dmg: 'uiSet',
      name: 'deskUi',
      label: 'UI стола',
      description: 'Набор из двух модулей.',
      visible: false,
      app: 'example',
      modules: ['tasks', 'people'],
    });
  });
});

describe('UiSetDef — сборка вкладов по местам', () => {
  const SectionSocketDef = SocketDef.define({
    name: 'section',
    label: 'Раздел',
    description: 'Раздел сводки.',
    given: v.object({}),
    texts: {},
    variants: 'any',
  });
  const SummaryScreenDef = ScreenDef.define({
    name: 'summary',
    label: 'Сводка',
    description: 'Сводка с разделами.',
    reads: [],
    data: v.object({ sections: v.array(PlugShow.schema(SectionSocketDef)) }),
    actions: { close: { label: 'Закрыть', description: 'Закрыть сводку.' } },
    sockets: [{ socket: SectionSocketDef, at: 'sections' }],
  });
  const PlainScreenDef = ScreenDef.define({
    name: 'plain',
    label: 'Экран',
    description: 'Без мест.',
    reads: [],
    data: v.object({}),
  });
  const plugOf = (name: string, key: string, variant = 'go') =>
    PlugDef.define({
      name,
      label: `Вклад ${name}`,
      description: 'Раздел сводки.',
      socket: SectionSocketDef,
      key,
      reads: [],
      data: v.object({}),
      texts: {},
      variants: {
        [variant]: {
          label: 'Сделать',
          description: 'Решение.',
          effect: 'Сделает',
          uc: CompleteTasksUcDef,
        },
      },
    });
  const TasksPlugDef = plugOf('tasks', 'tasks');
  const NotesPlugDef = plugOf('notes', 'notes');
  const service = UiModuleDef.define({
    name: 'service',
    label: 'Сервис',
    description: 'Сводка с местом.',
    screens: [SummaryScreenDef, PlainScreenDef],
    stories: [],
    sockets: [SectionSocketDef],
  });
  const consumer = (...plugs: AnyPlugDef[]) =>
    UiModuleDef.define({
      name: 'consumer',
      label: 'Потребитель',
      description: 'Вклады в сводку.',
      screens: [],
      stories: [],
      plugs,
    });
  const setOf = (...modules: AnyUiModuleDef[]) =>
    UiSetDef.define({
      name: 'deskUi',
      label: 'UI стола',
      description: 'Набор с местом.',
      app: ExampleAppDef,
      modules,
    });

  test('действия экрана с местом — свои и варианты вкладов; вклады места — по экрану', () => {
    const set = setOf(service, consumer(TasksPlugDef, NotesPlugDef));

    expect(Object.keys(set.actionsOf(SummaryScreenDef))).toEqual([
      'close',
      'tasks.go',
      'notes.go',
    ]);
    expect(set.actionsOf(SummaryScreenDef)['tasks.go']).toBe(
      TasksPlugDef.variants.go,
    );
    expect(set.plugsOf(SummaryScreenDef)).toEqual([TasksPlugDef, NotesPlugDef]);
    expect(set.bindings.plug(SectionSocketDef, 'notes')).toBe(NotesPlugDef);
    expect(set.bindings.plug(SectionSocketDef, 'other')).toBeUndefined();
    expect(set.bindings.keys(SectionSocketDef)).toEqual(['tasks', 'notes']);
  });

  test('экран без мест — действия Def те же, вкладов нет', () => {
    const set = setOf(service, consumer(TasksPlugDef));

    expect(set.actionsOf(PlainScreenDef)).toBe(PlainScreenDef.actions);
    expect(set.plugsOf(PlainScreenDef)).toEqual([]);
  });

  test('уведомление с местом — вклады места по уведомлению; его действия не меняются', () => {
    const NoticeDef = UiScene.notification('caseOpened', {
      data: v.object({
        section: v.optional(PlugShow.schema(SectionSocketDef)),
      }),
      sockets: [{ socket: SectionSocketDef, at: 'section' }],
    });
    const PlainNoticeDef = UiScene.notification('plainNote');
    const set = setOf(
      UiModuleDef.define({
        name: 'service',
        label: 'Сервис',
        description: 'Уведомления с местом и без.',
        screens: [],
        stories: [],
        notifications: [NoticeDef, PlainNoticeDef],
        sockets: [SectionSocketDef],
      }),
      consumer(TasksPlugDef, NotesPlugDef),
    );

    expect(set.plugsOf(NoticeDef)).toEqual([TasksPlugDef, NotesPlugDef]);
    expect(set.plugsOf(PlainNoticeDef)).toEqual([]);
    expect(Object.keys(NoticeDef.actions)).toEqual([]);
  });

  test('хозяин места вне набора — вкладов нет, хотя место в наборе есть', () => {
    const set = setOf(service, consumer(TasksPlugDef));
    const StrayDef = UiScene.notification('strayNote', {
      data: v.object({
        section: v.optional(PlugShow.schema(SectionSocketDef)),
      }),
      sockets: [{ socket: SectionSocketDef, at: 'section' }],
    });

    expect(set.plugsOf(StrayDef)).toEqual([]);
  });

  test('два набора с одним экраном сервиса — у каждого свои вклады, Def не мутирован', () => {
    const one = setOf(service, consumer(TasksPlugDef));
    const two = setOf(service);

    expect(Object.keys(one.actionsOf(SummaryScreenDef))).toEqual([
      'close',
      'tasks.go',
    ]);
    expect(two.actionsOf(SummaryScreenDef)).toBe(SummaryScreenDef.actions);
    expect(Object.keys(SummaryScreenDef.actions)).toEqual(['close']);
  });

  test('вклад, чьё место не стоит ни на одном экране набора, — не бросок', () => {
    const set = setOf(consumer(TasksPlugDef));

    expect(set.bindings.keys(SectionSocketDef)).toEqual(['tasks']);
  });

  test('два вклада одного места с одним ключом — бросок с именами', () => {
    expect(() =>
      setOf(service, consumer(TasksPlugDef, plugOf('twin', 'tasks'))),
    ).toThrow(
      'Набор deskUi: место section — два вклада с ключом tasks (tasks, twin)',
    );
  });

  test('имя действия варианта совпало с действием экрана или другого варианта — бросок', () => {
    const SameScreenDef = ScreenDef.define({
      name: 'same',
      label: 'Сводка',
      description: 'Действие с именем варианта.',
      reads: [],
      data: v.object({ sections: v.array(PlugShow.schema(SectionSocketDef)) }),
      actions: { 'tasks.go': { label: 'Своё', description: 'Своё действие.' } },
      sockets: [{ socket: SectionSocketDef, at: 'sections' }],
    });
    const clash = UiModuleDef.define({
      name: 'clash',
      label: 'Сервис',
      description: 'Совпадение имён.',
      screens: [SameScreenDef],
      stories: [],
    });

    expect(() => setOf(clash, consumer(TasksPlugDef))).toThrow(
      'Набор deskUi, экран same: действие tasks.go вклада tasks — имя уже занято',
    );
    expect(() =>
      setOf(service, consumer(TasksPlugDef, plugOf('tasks', 'other'))),
    ).toThrow('Набор deskUi, экран summary: действие tasks.go вклада tasks');
  });
});

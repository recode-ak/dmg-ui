import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  ErrorText,
  err,
  F,
  ok,
} from 'dmg-core';
import {
  CompleteTasksUcDef,
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import { TASK_A } from 'dmg-ui/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { RuntimeKit, requestTrace } from '../../testing/ui-runtime.fixture';
import { PlugShow } from '../manifest/plug-show';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import { PlugCode, type PlugLoaded } from '../screen/plug-code';
import {
  type ActionSteps,
  type LoadContext,
  ScreenCode,
} from '../screen/screen-code';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';

// Отказ на форме (D-UI-235): код `catches` с `form` у действия с формой
// остаётся на ней — `step.caught` экрана не зовётся; у действия без формы и у
// варианта вклада всё по-прежнему.

const trace = requestTrace('r-catch-form');
const wire = (error: DomainError) => err(ErrorDef.serialize(error));
const UNAVAILABLE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });

const socket = UiScene.socket();

const plug = UiScene.plug(socket, {
  variants: {
    add: {
      label: 'Добавить',
      description: 'Создаёт задачу.',
      effect: 'создаст задачу',
      uc: CreateTaskUcDef,
      fields: ['title'],
      catches: [{ error: CoreErrors.SERVICE_UNAVAILABLE, note: 'Позже' }],
    },
  },
});

const hall = UiScene.screen('hall');

const screen = UiScene.screen('forms', {
  data: v.object({
    tasks: v.array(v.object({ uuid: v.string(), title: v.string() })),
    part: v.optional(PlugShow.schema(socket)),
  }),
  actions: {
    one: {
      label: 'Одно поле',
      description: 'Форма из одного поля.',
      input: v.object({ title: F.string('Название') }),
      uc: CreateTaskUcDef,
    },
    two: {
      label: 'Два поля',
      description: 'Форма из двух полей.',
      input: v.object({ title: F.string('Название'), note: F.string('Ещё') }),
      uc: CreateTaskUcDef,
    },
    bare: {
      label: 'Без полей',
      description: 'Действие без входа.',
      uc: CompleteTaskUcDef,
      to: () => [hall],
    },
    pick: {
      label: 'Строка',
      description: 'Действие строки.',
      uc: CompleteTaskUcDef,
      input: v.object({ taskId: F.string('Задача') }),
      row: { list: 'tasks', key: 'uuid', label: 'title' },
    },
  },
  exits: { closed: { label: 'Закрыто', description: 'Работа окончена.' } },
  catches: [{ error: CoreErrors.SERVICE_UNAVAILABLE, form: true }],
  sockets: [{ socket, at: 'part' }],
});

type Screen = typeof screen;

const module = UiModuleDef.define({
  name: 'forms',
  label: 'Формы',
  description: 'Экран форм и вклад.',
  screens: [screen, hall],
  stories: [],
  sockets: [socket],
  plugs: [plug],
});

const set = UiSetDef.define({
  name: 'formsUi',
  label: 'Сцена отказа на форме',
  description: 'Экран форм и вклад.',
  app: ExampleAppDef,
  modules: [module],
});

/** Код экрана; `caught` записывает действия, чей шаг отказа позван. */
class FormsCode extends ScreenCode<Screen> {
  readonly caught: string[] = [];
  /** `bare` после отказа уходит на соседний экран, а не выходом. */
  away = false;

  override readonly actions = Object.fromEntries(
    ['one', 'two', 'bare', 'pick'].map((name) => [
      name,
      {
        ...(name === 'bare' ? { command: () => ({ taskId: TASK_A }) } : {}),
        done: () => screen.exits.closed?.with(),
        caught: () => {
          this.caught.push(name);
          return this.away && name === 'bare'
            ? hall.at({})
            : screen.exits.closed?.with();
        },
      },
    ]),
  ) as unknown as Partial<ActionSteps<Screen>>;

  override async load({ plugs }: LoadContext<Screen>) {
    const part = await plugs.show(socket, 'probe', { owner: 'u-1' });
    return ok({
      tasks: [{ uuid: TASK_A, title: 'Хлеб' }],
      ...(part === undefined ? {} : { part }),
    });
  }
}

class HallCode extends ScreenCode<typeof hall> {
  override async load() {
    return ok({});
  }
}

class Plugged extends PlugCode<typeof plug> {
  override async load(): Promise<PlugLoaded<typeof plug>> {
    return { data: { open: 1 } } as PlugLoaded<typeof plug>;
  }
}

const open = async () => {
  const code = new FormsCode();
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(set, [
      CodeLoaders.of(module, [
        CodeLoader.screen(screen, async () => code),
        CodeLoader.screen(hall, async () => new HallCode()),
        CodeLoader.plug(plug, async () => new Plugged()),
      ]),
    ]),
  );
  kit.ucs.answer(ListTasksUcDef, ok([]));
  kit.ucs.answer(CreateTaskUcDef, wire(UNAVAILABLE));
  kit.ucs.answer(CompleteTaskUcDef, wire(UNAVAILABLE));
  kit.ucs.answer(CompleteTasksUcDef, wire(UNAVAILABLE));
  const instance = await kit.runtime.open(screen.at({}), RuntimeKit.options());
  return { code, instance };
};

describe('ScreenInstance.act — код catches с form', () => {
  test.each([
    ['одно поле', 'one', { title: 'Хлеб' }],
    ['несколько полей', 'two', { title: 'Хлеб', note: 'белый' }],
  ])(
    'форма (%s): отказ без поля, caught кода экрана не позван',
    async (_, action, input) => {
      const { code, instance } = await open();

      const outcome = await instance.act({
        action,
        input,
        revision: 1,
        trace,
      });

      expect(outcome).toEqual({
        kind: 'refused',
        refusal: {
          code: UNAVAILABLE.code,
          text: ErrorText.of(UNAVAILABLE).summary,
          caught: true,
        },
      });
      expect(code.caught).toEqual([]);
    },
  );

  test.each([
    ['без полей', 'bare', undefined],
    ['строки', 'pick', { taskId: TASK_A }],
  ])(
    'действие %s формы не имеет: caught кода экрана позван',
    async (_, action, input) => {
      const { code, instance } = await open();

      const outcome = await instance.act({
        action,
        input,
        revision: 1,
        trace,
      });

      expect(outcome).toEqual({ kind: 'exited', exit: 'closed' });
      expect(code.caught).toEqual([action]);
    },
  );

  test('вариант вклада с полями: своя заметка вклада, form экрана его не касается', async () => {
    const { instance } = await open();

    const outcome = await instance.act({
      action: 'probe.add',
      input: { title: 'Хлеб' },
      revision: 1,
      trace,
    });

    expect(outcome).toEqual({ kind: 'stayed', revision: 2, note: 'Позже' });
  });
});

// Исход после `step.caught` выглядит так же, как после удачи (D-UI-297):
// отказ держит экземпляр, на самом объекте исхода — ничего.
describe('ScreenInstance.caughtBy', () => {
  const act = async (action: string, input?: unknown, away = false) => {
    const { code, instance } = await open();
    code.away = away;
    const outcome = await instance.act({
      action,
      input,
      revision: 1,
      trace,
    });
    return { instance, outcome };
  };

  test.each([
    ['exited', 'bare', undefined, false, { kind: 'exited', exit: 'closed' }],
    [
      'moved',
      'bare',
      undefined,
      true,
      {
        kind: 'moved',
        address: { screen: 'formsUi/forms/hall', params: {} },
      },
    ],
    [
      'stayed',
      'probe.add',
      { title: 'Хлеб' },
      false,
      { kind: 'stayed', revision: 2, note: 'Позже' },
    ],
  ])(
    '%s: ключи исхода прежние, отказ отдаёт экземпляр',
    async (_, action, input, away, expected) => {
      const { instance, outcome } = await act(action, input, away);

      expect<unknown>(outcome).toStrictEqual(expected);
      expect(Reflect.ownKeys(outcome)).toEqual(Object.keys(expected));
      expect(Object.getPrototypeOf(outcome)).toBe(Object.prototype);
      expect(instance.caughtBy(outcome)).toMatchObject({
        code: UNAVAILABLE.code,
        caught: true,
      });
    },
  );

  test('отказ без step.caught, копия исхода и чужой экземпляр — undefined', async () => {
    const refused = await act('one', { title: 'Хлеб' });
    const caught = await act('bare');

    expect(refused.instance.caughtBy(refused.outcome)).toBeUndefined();
    expect(caught.instance.caughtBy({ ...caught.outcome })).toBeUndefined();
    expect(refused.instance.caughtBy(caught.outcome)).toBeUndefined();
  });
});

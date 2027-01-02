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
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import { TASK_A } from 'dmg-ui/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { RuntimeKit, requestTrace } from '../../testing/ui-runtime.fixture';
import { FORM_TEXTS } from '../form/input-form.const';
import { NotificationDef } from '../manifest/notification-def';
import { PlugDef } from '../manifest/plug-def';
import { PlugShow } from '../manifest/plug-show';
import { ScreenDef } from '../manifest/screen-def';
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
import type { ActionOutcome } from './outcome.types';
import { RefusalText } from './refusal-text';

// Повтор безвреден (D-UI-292): действие с `repeat` при молчании сервиса
// отвечает словами «можно повторить» (`again`), а не исходом, который неизвестен.

const trace = requestTrace('r-repeat');
const wire = (error: DomainError) => err(ErrorDef.serialize(error));
const UNAVAILABLE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
const INTERNAL = CoreErrors.SERVER_INTERNAL.make();
const NOTE = 'Отметка не дошла. Нажми ещё раз.';

const socket = UiScene.socket();

const plug = UiScene.plug(socket, {
  variants: {
    mark: {
      label: 'Отметить',
      description: 'Отмечает задачу.',
      effect: 'отметит задачу',
      uc: CreateTaskUcDef,
      fields: ['title'],
      repeat: true,
      catches: [{ error: CoreErrors.SERVICE_UNAVAILABLE, note: 'Позже' }],
    },
  },
});

const input = v.object({ title: F.string('Название') });
const texts = { label: 'Дело', description: 'Вызывает операцию.' };

const screen = UiScene.screen('repeats', {
  data: v.object({ part: v.optional(PlugShow.schema(socket)) }),
  actions: {
    safe: { ...texts, input, uc: CreateTaskUcDef, repeat: true },
    noted: { ...texts, uc: CompleteTaskUcDef, repeat: { note: NOTE } },
    plain: { ...texts, input, uc: CreateTaskUcDef },
  },
  exits: { closed: { label: 'Закрыто', description: 'Работа окончена.' } },
  catches: [CoreErrors.SERVICE_UNAVAILABLE, CoreErrors.REQUEST_CONFLICT],
  sockets: [{ socket, at: 'part' }],
});

type Screen = typeof screen;

const notification = NotificationDef.define({
  ...UiScene.notificationSpec('ready'),
  actions: {
    safe: {
      ...texts,
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Готово',
      repeat: true,
      catches: [CoreErrors.SERVICE_UNAVAILABLE],
    },
    plain: {
      ...texts,
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Готово',
    },
  },
});

const module = UiModuleDef.define({
  name: 'repeats',
  label: 'Повторы',
  description: 'Экран повторов и вклад.',
  screens: [screen],
  stories: [],
  sockets: [socket],
  plugs: [plug],
  notifications: [notification],
});

const set = UiSetDef.define({
  name: 'repeatsUi',
  label: 'Сцена повтора',
  description: 'Экран повторов и вклад.',
  app: ExampleAppDef,
  modules: [module],
});

/** Код экрана: `caught` записывает позванные шаги; `broken` — где бросить. */
class RepeatsCode extends ScreenCode<Screen> {
  readonly caught: string[] = [];
  broken: 'command' | 'done' | undefined;

  override readonly actions = Object.fromEntries(
    ['safe', 'noted', 'plain'].map((name) => [
      name,
      {
        command: () => {
          if (this.broken === 'command') throw new Error('сбой command');
          return name === 'noted' ? { taskId: TASK_A } : { title: 'Хлеб' };
        },
        done: () => {
          if (this.broken === 'done') throw new Error('сбой done');
          return screen.exits.closed?.with();
        },
        caught: () => {
          this.caught.push(name);
          return screen.exits.closed?.with();
        },
      },
    ]),
  ) as unknown as Partial<ActionSteps<Screen>>;

  override async load({ plugs }: LoadContext<Screen>) {
    const part = await plugs.show(socket, 'probe', { owner: 'u-1' });
    return ok(part === undefined ? {} : { part });
  }
}

class Plugged extends PlugCode<typeof plug> {
  override async load(): Promise<PlugLoaded<typeof plug>> {
    return { data: { open: 1 } } as PlugLoaded<typeof plug>;
  }
}

const kitOf = (code = new RepeatsCode()) => {
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(set, [
      CodeLoaders.of(module, [
        CodeLoader.screen(screen, async () => code),
        CodeLoader.plug(plug, async () => new Plugged()),
        CodeLoader.notification(notification, async () => ({
          load: async () => ok({}),
        })),
      ]),
    ]),
  );
  kit.ucs.answer(ListTasksUcDef, ok([]));
  return kit;
};

/** Действие `action` при ответе обеих операций `error` (нет — успех). */
const act = async (
  action: string,
  error?: DomainError,
  broken?: RepeatsCode['broken'],
  throws = false,
) => {
  const code = new RepeatsCode();
  code.broken = broken;
  const kit = kitOf(code);
  for (const uc of [CreateTaskUcDef, CompleteTaskUcDef]) {
    if (throws) {
      kit.ucs.answer(uc, () => {
        throw new Error('обрыв порта');
      });
    } else if (error !== undefined) {
      kit.ucs.answer(uc, wire(error));
    }
  }
  if (error === undefined && !throws) {
    kit.ucs.answer(CreateTaskUcDef, ok({ taskId: TASK_A }));
  }
  const instance = await kit.runtime.open(screen.at({}), RuntimeKit.options());
  const outcome = await instance.act({
    action,
    input: action === 'noted' ? undefined : { title: 'Хлеб' },
    revision: 1,
    trace,
  });
  return { outcome, code, kit };
};

const again = (
  error: DomainError,
  text: string = FORM_TEXTS.again,
): Extract<ActionOutcome, { readonly kind: 'refused' }> => ({
  kind: 'refused',
  refusal: { code: error.code, text, caught: false, again: true },
});

describe('ScreenInstance.act — действие с repeat', () => {
  test.each([
    ['SERVICE_UNAVAILABLE', UNAVAILABLE],
    ['SERVER_INTERNAL', INTERNAL],
  ])(
    '%s — слова «можно повторить», again; шаг caught не позван',
    async (_, error) => {
      const { outcome, code } = await act('safe', error);

      expect(outcome).toEqual(again(error));
      expect(code.caught).toEqual([]);
    },
  );

  test('repeat со своими словами — они и есть текст', async () => {
    const { outcome } = await act('noted', UNAVAILABLE);

    expect(outcome).toEqual(again(UNAVAILABLE, NOTE));
  });

  test('отказ операции — в записи наблюдателя с прежним кодом', async () => {
    const { kit } = await act('safe', UNAVAILABLE);

    expect(kit.observer.records).toContainEqual(
      expect.objectContaining({ kind: 'refused', code: UNAVAILABLE.code }),
    );
  });

  test('вариант вклада с repeat — так же, заметка перехвата не берётся', async () => {
    const { outcome } = await act('probe.mark', UNAVAILABLE);

    expect(outcome).toEqual(again(UNAVAILABLE));
  });

  test('REQUEST_CONFLICT — как прежде: caught экрана позван', async () => {
    const { outcome, code } = await act(
      'safe',
      CoreErrors.REQUEST_CONFLICT.make({
        requestId: 'r-1',
        reason: 'in_progress',
      }),
    );

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'closed' });
    expect(outcome).toHaveProperty('caught.code', 'REQUEST_CONFLICT');
    expect(code.caught).toEqual(['safe']);
  });

  test('без repeat — как прежде: caught экрана позван', async () => {
    const { outcome, code } = await act('plain', UNAVAILABLE);

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'closed' });
    expect(outcome).toHaveProperty('caught.code', 'SERVICE_UNAVAILABLE');
    expect(code.caught).toEqual(['plain']);
  });

  test.each([
    ['бросок порта', undefined, true],
    ['бросок command', 'command', false],
  ] as const)(
    '%s — дефект, слова «можно повторить»',
    async (_, broken, throws) => {
      const { outcome } = await act('safe', undefined, broken, throws);

      expect(outcome).toEqual(again(INTERNAL));
    },
  );

  test('бросок done после удачи — прежний отказ: «не получилось» солгало бы', async () => {
    const { outcome } = await act('safe', undefined, 'done');

    expect(outcome).toEqual({
      kind: 'refused',
      refusal: {
        code: INTERNAL.code,
        text: ErrorText.of(INTERNAL).summary,
        caught: false,
      },
    });
  });

  test('ответ порта не разобран — прежний отказ: UC уже отвечал', async () => {
    const code = new RepeatsCode();
    const kit = kitOf(code);
    kit.ucs.call = async () => ({ ok: false }) as never;
    const instance = await kit.runtime.open(
      screen.at({}),
      RuntimeKit.options(),
    );

    const outcome = await instance.act({
      action: 'safe',
      input: { title: 'Хлеб' },
      revision: 1,
      trace,
    });

    expect(outcome).toMatchObject({
      refusal: { code: INTERNAL.code, text: ErrorText.of(INTERNAL).summary },
    });
    expect(outcome).not.toHaveProperty('refusal.again');
  });

  test('без repeat бросок порта — прежний отказ', async () => {
    const { outcome } = await act('plain', undefined, undefined, true);

    expect(outcome).toEqual({
      kind: 'refused',
      refusal: {
        code: INTERNAL.code,
        text: ErrorText.of(INTERNAL).summary,
        caught: false,
      },
    });
  });
});

describe('NotificationActions — действие с repeat', () => {
  test('ответ порта не разобран — прежний отказ', async () => {
    const kit = kitOf();
    kit.ucs.call = async () => ({ ok: false }) as never;

    const result = await kit.actions.run(
      {
        notification: 'repeatsUi/repeats/ready',
        action: 'safe',
        input: { taskId: TASK_A },
      },
      trace,
    );

    expect(result).not.toHaveProperty('refusal.again');
    expect(result).toMatchObject({ refusal: { code: INTERNAL.code } });
  });

  const press = (action: string) => ({
    notification: 'repeatsUi/repeats/ready',
    action,
    input: { taskId: TASK_A },
  });
  const json = trace;

  test.each([
    ['SERVICE_UNAVAILABLE', UNAVAILABLE],
    ['SERVER_INTERNAL', INTERNAL],
  ])('%s — again и слова «можно повторить»', async (_, error) => {
    const kit = kitOf();
    kit.ucs.answer(CompleteTaskUcDef, wire(error));

    const result = await kit.actions.run(press('safe'), json);

    expect(result).toEqual(again(error));
  });

  test('бросок порта — так же; без repeat — прежний отказ', async () => {
    const kit = kitOf();
    kit.ucs.answer(CompleteTaskUcDef, () => {
      throw new Error('обрыв порта');
    });

    expect(await kit.actions.run(press('safe'), json)).toEqual(again(INTERNAL));
    expect(await kit.actions.run(press('plain'), json)).toEqual({
      kind: 'refused',
      refusal: {
        code: INTERNAL.code,
        text: ErrorText.of(INTERNAL).summary,
        caught: false,
      },
    });
  });
});

describe('RefusalText.mayHaveRun — again', () => {
  test('дело можно повторить — о неизвестности не говорят', () => {
    const refusal = new RefusalText([]).of(UNAVAILABLE);

    expect(RefusalText.mayHaveRun(refusal)).toBe(true);
    expect(RefusalText.mayHaveRun({ ...refusal, again: true })).toBe(false);
  });
});

describe('repeat — манифест', () => {
  const press = { ...texts, effect: 'сделает', uc: CompleteTaskUcDef };

  test('объявление уходит в нормализованную форму; без него ключа нет', () => {
    const [safe, noted, plain] = screen.normalize().actions;

    expect(safe).toHaveProperty('repeat', true);
    expect(noted).toHaveProperty('repeat', { note: NOTE });
    expect(plain).not.toHaveProperty('repeat');
    expect(plug.normalize().variants[0]).toHaveProperty('repeat', true);
    const [first, second] = notification.normalize().actions;
    expect(first).toHaveProperty('repeat', true);
    expect(second).not.toHaveProperty('repeat');
  });

  test('действие экрана без uc — бросок с именами', () => {
    expect(() =>
      ScreenDef.define({
        name: 'bad',
        ...texts,
        reads: [ListTasksUcDef],
        data: v.object({}),
        actions: { go: { ...texts, repeat: true } },
      }),
    ).toThrow('Экран bad, действие go: repeat без uc');
  });

  test('вариант-переход с repeat — ошибка типа и бросок', () => {
    expect(() =>
      PlugDef.define({
        name: 'bad',
        ...texts,
        socket,
        key: 'bad',
        reads: [ListTasksUcDef],
        data: v.object({}),
        texts: {},
        variants: {
          // @ts-expect-error повтор — только у решения
          go: { ...texts, effect: 'уйдёт', to: () => [screen], repeat: true },
          act: press,
        },
      }),
    ).toThrow('Вклад bad, вариант go: to и repeat вместе');
  });

  test('ссылка уведомления с repeat — ошибка типа и бросок', () => {
    expect(() =>
      NotificationDef.define({
        ...UiScene.notificationSpec('bad'),
        event: TaskEvents.assigned,
        // @ts-expect-error у ссылки нет исполнения
        actions: { go: { ...texts, link: 'at', repeat: true } },
      }),
    ).toThrow('Уведомление bad, действие go: link и repeat вместе');
  });
});

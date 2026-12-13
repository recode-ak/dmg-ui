import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { CompleteTaskUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { testRenderContext } from '../../testing/ui-runtime.fixture';
import { ScreenDef } from '../manifest/screen-def';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import { Availability } from '../screen/availability';
import { CodeDefect } from '../screen/code-defect';
import { ScreenCode } from '../screen/screen-code';
import type { ActionSteps, AvailabilityFns } from '../screen/screen-code.types';
import type { Transition } from '../screen/transition.types';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';
import { ScreenPreview } from './screen-preview';

// Двери экрана проверяет превью примеров (DISC-UI-47): каждая доступная в
// примере дверь без UC и без ввода исполняет `done` кода на данных примера,
// итог сверяется правилом исполнителя — экран вне `to`, необъявленный выход,
// чужая заметка, бросок кода — `CodeDefect` с экраном, примером и действием.
// Двери с UC, вводом, скрытые и отключённые не пробуются.

const InfoScreenDef = ScreenDef.define({
  name: 'info',
  label: 'Инфо',
  description: 'Сведения о школе.',
  reads: [],
  data: v.object({}),
  notes: { seen: { label: 'Прочитано', description: 'Сведения прочитаны.' } },
  examples: {
    default: {
      label: 'Пусто',
      description: 'Без данных.',
      params: {},
      data: {},
    },
  },
});

const OtherScreenDef = ScreenDef.define({
  name: 'other',
  label: 'Сообщество',
  description: 'Люди школы.',
  reads: [],
  data: v.object({}),
  examples: {
    default: {
      label: 'Пусто',
      description: 'Без данных.',
      params: {},
      data: {},
    },
  },
});

const texts = (label: string) => ({ label, description: `${label}.` });

const HubScreenDef = ScreenDef.define({
  name: 'hub',
  label: 'Хаб',
  description: 'Двери школы.',
  reads: [],
  data: v.object({}),
  actions: {
    info: {
      ...texts('Инфо'),
      to: (): readonly AnyScreenDef[] => [InfoScreenDef],
    },
    again: texts('Обновить'),
    close: texts('Закрыть'),
    complete: {
      ...texts('Выполнить'),
      uc: CompleteTaskUcDef,
      to: (): readonly AnyScreenDef[] => [InfoScreenDef],
    },
    ask: {
      ...texts('Спросить'),
      input: v.object({ question: v.string() }),
      to: (): readonly AnyScreenDef[] => [InfoScreenDef],
    },
    hidden: {
      ...texts('Скрытое'),
      to: (): readonly AnyScreenDef[] => [InfoScreenDef],
    },
    blocked: {
      ...texts('Отключённое'),
      to: (): readonly AnyScreenDef[] => [InfoScreenDef],
    },
  },
  exits: { closed: texts('Закрыт') },
  notes: { fresh: texts('Обновлено') },
  examples: {
    default: {
      label: 'Пусто',
      description: 'Без данных.',
      params: {},
      data: {},
    },
  },
});

type Hub = typeof HubScreenDef;
type Steps = ActionSteps<Hub>;

/** Двери по умолчанию — верные: экран из `to`, свой экран с заметкой, выход. */
const RIGHT: Steps = {
  info: { done: () => InfoScreenDef.at({}) },
  again: {
    done: () => ({
      to: HubScreenDef.at({}),
      note: HubScreenDef.notes.fresh.with(),
    }),
  },
  close: { done: () => HubScreenDef.exits.closed.with() },
  complete: {
    command: () => ({ taskId: 't-1' }),
    done: () => InfoScreenDef.at({}),
  },
  ask: { done: () => InfoScreenDef.at({}) },
  hidden: { done: () => InfoScreenDef.at({}) },
  blocked: { done: () => InfoScreenDef.at({}) },
};

/** Неверная дверь — переход на экран вне `to`; как ошибку кода её не видно до исполнения. */
const wrong = (): Transition => OtherScreenDef.at({});

class HubScreenCode extends ScreenCode<Hub> {
  override readonly actions: Steps;
  override readonly availability: Partial<AvailabilityFns<Hub>> = {
    hidden: () => Availability.hidden(),
    blocked: () => Availability.disabled('Нельзя'),
  };

  /** `version` — версия режима правки у каждого действия; без неё — создание. */
  constructor(
    steps: Partial<Steps> = {},
    private readonly version?: number,
  ) {
    super();
    this.actions = { ...RIGHT, ...steps };
  }

  override editing() {
    return this.version === undefined ? undefined : { version: this.version };
  }

  override async load() {
    return ok({});
  }
}

class EmptyScreenCode<D extends AnyScreenDef> extends ScreenCode<D> {
  override readonly actions: Partial<ActionSteps<D>> = {};

  override async load() {
    return ok({});
  }
}

/** Превью набора с хабом и кодом хаба `steps` поверх верного. */
const previewOf = (steps: Partial<Steps> = {}, version?: number) => {
  const { set, module } = new UiScene({
    screens: [HubScreenDef, InfoScreenDef, OtherScreenDef],
  });
  const codes = AppCodeLoaders.ofSet(set, [
    CodeLoaders.of(module, [
      CodeLoader.screen(
        HubScreenDef,
        async () => new HubScreenCode(steps, version),
      ),
      CodeLoader.screen(InfoScreenDef, async () => new EmptyScreenCode()),
      CodeLoader.screen(OtherScreenDef, async () => new EmptyScreenCode()),
    ]),
  ]);
  return new ScreenPreview({ set, codes });
};

/** Бросок превью хаба по примеру `default`; не бросил — `undefined`. */
const failure = async (steps: Partial<Steps>): Promise<unknown> => {
  try {
    await previewOf(steps).screen(HubScreenDef, 'default', testRenderContext);
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('ScreenPreview.screen — двери примера (DISC-UI-47)', () => {
  test('верные двери — вид как прежде: экран из to, свой экран с заметкой, объявленный выход', async () => {
    const view = await previewOf().screen(
      HubScreenDef,
      'default',
      testRenderContext,
    );

    expect(view.status).toBe('ready');
  });

  test('переход на экран вне to — бросок CodeDefect с экраном, примером и действием', async () => {
    const error = await failure({ info: { done: wrong } });

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Экран hub, пример default, действие info: переход на экран other вне to',
    );
  });

  test('необъявленный выход — бросок CodeDefect', async () => {
    const error = await failure({
      close: { done: () => ({ exit: 'gone' }) as unknown as Transition },
    });

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Экран hub, пример default, действие close: выход gone не из exits экрана',
    );
  });

  test('заметка чужого экрана — бросок CodeDefect', async () => {
    const error = await failure({
      info: {
        done: () => ({
          to: InfoScreenDef.at({}),
          note: InfoScreenDef.notes.seen.with(),
        }),
      },
    });

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Экран hub, пример default, действие info: заметка не своего экрана',
    );
  });

  test('бросок кода двери — CodeDefect с экраном, примером и действием, без текста броска', async () => {
    const error = await failure({
      info: {
        done: () => {
          throw new Error('нет поля');
        },
      },
    });

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Экран hub, пример default, действие info: done: бросок Error',
    );
    expect(((error as Error).cause as Error).message).toBe('нет поля');
  });

  test('версия режима правки — в контексте шага двери, как у исполнителя', async () => {
    const seen: unknown[] = [];

    await previewOf(
      {
        info: {
          done: ({ expectedVersion }) => {
            seen.push(expectedVersion);
            return InfoScreenDef.at({});
          },
        },
      },
      3,
    ).screen(HubScreenDef, 'default', testRenderContext);

    expect(seen).toEqual([3]);
  });

  test('версия режима правки не по схеме — бросок CodeDefect с экраном, примером и действием', async () => {
    let error: unknown;
    try {
      await previewOf({}, -1).screen(
        HubScreenDef,
        'default',
        testRenderContext,
      );
    } catch (thrown) {
      error = thrown;
    }

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Экран hub, пример default, действие info: версия режима правки не по схеме версии записи',
    );
  });

  test('двери с UC, вводом, скрытая и отключённая не пробуются', async () => {
    const view = await previewOf({
      complete: { command: () => ({ taskId: 't-1' }), done: wrong },
      ask: { done: wrong },
      hidden: { done: wrong },
      blocked: { done: wrong },
    }).screen(HubScreenDef, 'default', testRenderContext);

    expect(view.status).toBe('ready');
  });
});

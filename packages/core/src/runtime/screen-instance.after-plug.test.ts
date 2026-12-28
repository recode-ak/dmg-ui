import { describe, expect, test } from 'bun:test';
import { type DomainError, ErrorDef, err, ok, type Result } from 'dmg-core';
import {
  CompleteTasksUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import { TASK_A } from 'dmg-ui/example';
import * as v from 'valibot';
import {
  ConsumerUiModuleDef,
  DetailScreenCode,
  DetailScreenDef,
  MovesPlugCode,
  MovesPlugDef,
  MovesUiModuleDef,
  SECTION_OWNER,
  SectionSocketDef,
  TasksPlugCode,
  TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import { RuntimeKit, requestTrace } from '../../testing/ui-runtime.fixture';
import type { Address } from '../address/address';
import { PlugShow } from '../manifest/plug-show';
import { ScreenDef } from '../manifest/screen-def';
import type { DataOf } from '../manifest/screen-def.types';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import {
  type ActionSteps,
  type AfterPlugContext,
  type LoadContext,
  ScreenCode,
} from '../screen/screen-code';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';

// `ScreenCode.afterPlug` (D-UI-235): после успеха UC варианта-решения экран
// места называет свой следующий адрес; сверяет его `ActionRun`.

const PlaceScreenDef = ScreenDef.define({
  name: 'place',
  label: 'Место',
  description: 'Экран места со своим адресом.',
  params: v.strictObject({ step: v.number() }),
  reads: [],
  data: v.object({
    sections: v.array(PlugShow.schema(SectionSocketDef)),
  }),
  actions: {
    again: {
      label: 'Ещё',
      description: 'Своё решение экрана.',
      uc: CompleteTasksUcDef,
    },
  },
  notes: { again: { label: 'Сделано', description: 'Сделано само' } },
  sockets: [{ socket: SectionSocketDef, at: 'sections' }],
});

type Place = typeof PlaceScreenDef;

const PlaceUiModuleDef = UiModuleDef.define({
  name: 'placeService',
  label: 'Сервис места',
  description: 'Экран с местом раздела.',
  screens: [PlaceScreenDef],
  stories: [],
  sockets: [SectionSocketDef],
});

const set = UiSetDef.define({
  name: 'placeUi',
  label: 'Сцена адреса после решения',
  description: 'Сервис и два потребителя.',
  app: ExampleAppDef,
  modules: [PlaceUiModuleDef, ConsumerUiModuleDef, MovesUiModuleDef],
});

type After = (ctx: AfterPlugContext<Place>) => Address | undefined;

class PlaceCode extends ScreenCode<Place> {
  override readonly actions: Partial<ActionSteps<Place>> = {
    again: {
      command: () => ({ taskIds: [TASK_A] }),
      done: ({ params }) => ({
        to: PlaceScreenDef.at(params),
        note: PlaceScreenDef.notes.again.with(),
      }),
    },
  };

  override async load({
    plugs,
  }: LoadContext<Place>): Promise<Result<DataOf<Place>, DomainError>> {
    const shows = await Promise.all(
      plugs
        .keys(SectionSocketDef)
        .map((key) =>
          plugs.show(SectionSocketDef, key, { owner: SECTION_OWNER }),
        ),
    );
    return ok({ sections: shows.filter((show) => show !== undefined) });
  }
}

/** Код места с `afterPlug`; `seen` — контексты его вызовов. */
class AfterCode extends PlaceCode {
  readonly seen: AfterPlugContext<Place>[] = [];

  constructor(private readonly after: After) {
    super();
  }

  override afterPlug(ctx: AfterPlugContext<Place>) {
    this.seen.push(ctx);
    return this.after(ctx);
  }
}

const trace = requestTrace('r-after');

const COMPLETE_ALL = {
  action: 'tasks.completeAll',
  revision: 1,
  confirmed: true,
  trace,
} as const;

const PLACE_ID = 'placeUi/placeService/place';
const NOTE = 'Выполнено задач: 1';

const open = async (code: PlaceCode) => {
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(set, [
      CodeLoaders.of(PlaceUiModuleDef, [
        CodeLoader.screen(PlaceScreenDef, async () => code),
      ]),
      CodeLoaders.of(ConsumerUiModuleDef, [
        CodeLoader.plug(TasksPlugDef, async () => new TasksPlugCode()),
      ]),
      CodeLoaders.of(MovesUiModuleDef, [
        CodeLoader.screen(DetailScreenDef, async () => new DetailScreenCode()),
        CodeLoader.plug(MovesPlugDef, async () => new MovesPlugCode()),
      ]),
    ]),
  );
  kit.ucs.answer(CompleteTasksUcDef, ok({}));
  kit.ucs.answer(CreateTaskUcDef, ok({ taskId: TASK_A }));
  const instance = await kit.runtime.open(
    PlaceScreenDef.at({ step: 1 }),
    RuntimeKit.options(),
  );
  return { kit, instance };
};

const defects = (kit: RuntimeKit) =>
  kit.observer.records.filter((entry) => entry.kind === 'defect');

const completed = (kit: RuntimeKit) =>
  kit.ucs.calls.filter((call) => call.uc === CompleteTasksUcDef.name);

describe('ScreenCode.afterPlug — адрес после решения вклада', () => {
  test('другие параметры → moved на свой экран с заметкой вклада; кадр — до решения', async () => {
    const code = new AfterCode(({ params }) =>
      PlaceScreenDef.at({ step: params.step + 1 }),
    );
    const { instance } = await open(code);
    const before = instance.view().data;

    const outcome = await instance.act(COMPLETE_ALL);

    expect(outcome).toEqual({
      kind: 'moved',
      address: { screen: PLACE_ID, params: { step: 2 } },
      note: NOTE,
    });
    expect(code.seen).toHaveLength(1);
    expect(code.seen[0]?.params).toEqual({ step: 1 });
    expect(code.seen[0]?.data).toEqual(before as DataOf<Place>);
    expect(code.seen[0]?.context.locale).toBe('ru-RU');
  });

  test.each<[string, PlaceCode]>([
    [
      'те же параметры',
      new AfterCode(({ params }) => PlaceScreenDef.at(params)),
    ],
    ['undefined', new AfterCode(() => undefined)],
    ['метода нет', new PlaceCode()],
  ])('%s → stayed с заметкой вклада', async (_, code) => {
    const { kit, instance } = await open(code);

    expect(await instance.act(COMPLETE_ALL)).toEqual({
      kind: 'stayed',
      revision: 2,
      note: NOTE,
    });
    expect(defects(kit)).toEqual([]);
  });

  test.each<[string, After]>([
    [
      'бросок',
      () => {
        throw new Error('afterPlug сломан');
      },
    ],
    ['не адрес', () => ({ exit: 'closed' }) as unknown as Address],
    ['чужой экран', () => DetailScreenDef.at({ id: 'm-1' })],
  ])(
    '%s → stayed с заметкой done, одна запись defect действия, UC вызван один раз',
    async (_, after) => {
      const { kit, instance } = await open(new AfterCode(after));

      expect(await instance.act(COMPLETE_ALL)).toEqual({
        kind: 'stayed',
        revision: 2,
        note: NOTE,
      });
      expect(defects(kit)).toHaveLength(1);
      expect(defects(kit)[0]).toMatchObject({
        node: `${PLACE_ID}/tasks.completeAll`,
        text: expect.stringContaining('afterPlug'),
      });
      expect(completed(kit)).toHaveLength(1);
    },
  );

  test('после отказа, у варианта-перехода и у своего действия не зовётся', async () => {
    const code = new AfterCode(() => PlaceScreenDef.at({ step: 9 }));
    const { kit, instance } = await open(code);
    kit.ucs.answer(
      CompleteTasksUcDef,
      err(ErrorDef.serialize(TaskErrors.ALREADY_DONE.make())),
    );

    expect(await instance.act(COMPLETE_ALL)).toMatchObject({
      kind: 'stayed',
      note: 'Уже выполнены',
    });
    kit.ucs.answer(CompleteTasksUcDef, ok({}));
    expect(
      await instance.act({ action: 'again', revision: 2, trace }),
    ).toMatchObject({ kind: 'stayed', note: 'Сделано само' });
    expect(
      await instance.act({ action: 'moves.open', revision: 3, trace }),
    ).toMatchObject({ kind: 'moved' });

    expect(code.seen).toEqual([]);
    expect(kit.ucs.names()).toContain(ListTasksUcDef.name);
  });
});

import { describe, expect, test } from 'bun:test';
import { CoreErrors, type DomainError, ErrorDef, err, ok } from 'dmg-core';
import {
  CompleteTasksUcDef,
  CreateTaskUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import { TASK_A, taskState } from 'dmg-ui/example';
import {
  OtherSocketDef,
  plugSceneCodes,
  SECTION_OWNER,
  SectionSocketDef,
  SummaryScreenCode,
  SummaryScreenDef,
  TasksPlugCode,
  TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import { RuntimeKit, requestTrace } from '../../testing/ui-runtime.fixture';
import type { DataOf } from '../manifest/screen-def.types';
import {
  type PlugAnswer,
  PlugCode,
  type PlugLoadContext,
  type PlugLoaded,
} from '../screen/plug-code';
import { PlugRefused } from '../screen/plug-refused';
import type { ActionSteps, LoadContext } from '../screen/screen-code';

// Вклад в место экрана сервиса: показ в данных сервиса, варианты — действия
// экрана, заметка вклада после успеха и ожидаемого отказа (сверка — в
// `ActionRun.noteText`).

type Summary = typeof SummaryScreenDef;
type Tasks = typeof TasksPlugDef;

const trace = requestTrace('r-plug');
const wire = (error: DomainError) => err(ErrorDef.serialize(error));

const COMPLETE_ALL = {
  action: 'tasks.completeAll',
  revision: 1,
  confirmed: true,
  trace,
} as const;

const SHOW = {
  plug: 'tasks',
  key: 'tasks',
  texts: { title: 'Мои задачи', lines: ['Открытых: 1'] },
  variants: [
    {
      action: 'tasks.completeAll',
      label: 'Выполнить все',
      effect: 'Выполнит задач: 1',
    },
    {
      action: 'tasks.create',
      label: 'Новая задача',
      effect: 'Создаст задачу',
    },
  ],
  given: { owner: SECTION_OWNER },
  take: { count: 1 },
  data: { open: 1, ids: [TASK_A] },
};

const openSummary = (kit: RuntimeKit) =>
  kit.runtime.open(SummaryScreenDef.at({}), RuntimeKit.options());

/** Текст записи `defect` наблюдателя. */
const defectOf = (kit: RuntimeKit) =>
  kit.observer.records.find((entry) => entry.kind === 'defect');

/** Последний вызов `completeTasks`. */
const completeCall = (kit: RuntimeKit) =>
  kit.ucs.calls.filter((call) => call.uc === CompleteTasksUcDef.name).at(-1);

/** Сводка, загрузка которой зовёт порт показа по-своему. */
class SummaryWith extends SummaryScreenCode {
  constructor(
    private readonly loader: (
      ctx: LoadContext<Summary>,
    ) => Promise<DataOf<Summary>>,
  ) {
    super();
  }

  override async load(ctx: LoadContext<Summary>) {
    return ok(await this.loader(ctx));
  }
}

/** Вклад с подменой загрузки. */
class TasksWith extends TasksPlugCode {
  constructor(
    private readonly loader: (
      ctx: PlugLoadContext<Tasks>,
    ) => Promise<PlugLoaded<Tasks> | undefined>,
  ) {
    super();
  }

  override load(ctx: PlugLoadContext<Tasks>) {
    return this.loader(ctx);
  }
}

describe('Вклад в место экрана — показ и видимость', () => {
  test('показ вклада — в данных сервиса; варианты — действия экрана после своих', async () => {
    const kit = new RuntimeKit(plugSceneCodes());

    const view = (await openSummary(kit)).view();

    expect(view.data).toEqual({ sections: [SHOW] });
    expect(view.actions.map((action) => action.name)).toEqual([
      'close',
      'tasks.completeAll',
      'tasks.create',
    ]);
    expect(view.actions[1]).toMatchObject({
      availability: { kind: 'available' },
      confirm: { label: 'Выполнить все?' },
    });
    expect(view.actions[2]?.fields.map((field) => field.name)).toEqual([
      'title',
    ]);
  });

  test('показа нет (дела нет) — варианта нет в виде, нажатие — недоступно', async () => {
    const kit = new RuntimeKit(plugSceneCodes());
    kit.ucs.answer(ListTasksUcDef, ok([]));
    const summary = await openSummary(kit);

    expect(summary.view().data).toEqual({ sections: [] });
    expect(summary.view().actions.map((action) => action.name)).toEqual([
      'close',
    ]);
    expect(await summary.act(COMPLETE_ALL)).toEqual({
      kind: 'unavailable',
      reason: 'disabled',
    });
    expect(completeCall(kit)).toBeUndefined();
  });

  test('загрузка вклада — хозяина screen, с контекстом личности вида', async () => {
    const loads: PlugLoadContext<Tasks>[] = [];
    const kit = new RuntimeKit(
      plugSceneCodes({
        tasks: new TasksWith(async (ctx) => {
          loads.push(ctx);
          return undefined;
        }),
      }),
    );

    await openSummary(kit);

    expect(loads.map((ctx) => ctx.host)).toEqual(['screen']);
    const [load] = loads;
    // На экране контекст обязателен: тип сужается по хозяину.
    if (load?.host === 'screen') expect(load.context.locale).toBeString();
    else throw new Error('ждали загрузку на экране');
  });

  test('ключа нет у места — показа нет', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        summary: new SummaryWith(async ({ plugs }) => {
          const show = await plugs.show(SectionSocketDef, 'missing', {
            owner: SECTION_OWNER,
          });
          return { sections: show === undefined ? [] : [show] };
        }),
      }),
    );

    expect((await openSummary(kit)).view().data).toEqual({ sections: [] });
  });
});

describe('Вклад в место экрана — исполнение варианта', () => {
  test('без подтверждения — подтверждение варианта', async () => {
    const kit = new RuntimeKit(plugSceneCodes());
    const summary = await openSummary(kit);

    expect(await summary.act({ ...COMPLETE_ALL, confirmed: false })).toEqual({
      kind: 'confirm',
      label: 'Выполнить все?',
      description: 'Вернуть нельзя.',
    });
  });

  test('успех → stayed с заметкой вклада из данных показа; вход UC — от command вклада', async () => {
    const kit = new RuntimeKit(plugSceneCodes());
    kit.ucs.answer(CompleteTasksUcDef, ok({}));
    const summary = await openSummary(kit);

    const outcome = await summary.act(COMPLETE_ALL);

    expect(outcome).toEqual({
      kind: 'stayed',
      revision: 2,
      note: 'Выполнено задач: 1',
    });
    expect(completeCall(kit)?.input).toEqual({ taskIds: [TASK_A] });
  });

  test('отказ с кодом из catches варианта → stayed с заметкой отказа', async () => {
    const kit = new RuntimeKit(plugSceneCodes());
    kit.ucs.answer(CompleteTasksUcDef, wire(TaskErrors.ALREADY_DONE.make()));
    const summary = await openSummary(kit);

    expect(await summary.act(COMPLETE_ALL)).toEqual({
      kind: 'stayed',
      revision: 2,
      note: 'Уже выполнены',
      caught: expect.objectContaining({ code: 'TASK_ALREADY_DONE' }),
    });
  });

  test('чужой отказ — отказ, как у экрана; код из catches экрана — у варианта не свой', async () => {
    const kit = new RuntimeKit(plugSceneCodes());
    kit.ucs.answer(
      CompleteTasksUcDef,
      wire(TaskErrors.NOT_FOUND.make({ taskId: TASK_A })),
    );
    const summary = await openSummary(kit);

    expect(await summary.act(COMPLETE_ALL)).toMatchObject({
      kind: 'refused',
      refusal: { code: TaskErrors.NOT_FOUND.code, caught: false },
    });
  });

  test('без command — вход UC = вход варианта; без done — stayed без заметки', async () => {
    const kit = new RuntimeKit(plugSceneCodes());
    kit.ucs.answer(CreateTaskUcDef, ok({ taskId: TASK_A }));
    const summary = await openSummary(kit);

    const outcome = await summary.act({
      action: 'tasks.create',
      input: { title: 'Хлеб' },
      revision: 1,
      trace,
    });

    expect(outcome).toEqual({ kind: 'stayed', revision: 2 });
    expect(
      kit.ucs.calls.find((call) => call.uc === CreateTaskUcDef.name)?.input,
    ).toEqual({ title: 'Хлеб' });
  });

  test('после варианта показ перечитан: дела нет — варианта нет', async () => {
    const kit = new RuntimeKit(plugSceneCodes());
    kit.ucs.answer(CompleteTasksUcDef, () => {
      kit.ucs.answer(
        ListTasksUcDef,
        ok([taskState({ uuid: TASK_A, title: 'Хлеб', status: 'done' })]),
      );
      return ok({});
    });
    const summary = await openSummary(kit);

    await summary.act(COMPLETE_ALL);

    expect(summary.view().data).toEqual({ sections: [] });
  });
});

describe('Вклад в место экрана — дефекты', () => {
  const refusedView = {
    status: 'refused',
    refusal: { code: 'SERVER_INTERNAL' },
  };

  test('данные вклада не по схеме — дефект загрузки сервиса', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        tasks: new TasksWith(
          async () =>
            ({
              data: { open: 'много', ids: [] },
              take: { count: 0 },
            }) as unknown as PlugLoaded<Tasks>,
        ),
      }),
    );

    expect((await openSummary(kit)).view()).toMatchObject(refusedView);
    const text = defectOf(kit)?.text;
    expect(text).toContain('Вклад tasks: данные не по схеме');
  });

  test('take вклада не по схеме места — дефект', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        tasks: new TasksWith(
          async () =>
            ({
              data: { open: 1, ids: [TASK_A] },
              take: { count: 'одно' },
            }) as unknown as PlugLoaded<Tasks>,
        ),
      }),
    );

    expect((await openSummary(kit)).view()).toMatchObject(refusedView);
    expect(defectOf(kit)?.text).toContain('Вклад tasks: take не по схеме');
  });

  test('given сервиса не по схеме места — дефект', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        summary: new SummaryWith(async ({ plugs }) => {
          await plugs.show(SectionSocketDef, 'tasks', {
            owner: 7,
          } as unknown as { owner: string });
          return { sections: [] };
        }),
      }),
    );

    expect((await openSummary(kit)).view()).toMatchObject(refusedView);
    expect(defectOf(kit)?.text).toContain('Вклад tasks: given не по схеме');
  });

  test('место не на этом экране — дефект порта показа', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        summary: new SummaryWith(async ({ plugs }) => {
          plugs.keys(OtherSocketDef);
          return { sections: [] };
        }),
      }),
    );

    expect((await openSummary(kit)).view()).toMatchObject(refusedView);
    expect(defectOf(kit)?.text).toContain(
      'Экран summary: место other не стоит на экране',
    );
  });

  test('заметка вклада от кода экрана — не своего действия: дефект', async () => {
    class ForeignPlugNote extends SummaryScreenCode {
      override readonly actions: Partial<ActionSteps<Summary>> = {
        close: {
          done: () => ({
            to: SummaryScreenDef.at({}),
            note: {
              plug: TasksPlugDef,
              variant: 'completeAll',
              outcome: 'done',
              data: { open: 1 },
            },
          }),
        },
      };
    }
    const kit = new RuntimeKit(
      plugSceneCodes({ summary: new ForeignPlugNote() }),
    );
    const summary = await openSummary(kit);

    expect(
      await summary.act({ action: 'close', revision: 1, trace }),
    ).toMatchObject({ kind: 'refused', refusal: { code: 'SERVER_INTERNAL' } });
    expect(defectOf(kit)?.text).toContain('заметка не своего вклада');
  });
});

describe('Вклад в место экрана — отказ чтения (D-UI-247)', () => {
  /** Вклад, ответивший отказом чтения. */
  const refusing = (error: DomainError) =>
    new (class extends PlugCode<Tasks> {
      override async load(): Promise<PlugAnswer<Tasks>> {
        return err(error);
      }
    })();
  /** Вклад со сломанным кодом. */
  const broken = () =>
    new TasksWith(async () => {
      throw new Error('сломанный вклад');
    });

  /** Хозяин, который переживает отказ вклада: сводка без раздела. */
  const tolerant = (seen: string[] = []) =>
    new SummaryWith(async ({ plugs }) => {
      try {
        const show = await plugs.show(SectionSocketDef, 'tasks', {
          owner: SECTION_OWNER,
        });
        return { sections: show === undefined ? [] : [show] };
      } catch (fault) {
        if (!(fault instanceof PlugRefused)) throw fault;
        seen.push(fault.error.code);
        return { sections: [] };
      }
    });

  /** Записи об отказе и дефекте. */
  const failuresOf = (kit: RuntimeKit) =>
    kit.observer.records.filter(
      (entry) => entry.kind === 'refused' || entry.kind === 'defect',
    );

  test('хозяин ничего не сделал — экран отвечает этим отказом, в наблюдателе refused, не defect', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        tasks: refusing(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' }),
        ),
      }),
    );

    expect((await openSummary(kit)).view()).toMatchObject({
      status: 'refused',
      refusal: { code: 'SERVICE_UNAVAILABLE', caught: false },
    });
    expect(failuresOf(kit)).toEqual([
      expect.objectContaining({
        kind: 'refused',
        code: 'SERVICE_UNAVAILABLE',
        caught: false,
        plug: 'tasks',
      }),
    ]);
  });

  test('в записи — имя вклада и код, payload отказа нет', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        tasks: refusing(TaskErrors.NOT_FOUND.make({ taskId: TASK_A })),
      }),
    );

    await openSummary(kit);

    const [record] = failuresOf(kit);
    expect(Object.keys(record ?? {}).sort()).toEqual([
      'caught',
      'code',
      'instance',
      'kind',
      'node',
      'plug',
      'trace',
    ]);
    expect(JSON.stringify(record)).not.toContain(TASK_A);
  });

  test('отказ чтения самого экрана — запись без plug', async () => {
    class OwnRefusal extends SummaryScreenCode {
      override async load() {
        return err(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' }));
      }
    }
    const kit = new RuntimeKit(plugSceneCodes({ summary: new OwnRefusal() }));

    await openSummary(kit);

    const [record] = failuresOf(kit);
    expect(record?.kind).toBe('refused');
    expect(record).not.toHaveProperty('plug');
  });

  test('действие удалось, вклад при перечитывании отказал — stayed с заметкой, вид refused, два чтения, подписка снята', async () => {
    const reading = new (class extends PlugCode<Tasks> {
      override readonly commands = new TasksPlugCode().commands;

      override async load({
        read,
      }: PlugLoadContext<Tasks>): Promise<PlugAnswer<Tasks>> {
        const listed = await read(ListTasksUcDef, {});
        if (!listed.ok) return listed;
        const ids = listed.value
          .filter((task) => task.status === 'open')
          .map((task) => task.uuid);
        return { data: { open: ids.length, ids }, take: { count: ids.length } };
      }
    })();
    const kit = new RuntimeKit(plugSceneCodes({ tasks: reading }));
    kit.ucs.answer(CompleteTasksUcDef, () => {
      kit.ucs.answer(
        ListTasksUcDef,
        wire(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' })),
      );
      return ok({});
    });
    const summary = await openSummary(kit);
    expect(kit.refresh.watching()).toHaveLength(1);

    const outcome = await summary.act(COMPLETE_ALL);

    expect(outcome).toEqual({
      kind: 'stayed',
      revision: 2,
      note: 'Выполнено задач: 1',
    });
    expect(summary.view()).toMatchObject({
      status: 'refused',
      refusal: { code: 'SERVICE_UNAVAILABLE' },
    });
    expect(
      kit.ucs.names().filter((name) => name === ListTasksUcDef.name),
    ).toHaveLength(2);
    expect(kit.refresh.watching()).toEqual([]);
    expect(failuresOf(kit)).toEqual([
      expect.objectContaining({ kind: 'refused', plug: 'tasks' }),
    ]);
  });

  test('код из catches хозяина — отказ caught', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        tasks: refusing(TaskErrors.NOT_FOUND.make({ taskId: TASK_A })),
      }),
    );

    expect((await openSummary(kit)).view()).toMatchObject({
      status: 'refused',
      refusal: { code: TaskErrors.NOT_FOUND.code, caught: true },
    });
  });

  test('хозяин поймал PlugRefused — экран готов без раздела, записей об отказе и дефекте нет', async () => {
    const seen: string[] = [];
    const kit = new RuntimeKit(
      plugSceneCodes({
        summary: tolerant(seen),
        tasks: refusing(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' }),
        ),
      }),
    );

    const view = (await openSummary(kit)).view();

    expect(view.status).toBe('ready');
    expect(view.data).toEqual({ sections: [] });
    expect(seen).toEqual(['SERVICE_UNAVAILABLE']);
    expect(failuresOf(kit)).toEqual([]);
  });

  test.each([
    ['хозяин ничего не сделал', undefined],
    ['хозяин ловит PlugRefused', tolerant()],
  ])('бросок вклада остаётся дефектом — %s', async (_, summary) => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        ...(summary === undefined ? {} : { summary }),
        tasks: broken(),
      }),
    );

    expect((await openSummary(kit)).view()).toMatchObject({
      status: 'refused',
      refusal: { code: 'SERVER_INTERNAL' },
    });
    expect(failuresOf(kit).map((entry) => entry.kind)).toEqual(['defect']);
    expect(defectOf(kit)?.text).toContain('загрузка: бросок Error');
  });

  test('«дела нет» — раздела нет, записей об отказе и дефекте нет', async () => {
    const kit = new RuntimeKit(
      plugSceneCodes({ tasks: new TasksWith(async () => undefined) }),
    );

    expect((await openSummary(kit)).view().data).toEqual({ sections: [] });
    expect(failuresOf(kit)).toEqual([]);
  });
});

import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  ok,
  type SerializedResult,
} from 'dmg-core';
import {
  CompleteTaskUcDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  plugSceneCodes,
  SummaryScreenCode,
  SummaryScreenDef,
  TasksPlugCode,
  type TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import {
  RuntimeKit,
  refreshSignal,
  requestTrace,
  TASKS,
} from '../../testing/ui-runtime.fixture';
import {
  type PlugAnswer,
  PlugCode,
  type PlugLoadContext,
} from '../screen/plug-code';
import { PlugRefused } from '../screen/plug-refused';
import type { LoadContext } from '../screen/screen-code';
import type { ViewChange } from './outcome.types';
import type { ScreenInstance } from './screen-instance';

// Сигнал перечитывания, а чтение не ответило: прежний вид и подписка на
// месте, вид помечен `behind`, ядро перечитывает само несколько раз, затем
// ждёт сигнала или человека (`catchUp`).

const wire = (error: DomainError) => err(ErrorDef.serialize(error));
const SILENCE = wire(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }));
const CRASH = wire(CoreErrors.SERVER_INTERNAL.make());
const DENIED = wire(
  CoreErrors.ACCESS_DENIED.make({ rule: 'isOwner', denyMessage: 'Нет' }),
);
const signal = (n: number) =>
  refreshSignal(TaskEvents.created.name, `e-${n}`, `r-${n}`);

/** Вклад отдаёт отказ чтения, а не молчит о нём. */
class RefusingPlug extends PlugCode<typeof TasksPlugDef> {
  private readonly inner = new TasksPlugCode();
  override readonly commands = this.inner.commands;

  override async load(
    ctx: PlugLoadContext<typeof TasksPlugDef>,
  ): Promise<PlugAnswer<typeof TasksPlugDef>> {
    const listed = await ctx.read(ListTasksUcDef, {});
    return listed.ok ? this.inner.load(ctx) : err(listed.error);
  }
}

/** Хозяин, который переживает отказ вклада: сводка без раздела. */
class TolerantSummary extends SummaryScreenCode {
  override async load(ctx: LoadContext<typeof SummaryScreenDef>) {
    try {
      return await super.load(ctx);
    } catch (fault) {
      if (!(fault instanceof PlugRefused)) throw fault;
      return ok({ sections: [] });
    }
  }
}

const settle = async (instance: ScreenInstance) => {
  await instance.settled();
  await instance.settled();
};

/** Открытый список, изменения вида и сигнал с ожиданием. */
const sceneOf = async () => {
  const kit = new RuntimeKit();
  const list = await kit.openList();
  const changes: ViewChange[] = [];
  list.onChange((change) => changes.push(change));
  return {
    kit,
    list,
    changes,
    emit: async (n: number) => {
      kit.refresh.emit(signal(n));
      await settle(list);
    },
    /** Срок ближайшего повтора вышел; `false` — повтора нет. */
    tick: async () => {
      const ran = kit.clock.tick();
      await settle(list);
      return ran;
    },
  };
};

const throwing = (): SerializedResult<never> => {
  throw new Error('обрыв связи');
};

describe('Сигнал, а чтение не ответило', () => {
  test.each([
    ['SERVICE_UNAVAILABLE', SILENCE],
    ['SERVER_INTERNAL', CRASH],
    ['бросок', throwing],
  ])('%s: вид, ревизия и подписка прежние, вид помечен', async (_n, answer) => {
    const s = await sceneOf();
    const before = s.list.view();
    s.kit.ucs.answer(ListTasksUcDef, answer);

    await s.emit(1);

    expect(s.list.view()).toEqual({ ...before, behind: 'retrying' });
    expect(s.kit.refresh.watching()).toHaveLength(1);
    expect(s.changes).toEqual([{ cause: 'behind', revision: 1 }]);
    expect(s.kit.observer.kinds()).not.toContain('refreshed');
  });

  test('сервис поднялся, пришёл сигнал — вид свежий, пометки и повтора нет', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    await s.emit(1);
    s.kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));

    await s.emit(2);

    expect(s.list.view()).toMatchObject({ status: 'ready', revision: 2 });
    expect(s.list.view().behind).toBeUndefined();
    expect(s.kit.clock.waiting()).toEqual([]);
  });

  test('два сигнала подряд: одно изменение вида, один ожидающий повтор', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);

    await s.emit(1);
    await s.emit(2);

    expect(s.changes).toEqual([{ cause: 'behind', revision: 1 }]);
    expect(s.kit.clock.waiting()).toHaveLength(1);
  });

  test('сигнала больше нет: повтор догоняет со следом того же события', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    await s.emit(1);
    s.kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));

    await s.tick();

    expect(s.list.view().behind).toBeUndefined();
    expect(s.list.view().revision).toBe(2);
    expect(s.kit.ucs.calls.at(-1)).toMatchObject({ eventId: 'e-1' });
    expect(s.changes.map((c) => c.cause)).toEqual(['behind', 'refreshed']);
  });

  test('повторы конечны: затем waiting, подписка жива, catchUp догоняет', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    await s.emit(1);
    let ticks = 0;
    while (await s.tick()) ticks += 1;

    expect(ticks).toBe(3);
    expect(s.list.view().behind).toBe('waiting');
    expect(s.kit.refresh.watching()).toHaveLength(1);
    expect(s.changes.map((c) => c.cause)).toEqual(['behind', 'behind']);

    s.kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));
    await s.list.catchUp();
    expect(s.list.view().behind).toBeUndefined();
  });

  test('определённый отказ встаёт вместо экрана — и после молчания тоже', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    await s.emit(1);
    s.kit.ucs.answer(ListTasksUcDef, DENIED);

    await s.emit(2);

    expect(s.list.view().status).toBe('refused');
    expect(s.list.view().behind).toBeUndefined();
    expect(s.kit.refresh.watching()).toEqual([]);
    expect(s.kit.clock.waiting()).toEqual([]);
  });

  test('закрыт во время чтения — ни пометки, ни повтора, ни изменения', async () => {
    const s = await sceneOf();
    const release = s.kit.ucs.hold(ListTasksUcDef);
    s.kit.refresh.emit(signal(1));
    await Bun.sleep(0);

    s.list.close();
    release(SILENCE);
    await settle(s.list);

    expect(s.changes).toEqual([]);
    expect(s.kit.clock.waiting()).toEqual([]);
  });

  test('закрыт до срока повтора — чтения нет', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    await s.emit(1);

    s.list.close();

    expect(s.kit.clock.waiting()).toEqual([]);
  });

  /** Сводка, вклад которой отвечает отказом чтения; `summary` — код хозяина. */
  const plugScene = async (summary?: SummaryScreenCode) => {
    const kit = new RuntimeKit(
      plugSceneCodes({
        ...(summary === undefined ? {} : { summary }),
        tasks: new RefusingPlug(),
      }),
    );
    const screen = await kit.runtime.open(
      SummaryScreenDef.at({}),
      RuntimeKit.options(),
    );
    const before = screen.view();
    kit.ucs.answer(ListTasksUcDef, SILENCE);
    kit.refresh.emit(signal(1));
    await settle(screen);
    return { kit, screen, before };
  };

  test('молчит вклад, хозяин не поймал — вид хозяина прежний, подписка жива', async () => {
    const { kit, screen, before } = await plugScene();

    expect(before.data).toMatchObject({ sections: [{ plug: 'tasks' }] });
    expect(screen.view()).toEqual({ ...before, behind: 'retrying' });
    expect(kit.refresh.watching()).toHaveLength(1);
  });

  test('молчит вклад, хозяин поймал — это его ответ: экран готов без раздела, пометки нет', async () => {
    const { kit, screen } = await plugScene(new TolerantSummary());

    expect(screen.view()).toMatchObject({
      status: 'ready',
      revision: 2,
      data: { sections: [] },
    });
    expect(screen.view().behind).toBeUndefined();
    expect(kit.clock.waiting()).toEqual([]);
  });

  test('действие на несвежем виде: ревизия прежняя, действие идёт, свежее чтение снимает пометку', async () => {
    const kit = new RuntimeKit();
    const card = await kit.openCard();
    kit.ucs.answer(ListTasksUcDef, SILENCE);
    kit.refresh.emit(signal(1));
    await settle(card);
    kit.ucs.answer(CompleteTaskUcDef, ok({}));
    kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));

    const outcome = await card.act({
      action: 'complete',
      revision: 1,
      trace: requestTrace('r-act'),
    });

    expect(outcome).toEqual({ kind: 'stayed', revision: 2 });
    expect(card.view().behind).toBeUndefined();
    expect(kit.clock.waiting()).toEqual([]);
  });

  test('подъём из снимка читает заново: пометки нет', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    await s.emit(1);
    s.kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));

    const restored = await s.kit.runtime.restore(
      s.list.snapshot(),
      RuntimeKit.options(),
    );

    expect(restored.ok && restored.value.view().behind).toBeUndefined();
    expect(restored.ok && restored.value.view().revision).toBe(2);
  });
});

/** Список, чтение которого по сигналу `e-1` промолчало. */
const silentScene = async () => {
  const s = await sceneOf();
  s.kit.ucs.answer(ListTasksUcDef, SILENCE);
  await s.emit(1);
  return s;
};

const reads = (kit: RuntimeKit) =>
  kit.ucs.names().filter((name) => name === ListTasksUcDef.name).length;

/** Повтор по сроку, чтение которого ждёт `release`. */
const retrying = async () => {
  const s = await silentScene();
  const release = s.kit.ucs.hold(ListTasksUcDef);
  s.kit.clock.tick();
  await Bun.sleep(0);
  return { ...s, release };
};

describe('Сигнал, а чтение не ответило — события и повторы', () => {
  test('бросок оставляет запись defect', async () => {
    const s = await sceneOf();
    s.kit.ucs.answer(ListTasksUcDef, throwing);

    await s.emit(1);

    expect(s.kit.observer.kinds()).toContain('defect');
  });

  test('новое событие читает сразу, срок и счёт повторов прежние', async () => {
    const s = await silentScene();
    await s.tick();
    const before = reads(s.kit);

    await s.emit(2);

    expect(reads(s.kit)).toBe(before + 1);
    expect(s.kit.clock.waiting()).toEqual([10_000]);
    await s.tick();
    expect(s.kit.ucs.calls.at(-1)).toMatchObject({ eventId: 'e-2' });
    expect(s.kit.clock.waiting()).toEqual([60_000]);
  });

  test('поток разных событий не откладывает «waiting»: по чтению на событие, срок один', async () => {
    const s = await silentScene();
    const before = reads(s.kit);
    let events = 1;
    while (s.list.view().behind === 'retrying' && events < 10) {
      events += 1;
      await s.emit(events);
      expect(s.kit.clock.waiting()).toHaveLength(1);
      await s.tick();
    }

    expect(s.list.view().behind).toBe('waiting');
    expect(reads(s.kit)).toBe(before + 3 + 3);
    expect(s.changes).toEqual([
      { cause: 'behind', revision: 1 },
      { cause: 'behind', revision: 1 },
    ]);
  });

  test('дубль того же события не добавляет повтора и счёт не начинает', async () => {
    const s = await silentScene();
    await s.tick();

    await s.emit(1);

    expect(s.kit.clock.waiting()).toEqual([10_000]);
    expect(s.changes).toEqual([{ cause: 'behind', revision: 1 }]);
  });

  test('после конца повторов событие читает сразу и оставляет «waiting»', async () => {
    const s = await silentScene();
    while (await s.tick()) {
      // повторы кончаются сами
    }
    const before = reads(s.kit);
    const changes = s.changes.length;

    await s.emit(1);
    await s.emit(2);

    expect(reads(s.kit)).toBe(before + 2);
    expect(s.list.view().behind).toBe('waiting');
    expect(s.kit.clock.waiting()).toEqual([]);
    expect(s.changes).toHaveLength(changes);
  });

  test.each([
    ['удачное чтение', ok([...TASKS])],
    ['определённый отказ', DENIED],
  ])('%s сбрасывает счёт молчания', async (name, answer) => {
    const s = await silentScene();
    await s.tick();
    s.kit.ucs.answer(ListTasksUcDef, answer);
    await s.emit(2);
    expect(s.kit.clock.waiting()).toEqual([]);
    // После отказа экран подписку снял: молчание начинается только заново.
    if (name === 'определённый отказ') return;
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);

    await s.emit(3);

    expect(s.kit.clock.waiting()).toEqual([2_000]);
  });

  /** Карточка, промолчавшая на `e-1`: у неё есть действие с UC. */
  const silentCard = async () => {
    const kit = new RuntimeKit();
    const card = await kit.openCard();
    kit.ucs.answer(ListTasksUcDef, SILENCE);
    kit.refresh.emit(signal(1));
    await settle(card);
    const complete = () =>
      card.act({
        action: 'complete',
        revision: 1,
        trace: requestTrace('r-act'),
      });
    return { kit, card, complete };
  };

  test('повтор за действием не вытесняет более новый сигнал', async () => {
    const { kit, card, complete } = await silentCard();
    const release = kit.ucs.hold(CompleteTaskUcDef);
    const act = complete();
    kit.refresh.emit(signal(2));
    kit.clock.tick();
    kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));
    release(ok({}));
    await act;
    await settle(card);

    expect(kit.ucs.calls.at(-1)).toMatchObject({ eventId: 'e-2' });
  });

  test('определённый отказ на повторе встаёт вместо экрана', async () => {
    const s = await silentScene();
    s.kit.ucs.answer(ListTasksUcDef, DENIED);

    await s.tick();

    expect(s.list.view().status).toBe('refused');
    expect(s.kit.refresh.watching()).toEqual([]);
    expect(s.kit.clock.waiting()).toEqual([]);
  });

  test('закрыт во время повтора — ни изменения, ни следующего срока', async () => {
    const s = await retrying();

    s.list.close();
    s.release(SILENCE);
    await settle(s.list);

    expect(s.changes).toHaveLength(1);
    expect(s.kit.clock.waiting()).toEqual([]);
  });

  test.each([
    ['ответил', ok([...TASKS]), undefined],
    ['промолчал', SILENCE, 'retrying'],
  ] as const)(
    'catchUp, пока идёт повтор (%s), ждёт его и второй раз не читает',
    async (_name, answer, behind) => {
      const s = await retrying();
      const before = reads(s.kit);

      const caught = s.list.catchUp();
      s.release(answer);
      await caught;
      await settle(s.list);

      expect(reads(s.kit)).toBe(before);
      expect(s.list.view().behind).toBe(behind);
    },
  );

  test('catchUp попытку не тратит, свежему виду делать нечего', async () => {
    const s = await silentScene();

    await s.list.catchUp();
    expect(s.kit.clock.waiting()).toEqual([2_000]);

    s.kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));
    await s.list.catchUp();
    const before = reads(s.kit);
    await s.list.catchUp();
    expect(reads(s.kit)).toBe(before);
  });

  test('действие, поставленное во время повтора, исполняется после него', async () => {
    const { kit, card, complete } = await silentCard();
    const release = kit.ucs.hold(ListTasksUcDef);
    kit.clock.tick();
    await Bun.sleep(0);
    kit.ucs.answer(CompleteTaskUcDef, ok({}));

    const act = complete();
    kit.ucs.answer(ListTasksUcDef, ok([...TASKS]));
    release(SILENCE);

    expect(await act).toEqual({ kind: 'stayed', revision: 2 });
    expect(card.view().behind).toBeUndefined();
    expect(kit.clock.waiting()).toEqual([]);
  });

  test('снимок пометки не несёт', async () => {
    const s = await silentScene();

    expect(Object.keys(s.list.snapshot())).toEqual([
      'address',
      'state',
      'revision',
    ]);
  });
});

describe('Много экранов после аварии', () => {
  const SCREENS = 40;

  test('сроки повторов расходятся в пределах ±20 %, на экран одно чтение за попытку', async () => {
    const kit = new RuntimeKit();
    let drawn = 0;
    kit.random = () => (drawn++ % SCREENS) / SCREENS;
    const screens = await Promise.all(
      Array.from({ length: SCREENS }, () => kit.openList()),
    );
    const settled = async () => {
      for (const screen of screens) await settle(screen);
    };
    kit.ucs.answer(ListTasksUcDef, SILENCE);
    let before = reads(kit);

    kit.refresh.emit(signal(1));
    await settled();

    for (const base of [2_000, 10_000, 60_000]) {
      expect(reads(kit) - before).toBe(SCREENS);
      const waits = kit.clock.waiting();
      expect(waits).toHaveLength(SCREENS);
      expect(new Set(waits).size).toBe(SCREENS);
      expect(Math.min(...waits)).toBe(base * 0.8);
      expect(Math.max(...waits)).toBeGreaterThan(base * 1.15);
      expect(Math.max(...waits)).toBeLessThanOrEqual(base * 1.2);
      before = reads(kit);
      for (let n = 0; n < SCREENS; n += 1) kit.clock.tick();
      await settled();
    }

    expect(reads(kit) - before).toBe(SCREENS);
    expect(kit.clock.waiting()).toEqual([]);
    expect(screens.map((screen) => screen.view().behind)).toEqual(
      screens.map(() => 'waiting'),
    );
  });
});

describe('Дело исполнено, а перечитать экран не вышло', () => {
  /** Карточка, чьё чтение после дела отвечает `answer`. */
  const actedOn = async (
    answer: SerializedResult<never>,
    keepsView?: { readonly keepsView: true },
  ) => {
    const kit = new RuntimeKit();
    const card = await kit.openCard();
    const before = card.view();
    kit.ucs.answer(CompleteTaskUcDef, () => {
      kit.ucs.answer(ListTasksUcDef, answer);
      return ok({});
    });
    const outcome = await card.act({
      action: 'complete',
      revision: 1,
      ...keepsView,
      trace: requestTrace('r-act'),
    });
    return { kit, card, before, outcome };
  };

  test('keepsView: вид и ревизия прежние, помечены, подписка жива, повтор назначен', async () => {
    const s = await actedOn(SILENCE, { keepsView: true });

    expect(s.outcome).toEqual({ kind: 'stayed', revision: 1 });
    expect(s.card.view()).toEqual({ ...s.before, behind: 'retrying' });
    expect(s.kit.refresh.watching()).toHaveLength(1);
    expect(s.kit.clock.waiting()).toHaveLength(1);
  });

  test('без keepsView — вид в отказе, как прежде', async () => {
    const s = await actedOn(SILENCE);

    expect(s.outcome).toEqual({ kind: 'stayed', revision: 2 });
    expect(s.card.view().status).toBe('refused');
  });

  test('экран закрыли посреди дела — повтор не назначается', async () => {
    const kit = new RuntimeKit();
    const card = await kit.openCard();
    kit.ucs.answer(CompleteTaskUcDef, () => {
      kit.ucs.answer(ListTasksUcDef, SILENCE);
      card.close();
      return ok({});
    });

    await card.act({
      action: 'complete',
      revision: 1,
      keepsView: true,
      trace: requestTrace('r-act'),
    });

    expect(kit.clock.waiting()).toEqual([]);
  });

  test('keepsView прикрывает только молчание: определённый отказ встаёт вместо вида', async () => {
    const s = await actedOn(DENIED, { keepsView: true });

    expect(s.card.view().status).toBe('refused');
  });
});

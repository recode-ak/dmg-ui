import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  ok,
  type Result,
} from 'dmg-core';
import {
  CompleteTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { SectionSocketDef } from '../../testing/ui-plug.fixture';
import {
  RuntimeKit,
  refreshSignal,
  requestTrace,
} from '../../testing/ui-runtime.fixture';
import { PlugDef } from '../manifest/plug-def';
import { PlugShow } from '../manifest/plug-show';
import { ScreenDef } from '../manifest/screen-def';
import type { DataOf } from '../manifest/screen-def.types';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import {
  type PlugAnswer,
  PlugCode,
  type PlugLoadContext,
} from '../screen/plug-code';
import { PlugRefused } from '../screen/plug-refused';
import { type LoadContext, ScreenCode } from '../screen/screen-code';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';
import type { ScreenInstance } from './screen-instance';

// Вклад на чужом экране обновляется сам (DISC-UI-106): подписку вклада
// ставит ядро до чтения вклада, снимает — по удачному чтению экрана.

const HostScreenDef = ScreenDef.define({
  name: 'host',
  label: 'Хозяин',
  description: 'Экран с разделами других модулей.',
  reads: [],
  data: v.object({ sections: v.array(PlugShow.schema(SectionSocketDef)) }),
  actions: {
    complete: {
      label: 'Выполнить',
      description: 'Своё решение экрана.',
      uc: CompleteTaskUcDef,
    },
  },
  sockets: [{ socket: SectionSocketDef, at: 'sections' }],
  examples: {},
});

const FirstPlugDef = PlugDef.define({
  name: 'first',
  label: 'Первый',
  description: 'Вклад, который обновляется сам.',
  socket: SectionSocketDef,
  key: 'first',
  reads: [ListTasksUcDef],
  refresh: [{ event: TaskEvents.created, params: { owner: 'ownerId' } }],
  data: v.object({}),
  texts: { title: 'Первый' },
  variants: {},
});

const SecondPlugDef = PlugDef.define({
  name: 'second',
  label: 'Второй',
  description: 'Второй вклад того же места.',
  socket: SectionSocketDef,
  key: 'second',
  reads: [ListTasksUcDef],
  refresh: [{ event: TaskEvents.created, params: { owner: 'ownerId' } }],
  data: v.object({}),
  texts: { title: 'Второй' },
  variants: {},
});

/** Вклад без `refresh`: подписки у него нет. */
const PlainPlugDef = PlugDef.define({
  name: 'plain',
  label: 'Обычный',
  description: 'Вклад без перечитывания.',
  socket: SectionSocketDef,
  key: 'plain',
  reads: [],
  data: v.object({}),
  texts: { title: 'Обычный' },
  variants: {},
});

type Host = typeof HostScreenDef;
type Ask = readonly [key: string, owner: string];

const FIRST = 'watchUi/consumer/first';
const SECOND = 'watchUi/consumer/second';

/** Спрашивает то, что назвал тест; `tolerant` — ловит отказ вклада. */
class HostCode extends ScreenCode<Host> {
  override readonly actions = {
    complete: {
      command: () => ({ taskId: crypto.randomUUID() }),
      done: () => HostScreenDef.at({}),
    },
  };
  asks: readonly Ask[] = [['first', 'u-1']];
  tolerant = false;
  loads = 0;

  override async load({
    plugs,
  }: LoadContext<Host>): Promise<Result<DataOf<Host>, DomainError>> {
    this.loads += 1;
    try {
      const shows = await Promise.all(
        this.asks.map(([key, owner]) =>
          plugs.show(SectionSocketDef, key, { owner }),
        ),
      );
      return ok({ sections: shows.filter((show) => show !== undefined) });
    } catch (fault) {
      if (!this.tolerant || !(fault instanceof PlugRefused)) throw fault;
      return ok({ sections: [] });
    }
  }
}

class FirstCode extends PlugCode<typeof FirstPlugDef> {
  override async load({
    read,
  }: PlugLoadContext<typeof FirstPlugDef>): Promise<
    PlugAnswer<typeof FirstPlugDef>
  > {
    const listed = await read(ListTasksUcDef, {});
    return listed.ok
      ? { data: {}, take: { count: listed.value.length } }
      : err(listed.error);
  }
}

/** Ждёт ворот теста; о чтениях докладывает `reads`. */
class SecondCode extends PlugCode<typeof SecondPlugDef> {
  gate: Promise<void> = Promise.resolve();

  override async load(): Promise<PlugAnswer<typeof SecondPlugDef>> {
    await this.gate;
    return { data: {}, take: { count: 1 } };
  }
}

class PlainCode extends PlugCode<typeof PlainPlugDef> {
  override async load(): Promise<PlugAnswer<typeof PlainPlugDef>> {
    return { data: {}, take: { count: 1 } };
  }
}

const HostUiModuleDef = UiModuleDef.define({
  name: 'host',
  label: 'Сервис',
  description: 'Экран с местом.',
  screens: [HostScreenDef],
  stories: [],
  sockets: [SectionSocketDef],
});
const ConsumerUiModuleDef = UiModuleDef.define({
  name: 'consumer',
  label: 'Потребитель',
  description: 'Вклады места.',
  screens: [],
  stories: [],
  plugs: [FirstPlugDef, SecondPlugDef, PlainPlugDef],
});
const WatchUiSetDef = UiSetDef.define({
  name: 'watchUi',
  label: 'Сцена перечитывания вклада',
  description: 'Экран и три вклада.',
  app: ExampleAppDef,
  modules: [HostUiModuleDef, ConsumerUiModuleDef],
});

const wire = (error: DomainError) => err(ErrorDef.serialize(error));
const SILENCE = wire(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }));
const DENIED = wire(
  CoreErrors.ACCESS_DENIED.make({ rule: 'isOwner', denyMessage: 'Нет' }),
);
const signal = (id: string) =>
  refreshSignal(TaskEvents.created.name, id, `r-${id}`);

const settle = async (instance: ScreenInstance) => {
  for (let i = 0; i < 4; i += 1) {
    await Bun.sleep(0);
    await instance.settled();
  }
};

const gateOf = () => {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { gate, open };
};

const sceneOf = (asks?: readonly Ask[]) => {
  const host = new HostCode();
  if (asks !== undefined) host.asks = asks;
  const second = new SecondCode();
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(WatchUiSetDef, [
      CodeLoaders.of(HostUiModuleDef, [
        CodeLoader.screen(HostScreenDef, async () => host),
      ]),
      CodeLoaders.of(ConsumerUiModuleDef, [
        CodeLoader.plug(FirstPlugDef, async () => new FirstCode()),
        CodeLoader.plug(SecondPlugDef, async () => second),
        CodeLoader.plug(PlainPlugDef, async () => new PlainCode()),
      ]),
    ]),
  );
  return {
    kit,
    host,
    second,
    open: () => kit.runtime.open(HostScreenDef.at({}), RuntimeKit.options()),
    watched: () =>
      kit.refresh
        .watchingPlugs()
        .map(({ plug, given }) => `${plug} ${JSON.stringify(given)}`),
  };
};

describe('Подписка вклада', () => {
  test('адрес экрана, id вклада и given; сигнал перечитывает экран', async () => {
    const s = sceneOf();
    const screen = await s.open();

    expect(s.kit.refresh.watchingPlugs()).toEqual([
      {
        host: screen.snapshot().address,
        plug: FIRST,
        given: { owner: 'u-1' },
      },
    ]);
    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    await settle(screen);

    expect(s.host.loads).toBe(2);
    expect(screen.view().revision).toBe(2);
  });

  test('вклад без refresh не подписан', async () => {
    const s = sceneOf([['plain', 'u-1']]);
    await s.open();
    expect(s.watched()).toEqual([]);
  });

  test('given не по схеме места: до порта не дошёл', async () => {
    const s = sceneOf([['first', 5 as unknown as string]]);
    const screen = await s.open();
    expect(screen.view().status).toBe('refused');
    expect(s.kit.refresh.plugLog).toEqual([]);
  });
});

describe('Подписка раньше загрузки', () => {
  test('событие между подпиской и концом первой загрузки — второе чтение', async () => {
    const s = sceneOf();
    const release = s.kit.ucs.hold(ListTasksUcDef);
    const opening = s.open();
    await Bun.sleep(0);

    expect(s.watched()).toHaveLength(1);
    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    release(ok([]));
    const screen = await opening;
    await settle(screen);

    expect(s.host.loads).toBe(2);
  });

  test('событие второго вклада, пока грузится первый, — второе чтение', async () => {
    const s = sceneOf([
      ['first', 'u-1'],
      ['second', 'u-1'],
    ]);
    const release = s.kit.ucs.hold(ListTasksUcDef);
    const opening = s.open();
    await Bun.sleep(0);

    s.kit.refresh.emitPlug(SECOND, signal('e-1'));
    release(ok([]));
    await settle(await opening);

    expect(s.host.loads).toBe(2);
  });

  test('событие, пока идёт перечитывание, — ещё одно чтение', async () => {
    const s = sceneOf([['second', 'u-1']]);
    const screen = await s.open();
    const { gate, open } = gateOf();
    s.second.gate = gate;
    s.kit.refresh.emitPlug(SECOND, signal('e-1'));
    await Bun.sleep(0);

    s.kit.refresh.emitPlug(SECOND, signal('e-2'));
    open();
    await settle(screen);

    expect(s.host.loads).toBe(3);
  });
});

describe('Что спросил экран, то и подписано', () => {
  test('вклад больше не спрошен — подписка снята; прежний given — повторно не ушло', async () => {
    const s = sceneOf([
      ['first', 'u-1'],
      ['second', 'u-1'],
    ]);
    const screen = await s.open();
    s.host.asks = [['first', 'u-1']];

    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    await settle(screen);

    expect(s.kit.refresh.plugLog).toEqual([
      `+${FIRST} {"owner":"u-1"}`,
      `+${SECOND} {"owner":"u-1"}`,
      `-${SECOND} {"owner":"u-1"}`,
    ]);
  });

  test('дважды спрошен с тем же given — подписка одна', async () => {
    const s = sceneOf([
      ['first', 'u-1'],
      ['first', 'u-1'],
    ]);
    await s.open();
    expect(s.watched()).toHaveLength(1);
  });

  test('смена given: новая подписка — до снятия старой, событие нового не теряется', async () => {
    const s = sceneOf([['second', 'u-1']]);
    const screen = await s.open();
    s.host.asks = [['second', 'u-2']];
    const { gate, open } = gateOf();
    s.second.gate = gate;
    s.kit.refresh.emitPlug(SECOND, signal('e-1'));
    await Bun.sleep(0);

    expect(s.watched()).toEqual([
      `${SECOND} {"owner":"u-1"}`,
      `${SECOND} {"owner":"u-2"}`,
    ]);
    // Событие во время чтения с новым given.
    s.kit.refresh.emitPlug(SECOND, signal('e-2'));
    open();
    await settle(screen);

    expect(s.host.loads).toBe(3);
    expect(s.watched()).toEqual([`${SECOND} {"owner":"u-2"}`]);
  });

  test('показ, спрошенный после конца загрузки, подписки не оставляет', async () => {
    const s = sceneOf();
    const late = gateOf();
    s.host.load = async ({ plugs }) => {
      void late.gate.then(() =>
        plugs.show(SectionSocketDef, 'second', { owner: 'u-1' }),
      );
      return ok({ sections: [] });
    };
    await s.open();
    late.open();
    await Bun.sleep(0);

    expect(s.watched()).toEqual([]);
  });
});

describe('Вклад отказал при перечитывании', () => {
  const failed = async (answer: typeof SILENCE, tolerant = false) => {
    const s = sceneOf();
    s.host.tolerant = tolerant;
    const screen = await s.open();
    s.kit.ucs.answer(ListTasksUcDef, answer);
    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    await settle(screen);
    return { ...s, screen };
  };

  test('отказ пойман — подписка жива, событие перечитывает', async () => {
    const s = await failed(DENIED, true);
    expect(s.screen.view()).toMatchObject({ status: 'ready', revision: 2 });
    expect(s.watched()).toHaveLength(1);

    s.kit.ucs.answer(ListTasksUcDef, ok([]));
    s.kit.refresh.emitPlug(FIRST, signal('e-2'));
    await settle(s.screen);

    expect(s.screen.view().data).toMatchObject({
      sections: [{ plug: 'first' }],
    });
  });

  test('молчание — вид прежний, обе подписки на месте, повтор догоняет', async () => {
    const s = await failed(SILENCE);
    expect(s.screen.view()).toMatchObject({
      status: 'ready',
      revision: 1,
      behind: 'retrying',
    });
    expect(s.watched()).toHaveLength(1);
    expect(s.kit.refresh.watching()).toHaveLength(1);

    s.kit.ucs.answer(ListTasksUcDef, ok([]));
    s.kit.clock.tick();
    await settle(s.screen);

    expect(s.screen.view().behind).toBeUndefined();
    expect(s.kit.refresh.plugLog).toHaveLength(1);
  });

  test('молчание со сменой given: до удачного чтения живут обе, после — новая', async () => {
    const s = sceneOf();
    const screen = await s.open();
    s.host.asks = [['first', 'u-2']];
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    await settle(screen);
    expect(s.watched()).toHaveLength(2);

    s.kit.ucs.answer(ListTasksUcDef, ok([]));
    await screen.catchUp();

    expect(s.watched()).toEqual([`${FIRST} {"owner":"u-2"}`]);
  });

  test('given разный в каждом чтении: подписок — по одной на попытку, после удачи — одна', async () => {
    const s = sceneOf();
    const screen = await s.open();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    let given = 2;
    s.host.asks = [['first', `u-${given}`]];
    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    await settle(screen);
    for (;;) {
      given += 1;
      s.host.asks = [['first', `u-${given}`]];
      if (!s.kit.clock.tick()) break;
      await settle(screen);
    }
    // Первая загрузка, чтение по событию и три повтора.
    expect(s.watched()).toHaveLength(5);

    s.kit.ucs.answer(ListTasksUcDef, ok([]));
    await screen.catchUp();

    expect(s.watched()).toEqual([`${FIRST} {"owner":"u-${given}"}`]);
  });

  test('повторы кончились — подписка жива, событие читает', async () => {
    const s = await failed(SILENCE);
    while (s.kit.clock.tick()) await settle(s.screen);
    expect(s.screen.view().behind).toBe('waiting');
    expect(s.watched()).toHaveLength(1);

    s.kit.ucs.answer(ListTasksUcDef, ok([]));
    s.kit.refresh.emitPlug(FIRST, signal('e-2'));
    await settle(s.screen);
    expect(s.screen.view().behind).toBeUndefined();
  });

  test('определённый отказ — экран в отказе, подписок нет', async () => {
    const s = await failed(DENIED);
    expect(s.screen.view().status).toBe('refused');
    expect(s.watched()).toEqual([]);
    expect(s.kit.refresh.watching()).toEqual([]);
  });

  test('отказ первой загрузки, закрытие, закрытие посреди чтения — подписок нет', async () => {
    const refused = sceneOf();
    refused.kit.ucs.answer(ListTasksUcDef, DENIED);
    await refused.open();
    expect(refused.watched()).toEqual([]);

    const closed = sceneOf();
    (await closed.open()).close();
    expect(closed.watched()).toEqual([]);

    const amid = sceneOf([['second', 'u-1']]);
    const screen = await amid.open();
    const { gate, open } = gateOf();
    amid.second.gate = gate;
    amid.host.asks = [['second', 'u-2']];
    amid.kit.refresh.emitPlug(SECOND, signal('e-1'));
    await Bun.sleep(0);
    screen.close();
    open();
    await settle(screen);
    expect(amid.watched()).toEqual([]);
  });
});

describe('Экран закрыт, пока действие в пути', () => {
  test('действие осталось на экране и перечитало — подписка вклада не встаёт', async () => {
    const s = sceneOf();
    const screen = await s.open();
    const release = s.kit.ucs.hold(CompleteTaskUcDef);
    const act = screen.act({
      action: 'complete',
      input: {},
      revision: 1,
      confirmed: true,
      trace: requestTrace('r-1'),
    });
    await Bun.sleep(0);
    screen.close();

    release(ok({}));
    expect((await act).kind).toBe('stayed');

    expect(s.watched()).toEqual([]);
  });
});

describe('Одно событие — одно чтение', () => {
  /** Чтение по `e-A` идёт и ждёт `open`. */
  const reading = async () => {
    const s = sceneOf([['second', 'u-1']]);
    const screen = await s.open();
    const { gate, open } = gateOf();
    s.second.gate = gate;
    s.kit.refresh.emitPlug(SECOND, signal('e-A'));
    await Bun.sleep(0);
    return {
      ...s,
      screen,
      send: (id: string) => s.kit.refresh.emitPlug(SECOND, signal(id)),
      finish: async () => {
        open();
        await settle(screen);
      },
    };
  };

  test('второй сигнал того же события — посреди чтения и после него', async () => {
    const s = await reading();
    s.send('e-A');
    await s.finish();
    expect(s.host.loads).toBe(2);

    s.send('e-A');
    await settle(s.screen);
    expect(s.host.loads).toBe(2);
  });

  test('другое событие посреди чтения — второе чтение', async () => {
    const s = await reading();
    s.send('e-B');
    await s.finish();
    expect(s.host.loads).toBe(3);
  });

  test('другое событие, затем повтор первого: другое не потеряно', async () => {
    const s = await reading();
    s.send('e-B');
    s.send('e-A');
    await s.finish();
    expect(s.host.loads).toBe(3);
  });

  test('первое чтение промолчало — второй сигнал того же события читает снова', async () => {
    const s = sceneOf();
    const screen = await s.open();
    s.kit.ucs.answer(ListTasksUcDef, SILENCE);
    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    await settle(screen);
    s.kit.ucs.answer(ListTasksUcDef, ok([]));

    s.kit.refresh.emitPlug(FIRST, signal('e-1'));
    await settle(screen);

    expect(s.host.loads).toBe(3);
    expect(screen.view().behind).toBeUndefined();
  });

  test('своё действие вызвало событие: чтение действия и одно по событию', async () => {
    const s = sceneOf();
    const screen = await s.open();
    s.kit.ucs.answer(CompleteTaskUcDef, () => {
      s.kit.refresh.emit(signal('e-own'));
      return ok({});
    });
    const outcome = await screen.act({
      action: 'complete',
      revision: 1,
      trace: requestTrace('r-act'),
    });
    await settle(screen);

    expect(outcome.kind).toBe('stayed');
    // Открытие, чтение действия, одно чтение на две подписки.
    expect(s.host.loads).toBe(3);
  });
});

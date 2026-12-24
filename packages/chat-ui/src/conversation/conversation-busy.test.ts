import { describe, expect, jest, test } from 'bun:test';
import { type DomainError, err, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { LimitedMessenger } from '../messenger/limited-messenger';
import type { Delivery, MessengerPort } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';

// Индикатор «ответ готовится»: пока сигнал обрабатывается дольше секунды,
// порт получает `busy`, затем каждые 4 с до конца обработки. Таймер —
// подставной `after`, долгое действие — загрузка экрана, которую держит тест.

const HomeScreenDef = ScreenDef.define({
  name: 'home',
  label: 'Дом',
  description: 'Экран с долгой загрузкой.',
  reads: [],
  data: v.object({}),
  actions: {},
});

/** Загрузка экрана, которую держит тест: дошла, отпустить или сорвать. */
type Held = {
  readonly reached: Promise<void>;
  readonly release: () => void;
};

class World {
  private gates: { reached: () => void; open: Promise<void> }[] = [];

  /** Следующая загрузка ждёт `release`; загрузки без `hold` идут сразу. */
  hold(): Held {
    const reached = Promise.withResolvers<void>();
    const open = Promise.withResolvers<void>();
    this.gates.push({ reached: reached.resolve, open: open.promise });
    return { reached: reached.promise, release: () => open.resolve() };
  }

  async loaded(): Promise<void> {
    const gate = this.gates.shift();
    gate?.reached();
    await gate?.open;
  }
}

class HomeCode extends ScreenCode<typeof HomeScreenDef> {
  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    await this.world.loaded();
    return ok({});
  }
}

const HomeUiModuleDef = UiModuleDef.define({
  name: 'home',
  label: 'Дом',
  description: 'Экран с долгой загрузкой.',
  screens: [HomeScreenDef],
  stories: [],
});

const HomeSetDef = UiSetDef.define({
  name: 'homeUi',
  label: 'Набор дома',
  description: 'Локальный экран долгой загрузки.',
  app: ExampleAppDef,
  modules: [HomeUiModuleDef],
});

const HomeAppDef = UiAppDef.define({
  name: 'homeDialog',
  label: 'Дом в диалоге',
  description: 'Приложение UI локального экрана.',
  set: HomeSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Дом',
      description: 'Экран с загрузкой.',
      address: HomeScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(HomeSetDef, [
  ChatViews.of(HomeUiModuleDef, [
    ScreenPresenter.for(HomeScreenDef, () => 'Дом'),
  ]),
]);

/** Подставной `after`: срабатывает только по `fire` теста. */
class Timers {
  readonly scheduled: {
    readonly ms: number;
    readonly run: () => void;
    state: 'waiting' | 'fired' | 'cancelled';
  }[] = [];

  readonly after = (ms: number, run: () => void): (() => void) => {
    const timer = { ms, run, state: 'waiting' as const };
    const entry: (typeof this.scheduled)[number] = timer;
    this.scheduled.push(entry);
    return () => {
      if (entry.state === 'waiting') entry.state = 'cancelled';
    };
  };

  waiting(): number[] {
    return this.scheduled
      .filter((timer) => timer.state === 'waiting')
      .map((timer) => timer.ms);
  }

  /** Подошёл срок ближайшего ждущего вызова. */
  fire(): void {
    const timer = this.scheduled.find((entry) => entry.state === 'waiting');
    if (timer === undefined) throw new Error('ждущих вызовов нет');
    timer.state = 'fired';
    timer.run();
  }
}

const PEER = 'peer-a';

/** Подставной мессенджер, умеющий показывать «ответ готовится». */
const busying = () =>
  new MemoryMessenger({
    capabilities: MemoryMessenger.editing().capabilities,
    busy: true,
  });

/** Текст броска порта: в лог идти не должен. */
const SECRET = 'секретный текст броска';

/** Порт двойника с другим `busy`. */
const withBusy = (
  inner: MemoryMessenger,
  busy: NonNullable<MessengerPort['busy']>,
): MessengerPort => ({
  capabilities: inner.capabilities,
  show: (...args) => inner.show(...args),
  update: (...args) => inner.update(...args),
  retire: (...args) => inner.retire(...args),
  answer: (...args) => inner.answer(...args),
  notify: (...args) => inner.notify(...args),
  busy,
});

/** Беседа за стражем лимитов на подставном таймере. */
const sceneOf = (
  port?: (memory: MemoryMessenger) => MessengerPort,
  after: 'fake' | 'environment' = 'fake',
) => {
  const memory = busying();
  const world = new World();
  const timers = new Timers();
  const logger = new MemoryLogger();
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(HomeSetDef, [
      CodeLoaders.of(HomeUiModuleDef, [
        CodeLoader.screen(HomeScreenDef, async () => new HomeCode(world)),
      ]),
    ]),
  );
  let requests = 0;
  let ids = 0;
  const conversation = new Conversation({
    app: HomeAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views,
    messenger: new LimitedMessenger({
      port: port?.(memory) ?? memory,
      logger,
    }),
    logger,
    peer: PEER,
    person: testUuid(1),
    home: 'start',
    epochs: () => 'ep001',
    ...(after === 'fake' ? { after: timers.after } : {}),
  });
  const enter = () => {
    ids += 1;
    return conversation.receive({
      kind: 'enter',
      entry: 'start',
      id: `s-${ids}`,
      peer: PEER,
      sender: 'sender-a',
    });
  };
  return { conversation, memory, world, timers, logger, enter };
};

describe('Conversation — «ответ готовится»', () => {
  test('ответ до секунды — busy не звался, отложенный вызов отменён', async () => {
    const { enter, memory, timers } = sceneOf();

    await enter();

    expect(memory.busied).toEqual([]);
    expect(timers.scheduled.map(({ ms, state }) => [ms, state])).toEqual([
      [1000, 'cancelled'],
    ]);
  });

  test('секунда, ещё 4 с и ещё 4 с — три вызова; после ответа новых нет', async () => {
    const { enter, memory, timers, world } = sceneOf();
    const held = world.hold();
    const answered = enter();
    await held.reached;

    expect(timers.waiting()).toEqual([1000]);
    expect(memory.busied).toEqual([]);
    timers.fire();
    expect(memory.busied).toEqual([PEER]);
    expect(timers.waiting()).toEqual([4000]);
    await Bun.sleep(0);
    timers.fire();
    await Bun.sleep(0);
    timers.fire();
    expect(memory.busied).toEqual([PEER, PEER, PEER]);

    held.release();
    await answered;

    expect(timers.waiting()).toEqual([]);
    expect(memory.busied).toHaveLength(3);
    expect(memory.chat(PEER).map((line) => line.message.kind)).toHaveLength(1);
  });

  test('второй сигнал ждёт в очереди — его секунда идёт от начала его обработки', async () => {
    const { enter, timers, world } = sceneOf();
    const first = world.hold();
    const second = world.hold();
    const one = enter();
    const two = enter();
    await first.reached;

    expect(timers.scheduled).toHaveLength(1);

    first.release();
    await one;
    await second.reached;

    expect(timers.scheduled.map(({ ms, state }) => [ms, state])).toEqual([
      [1000, 'cancelled'],
      [1000, 'waiting'],
    ]);
    second.release();
    await two;
  });

  test('обработка бросила — busy смолкает', async () => {
    const { enter, memory, timers, world } = sceneOf((inner) => ({
      ...withBusy(inner, async (peer) => inner.busy?.(peer) ?? ok()),
      show: async () => {
        throw new Error('порт сломан');
      },
    }));
    const held = world.hold();
    const answered = enter();
    await held.reached;
    timers.fire();

    held.release();

    await expect(answered).rejects.toThrow('порт сломан');
    expect(timers.waiting()).toEqual([]);
    expect(memory.busied).toEqual([PEER]);
  });

  test.each([
    [
      'не доставлен',
      async () => err({ reason: 'unavailable' as const }),
      CONVERSATION_TEXTS.undelivered,
      { operation: 'busy', reason: 'unavailable' },
    ],
    [
      'отклонил',
      async () => {
        throw new TypeError(SECRET);
      },
      CONVERSATION_TEXTS.defect,
      { operation: 'busy', name: 'TypeError' },
    ],
    [
      'бросил сразу',
      () => {
        throw new TypeError(SECRET);
      },
      CONVERSATION_TEXTS.defect,
      { operation: 'busy', name: 'TypeError' },
    ],
  ])(
    'busy %s — одна запись, в этой обработке повтора нет, ответ пришёл',
    async (_, fail, text, meta) => {
      let calls = 0;
      const { enter, memory, timers, world, logger } = sceneOf((inner) =>
        withBusy(inner, () => {
          calls += 1;
          return fail();
        }),
      );
      const held = world.hold();
      const answered = enter();
      await held.reached;

      timers.fire();
      await Bun.sleep(0);

      expect(timers.waiting()).toEqual([]);
      held.release();
      await answered;
      expect(calls).toBe(1);
      expect(memory.chat(PEER)).toHaveLength(1);
      expect(
        logger.records.map((record) => [record.message, record.meta]),
      ).toEqual([[text, { messenger: memory.capabilities.name, ...meta }]]);
      expect(JSON.stringify(logger.records)).not.toContain(SECRET);

      const next = world.hold();
      const again = enter();
      await next.reached;
      timers.fire();
      expect(calls).toBe(2);
      next.release();
      await again;
    },
  );

  test('busy завис — такты пропущены, ответ пришёл; отпущен — зовётся снова', async () => {
    const waiting: (() => void)[] = [];
    const { enter, memory, timers, world, logger } = sceneOf((inner) =>
      withBusy(inner, () => {
        const call = Promise.withResolvers<Delivery<void>>();
        waiting.push(() => call.resolve(ok()));
        return call.promise;
      }),
    );
    const held = world.hold();
    const answered = enter();
    await held.reached;

    timers.fire();
    timers.fire();
    timers.fire();

    expect(waiting).toHaveLength(1);
    expect(timers.waiting()).toEqual([4000]);
    waiting[0]?.();
    await Bun.sleep(0);
    timers.fire();
    expect(waiting).toHaveLength(2);

    held.release();
    await answered;
    expect(memory.chat(PEER)).toHaveLength(1);
    expect(logger.records).toEqual([]);
  });

  test('порт без busy — отложенный вызов не заводится', async () => {
    const { enter, timers, memory } = sceneOf((inner) => ({
      capabilities: inner.capabilities,
      show: (...args) => inner.show(...args),
      update: (...args) => inner.update(...args),
      retire: (...args) => inner.retire(...args),
      answer: (...args) => inner.answer(...args),
      notify: (...args) => inner.notify(...args),
    }));

    await enter();

    expect(timers.scheduled).toEqual([]);
    expect(memory.chat(PEER)).toHaveLength(1);
  });

  test('без after — таймер среды: секунда и 4 с, по ответу снят', async () => {
    jest.useFakeTimers();
    try {
      const { enter, memory, world } = sceneOf(undefined, 'environment');
      const held = world.hold();
      const answered = enter();
      await held.reached;

      jest.advanceTimersByTime(999);
      expect(memory.busied).toEqual([]);
      jest.advanceTimersByTime(1);
      expect(memory.busied).toEqual([PEER]);
      await Promise.resolve();
      await Promise.resolve();
      jest.advanceTimersByTime(4000);
      expect(memory.busied).toEqual([PEER, PEER]);

      held.release();
      await answered;
      jest.advanceTimersByTime(10_000);
      expect(memory.busied).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  ok,
  type Result,
  Trace,
} from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  FORM_TEXTS,
  type LoadContext,
  type PlugAnswer,
  PlugCode,
  type PlugCommands,
  PlugDef,
  type PlugLoadContext,
  PlugShow,
  ScreenCode,
  ScreenDef,
  SocketDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import type { Delivery } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { PlugLines } from '../view/plug-lines';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type {
  ConversationSignal,
  ConversationSnapshot,
} from './conversation.types';

// Событие раздела (`refresh` вклада, D-UI-254) перечитывает экран, у которого
// своих событий нет, и попадает на недошедший показ (D-UI-268), дело под
// сомнением после перезапуска (D-UI-267), начатую форму и слова над видом.

const PEER = 'peer-a';
const SECTION = 'plugRefreshUi/consumer/tasks';
const DONE = 'Отмечено.';
const { stale: STALE, checked: CHECKED } = CONVERSATION_TEXTS;
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });

type World = {
  mark: string;
  deeds: number;
  created: number;
  loads: number;
  silent: boolean;
  begun?: (snapshot: ConversationSnapshot) => void;
};

const PlaceDef = SocketDef.define({
  name: 'section',
  label: 'Раздел',
  description: 'Раздел сводки от другого модуля.',
  given: v.object({ owner: v.string() }),
  texts: { title: { label: 'Заголовок', description: 'Строка.' } },
  variants: 'any',
});

/** Экран сервиса: своих событий не называет, разделы — чужие. */
const SummaryScreenDef = ScreenDef.define({
  name: 'summary',
  label: 'Сводка',
  description: 'Сводка с разделами.',
  reads: [],
  data: v.object({ sections: v.array(PlugShow.schema(PlaceDef)) }),
  sockets: [{ socket: PlaceDef, at: 'sections' }],
});

/** Разговор с тем же местом: текст — вопрос, рядом кнопка раздела. */
const TalkScreenDef = ScreenDef.define({
  name: 'talk',
  label: 'Разговор',
  description: 'Вопросы и раздел.',
  reads: [],
  data: v.object({ sections: v.array(PlugShow.schema(PlaceDef)) }),
  sockets: [{ socket: PlaceDef, at: 'sections' }],
  talk: { end: 'stop' },
  primary: 'ask',
  actions: {
    ask: {
      label: 'Спросить',
      description: 'Вопрос.',
      uc: CreateTaskUcDef,
      input: v.object({ title: v.pipe(v.string(), v.title('Вопрос')) }),
    },
    stop: {
      label: 'Закончить',
      description: 'Конец разговора.',
      to: () => [SummaryScreenDef],
    },
  },
});

const TasksPlugDef = PlugDef.define({
  name: 'tasks',
  label: 'Задачи',
  description: 'Раздел, который обновляется сам.',
  socket: PlaceDef,
  key: 'tasks',
  reads: [ListTasksUcDef],
  refresh: [{ event: TaskEvents.created, params: { owner: 'ownerId' } }],
  data: v.object({ mark: v.string() }),
  texts: { title: 'Задачи: {mark}' },
  variants: {
    tick: {
      label: 'Отметить',
      description: 'Дело раздела.',
      effect: 'Отметит задачу',
      uc: CompleteTaskUcDef,
      done: DONE,
    },
    create: {
      label: 'Добавить',
      description: 'Дело раздела с полем.',
      effect: 'Создаст задачу',
      uc: CreateTaskUcDef,
      fields: ['title'],
    },
  },
});

class SummaryCode extends ScreenCode<typeof SummaryScreenDef> {
  override async load({
    plugs,
  }: LoadContext<typeof SummaryScreenDef>): Promise<
    Result<DataOf<typeof SummaryScreenDef>, DomainError>
  > {
    const show = await plugs.show(PlaceDef, 'tasks', { owner: 'u-1' });
    return ok({ sections: show === undefined ? [] : [show] });
  }
}

class TalkCode extends ScreenCode<typeof TalkScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof TalkScreenDef>> = {
    ask: {
      command: ({ input }) => input,
      done: () => TalkScreenDef.at({}),
    },
    stop: { done: () => SummaryScreenDef.at({}) },
  };
  override async load({
    plugs,
  }: LoadContext<typeof TalkScreenDef>): Promise<
    Result<DataOf<typeof TalkScreenDef>, DomainError>
  > {
    const show = await plugs.show(PlaceDef, 'tasks', { owner: 'u-1' });
    return ok({ sections: show === undefined ? [] : [show] });
  }
}

class TasksCode extends PlugCode<typeof TasksPlugDef> {
  override readonly commands: Partial<PlugCommands<typeof TasksPlugDef>> = {
    tick: () => ({ taskId: testUuid(7) }),
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load({
    read,
  }: PlugLoadContext<typeof TasksPlugDef>): Promise<
    PlugAnswer<typeof TasksPlugDef>
  > {
    const listed = await read(ListTasksUcDef, {});
    return listed.ok ? { data: { mark: this.world.mark } } : err(listed.error);
  }
}

const ServiceModuleDef = UiModuleDef.define({
  name: 'service',
  label: 'Сервис',
  description: 'Сводка с местом.',
  screens: [SummaryScreenDef, TalkScreenDef],
  stories: [],
  sockets: [PlaceDef],
});
const ConsumerModuleDef = UiModuleDef.define({
  name: 'consumer',
  label: 'Потребитель',
  description: 'Раздел задач.',
  screens: [],
  stories: [],
  plugs: [TasksPlugDef],
});
const SetDef = UiSetDef.define({
  name: 'plugRefreshUi',
  label: 'Сводка с разделом',
  description: 'Экран и вклад.',
  app: ExampleAppDef,
  modules: [ServiceModuleDef, ConsumerModuleDef],
});
const AppDef = UiAppDef.define({
  name: 'plugRefreshDialog',
  label: 'Сводка',
  description: 'Приложение сводки.',
  set: SetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Сводка',
      description: 'Сводка.',
      address: SummaryScreenDef.at({}),
    },
    talk: {
      label: 'Разговор',
      description: 'Разговор.',
      address: TalkScreenDef.at({}),
    },
  },
});
/** Заголовки разделов — без строк об их кнопках. */
const titles = (data: DataOf<typeof SummaryScreenDef> | undefined): string =>
  (data?.sections ?? []).map((show) => PlugLines.of(show)[0]).join('');

const views = AppChatViews.ofSet(SetDef, [
  ChatViews.of(ServiceModuleDef, [
    ScreenPresenter.for(SummaryScreenDef, ({ data }) => titles(data)),
    ScreenPresenter.for(TalkScreenDef, ({ data }) => titles(data)),
  ]),
  ChatViews.of(ConsumerModuleDef, []),
]);

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Эпохи ссылок не повторяются и после «перезапуска». */
let epochs = 0;

const sceneOf = (
  world: World = {
    mark: 'одна',
    deeds: 0,
    created: 0,
    loads: 0,
    silent: false,
  },
  messenger = MemoryMessenger.editing(),
  snapshot?: ConversationSnapshot,
) => {
  let ids = messenger.journal.length * 100;
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(SetDef, [
      CodeLoaders.of(ServiceModuleDef, [
        CodeLoader.screen(SummaryScreenDef, async () => new SummaryCode()),
        CodeLoader.screen(TalkScreenDef, async () => new TalkCode()),
      ]),
      CodeLoaders.of(ConsumerModuleDef, [
        CodeLoader.plug(TasksPlugDef, async () => new TasksCode(world)),
      ]),
    ]),
  );
  kit.ucs.answer(ListTasksUcDef, () => {
    world.loads += 1;
    return world.silent ? err(ErrorDef.serialize(SILENCE)) : ok([]);
  });
  kit.ucs.answer(CompleteTaskUcDef, () => {
    world.deeds += 1;
    return ok({});
  });
  kit.ucs.answer(CreateTaskUcDef, () => {
    world.created += 1;
    return ok({ taskId: testUuid(8) });
  });
  const conversation: Conversation = new Conversation(
    {
      app: AppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => `r-${++ids}`),
      views,
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: testUuid(1),
      home: 'start',
      requestIds: () => `form-${++ids}`,
      begun: async () => world.begun?.(conversation.snapshot()),
      epochs: () => `p${String(++epochs).padStart(4, '0')}`,
    },
    snapshot,
  );
  const shown = () =>
    messenger.journal.filter(
      (item): item is Shown => item.op === 'sent' || item.op === 'edited',
    );
  const refOf = (label: string) => {
    const option = shown()
      .findLast((item) => item.message.options.length > 0)
      ?.message.options.find((o) => o.label === label);
    if (option === undefined) throw new Error(`нет «${label}»`);
    return option.ref;
  };
  const signal = async (body: object) => {
    const head = { id: `s-${++ids}`, peer: PEER, sender: 'sender-a' };
    await conversation.receive({ ...head, ...body } as ConversationSignal);
    await conversation.settled();
  };
  const pressRef = (ref: string) =>
    signal({ kind: 'press', ref, press: `p-${ids}` });
  const signalOf = (eventId: string) => ({
    event: TaskEvents.created.name,
    eventId,
    trace: Trace.fromEvent({ eventId, correlationId: eventId }).toJSON(),
  });
  /** Чтения и показы, поставленные событием, — до конца. */
  const drained = async () => {
    for (let i = 0; i < 4; i += 1) {
      await Bun.sleep(0);
      await conversation.settled();
    }
  };
  return {
    world,
    kit,
    messenger,
    conversation,
    refOf,
    pressRef,
    signalOf,
    drained,
    enter: (entry: 'start' | 'talk' = 'start') =>
      signal({ kind: 'enter', entry }),
    press: (label: string) => pressRef(refOf(label)),
    text: (text: string) => signal({ kind: 'text', text }),
    /** Событие раздела: пришло только подписке вклада. */
    event: async (eventId: string) => {
      kit.refresh.emitPlug(SECTION, signalOf(eventId));
      await drained();
    },
    mark: () => messenger.journal.length,
    /** Показы после отметки `from`. */
    shows: (from: number) =>
      messenger.journal
        .slice(from)
        .flatMap((item) =>
          item.op === 'sent' || item.op === 'edited'
            ? [PlainText.of(item.message.text)]
            : [],
        ),
  };
};

type Scene = ReturnType<typeof sceneOf>;

const lost = async (): Promise<Delivery<never>> => ({
  ok: false,
  error: { reason: 'unavailable' },
});

/** Пока идёт `run`, показы не доходят. */
const dark = async (s: Scene, run: () => Promise<unknown>) => {
  const { messenger } = s;
  const { show, update } = messenger;
  messenger.show = lost;
  messenger.update = lost;
  await run();
  Object.assign(messenger, { show, update });
};

/** Процесс упал посреди дела, которое зовёт `run`: беседа — из отметки. */
const crashed = async (s: Scene, run: () => Promise<unknown>) => {
  let kept: string | undefined;
  s.world.begun = (snapshot) => {
    kept ??= JSON.stringify(snapshot);
  };
  // Ответ упавшего процесса человеку не дошёл.
  await dark(s, run);
  s.world.begun = undefined;
  if (kept === undefined) throw new Error('отметки дела нет');
  return sceneOf(s.world, s.messenger, JSON.parse(kept));
};

describe('Событие раздела — последний показ не дошёл', () => {
  const unseen = async () => {
    const s = sceneOf();
    await s.enter();
    const ref = s.refOf('Отметить');
    await dark(s, () => s.pressRef(ref));
    return { s, ref };
  };

  test.each([
    ['раздел тот же', 'одна'],
    ['раздел другой', 'две'],
  ])(
    '%s: экран приходит сам, один раз, с недошедшими словами',
    async (_, mark) => {
      const { s } = await unseen();
      s.world.mark = mark;
      const from = s.mark();

      await s.event('e-1');

      expect(s.shows(from)).toEqual([`${DONE}\n\nЗадачи: ${mark}`]);
    },
  );

  test('прежняя кнопка после события второго дела не делает, новая — делает', async () => {
    const { s, ref } = await unseen();
    await s.event('e-1');

    await s.pressRef(ref);
    expect(s.world.deeds).toBe(1);

    await s.press('Отметить');
    expect(s.world.deeds).toBe(2);
  });

  test('показ события тоже не дошёл: прежняя кнопка приносит экран со словами', async () => {
    const { s, ref } = await unseen();
    s.world.mark = 'две';
    await dark(s, () => s.event('e-1'));
    const from = s.mark();

    await s.pressRef(ref);

    expect(s.shows(from)).toEqual([`${DONE}\n\nЗадачи: две`]);
    expect(s.world.deeds).toBe(1);
  });

  test('разговор: событие, затем разом вопрос и прежняя кнопка — дело одно', async () => {
    const s = sceneOf();
    await s.enter('talk');
    const ref = s.refOf('Отметить');
    await dark(s, () => s.pressRef(ref));
    await dark(s, () => s.event('e-1'));

    await Promise.all([s.text('Вопрос'), s.pressRef(ref)]);

    expect(s.world.deeds).toBe(1);
    expect(s.world.created).toBe(1);
  });

  test('событие пришло и экрану, и разделу: чтение и показ одни', async () => {
    const { s } = await unseen();
    s.world.mark = 'две';
    const from = s.mark();
    const { loads } = s.world;

    s.kit.refresh.emit(s.signalOf('e-1'));
    await s.drained();
    s.kit.refresh.emit(s.signalOf('e-1'));
    await s.drained();

    expect(s.world.loads).toBe(loads + 1);
    expect(s.shows(from)).toEqual([`${DONE}\n\nЗадачи: две`]);
  });
});

describe('Событие раздела — дело под сомнением после перезапуска', () => {
  const fallen = async () => {
    const before = sceneOf();
    await before.enter();
    const ref = before.refOf('Отметить');
    const s = await crashed(before, () => before.pressRef(ref));
    expect(s.world.deeds).toBe(1);
    return { s, ref };
  };

  test('до первого жеста подписки нет, событие молчит; кнопка проверяет', async () => {
    const { s, ref } = await fallen();
    const from = s.mark();
    await s.event('e-1');
    expect(s.shows(from)).toEqual([]);

    s.world.mark = 'две';
    await s.pressRef(ref);

    expect(s.shows(from)).toEqual([`${CHECKED}\n\nЗадачи: две`]);
    expect(s.world.deeds).toBe(1);
    expect(s.kit.refresh.watchingPlugs()).toHaveLength(1);
  });

  test('экран поднят словом: событие приносит вид, прежняя кнопка проверяет, новая исполняет', async () => {
    const { s, ref } = await fallen();
    await s.text('ау');
    s.world.mark = 'две';
    const from = s.mark();
    await s.event('e-1');
    expect(s.shows(from)).toEqual(['Задачи: две']);

    await s.pressRef(ref);
    expect(s.shows(from).at(-1)).toBe(`${CHECKED}\n\nЗадачи: две`);
    expect(s.world.deeds).toBe(1);

    await s.press('Отметить');
    expect(s.world.deeds).toBe(2);
  });

  test('событие пришло, а сервис молчит: сомнение на месте, дела нет', async () => {
    const { s, ref } = await fallen();
    await s.text('ау');
    s.world.silent = true;
    await s.event('e-1');

    await s.pressRef(ref);
    expect(s.world.deeds).toBe(1);

    s.world.silent = false;
    s.world.mark = 'две';
    await s.event('e-2');
    await s.pressRef(ref);
    expect(s.world.deeds).toBe(1);
    await s.press('Отметить');
    expect(s.world.deeds).toBe(2);
  });

  test('событие посреди дела: после подъёма кнопка всё равно проверяет', async () => {
    const before = sceneOf();
    await before.enter();
    const ref = before.refOf('Отметить');
    before.kit.ucs.answer(CompleteTaskUcDef, () => {
      before.world.deeds += 1;
      before.kit.refresh.emitPlug(SECTION, before.signalOf('e-1'));
      return ok({});
    });
    const s = await crashed(before, async () => {
      await before.pressRef(ref);
      await before.drained();
    });

    await s.pressRef(ref);

    expect(s.world.deeds).toBe(1);
  });
});

describe('Событие раздела — начата форма другого дела', () => {
  test('шаг дошёл: вид встаёт ниже вопроса, ответ принят, отправка одна', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Добавить');
    s.world.mark = 'две';
    await s.event('e-1');
    await s.text('Сыр');
    expect(s.world.created).toBe(0);
    expect(s.shows(0).join('\n')).toContain('Здесь уже что-то изменилось');
    expect(s.shows(0).at(-1)).toContain('Сыр');

    await s.text('Сыр');

    expect(s.world.created).toBe(1);
  });

  test('вопрос не дошёл: приходит вопрос, а не вид', async () => {
    const s = sceneOf();
    await s.enter();
    await dark(s, () => s.press('Добавить'));
    s.world.mark = 'две';
    const from = s.mark();

    await s.event('e-1');

    expect(s.shows(from)).toHaveLength(1);
    expect(s.shows(from)[0]).not.toContain('Задачи:');
    await s.text('Сыр');
    await s.text('Сыр');
    expect(s.world.created).toBe(1);
  });

  test('упал посреди отправки: после события прежний ответ сам не уходит', async () => {
    const before = sceneOf();
    await before.enter();
    await before.press('Добавить');
    const s = await crashed(before, () => before.text('Сыр'));
    expect(s.world.created).toBe(1);
    const from = s.mark();

    await s.text('Сыр');
    await s.event('e-1');

    expect(s.world.created).toBe(1);
    expect(s.shows(from).join('\n')).toContain(FORM_TEXTS.unsure);
  });
});

describe('Событие раздела — слова над видом', () => {
  test('прочитанные: раздел тот же — ничего не приходит, слова на месте', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Отметить');
    expect(s.shows(0).at(-1)).toBe(`${DONE}\n\nЗадачи: одна`);
    const from = s.mark();

    await s.event('e-1');

    expect(s.shows(from)).toEqual([]);
  });

  test('прочитанные: раздел другой — новый вид без прежних слов', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Отметить');
    s.world.mark = 'две';
    const from = s.mark();

    await s.event('e-1');

    expect(s.shows(from)).toEqual(['Задачи: две']);
  });

  test('непрочитанные звучат один раз: следующее событие их не повторяет', async () => {
    const s = sceneOf();
    await s.enter();
    await dark(s, () => s.press('Отметить'));
    s.world.mark = 'две';
    await s.event('e-1');
    s.world.mark = 'три';
    const from = s.mark();

    await s.event('e-2');

    expect(s.shows(from)).toEqual(['Задачи: три']);
  });

  test('слова проверки «Экран обновился.» событие не переносит', async () => {
    const s = sceneOf();
    await s.enter();
    const ref = s.refOf('Отметить');
    s.world.mark = 'две';
    await dark(s, () => s.event('e-1'));
    await s.pressRef(ref);
    expect(s.shows(0).at(-1)).toBe(`${STALE}\n\nЗадачи: две`);
    s.world.mark = 'три';
    const from = s.mark();

    await s.event('e-2');

    expect(s.shows(from)).toEqual(['Задачи: три']);
  });
});

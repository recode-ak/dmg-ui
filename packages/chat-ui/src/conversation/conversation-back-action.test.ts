import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result, Trace } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef, TaskErrors } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type Address,
  type AnyScreenDef,
  AppCodeLoaders,
  Availability,
  CodeLoader,
  CodeLoaders,
  type RefreshSignal,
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
import type { Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';

// Действие вместо «Назад» (`back: true`): пока оно доступно на живом
// экране, `/back` и запись «Назад» этого экрана исполняют его как нажатие
// его кнопки (со своим `confirm`); при живом мастере `/back` сперва шагает
// по полям. Отключено или скрыто — прежний `/back`: уход по пути или экран
// заново. Варианты показа — `screen-composer-back.test.ts`.

const PEER = 'peer-a';
const A = testUuid(1);
const MISSING = testUuid(9);

/** Данные сцены: доступность «К списку» меняет тест, код пишет вызовы. */
type World = {
  toList: 'yes' | 'disabled' | 'hidden';
  /** Загрузка карточки отказывает: вид в отказе. */
  broken: boolean;
  readonly calls: string[];
};

const ListScreenDef = ScreenDef.define({
  name: 'list',
  label: 'Список',
  description: 'Список с переходом в карточку.',
  reads: [],
  data: v.object({}),
  actions: {
    open: {
      label: 'Открыть',
      description: 'Открывает карточку.',
      to: (): readonly AnyScreenDef[] => [CardScreenDef, GateScreenDef],
    },
    gate: {
      label: 'Ворота',
      description: 'Открывает ворота.',
      to: (): readonly AnyScreenDef[] => [GateScreenDef],
    },
  },
});

const CardScreenDef = ScreenDef.define({
  name: 'card',
  label: 'Карточка',
  description: 'Карточка с возвратом к списку.',
  reads: [],
  data: v.object({}),
  actions: {
    toList: {
      label: 'К списку',
      description: 'Возвращает к списку.',
      back: true,
      to: (): readonly AnyScreenDef[] => [ListScreenDef],
    },
    rename: {
      label: 'Переименовать',
      description: 'Название и заметка.',
      input: v.object({
        title: v.pipe(v.string(), v.description('Название')),
        note: v.pipe(v.string(), v.description('Заметка')),
      }),
    },
  },
});

const GateScreenDef = ScreenDef.define({
  name: 'gate',
  label: 'Ворота',
  description: 'Уход с подтверждением.',
  reads: [],
  data: v.object({}),
  actions: {
    leave: {
      label: 'Уйти',
      description: 'Уходит к списку.',
      back: true,
      to: (): readonly AnyScreenDef[] => [ListScreenDef],
      confirm: { label: 'Уйти?', description: 'Ворота закроются.' },
    },
  },
});

class ListCode extends ScreenCode<typeof ListScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof ListScreenDef>> = {
    open: { done: () => CardScreenDef.at({}) },
    gate: { done: () => GateScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class CardCode extends ScreenCode<typeof CardScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof CardScreenDef>> = {
    toList: {
      done: () => {
        this.world.calls.push('toList');
        return ListScreenDef.at({});
      },
    },
    rename: { done: () => CardScreenDef.at({}) },
  };

  override readonly availability = {
    toList: () => {
      if (this.world.toList === 'hidden') return Availability.hidden();
      if (this.world.toList === 'disabled') {
        return Availability.disabled('Пока нельзя');
      }
      return Availability.yes();
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    if (this.world.broken) {
      return TaskErrors.NOT_FOUND.err({ taskId: MISSING });
    }
    return ok({});
  }
}

class GateCode extends ScreenCode<typeof GateScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof GateScreenDef>> = {
    leave: {
      done: () => {
        this.world.calls.push('leave');
        return ListScreenDef.at({});
      },
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

const BackUiModuleDef = UiModuleDef.define({
  name: 'back',
  label: 'Возврат',
  description: 'Список, карточка и ворота.',
  screens: [ListScreenDef, CardScreenDef, GateScreenDef],
  stories: [],
});

const BackSetDef = UiSetDef.define({
  name: 'backUi',
  label: 'Набор возврата',
  description: 'Экраны с действием вместо «Назад».',
  app: ExampleAppDef,
  modules: [BackUiModuleDef],
});

const entry = (label: string, address: Address) => ({
  label,
  description: `Вход: ${label}.`,
  address,
});

const BackAppDef = UiAppDef.define({
  name: 'backDialog',
  label: 'Возврат',
  description: 'Приложение UI экранов с действием вместо «Назад».',
  set: BackSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: entry('Список', ListScreenDef.at({})),
    card: entry('Карточка', CardScreenDef.at({})),
  },
});

const views = AppChatViews.ofSet(BackSetDef, [
  ChatViews.of(BackUiModuleDef, [
    ScreenPresenter.for(ListScreenDef, () => 'Список'),
    ScreenPresenter.for(CardScreenDef, () => 'Карточка'),
    ScreenPresenter.for(GateScreenDef, () => 'Ворота'),
  ]),
]);

let signals = 0;
let requests = 0;
let epochs = 0;

const refreshSignal = (eventId: string): RefreshSignal => ({
  event: 'taskCreated',
  eventId,
  trace: Trace.fromEvent({ eventId, correlationId: eventId }).toJSON(),
});

const textOf = (message: Message) => PlainText.of(message.text);

const labelsOf = (message: Message) => message.options.map((o) => o.label);

/** Ссылка варианта `label` из самого свежего сообщения беседы, где он есть. */
const refOf = (messenger: MemoryMessenger, label: string): string => {
  for (const line of [...messenger.chat(PEER)].reverse()) {
    const option = line.message.options.find((o) => o.label === label);
    if (option !== undefined) return option.ref;
  }
  throw new Error(`нет варианта «${label}»`);
};

const lastMessage = (messenger: MemoryMessenger): Message => {
  const line = messenger.chat(PEER).at(-1);
  if (line === undefined) throw new Error('сообщений нет');
  return line.message;
};

/** Беседа на исполнителе с заглушками; «К списку» доступен, пока тест не сменит. */
const sceneOf = () => {
  const world: World = { toList: 'yes', broken: false, calls: [] };
  const messenger = MemoryMessenger.editing();
  const codes = AppCodeLoaders.ofSet(BackSetDef, [
    CodeLoaders.of(BackUiModuleDef, [
      CodeLoader.screen(ListScreenDef, async () => new ListCode()),
      CodeLoader.screen(CardScreenDef, async () => new CardCode(world)),
      CodeLoader.screen(GateScreenDef, async () => new GateCode(world)),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  const conversation = new Conversation({
    app: BackAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views,
    messenger,
    logger: new MemoryLogger(),
    peer: PEER,
    person: A,
    home: 'start',
    epochs: () => {
      epochs += 1;
      return `ep${String(epochs).padStart(3, '0')}`;
    },
  });
  const head = () => {
    signals += 1;
    return { id: `s-${signals}`, peer: PEER, sender: 'sender-a' };
  };
  const pressRef = async (ref: string) => {
    const at = head();
    await conversation.receive({
      ...at,
      kind: 'press',
      ref,
      press: `p-${at.id}`,
    });
  };
  return {
    world,
    messenger,
    conversation,
    enter: async (name: string) => {
      await conversation.receive({ ...head(), kind: 'enter', entry: name });
    },
    text: async (text: string) => {
      await conversation.receive({ ...head(), kind: 'text', text });
    },
    back: async () => {
      await conversation.receive({ ...head(), kind: 'back' });
    },
    pressRef,
    press: (label: string) => pressRef(refOf(messenger, label)),
    refresh: async () => {
      signals += 1;
      kit.refresh.emit(refreshSignal(`e-${signals}`));
      await conversation.settled();
    },
    screen: () => conversation.screen()?.address.screen,
  };
};

const LIST = 'backUi/back/list';
const CARD = 'backUi/back/card';
const GATE = 'backUi/back/gate';

describe('Conversation — /back при действии вместо «Назад»', () => {
  test('действие доступно — исполнено, путь как у нажатия его кнопки', async () => {
    const pressed = sceneOf();
    await pressed.enter('start');
    await pressed.press('Открыть');
    await pressed.press('К списку');
    const s = sceneOf();
    await s.enter('start');
    await s.press('Открыть');

    await s.back();

    expect(s.world.calls).toEqual(['toList']);
    expect(s.screen()).toBe(LIST);
    expect(textOf(lastMessage(s.messenger))).toBe('Список');
    expect(s.conversation.snapshot().path).toEqual(
      pressed.conversation.snapshot().path,
    );
  });

  test('действие с confirm — вопрос; «Нет» — экран снова, «Да» — исполнение', async () => {
    const s = sceneOf();
    await s.enter('start');
    await s.press('Ворота');

    await s.back();
    const asked = lastMessage(s.messenger);
    await s.press('Нет');
    const declined = { calls: [...s.world.calls], screen: s.screen() };
    await s.back();
    await s.press('Да');

    expect(textOf(asked)).toBe('Уйти?\n\nВорота закроются.');
    expect(labelsOf(asked)).toEqual(['Да', 'Нет']);
    expect(declined).toEqual({ calls: [], screen: GATE });
    expect(s.world.calls).toEqual(['leave']);
    expect(s.screen()).toBe(LIST);
  });

  test('действие отключено — прежний /back: уход по пути, действие не исполнено', async () => {
    const s = sceneOf();
    s.world.toList = 'disabled';
    await s.enter('start');
    await s.press('Открыть');

    await s.back();

    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(LIST);
    expect(s.conversation.snapshot().path).toBeUndefined();
  });

  test('действие отключено, путь пуст — экран заново', async () => {
    const s = sceneOf();
    s.world.toList = 'disabled';
    await s.enter('card');

    await s.back();

    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(CARD);
    expect(textOf(lastMessage(s.messenger))).toBe('Карточка');
  });

  test('путь пуст, действие доступно — исполнено', async () => {
    const s = sceneOf();
    await s.enter('card');

    await s.back();

    expect(s.world.calls).toEqual(['toList']);
    expect(s.screen()).toBe(LIST);
  });

  test('мастер открыт: /back на шаге 2 — шаг 1; на шаге 1 — действие', async () => {
    const s = sceneOf();
    await s.enter('card');
    await s.press('Переименовать');
    await s.text('Хлеб');
    const second = textOf(lastMessage(s.messenger));

    await s.back();
    const stepBack = textOf(lastMessage(s.messenger));
    const callsAtStep = [...s.world.calls];
    await s.back();

    expect(second).toContain('Шаг 2/2: Заметка');
    expect(stepBack).toContain('Шаг 1/2: Название');
    expect(callsAtStep).toEqual([]);
    expect(s.world.calls).toEqual(['toList']);
    expect(s.screen()).toBe(LIST);
  });
});

describe('Conversation — /back при мастере на первом шаге', () => {
  /** Карточка со входа, мастер «Переименовать»: шаг 2 и /back — снова шаг 1. */
  const onFirstStep = async (s: ReturnType<typeof sceneOf>) => {
    await s.press('Переименовать');
    await s.text('Хлеб');
    await s.back();
  };

  test('действие доступно — исполнено, черновик отложен как при нажатии другого действия при мастере', async () => {
    const pressed = sceneOf();
    await pressed.enter('card');
    // Кнопка экрана под шагом мастера не видна: нажатие — по её ссылке показа экрана.
    const toListRef = refOf(pressed.messenger, 'К списку');
    await onFirstStep(pressed);
    await pressed.pressRef(toListRef);
    const s = sceneOf();
    await s.enter('card');
    await onFirstStep(s);

    await s.back();

    expect(s.world.calls).toEqual(['toList']);
    expect(s.screen()).toBe(LIST);
    // Ключ повтора у каждой беседы свой: черновики сверяются без него.
    const draftOf = (scene: ReturnType<typeof sceneOf>) =>
      JSON.parse(
        JSON.stringify(scene.conversation.snapshot().draft, (key, value) =>
          key === 'requestId' ? undefined : value,
        ) ?? 'null',
      );
    expect(draftOf(s)).not.toBeNull();
    expect(draftOf(s)).toEqual(draftOf(pressed));
  });

  test('действие отключено, путь не пуст — уход по пути', async () => {
    const s = sceneOf();
    s.world.toList = 'disabled';
    await s.enter('start');
    await s.press('Открыть');
    await onFirstStep(s);

    await s.back();

    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(LIST);
  });

  test('действие отключено, путь пуст — реакция «первый шаг», экран прежний', async () => {
    const s = sceneOf();
    s.world.toList = 'disabled';
    await s.enter('card');
    await onFirstStep(s);
    const step = textOf(lastMessage(s.messenger));

    await s.back();

    expect(step).toContain('Шаг 1/2: Название');
    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(CARD);
    expect(
      s.messenger.chat(PEER).map((line) => textOf(line.message)),
    ).toContain(WIZARD_TEXTS.first);
  });
});

describe('Conversation — /back на виде в отказе', () => {
  test('экран с признаком в отказе — прежний уход по пути', async () => {
    const s = sceneOf();
    s.world.broken = true;
    await s.enter('start');
    await s.press('Открыть');
    const refused = labelsOf(lastMessage(s.messenger));

    await s.back();

    expect(refused).toEqual(['Повторить', 'Назад', 'В начало']);
    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(LIST);
  });
});

describe('Conversation — запись «Назад» при действии вместо «Назад»', () => {
  test('старая автокнопка «Назад», нажатая после того, как действие стало доступным, — исполняет действие', async () => {
    const s = sceneOf();
    s.world.toList = 'disabled';
    await s.enter('start');
    await s.press('Открыть');
    const backRef = refOf(s.messenger, 'Назад');
    s.world.toList = 'yes';
    await s.refresh();
    const reshown = labelsOf(lastMessage(s.messenger));

    await s.pressRef(backRef);

    expect(reshown).toEqual(['К списку', 'Переименовать']);
    expect(s.world.calls).toEqual(['toList']);
    expect(s.screen()).toBe(LIST);
  });

  test('действие скрыто — запись «Назад» уходит по пути', async () => {
    const s = sceneOf();
    s.world.toList = 'hidden';
    await s.enter('start');
    await s.press('Открыть');

    await s.press('Назад');

    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(LIST);
  });
});

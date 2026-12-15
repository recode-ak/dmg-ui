import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type AnyScreenDef,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  type LoadContext,
  ScreenCode,
  ScreenDef,
  StoryDef,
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
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';

// Цель исхода по данным выхода (`ScreenDef.atExit`): «Отправить» на сборе
// заявки — выход с номером, после него карточка новой заявки по адресу из
// данных выхода, текст выхода перед видом. Закрытый экран сбора в путь не
// пишется: «Назад» с карточки — туда, откуда пришли собирать. Адрес не
// собрался (нет поля, не по схеме) — `back` и запись в лог беседы без данных.

const PEER = 'peer-a';
const A = testUuid(1);

/** Данные выхода «Отправить»: тест меняет их между сигналами. */
type World = { exit: { request: { id?: string }; number: number } };

const HomeScreenDef = ScreenDef.define({
  name: 'home',
  label: 'Склад',
  description: 'Склад с переходом к сбору заявки.',
  reads: [],
  data: v.object({}),
  actions: {
    collect: {
      label: 'Собрать',
      description: 'Открывает сбор заявки.',
      to: (): readonly AnyScreenDef[] => [DraftScreenDef],
    },
  },
});

const DraftScreenDef = ScreenDef.define({
  name: 'draft',
  label: 'Сбор заявки',
  description: 'Заявка до отправки.',
  reads: [],
  data: v.object({}),
  actions: {
    submit: { label: 'Отправить', description: 'Подаёт заявку.' },
  },
  exits: {
    submitted: {
      label: 'Заявка №{number} подана.',
      description: 'Заявка подана, сбор закрыт.',
      data: v.object({
        request: v.object({
          id: v.optional(v.pipe(v.string(), v.description('Заявка'))),
        }),
        number: v.pipe(v.number(), v.description('Номер заявки')),
      }),
    },
  },
});

const CardScreenDef = ScreenDef.define({
  name: 'card',
  label: 'Карточка заявки',
  description: 'Заявка по номеру.',
  params: v.strictObject({
    requestId: v.pipe(v.string(), v.startsWith('r-'), v.description('Заявка')),
  }),
  reads: [],
  data: v.object({
    requestId: v.pipe(v.string(), v.description('Заявка')),
  }),
});

class HomeCode extends ScreenCode<typeof HomeScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof HomeScreenDef>> = {
    collect: { done: () => DraftScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class DraftCode extends ScreenCode<typeof DraftScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof DraftScreenDef>> = {
    submit: {
      done: () => DraftScreenDef.exits.submitted.with(this.world.exit),
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class CardCode extends ScreenCode<typeof CardScreenDef> {
  override async load(
    ctx: LoadContext<typeof CardScreenDef>,
  ): Promise<Result<DataOf<typeof CardScreenDef>, DomainError>> {
    return ok({ requestId: ctx.params.requestId });
  }
}

const SubmitStoryDef = StoryDef.define({
  name: 'submit',
  label: 'Подача заявки',
  description: 'Кладовщик собирает и подаёт заявку.',
  callers: ['user'],
  goal: 'чтобы заявка ушла на склад',
  start: HomeScreenDef,
  screens: [HomeScreenDef, DraftScreenDef, CardScreenDef],
  outcomes: {
    submitted: {
      label: 'Заявка подана',
      description: 'Заявка подана, видна её карточка.',
      exits: [DraftScreenDef.exits.submitted],
      after: CardScreenDef.atExit({ requestId: 'request.id' }),
    },
  },
});

const StoreUiModuleDef = UiModuleDef.define({
  name: 'store',
  label: 'Склад',
  description: 'Склад, сбор заявки и её карточка.',
  screens: [HomeScreenDef, DraftScreenDef, CardScreenDef],
  stories: [SubmitStoryDef],
});

const StoreSetDef = UiSetDef.define({
  name: 'storeUi',
  label: 'Набор склада',
  description: 'Заявки склада.',
  app: ExampleAppDef,
  modules: [StoreUiModuleDef],
});

const StoreAppDef = UiAppDef.define({
  name: 'storeDialog',
  label: 'Склад',
  description: 'Приложение UI заявок склада.',
  set: StoreSetDef,
  channel: DIALOG_CHANNEL,
  stories: [SubmitStoryDef],
  entries: {
    start: {
      label: 'Склад',
      description: 'Вход: склад.',
      address: HomeScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(StoreSetDef, [
  ChatViews.of(StoreUiModuleDef, [
    ScreenPresenter.for(HomeScreenDef, () => 'Склад'),
    ScreenPresenter.for(DraftScreenDef, () => 'Сбор заявки'),
    ScreenPresenter.for(
      CardScreenDef,
      (view) => `Заявка ${view.data?.requestId}`,
    ),
  ]),
]);

const HOME = 'storeUi/store/home';
const CARD = 'storeUi/store/card';

let signals = 0;
let requests = 0;
let epochs = 0;

const textOf = (message: Message) => PlainText.of(message.text);

/** Ссылка варианта `label` из самого свежего сообщения беседы, где он есть. */
const refOf = (messenger: MemoryMessenger, label: string): string => {
  for (const line of [...messenger.chat(PEER)].reverse()) {
    const option = line.message.options.find((o) => o.label === label);
    if (option !== undefined) return option.ref;
  }
  throw new Error(`нет варианта «${label}»`);
};

const lastText = (messenger: MemoryMessenger): string => {
  const line = messenger.chat(PEER).at(-1);
  if (line === undefined) throw new Error('сообщений нет');
  return textOf(line.message);
};

/** Беседа на исполнителе с заглушками; данные выхода — `exit`. */
const sceneOf = (exit: World['exit']) => {
  const world: World = { exit };
  const messenger = MemoryMessenger.editing();
  const logger = new MemoryLogger();
  const codes = AppCodeLoaders.ofSet(StoreSetDef, [
    CodeLoaders.of(StoreUiModuleDef, [
      CodeLoader.screen(HomeScreenDef, async () => new HomeCode()),
      CodeLoader.screen(DraftScreenDef, async () => new DraftCode(world)),
      CodeLoader.screen(CardScreenDef, async () => new CardCode()),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  const conversation = new Conversation({
    app: StoreAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views,
    messenger,
    logger,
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
  const press = async (label: string) => {
    const at = head();
    await conversation.receive({
      ...at,
      kind: 'press',
      ref: refOf(messenger, label),
      press: `p-${at.id}`,
    });
  };
  return {
    messenger,
    logger,
    conversation,
    press,
    /** Склад → «Собрать» → «Отправить». */
    submit: async () => {
      await conversation.receive({ ...head(), kind: 'enter', entry: 'start' });
      await press('Собрать');
      await press('Отправить');
    },
    back: async () => {
      await conversation.receive({ ...head(), kind: 'back' });
    },
    address: () => conversation.screen()?.address,
  };
};

describe('Conversation — цель исхода по данным выхода', () => {
  test('выход с данными — карточка по адресу из данных, текст выхода перед видом', async () => {
    const s = sceneOf({ request: { id: 'r-15' }, number: 15 });

    await s.submit();

    expect(s.address()).toEqual({
      screen: CARD,
      params: { requestId: 'r-15' },
    });
    expect(lastText(s.messenger)).toContain('Заявка №15 подана.');
    expect(lastText(s.messenger)).toContain('Заявка r-15');
    expect(s.logger.records).toEqual([]);
  });

  test('«Назад» с карточки — на экран до закрытого сбора', async () => {
    const s = sceneOf({ request: { id: 'r-15' }, number: 15 });
    await s.submit();

    await s.back();

    expect(s.address()?.screen).toBe(HOME);
    expect(lastText(s.messenger)).toContain('Склад');
  });

  test.each([
    ['нет поля', { request: {}, number: 15 }],
    ['не по схеме параметров', { request: { id: 'x-15' }, number: 15 }],
  ])(
    'адрес не собран (%s) — назад с текстом выхода и запись в лог без данных',
    async (_, exit) => {
      const s = sceneOf(exit);

      await s.submit();

      expect(s.address()?.screen).toBe(HOME);
      expect(lastText(s.messenger)).toContain('Заявка №15 подана.');
      expect(s.logger.records).toEqual([
        {
          level: 'warn',
          source: expect.any(String),
          message: CONVERSATION_TEXTS.exitUnresolved,
          meta: { messenger: expect.any(String), operation: 'exit' },
        },
      ]);
      expect(JSON.stringify(s.logger.records)).not.toContain('15');
    },
  );
});

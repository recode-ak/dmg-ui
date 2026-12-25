import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, T0, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import type { MessageLink } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot, RefEntry } from './conversation.types';

// Кнопка-ссылка в беседе (D-UI-142, D-UI-168): действие-ссылка экрана из Def
// идёт в `Message.links` у последнего сообщения вида и места на каждой
// странице «Ещё» — как служебные кнопки; на страницу вариантов они отнимают
// места у лимита мессенджера. У мессенджера без кнопок-ссылок ссылка лежит в
// тексте и места не занимает. Сообщение только со ссылкой (без вариантов) при
// смене места уходит (`retire`), как сообщение с вариантами: ссылка пропадает
// вместе с ними. Запись ссылки беседы на действие, ставшее ссылкой, —
// «Эта кнопка устарела.».

const A = testUuid(1);
const PEER = 'peer-a';
const INVITE = 'linkUi/invite/invite';
const BARE = 'linkUi/invite/bare';
const URL_JOIN = 'https://example.org/join/zq-group';
const JOIN: MessageLink = { label: 'Войти в группу', url: URL_JOIN };

const DataShape = v.object({
  joinUrl: v.pipe(v.string(), v.description('Адрес входа')),
});

/** Действие-ссылка: адрес — поле `joinUrl` данных экрана. */
const JOIN_ACTION = {
  label: JOIN.label,
  description: 'Ссылка на вход в группу.',
  link: 'joinUrl',
} as const;

/** Экран с тремя действиями и ссылкой: адрес — из данных экрана. */
const InviteScreenDef = ScreenDef.define({
  name: 'invite',
  label: 'Приглашение',
  description: 'Три действия и кнопка-ссылка.',
  reads: [],
  data: DataShape,
  actions: {
    join: JOIN_ACTION,
    first: { label: 'Первое', description: 'Остаётся на экране.' },
    second: { label: 'Второе', description: 'Остаётся на экране.' },
    third: { label: 'Третье', description: 'Остаётся на экране.' },
  },
});

/** Экран только со ссылкой: ни действий, ни вариантов. */
const BareScreenDef = ScreenDef.define({
  name: 'bare',
  label: 'Только ссылка',
  description: 'Сообщение со ссылкой без вариантов.',
  reads: [],
  data: DataShape,
  actions: { join: JOIN_ACTION },
});

type Invite = typeof InviteScreenDef;
type Bare = typeof BareScreenDef;

class InviteCode extends ScreenCode<Invite> {
  override readonly actions: Partial<ActionSteps<Invite>> = {
    first: { done: () => InviteScreenDef.at({}) },
    second: { done: () => InviteScreenDef.at({}) },
    third: { done: () => InviteScreenDef.at({}) },
  };

  override async load(): Promise<
    Result<v.InferOutput<Invite['data']>, DomainError>
  > {
    return ok({ joinUrl: URL_JOIN });
  }
}

class BareCode extends ScreenCode<Bare> {
  override async load(): Promise<
    Result<v.InferOutput<Bare['data']>, DomainError>
  > {
    return ok({ joinUrl: URL_JOIN });
  }
}

const InviteUiModuleDef = UiModuleDef.define({
  name: 'invite',
  label: 'Приглашение',
  description: 'Экраны с кнопкой-ссылкой.',
  screens: [InviteScreenDef, BareScreenDef],
  stories: [],
});

const LinkSetDef = UiSetDef.define({
  name: 'linkUi',
  label: 'Набор ссылок',
  description: 'Экраны с кнопкой-ссылкой для беседы.',
  app: ExampleAppDef,
  modules: [InviteUiModuleDef],
});

const LinkAppDef = UiAppDef.define({
  name: 'linkDialog',
  label: 'Ссылки',
  description: 'Приложение UI экранов с кнопкой-ссылкой.',
  set: LinkSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Приглашение',
      description: 'Вход: приглашение.',
      address: InviteScreenDef.at({}),
    },
    bare: {
      label: 'Только ссылка',
      description: 'Вход: сообщение только со ссылкой.',
      address: BareScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(LinkSetDef, [
  ChatViews.of(InviteUiModuleDef, [
    ScreenPresenter.of(InviteScreenDef, {
      render: (_view, kit) => kit.message('Приглашение'),
    }),
    ScreenPresenter.of(BareScreenDef, {
      render: (_view, kit) => kit.message('Только ссылка', []),
    }),
  ]),
]);

/** Лимит вариантов на сообщение задаёт тест: `max`; кнопки-ссылки — как у `editing`, если не отключены. */
const messengerOf = (max: number, withLinks = true): MemoryMessenger => {
  const { capabilities } = MemoryMessenger.editing();
  const { links, ...bare } = capabilities;
  return new MemoryMessenger({
    capabilities: {
      ...(withLinks ? capabilities : bare),
      // Не правит: каждая страница «Ещё» — новое сообщение, их видно в чате.
      edit: false,
      options: { ...capabilities.options, max },
      initiative: { kind: 'always' },
    },
    clock: () => T0,
  });
};

let signals = 0;
let requests = 0;
let epochs = 0;

const sceneOf = (
  messenger: MemoryMessenger,
  snapshot?: ConversationSnapshot,
) => {
  const logger = new MemoryLogger();
  const codes = AppCodeLoaders.ofSet(LinkSetDef, [
    CodeLoaders.of(InviteUiModuleDef, [
      CodeLoader.screen(InviteScreenDef, async () => new InviteCode()),
      CodeLoader.screen(BareScreenDef, async () => new BareCode()),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  const conversation = new Conversation(
    {
      app: LinkAppDef,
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
    },
    snapshot,
  );
  const head = () => {
    signals += 1;
    return { id: `s-${signals}`, peer: PEER, sender: 'sender-a' };
  };
  const last = () => {
    const line = messenger.chat(PEER).at(-1);
    if (line === undefined) throw new Error('сообщений нет');
    return line;
  };
  const pressRef = async (ref: string): Promise<string> => {
    const at = head();
    const press = `p-${at.id}`;
    await conversation.receive({ ...at, kind: 'press', ref, press });
    return press;
  };
  return {
    messenger,
    logger,
    snapshot: () => conversation.snapshot(),
    pressRef,
    enter: (entry = 'start') =>
      conversation.receive({ ...head(), kind: 'enter', entry }),
    /** Нажатие варианта последнего сообщения по подписи. */
    press: async (label: string) => {
      const option = last().message.options.find((o) => o.label === label);
      if (option === undefined) throw new Error(`нет варианта «${label}»`);
      await pressRef(option.ref);
    },
    last,
    labels: () => last().message.options.map((o) => o.label),
    say: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
  };
};

describe('Conversation — кнопка-ссылка и варианты в лимите', () => {
  test('ссылка и варианты умещаются в лимит — одно сообщение: варианты по порядку, ссылка в links, «Ещё» нет', async () => {
    const s = sceneOf(messengerOf(4));

    await s.enter();

    expect(s.labels()).toEqual(['Первое', 'Второе', 'Третье']);
    expect(s.last().message.links).toEqual([JOIN]);
    expect(PlainText.of(s.last().message.text)).toBe('Приглашение');
  });

  test('ссылка занимает место: на 3 варианта и ссылку лимит 3 — страницы по одному варианту, «Ещё» по кругу, ссылка на каждой', async () => {
    const s = sceneOf(messengerOf(3));

    await s.enter();
    const pages = [s.last()];
    for (let page = 0; page < 3; page += 1) {
      await s.press('Ещё');
      pages.push(s.last());
    }

    expect(
      pages.map((line) => line.message.options.map((o) => o.label)),
    ).toEqual([
      ['Первое', 'Ещё'],
      ['Второе', 'Ещё'],
      ['Третье', 'Ещё'],
      ['Первое', 'Ещё'],
    ]);
    for (const line of pages) {
      expect(line.message.links).toEqual([JOIN]);
      expect(PlainText.of(line.message.text)).toBe('Приглашение');
    }
  });

  test('на странице вариантов с «Ещё» вариантов и ссылок вместе не больше лимита', async () => {
    const s = sceneOf(messengerOf(3));

    await s.enter();
    await s.press('Ещё');

    const { options, links } = s.last().message;
    expect(options.length + (links?.length ?? 0)).toBeLessThanOrEqual(3);
  });

  test('страница «Ещё» не теряет и не плодит ссылку в журнале мессенджера: у каждого сообщения ровно одна ссылка', async () => {
    const s = sceneOf(messengerOf(3));

    await s.enter();
    await s.press('Ещё');
    await s.press('Ещё');

    const shown = s.messenger.journal.flatMap((entry) =>
      entry.op === 'sent' || entry.op === 'edited' ? [entry.message] : [],
    );
    expect(shown).toHaveLength(3);
    for (const message of shown) expect(message.links).toEqual([JOIN]);
  });
});

describe('Conversation — мессенджер без кнопок-ссылок', () => {
  test('ссылка — фрагментом текста, поля links нет, место под неё не отнято: три варианта при лимите три — одна страница', async () => {
    const s = sceneOf(messengerOf(3, false));

    await s.enter();

    expect(s.labels()).toEqual(['Первое', 'Второе', 'Третье']);
    expect(s.last().message).not.toHaveProperty('links');
    expect(s.last().message.text.at(-1)).toEqual({
      text: JOIN.label,
      styles: [],
      link: URL_JOIN,
    });
  });
});

describe('Conversation — сообщение только со ссылкой', () => {
  test('показывается: текст и links без вариантов', async () => {
    const s = sceneOf(messengerOf(3));

    await s.enter('bare');

    expect(s.last().message.options).toEqual([]);
    expect(s.last().message.links).toEqual([JOIN]);
  });

  test('текст на таком экране: кнопка есть — ответ зовёт нажать её', async () => {
    const s = sceneOf(messengerOf(3));
    await s.enter('bare');

    await s.say('Привет');

    expect(PlainText.of(s.last().message.text)).toBe(CONVERSATION_TEXTS.noText);
    const [screen, ...rest] = s.messenger.chat(PEER);
    expect(rest).toHaveLength(1);
    expect(screen?.message.links).toEqual([JOIN]);
    expect(screen?.retired).toBe(false);
  });

  test('смена места: прежнее сообщение только со ссылкой уходит (retire), ссылка пропадает', async () => {
    const s = sceneOf(
      new MemoryMessenger({
        capabilities: {
          ...MemoryMessenger.editing().capabilities,
          initiative: { kind: 'always' },
        },
        clock: () => T0,
      }),
    );
    await s.enter('bare');
    const shown = s.last().handle;

    await s.enter('start');

    const retired = s.messenger.journal.filter(
      (entry) => entry.op === 'retired',
    );
    expect(retired).toHaveLength(1);
    expect(retired[0]).toMatchObject({ peer: PEER, handle: shown });
    expect(s.messenger.chat(PEER)[0]?.retired).toBe(true);
  });
});

describe('Conversation — запись ссылки беседы на действие-ссылку', () => {
  /** Снимок, где запись варианта «Первое» ведёт к действию `join` — вариант, показанный до подъёма. */
  const staleSnapshot = (snapshot: ConversationSnapshot) => {
    const first = snapshot.refs.find(
      (entry): entry is Extract<RefEntry, { kind: 'action' }> =>
        entry.kind === 'action' && entry.action === 'first',
    );
    if (first === undefined) throw new Error('записи «Первое» нет');
    const refs = snapshot.refs.map((entry) =>
      entry === first ? { ...first, action: 'join' } : entry,
    );
    return { snapshot: { ...snapshot, refs }, ref: first.ref };
  };

  test('нажатие — «Эта кнопка устарела.», экран и исполнитель не тронуты', async () => {
    const messenger = messengerOf(4);
    const before = sceneOf(messenger);
    await before.enter();
    const { snapshot, ref } = staleSnapshot(before.snapshot());
    const s = sceneOf(messenger, snapshot);
    const shown = messenger.journal.length;

    const press = await s.pressRef(ref);

    expect(messenger.journal.slice(shown)).toEqual([
      { op: 'answered', peer: PEER, press, text: 'Эта кнопка устарела.' },
    ]);
  });

  test('«Да» подтверждения действия, ставшего ссылкой, — вид снова с заметкой «Эта кнопка устарела.»: вопрос не остаётся (D-UI-199)', async () => {
    const messenger = messengerOf(4);
    const before = sceneOf(messenger);
    await before.enter();
    const view = PlainText.of(before.last().message.text);
    const base = before.snapshot();
    const screen = base.screen;
    if (screen === undefined) throw new Error('в снимке нет экрана');
    const shownAction = base.refs.find(
      (entry): entry is Extract<RefEntry, { kind: 'action' }> =>
        entry.kind === 'action',
    );
    if (shownAction === undefined) throw new Error('записи действия нет');
    const yes: RefEntry = {
      ref: 'yes01',
      kind: 'confirm',
      screen: screen.serial,
      revision: shownAction.revision,
      action: 'join',
      yes: true,
      label: 'Да',
    };
    const s = sceneOf(messenger, { ...base, refs: [...base.refs, yes] });

    await s.pressRef('yes01');

    expect(PlainText.of(s.last().message.text)).toBe(
      `Эта кнопка устарела.\n\n${view}`,
    );
  });
});

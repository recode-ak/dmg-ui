import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type Address,
  type AnyScreenDef,
  AppCodeLoaders,
  Availability,
  CodeLoader,
  CodeLoaders,
  type LoadContext,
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
import type { Message, MessageOption } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { MessagePreview } from './message-preview';

// Несколько действий строки одного списка в беседе: у строки — кнопки всех
// действий списка одним рядом, нажатие — своё действие с ключом своей
// строки и своим подтверждением; номера и «Ещё» пару не рвут. Беседа — на
// заглушках, как `conversation-row-actions.test.ts`.

const A = testUuid(1);
const PEER = 'peer-a';
const BOARD = 'pairUi/pairs/board';
const ITEM = 'pairUi/pairs/item';
const KEEP = '✅ Оставить';
const DROP = '🗑';

type Row = {
  readonly id: string;
  readonly title: string;
  readonly keepLabel: string;
  readonly dropLabel: string;
};

/** Данные доски; код пишет вызовы. */
type World = {
  items: readonly Row[];
  /** Видно третье действие строки `drop`. */
  dropOn: boolean;
  /** `keep` отключено с причиной. */
  keepOff: boolean;
  readonly calls: string[];
};

const rowOf = (id: string, title: string): Row => ({
  id,
  title,
  keepLabel: KEEP,
  dropLabel: DROP,
});

const BREAD = rowOf('b1', 'Хлеб');
const MILK = rowOf('m2', 'Молоко');
const CHEESE = rowOf('c3', 'Сыр');

const worldOf = (): World => ({
  items: [BREAD, MILK],
  dropOn: false,
  keepOff: false,
  calls: [],
});

const described = (text: string) => v.pipe(v.string(), v.description(text));

const RowShape = v.object({
  id: described('Ключ строки'),
  title: described('Подпись открытия'),
  keepLabel: described('Подпись оставления'),
  dropLabel: described('Подпись удаления'),
});

const ItemScreenDef = ScreenDef.define({
  name: 'item',
  label: 'Карточка',
  description: 'Экран ребёнка: карточка строки.',
  params: v.strictObject({ itemId: described('Ключ строки') }),
  reads: [],
  data: v.object({ itemId: described('Ключ строки') }),
});

/** Доска: обычное действие перед списком, затем три действия строки одного списка. */
const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Несколько действий строки на одном списке.',
  reads: [],
  data: v.object({ items: v.array(RowShape) }),
  actions: {
    stay: { label: 'Обновить', description: 'Остаётся на экране.' },
    open: {
      label: 'Открыть',
      description: 'Строка — на карточку.',
      input: v.object({ itemId: described('Строка') }),
      row: { list: 'items', key: 'id', label: 'title' },
      to: (): readonly AnyScreenDef[] => [ItemScreenDef],
    },
    keep: {
      label: 'Оставить',
      description: 'Строка остаётся — с подтверждением.',
      input: v.object({ keptId: described('Строка') }),
      row: { list: 'items', key: 'id', label: 'keepLabel' },
      confirm: { label: 'Оставить строку?', description: 'Её увидят все.' },
    },
    drop: {
      label: 'Удалить',
      description: 'Третье действие строки.',
      input: v.object({ itemId: described('Строка') }),
      row: { list: 'items', key: 'id', label: 'dropLabel' },
    },
  },
});

type Board = typeof BoardScreenDef;
type Item = typeof ItemScreenDef;

class BoardCode extends ScreenCode<Board> {
  override readonly actions: Partial<ActionSteps<Board>> = {
    stay: { done: () => BoardScreenDef.at({}) },
    open: { done: ({ input }) => ItemScreenDef.at({ itemId: input.itemId }) },
    keep: {
      done: ({ input }) => {
        this.world.calls.push(`keep:${input.keptId}`);
        return BoardScreenDef.at({});
      },
    },
    drop: {
      done: ({ input }) => {
        this.world.calls.push(`drop:${input.itemId}`);
        return BoardScreenDef.at({});
      },
    },
  };

  override readonly availability = {
    keep: () =>
      this.world.keepOff
        ? Availability.disabled('Оставлять нельзя')
        : Availability.yes(),
    drop: () =>
      this.world.dropOn ? Availability.yes() : Availability.hidden(),
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<
    Result<v.InferOutput<Board['data']>, DomainError>
  > {
    return ok({ items: [...this.world.items] });
  }
}

class ItemCode extends ScreenCode<Item> {
  override async load({
    params,
  }: LoadContext<Item>): Promise<
    Result<v.InferOutput<Item['data']>, DomainError>
  > {
    return ok({ itemId: params.itemId });
  }
}

const PairsUiModuleDef = UiModuleDef.define({
  name: 'pairs',
  label: 'Пары',
  description: 'Доска и карточка строки.',
  screens: [BoardScreenDef, ItemScreenDef],
  stories: [],
});

const PairsSetDef = UiSetDef.define({
  name: 'pairUi',
  label: 'Набор пар',
  description: 'Локальные экраны пары действий строки.',
  app: ExampleAppDef,
  modules: [PairsUiModuleDef],
});

const entry = (label: string, address: Address) => ({
  label,
  description: `Вход: ${label}.`,
  address,
});

const PairsAppDef = UiAppDef.define({
  name: 'pairDialog',
  label: 'Пары',
  description: 'Приложение UI экранов пары действий строки.',
  set: PairsSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: { start: entry('Доска', BoardScreenDef.at({})) },
});

/** Представления; `shows` — какие действия доски номерами (D-UI-159). */
const viewsOf = (shows: Readonly<Record<string, 'numbers'>> = {}) =>
  AppChatViews.ofSet(PairsSetDef, [
    ChatViews.of(PairsUiModuleDef, [
      ScreenPresenter.of(BoardScreenDef, {
        choices: shows,
        render: (view, kit) =>
          kit.message(`Доска: ${view.data?.items.length ?? 0}`),
      }),
      ScreenPresenter.for(
        ItemScreenDef,
        ({ data }) => `Карточка: ${data?.itemId}`,
      ),
    ]),
  ]);

const editing = () => MemoryMessenger.editing();
/** Мессенджер с тремя вариантами на сообщение: страница — два, третий — «Ещё». */
const windowed = () =>
  new MemoryMessenger({
    capabilities: MemoryMessenger.windowed(() => T0).capabilities,
    clock: () => T0,
  });

let signals = 0;
let requests = 0;
let epochs = 0;

const textOf = (message: Message) => PlainText.of(message.text);

const lastMessage = (messenger: MemoryMessenger): Message => {
  const line = messenger.chat(PEER).at(-1);
  if (line === undefined) throw new Error('сообщений нет');
  return line.message;
};

const lastLabels = (messenger: MemoryMessenger) =>
  lastMessage(messenger).options.map((o) => o.label);

/** Ряды кнопок последнего сообщения: соседние с одним ключом — вместе. */
const rowsOf = (options: readonly MessageOption[]): string[][] => {
  const rows: string[][] = [];
  let key: string | undefined;
  for (const option of options) {
    const open = rows.at(-1);
    if (option.row !== undefined && option.row === key && open !== undefined) {
      open.push(option.label);
      continue;
    }
    rows.push([option.label]);
    key = option.row;
  }
  return rows;
};

const sceneOf = (options: {
  readonly messenger: MemoryMessenger;
  readonly world?: World;
  readonly views?: AppChatViews;
}) => {
  const world = options.world ?? worldOf();
  const { messenger } = options;
  const codes = AppCodeLoaders.ofSet(PairsSetDef, [
    CodeLoaders.of(PairsUiModuleDef, [
      CodeLoader.screen(BoardScreenDef, async () => new BoardCode(world)),
      CodeLoader.screen(ItemScreenDef, async () => new ItemCode()),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  const conversation = new Conversation({
    app: PairsAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views: options.views ?? viewsOf(),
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
  /** Нажатие `n`-й (с нуля) кнопки с подписью `label` последнего сообщения. */
  const pressNth = async (label: string, n = 0) => {
    const ref = lastMessage(messenger).options.filter((o) => o.label === label)[
      n
    ]?.ref;
    if (ref === undefined) throw new Error(`нет кнопки «${label}» № ${n}`);
    await pressRef(ref);
  };
  return {
    world,
    kit,
    messenger,
    conversation,
    enter: () =>
      conversation.receive({ ...head(), kind: 'enter', entry: 'start' }),
    pressNth,
    text: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
  };
};

describe('Conversation — пара действий строки', () => {
  test('у строки — кнопки всех действий списка одним рядом, в порядке Def; ряды строк разные', async () => {
    const s = sceneOf({ messenger: editing() });

    await s.enter();

    expect(rowsOf(lastMessage(s.messenger).options)).toEqual([
      ['Обновить'],
      ['Хлеб', KEEP],
      ['Молоко', KEEP],
    ]);
  });

  test('нажатие второго действия во второй строке — его подтверждение, «Да» исполняет его со своим полем и ключом строки', async () => {
    const s = sceneOf({ messenger: editing() });
    await s.enter();

    await s.pressNth(KEEP, 1);
    const asked = lastMessage(s.messenger);
    const before = [...s.world.calls];
    await s.pressNth('Да');

    expect(textOf(asked)).toBe('Оставить строку?\n\nЕё увидят все.');
    expect(before).toEqual([]);
    expect(s.world.calls).toEqual(['keep:m2']);
    expect(s.conversation.screen()?.address.screen).toBe(BOARD);
  });

  test('нажатие первого действия пары — его исполнение со своей строкой, без подтверждения', async () => {
    const s = sceneOf({ messenger: editing() });
    await s.enter();

    await s.pressNth('Молоко');

    expect(s.conversation.screen()?.address).toEqual({
      screen: ITEM,
      params: { itemId: 'm2' },
    });
  });

  test('второе действие отключено — строки по одной кнопке, отключённое — одна кнопка с пометкой', async () => {
    const s = sceneOf({
      messenger: editing(),
      world: { ...worldOf(), keepOff: true },
    });

    await s.enter();

    expect(rowsOf(lastMessage(s.messenger).options)).toEqual([
      ['Обновить'],
      ['Хлеб'],
      ['Молоко'],
      ['🚫 Оставить'],
    ]);
  });
});

describe('Conversation — номера в паре (D-UI-159)', () => {
  test('действие номерами в паре — номер с подписью действия, блок списка один', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: viewsOf({ open: 'numbers', keep: 'numbers' }),
    });

    await s.enter();

    expect(textOf(lastMessage(s.messenger))).toBe(
      'Доска: 2\n\n1. Хлеб\n2. Молоко',
    );
    expect(rowsOf(lastMessage(s.messenger).options)).toEqual([
      ['Обновить'],
      ['Открыть 1', 'Оставить 1'],
      ['Открыть 2', 'Оставить 2'],
    ]);
  });

  test('два действия пары номерами — номер текстом не разбирается: экран тот же, ничего не исполнено', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: viewsOf({ open: 'numbers', keep: 'numbers' }),
    });
    await s.enter();

    await s.text('2');

    expect(s.conversation.screen()?.address.screen).toBe(BOARD);
    expect(s.world.calls).toEqual([]);
  });

  test('одно действие пары номерами — номер текстом нажимает его строку', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: viewsOf({ open: 'numbers' }),
    });
    await s.enter();

    await s.text('2');

    expect(s.conversation.screen()?.address).toEqual({
      screen: ITEM,
      params: { itemId: 'm2' },
    });
  });
});

describe('Conversation — «Ещё» не рвёт пару (D-UI-47)', () => {
  test('граница страницы посреди пары — сдвиг к началу пары; по кругу', async () => {
    const s = sceneOf({
      messenger: windowed(),
      world: { ...worldOf(), items: [BREAD, MILK, CHEESE] },
    });

    await s.enter();
    const pages = [lastLabels(s.messenger)];
    for (let i = 0; i < 4; i += 1) {
      await s.pressNth('Ещё');
      pages.push(lastLabels(s.messenger));
    }

    expect(pages).toEqual([
      ['Обновить', 'Ещё'],
      ['Хлеб', KEEP, 'Ещё'],
      ['Молоко', KEEP, 'Ещё'],
      ['Сыр', KEEP, 'Ещё'],
      ['Обновить', 'Ещё'],
    ]);
  });

  test('нажатие кнопки пары на странице после «Ещё» — своё действие и строка', async () => {
    const s = sceneOf({
      messenger: windowed(),
      world: { ...worldOf(), items: [BREAD, MILK, CHEESE] },
    });
    await s.enter();
    await s.pressNth('Ещё');
    await s.pressNth('Ещё');

    await s.pressNth(KEEP);
    await s.pressNth('Да');

    expect(s.world.calls).toEqual(['keep:m2']);
  });

  test('пара шире страницы — начинается со своей страницы и режется по странице', async () => {
    const s = sceneOf({
      messenger: windowed(),
      world: { ...worldOf(), items: [BREAD], dropOn: true },
    });

    await s.enter();
    const pages = [lastLabels(s.messenger)];
    for (let i = 0; i < 3; i += 1) {
      await s.pressNth('Ещё');
      pages.push(lastLabels(s.messenger));
    }

    expect(pages).toEqual([
      ['Обновить', 'Ещё'],
      ['Хлеб', KEEP, 'Ещё'],
      [DROP, 'Ещё'],
      ['Обновить', 'Ещё'],
    ]);
  });
});

/** Сообщение без ссылок вариантов: ссылки беседы и превью из разных таблиц. */
const unref = (message: Message) => ({
  ...message,
  options: message.options.map(({ ref: _ref, ...rest }) => rest),
});

describe('MessagePreview — сообщения, как у беседы (D-UI-183)', () => {
  test('вид доски — то же сообщение, что беседа отдала мессенджеру: текст, ряды пары, страница с «Ещё»', async () => {
    const messenger = windowed();
    const s = sceneOf({ messenger });
    await s.enter();
    const instance = await s.kit.runtime.open(
      BoardScreenDef.at({}),
      RuntimeKit.options(),
    );

    const shown = new MessagePreview(viewsOf(), messenger.capabilities).screen(
      instance.view(),
    );

    expect(shown.map(unref)).toEqual([unref(lastMessage(messenger))]);
    expect(shown[0]?.options.map((o) => o.label)).toContain('Ещё');
  });

  test('«Назад» — при back: true, как у беседы с непустым путём', async () => {
    const messenger = editing();
    const s = sceneOf({ messenger });
    await s.enter();
    await s.pressNth('Молоко');
    const instance = await s.kit.runtime.open(
      ItemScreenDef.at({ itemId: 'm2' }),
      RuntimeKit.options(),
    );
    const preview = new MessagePreview(viewsOf(), messenger.capabilities);

    const back = preview.screen(instance.view(), { back: true });
    const plain = preview.screen(instance.view());

    expect(back.map(unref)).toEqual([unref(lastMessage(messenger))]);
    expect(back[0]?.options.map((o) => o.label)).toContain('Назад');
    expect(plain[0]?.options.map((o) => o.label)).not.toContain('Назад');
  });

  test('ссылки вариантов — непустые и различимые', async () => {
    const s = sceneOf({ messenger: editing() });
    const instance = await s.kit.runtime.open(
      BoardScreenDef.at({}),
      RuntimeKit.options(),
    );

    const refs = new MessagePreview(viewsOf(), s.messenger.capabilities)
      .screen(instance.view())
      .flatMap((message) => message.options.map((o) => o.ref));

    expect(refs.length).toBeGreaterThan(1);
    expect(refs.every((ref) => ref !== '')).toBe(true);
    expect(new Set(refs).size).toBe(refs.length);
  });
});

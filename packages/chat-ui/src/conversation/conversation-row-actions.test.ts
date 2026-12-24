import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result, Trace } from 'dmg-core';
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
  type RefreshSignal,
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
import type { Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { ViewRows } from '../view/view-rows';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';

// Действие строки в беседе (D-UI-129): кнопка на строку, нажатие без вопроса,
// подтверждение, листание, ссылка `row` в снимке; беседа — на заглушках.

const A = testUuid(1);
const PEER = 'peer-a';
const BOARD = 'rowUi/rows/board';
const ITEM = 'rowUi/rows/item';
const MARKED_KEY = 'rowkey-mark-q7';

type Row = { readonly id: string; readonly title: string };

/** Данные доски: тест меняет их между сигналами, код читает при загрузке и пишет вызовы. */
type World = {
  items: readonly Row[];
  extras: readonly Row[];
  /** `open` отключено с причиной. */
  openOff: boolean;
  /** Видно действие `note` с полем — мини-форма на экране доски. */
  noteOn: boolean;
  readonly calls: string[];
};

const BREAD = { id: 'b1', title: 'Хлеб' };
const MILK = { id: 'm2', title: 'Молоко' };
const CHEESE = { id: 'c3', title: 'Сыр' };

const worldOf = (): World => ({
  items: [BREAD, MILK],
  extras: [CHEESE],
  openOff: false,
  noteOn: false,
  calls: [],
});

const RowShape = v.object({
  id: v.pipe(v.string(), v.description('Ключ строки')),
  title: v.pipe(v.string(), v.description('Подпись строки')),
});

/** Карточка строки: адрес несёт ключ. */
const ItemScreenDef = ScreenDef.define({
  name: 'item',
  label: 'Карточка',
  description: 'Экран ребёнка: карточка строки.',
  params: v.strictObject({
    itemId: v.pipe(v.string(), v.description('Ключ строки')),
  }),
  reads: [],
  data: v.object({
    itemId: v.pipe(v.string(), v.description('Ключ строки')),
  }),
});

/** Доска: действие строки с переходом, обычное действие и действие строки с подтверждением на другом списке. */
const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Два списка строк и обычное действие между ними.',
  reads: [],
  data: v.object({
    items: v.array(RowShape),
    extras: v.array(RowShape),
  }),
  actions: {
    open: {
      label: 'Открыть',
      description: 'Строка списка — на карточку.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
      to: (): readonly AnyScreenDef[] => [ItemScreenDef],
    },
    stay: { label: 'Обновить', description: 'Остаётся на экране.' },
    drop: {
      label: 'Удалить',
      description: 'Строка второго списка — с подтверждением.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'extras', key: 'id', label: 'title' },
      confirm: { label: 'Удалить строку?', description: 'Вернуть нельзя.' },
    },
    note: {
      label: 'Заметка',
      description: 'Действие с полем: мастер ввода на экране доски.',
      input: v.object({
        text: v.pipe(v.string(), v.description('Текст заметки')),
      }),
    },
  },
});

type Board = typeof BoardScreenDef;
type Item = typeof ItemScreenDef;

class BoardCode extends ScreenCode<Board> {
  override readonly actions: Partial<ActionSteps<Board>> = {
    open: { done: ({ input }) => ItemScreenDef.at({ itemId: input.itemId }) },
    stay: { done: () => BoardScreenDef.at({}) },
    drop: {
      done: ({ input }) => {
        this.world.calls.push(`drop:${input.itemId}`);
        return BoardScreenDef.at({});
      },
    },
    note: {
      done: ({ input }) => {
        this.world.calls.push(`note:${input.text}`);
        return BoardScreenDef.at({});
      },
    },
  };

  override readonly availability = {
    open: () =>
      this.world.openOff
        ? Availability.disabled('Список закрыт')
        : Availability.yes(),
    note: () =>
      this.world.noteOn ? Availability.yes() : Availability.hidden(),
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<
    Result<v.InferOutput<Board['data']>, DomainError>
  > {
    return ok({ items: [...this.world.items], extras: [...this.world.extras] });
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

const RowsUiModuleDef = UiModuleDef.define({
  name: 'rows',
  label: 'Строки',
  description: 'Доска и карточка строки.',
  screens: [BoardScreenDef, ItemScreenDef],
  stories: [],
});

const RowsSetDef = UiSetDef.define({
  name: 'rowUi',
  label: 'Набор строк',
  description: 'Локальные экраны действий строки.',
  app: ExampleAppDef,
  modules: [RowsUiModuleDef],
});

const entry = (label: string, address: Address) => ({
  label,
  description: `Вход: ${label}.`,
  address,
});

const RowsAppDef = UiAppDef.define({
  name: 'rowDialog',
  label: 'Строки',
  description: 'Приложение UI экранов действий строки.',
  set: RowsSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: entry('Доска', BoardScreenDef.at({})),
  },
});

const views = AppChatViews.ofSet(RowsSetDef, [
  ChatViews.of(RowsUiModuleDef, [
    ScreenPresenter.for(
      BoardScreenDef,
      ({ data }) => `Доска: ${data?.items.length ?? 0}`,
    ),
    ScreenPresenter.for(
      ItemScreenDef,
      ({ data }) => `Карточка: ${data?.itemId}`,
    ),
  ]),
]);

/** Те же экраны, но представление доски ставит строкам `open` ряд `digits` (D-UI-148). */
const rowedViews = AppChatViews.ofSet(RowsSetDef, [
  ChatViews.of(RowsUiModuleDef, [
    ScreenPresenter.of(BoardScreenDef, {
      render: (view, kit) =>
        kit.message(
          `Доска: ${view.data?.items.length ?? 0}`,
          ViewRows.of(kit.options).join('digits', ['open']).options,
        ),
    }),
    ScreenPresenter.for(
      ItemScreenDef,
      ({ data }) => `Карточка: ${data?.itemId}`,
    ),
  ]),
]);

/** Представление доски показывает строки номерами (D-UI-159): `shows` — каким действиям. */
const numberedViews = (shows: Readonly<Record<string, 'numbers'>>) =>
  AppChatViews.ofSet(RowsSetDef, [
    ChatViews.of(RowsUiModuleDef, [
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
/** Мессенджер с тремя вариантами на сообщение: листание «Ещё». */
const windowed = () =>
  new MemoryMessenger({
    capabilities: MemoryMessenger.windowed(() => T0).capabilities,
    clock: () => T0,
  });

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

const lastLine = (messenger: MemoryMessenger) => {
  const line = messenger.chat(PEER).at(-1);
  if (line === undefined) throw new Error('сообщений нет');
  return line;
};

const lastText = (messenger: MemoryMessenger) =>
  textOf(lastLine(messenger).message);

const lastLabels = (messenger: MemoryMessenger) =>
  labelsOf(lastLine(messenger).message);

/** Ссылка варианта `label` из самого свежего сообщения беседы, где он есть. */
const refOf = (messenger: MemoryMessenger, label: string): string => {
  for (const line of [...messenger.chat(PEER)].reverse()) {
    const option = line.message.options.find((o) => o.label === label);
    if (option !== undefined) return option.ref;
  }
  throw new Error(`нет варианта «${label}»`);
};

/** Беседа на исполнителе с заглушками; `snapshot` — беседа после перезапуска на том же мессенджере. */
const sceneOf = (options: {
  readonly messenger: MemoryMessenger;
  readonly world?: World;
  readonly views?: AppChatViews;
  readonly snapshot?: ConversationSnapshot;
}) => {
  const world = options.world ?? worldOf();
  const logger = new MemoryLogger();
  const { messenger } = options;
  const codes = AppCodeLoaders.ofSet(RowsSetDef, [
    CodeLoaders.of(RowsUiModuleDef, [
      CodeLoader.screen(BoardScreenDef, async () => new BoardCode(world)),
      CodeLoader.screen(ItemScreenDef, async () => new ItemCode()),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  const conversation = new Conversation(
    {
      app: RowsAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      views: options.views ?? views,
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
    options.snapshot,
  );
  const head = () => {
    signals += 1;
    return { id: `s-${signals}`, peer: PEER, sender: 'sender-a' };
  };
  const pressRef = async (ref: string): Promise<string> => {
    const at = head();
    const press = `p-${at.id}`;
    await conversation.receive({ ...at, kind: 'press', ref, press });
    return press;
  };
  return {
    kit,
    world,
    messenger,
    conversation,
    logger,
    enter: async () => {
      await conversation.receive({ ...head(), kind: 'enter', entry: 'start' });
    },
    pressRef,
    press: (label: string) => pressRef(refOf(messenger, label)),
    text: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    /** Текст цитатой на сообщение `replyTo` (handle мессенджера). */
    quote: (text: string, replyTo: string) =>
      conversation.receive({ ...head(), kind: 'text', text, replyTo }),
    /** Перечитывание по событию и ожидание проактивного показа (TST-04). */
    refresh: async () => {
      signals += 1;
      kit.refresh.emit(refreshSignal(`e-${signals}`));
      await conversation.settled();
    },
  };
};

describe('Conversation — строки списка кнопками', () => {
  test('N строк — N кнопок на месте действия, в порядке actions; подписи действий строки в кнопках нет', async () => {
    const s = sceneOf({ messenger: editing() });

    await s.enter();

    expect(lastText(s.messenger)).toBe('Доска: 2');
    expect(lastLabels(s.messenger)).toEqual([
      'Хлеб',
      'Молоко',
      'Обновить',
      'Сыр',
    ]);
  });
});

describe('Conversation — ряд строк (D-UI-148)', () => {
  test('ключ ряда строк доходит до MessageOption.row', async () => {
    const s = sceneOf({ messenger: editing(), views: rowedViews });

    await s.enter();

    const options = lastLine(s.messenger).message.options;
    expect(options.map((o) => [o.label, o.row])).toEqual([
      ['Хлеб', 'digits'],
      ['Молоко', 'digits'],
      ['Обновить', undefined],
      ['Сыр', undefined],
    ]);
  });
});

describe('Conversation — нажатие строки', () => {
  test('переход на экран ребёнка с ключом строки: без вопроса и без черновика', async () => {
    const s = sceneOf({ messenger: editing() });
    await s.enter();

    await s.press('Молоко');

    expect(s.conversation.screen()?.address).toEqual({
      screen: ITEM,
      params: { itemId: 'm2' },
    });
    expect(lastText(s.messenger)).toBe('Карточка: m2');
  });

  test('строки с одной подписью — разные кнопки: нажатие второй несёт её ключ', async () => {
    const twins = [
      { id: 'twin-1', title: 'Хлеб' },
      { id: 'twin-2', title: 'Хлеб' },
    ];
    const s = sceneOf({
      messenger: editing(),
      world: { ...worldOf(), items: twins },
    });
    await s.enter();
    const refs = lastLine(s.messenger)
      .message.options.filter((o) => o.label === 'Хлеб')
      .map((o) => o.ref);

    await s.pressRef(refs[1] ?? '');

    expect(refs).toHaveLength(2);
    expect(refs[0]).not.toBe(refs[1]);
    expect(s.conversation.screen()?.address.params).toEqual({
      itemId: 'twin-2',
    });
  });

  test('действие с confirm — подтверждение, «Да» исполняет со входом строки; ключ не попадает в лог', async () => {
    const s = sceneOf({
      messenger: editing(),
      world: { ...worldOf(), extras: [{ id: MARKED_KEY, title: 'Сыр' }] },
    });
    await s.enter();

    await s.press('Сыр');
    const asked = lastLine(s.messenger).message;
    const before = [...s.world.calls];
    await s.press('Да');

    expect(textOf(asked)).toBe('Удалить строку?\n\nВернуть нельзя.');
    expect(labelsOf(asked)).toEqual(['Да', 'Нет']);
    expect(before).toEqual([]);
    expect(s.world.calls).toEqual([`drop:${MARKED_KEY}`]);
    expect(JSON.stringify(s.logger.records)).not.toContain('mark-q7');
  });

  test('ссылка прежней ревизии после перечитывания — «Экран обновился.», строка не открыта', async () => {
    const s = sceneOf({ messenger: editing() });
    await s.enter();
    const milk = refOf(s.messenger, 'Молоко');
    s.world.items = [BREAD];
    await s.refresh();

    await s.pressRef(milk);

    expect(lastText(s.messenger)).toBe('Экран обновился.\n\nДоска: 1');
    expect(s.conversation.screen()?.address.screen).toBe(BOARD);
  });
});

describe('Conversation — строки сверх лимита вариантов', () => {
  test('страницы с «Ещё» по кругу; строка на второй странице открывает свой экран', async () => {
    const s = sceneOf({
      messenger: windowed(),
      world: { ...worldOf(), items: [BREAD, MILK, CHEESE], extras: [] },
    });

    await s.enter();
    const first = lastLabels(s.messenger);
    await s.press('Ещё');
    const second = lastLabels(s.messenger);
    await s.press('Ещё');
    const again = lastLabels(s.messenger);
    await s.press('Ещё');
    await s.press('Сыр');

    expect(first).toEqual(['Хлеб', 'Молоко', 'Ещё']);
    expect(second).toEqual(['Сыр', 'Обновить', 'Ещё']);
    expect(again).toEqual(first);
    expect(s.conversation.screen()?.address.params).toEqual({ itemId: 'c3' });
  });
});

describe('Conversation — запись row и снимок беседы', () => {
  test('запись row в снимке: действие, вход и подпись строки', async () => {
    const s = sceneOf({ messenger: editing() });
    await s.enter();

    const snapshot = s.conversation.snapshot();
    const rows = snapshot.refs.filter(
      (entry) => entry.kind === 'row' && entry.action === 'open',
    );

    expect(rows).toMatchObject([
      { action: 'open', input: { itemId: 'b1' }, label: 'Хлеб' },
      { action: 'open', input: { itemId: 'm2' }, label: 'Молоко' },
    ]);
  });

  test('после перезапуска из снимка нажатие строки по прежней ссылке открывает карточку', async () => {
    const messenger = editing();
    const first = sceneOf({ messenger });
    await first.enter();
    const saved = JSON.parse(JSON.stringify(first.conversation.snapshot()));
    first.conversation.close();
    const second = sceneOf({ messenger, snapshot: saved });

    await second.press('Молоко');

    expect(second.conversation.screen()?.address).toEqual({
      screen: ITEM,
      params: { itemId: 'm2' },
    });
    expect(lastText(messenger)).toBe('Карточка: m2');
  });
});

describe('Conversation — номер строки текстом (D-UI-159)', () => {
  test('кнопки — номера, список — в тексте; «2» — нажатие второй строки', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: numberedViews({ open: 'numbers' }),
    });
    await s.enter();
    const board = lastLine(s.messenger).message;

    await s.text(' 2 ');

    expect(textOf(board)).toBe('Доска: 2\n\n1. Хлеб\n2. Молоко');
    expect(labelsOf(board)).toEqual(expect.arrayContaining(['1', '2']));
    expect(lastText(s.messenger)).toBe('Карточка: m2');
  });

  test('номер цитатой на уведомление — отказ, строка не нажата (D-UI-180)', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: numberedViews({ open: 'numbers' }),
    });
    await s.enter();
    const notice = await s.messenger.notify(PEER, {
      kind: 'text',
      text: TextBuilder.of('Новая заявка'),
      options: [],
    });
    if (!notice.ok) throw new Error('уведомление не доставлено');

    await s.quote('2', notice.value);

    expect(lastText(s.messenger)).toBe(CONVERSATION_TEXTS.foreignQuote);
    expect(s.conversation.screen()?.address.screen).toBe(BOARD);
  });

  test('номер вне списка — ответ, список и номера одним сообщением; верный номер следом срабатывает', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: numberedViews({ open: 'numbers' }),
    });
    await s.enter();
    const before = lastText(s.messenger);

    await s.text('7');

    expect(lastText(s.messenger)).toBe(
      `${CONVERSATION_TEXTS.noNumber(7)}\n\n${before}`,
    );
    expect(lastLabels(s.messenger)).toContain('Обновить');
    expect(s.conversation.screen()?.address.screen).toBe(BOARD);

    await s.text('2');

    expect(lastText(s.messenger)).toBe('Карточка: m2');
  });

  test('действие с confirm — номер ведёт к подтверждению, «Да» исполняет', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: numberedViews({ drop: 'numbers' }),
    });
    await s.enter();

    await s.text('1');
    const asked = lastLine(s.messenger).message;
    await s.press('Да');

    expect(textOf(asked)).toBe('Удалить строку?\n\nВернуть нельзя.');
    expect(s.world.calls).toEqual(['drop:c3']);
  });

  test('живая мини-форма того же экрана: номер видимой строки — нажатие строки, а не ответ форме', async () => {
    const world = { ...worldOf(), noteOn: true };
    const s = sceneOf({
      messenger: editing(),
      world,
      views: numberedViews({ open: 'numbers' }),
    });
    await s.enter();
    await s.press('Заметка');

    await s.text('2');

    expect(lastText(s.messenger)).toBe('Карточка: m2');
    expect(world.calls).toEqual([]);
  });

  test('живая мини-форма того же экрана: число вне списка — ответ форме, заметки «нет варианта» нет', async () => {
    const world = { ...worldOf(), noteOn: true };
    const s = sceneOf({
      messenger: editing(),
      world,
      views: numberedViews({ open: 'numbers' }),
    });
    await s.enter();
    await s.press('Заметка');

    await s.text('7');

    expect(world.calls).toEqual(['note:7']);
    expect(
      s.messenger
        .chat(PEER)
        .some((line) =>
          textOf(line.message).includes('Нет варианта с номером 7.'),
        ),
    ).toBe(false);
  });

  test('без записи choices номер текстом не разбирается', async () => {
    const s = sceneOf({ messenger: editing() });
    await s.enter();

    await s.text('2');

    expect(s.conversation.screen()?.address.screen).toBe(BOARD);
  });

  test('два действия номерами — номер неоднозначен и не разбирается', async () => {
    const s = sceneOf({
      messenger: editing(),
      views: numberedViews({ open: 'numbers', drop: 'numbers' }),
    });
    await s.enter();

    await s.text('1');

    expect(s.conversation.screen()?.address.screen).toBe(BOARD);
    expect(s.world.calls).toEqual([]);
  });
});

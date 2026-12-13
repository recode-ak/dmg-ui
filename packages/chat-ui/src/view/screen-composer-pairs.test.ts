import { describe, expect, test } from 'bun:test';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionView,
  type InstanceView,
  type RowChoice,
  ScreenDef,
  UiIds,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { ScreenFingerprint } from '../conversation/screen-fingerprint';
import { PlainText } from '../message/plain-text';
import { AppChatViews } from './app-chat-views';
import { ChatViews } from './chat-views';
import { ScreenComposer } from './screen-composer';
import { ScreenPresenter } from './screen-presenter';
import type { ScreenPresenterSpec, ViewOption } from './view.types';
import { ViewRows } from './view-rows';

// Несколько действий строки одного списка в показе беседы: у строки —
// варианты всех доступных действий списка подряд, в порядке Def, рядом
// пары; одиночное действие строки — как прежде. Вид — литерал
// `InstanceView`, пара — по `row.list` из Def.

const Item = v.object({
  id: v.pipe(v.string(), v.description('Ключ')),
  code: v.pipe(v.number(), v.description('Второй ключ')),
  title: v.pipe(v.string(), v.description('Подпись')),
  doneLabel: v.pipe(v.string(), v.description('Подпись выполнения')),
  dropLabel: v.pipe(v.string(), v.description('Подпись удаления')),
});

const rowInput = (name: string) =>
  v.object({ [name]: v.pipe(v.string(), v.description('Строка')) });

const PairScreenDef = ScreenDef.define({
  name: 'pair',
  label: 'Пара',
  description: 'Несколько действий строки на одном списке.',
  reads: [],
  data: v.object({ items: v.array(Item), notes: v.array(Item) }),
  actions: {
    save: { label: 'Сохранить', description: 'Остаётся на экране.' },
    open: {
      label: 'Открыть',
      description: 'Первое действие строки.',
      input: rowInput('itemId'),
      row: { list: 'items', key: 'id', label: 'title' },
    },
    leave: { label: 'Дальше', description: 'Остаётся на экране.' },
    done: {
      label: '✅ Выполнить',
      description: 'Второе действие строки, свой ключ и подпись.',
      input: rowInput('code'),
      row: { list: 'items', key: 'code', label: 'doneLabel' },
    },
    drop: {
      label: 'Удалить',
      description: 'Третье действие строки.',
      input: rowInput('itemId'),
      row: { list: 'items', key: 'id', label: 'dropLabel' },
    },
    peek: {
      label: 'Заглянуть',
      description: 'Действие строки другого списка.',
      input: rowInput('noteId'),
      row: { list: 'notes', key: 'id', label: 'title' },
    },
  },
  locals: {
    tick: { label: 'Отметить', description: 'Локальное действие.' },
  },
});

type Pair = typeof PairScreenDef;

const DeskUiModuleDef = UiModuleDef.define({
  name: 'desk',
  label: 'Стол',
  description: 'Экран пары.',
  screens: [PairScreenDef],
  stories: [],
});

const PairsSetDef = UiSetDef.define({
  name: 'pairsUi',
  label: 'Набор пары',
  description: 'Один экран для сборщика показа.',
  app: ExampleAppDef,
  modules: [DeskUiModuleDef],
});

const PAIR = new UiIds(PairsSetDef).screen(PairScreenDef);
const EDITING = MemoryMessenger.editing().capabilities;
const AVAILABLE = { kind: 'available' } as const;
const DISABLED = { kind: 'disabled', text: 'Нельзя' } as const;

const OPEN_ROWS: readonly RowChoice[] = [
  { value: 'b1', label: 'Хлеб' },
  { value: 'm2', label: 'Молоко' },
];
const DONE_ROWS: readonly RowChoice[] = [
  { value: 1, label: '✅' },
  { value: 2, label: '✅', chosen: true },
];
const DROP_ROWS: readonly RowChoice[] = [
  { value: 'b1', label: '🗑' },
  { value: 'm2', label: '🗑' },
];
const NOTE_ROWS: readonly RowChoice[] = [{ value: 'n1', label: 'Заметка' }];

type Spec = {
  readonly rows?: readonly RowChoice[];
  readonly availability?: ActionView['availability'];
};

const rowAction = (name: string, spec: Spec): ActionView => ({
  name,
  availability: spec.availability ?? AVAILABLE,
  fields: [],
  rows: spec.rows ?? [],
});

/**
 * Вид пары: `save`, `open`, `leave`, `done` — всегда в этом порядке Def;
 * `drop` и `peek` — только если заданы; `undefined` у действия строки — оно
 * скрыто (в виде его нет).
 */
const viewOf = (specs: {
  readonly open?: Spec | null;
  readonly done?: Spec | null;
  readonly drop?: Spec;
  readonly peek?: Spec;
}): InstanceView => {
  const row = (
    name: string,
    spec: Spec | null | undefined,
    rows: readonly RowChoice[],
  ) => (spec === null ? [] : [rowAction(name, { rows, ...spec })]);
  return {
    screen: PAIR,
    address: { screen: PAIR, params: {} },
    revision: 1,
    status: 'ready',
    data: { items: [], notes: [] },
    context: testRenderContext,
    actions: [
      { name: 'save', availability: AVAILABLE, fields: [] },
      ...row('open', specs.open, OPEN_ROWS),
      { name: 'leave', availability: AVAILABLE, fields: [] },
      ...row('done', specs.done, DONE_ROWS),
      ...(specs.drop === undefined ? [] : row('drop', specs.drop, DROP_ROWS)),
      ...(specs.peek === undefined ? [] : row('peek', specs.peek, NOTE_ROWS)),
    ],
    locals: [{ name: 'tick', availability: AVAILABLE, fields: [] }],
  };
};

const composer = (spec: Partial<ScreenPresenterSpec<Pair>> = {}) =>
  new ScreenComposer(
    AppChatViews.ofSet(PairsSetDef, [
      ChatViews.of(DeskUiModuleDef, [
        ScreenPresenter.of(PairScreenDef, {
          render: (_, kit) => kit.message('Пара'),
          ...spec,
        }),
      ]),
    ]),
    EDITING,
  );

/** Варианты последнего сообщения показа. */
const optionsOf = (
  view: InstanceView,
  spec: Partial<ScreenPresenterSpec<Pair>> = {},
): readonly ViewOption[] =>
  composer(spec).compose(view, false).messages.at(-1)?.options ?? [];

const pairKey = (n: number) => ScreenComposer.pairRow('items', n);

const cell = (
  name: string,
  value: RowChoice['value'],
  label: string,
  row?: string,
): ViewOption => ({
  kind: 'row',
  name,
  value,
  label,
  ...(row === undefined ? {} : { row }),
});

const SAVE: ViewOption = { kind: 'action', name: 'save', label: 'Сохранить' };
const LEAVE: ViewOption = { kind: 'action', name: 'leave', label: 'Дальше' };
const TICK: ViewOption = { kind: 'local', name: 'tick', label: 'Отметить' };

describe('ScreenComposer — пара действий строки', () => {
  test('у строки — варианты всех действий списка подряд, в порядке Def, на месте первого; ряд — ключ пары строки', () => {
    expect(optionsOf(viewOf({}))).toEqual([
      SAVE,
      cell('open', 'b1', 'Хлеб', pairKey(1)),
      cell('done', 1, '✅', pairKey(1)),
      cell('open', 'm2', 'Молоко', pairKey(2)),
      cell('done', 2, '✅ ✅', pairKey(2)),
      LEAVE,
      TICK,
    ]);
  });

  test('три действия на списке — тройки у строки', () => {
    expect(optionsOf(viewOf({ drop: {} }))).toEqual([
      SAVE,
      cell('open', 'b1', 'Хлеб', pairKey(1)),
      cell('done', 1, '✅', pairKey(1)),
      cell('drop', 'b1', '🗑', pairKey(1)),
      cell('open', 'm2', 'Молоко', pairKey(2)),
      cell('done', 2, '✅ ✅', pairKey(2)),
      cell('drop', 'm2', '🗑', pairKey(2)),
      LEAVE,
      TICK,
    ]);
  });

  test('ключ пары отличим от ключей номеров и от ключа пары другой строки и списка', () => {
    const keys = [
      pairKey(1),
      pairKey(2),
      ScreenComposer.pairRow('notes', 1),
      'open#1',
      'items#1',
    ];

    expect(new Set(keys).size).toBe(keys.length);
    expect(ScreenComposer.isPairRow(pairKey(1))).toBe(true);
    expect(ScreenComposer.isPairRow('open#1')).toBe(false);
    expect(ScreenComposer.isPairRow('nav')).toBe(false);
    expect(ScreenComposer.isPairRow(undefined)).toBe(false);
  });

  test('одиночное действие другого списка — прежние варианты без ключа', () => {
    const options = optionsOf(viewOf({ peek: {} }));

    expect(options.slice(-2)).toEqual([cell('peek', 'n1', 'Заметка'), TICK]);
  });

  test('первое действие пары скрыто — второе одиночное: варианты без ключа на его месте', () => {
    expect(optionsOf(viewOf({ open: null }))).toEqual([
      SAVE,
      LEAVE,
      cell('done', 1, '✅'),
      cell('done', 2, '✅ ✅'),
      TICK,
    ]);
  });

  test('первое действие пары отключено — строки второго без ключа, отключённое — одной кнопкой с пометкой (D-UI-105)', () => {
    expect(optionsOf(viewOf({ open: { availability: DISABLED } }))).toEqual([
      SAVE,
      LEAVE,
      cell('done', 1, '✅'),
      cell('done', 2, '✅ ✅'),
      TICK,
      { kind: 'disabled', name: 'open', label: '🚫 Открыть' },
    ]);
  });

  test('из трёх одно отключено — пара из двух оставшихся', () => {
    const options = optionsOf(
      viewOf({ done: { availability: DISABLED }, drop: {} }),
    );

    expect(options.slice(1, 5)).toEqual([
      cell('open', 'b1', 'Хлеб', pairKey(1)),
      cell('drop', 'b1', '🗑', pairKey(1)),
      cell('open', 'm2', 'Молоко', pairKey(2)),
      cell('drop', 'm2', '🗑', pairKey(2)),
    ]);
    expect(options.at(-1)).toEqual({
      kind: 'disabled',
      name: 'done',
      label: '🚫 ✅ Выполнить',
    });
  });

  test('оба отключены — две кнопки с пометкой, строк нет', () => {
    expect(
      optionsOf(
        viewOf({
          open: { availability: DISABLED },
          done: { availability: DISABLED },
        }),
      ),
    ).toEqual([
      SAVE,
      LEAVE,
      TICK,
      { kind: 'disabled', name: 'open', label: '🚫 Открыть' },
      { kind: 'disabled', name: 'done', label: '🚫 ✅ Выполнить' },
    ]);
  });

  test('список пуст — вариантов пары нет', () => {
    expect(
      optionsOf(viewOf({ open: { rows: [] }, done: { rows: [] } })),
    ).toEqual([SAVE, LEAVE, TICK]);
  });

  test('ряд представления (ViewRows.join) сильнее ключа пары', () => {
    const options = optionsOf(viewOf({}), {
      render: (_, kit) =>
        kit.message(
          'Пара',
          ViewRows.of(kit.options).join('nav', ['done']).options,
        ),
    });

    expect(
      options.filter((o) => o.kind === 'row' && o.name === 'done'),
    ).toEqual([cell('done', 1, '✅', 'nav'), cell('done', 2, '✅ ✅', 'nav')]);
    expect(
      options.filter((o) => o.kind === 'row' && o.name === 'open'),
    ).toEqual([
      cell('open', 'b1', 'Хлеб', pairKey(1)),
      cell('open', 'm2', 'Молоко', pairKey(2)),
    ]);
  });
});

describe('ScreenComposer — номера строк в паре (D-UI-159)', () => {
  test('действие номерами в паре — номер с подписью действия из Def; блок списка — один', () => {
    const message = composer({ choices: { open: 'numbers' } })
      .compose(viewOf({}), false)
      .messages.at(-1);

    expect(message?.options.slice(1, 5)).toEqual([
      cell('open', 'b1', 'Открыть 1', pairKey(1)),
      cell('done', 1, '✅', pairKey(1)),
      cell('open', 'm2', 'Открыть 2', pairKey(2)),
      cell('done', 2, '✅ ✅', pairKey(2)),
    ]);
    expect(PlainText.of(message?.text ?? [])).toBe(
      'Пара\n\n1. Хлеб\n2. Молоко',
    );
  });

  test('оба действия номерами — у каждого номер с подписью, отметка у номера; блок списка один — по первому', () => {
    const message = composer({ choices: { open: 'numbers', done: 'numbers' } })
      .compose(viewOf({}), false)
      .messages.at(-1);

    expect(message?.options.slice(1, 5)).toEqual([
      cell('open', 'b1', 'Открыть 1', pairKey(1)),
      cell('done', 1, '✅ Выполнить 1', pairKey(1)),
      cell('open', 'm2', 'Открыть 2', pairKey(2)),
      cell('done', 2, '✅ Выполнить 2•', pairKey(2)),
    ]);
    expect(PlainText.of(message?.text ?? [])).toBe(
      'Пара\n\n1. Хлеб\n2. Молоко',
    );
  });

  test('номерами только второе действие пары — блок один: строки — подписи первого действия, отметка — второго', () => {
    const message = composer({ choices: { done: 'numbers' } })
      .compose(viewOf({}), false)
      .messages.at(-1);

    expect(PlainText.of(message?.text ?? [])).toBe(
      'Пара\n\n1. Хлеб\n2. (•) Молоко',
    );
  });
});

describe('ScreenComposer — отпечаток показа у пары (D-UI-46)', () => {
  test('экран с одиночными действиями строки — прежний отпечаток (литерал до пары)', async () => {
    const view = viewOf({ done: null, peek: {} });

    const messages = composer().compose(view, false).messages;

    expect(await ScreenFingerprint.of(messages)).toBe(
      '8691525ad6ec6aee4c5b691604763c88cb13926c525ed428b03d7fd36e11e56b',
    );
  });

  test('пара — ключ пары в отпечатке: без ключей отпечаток другой', async () => {
    const messages = composer().compose(viewOf({}), false).messages;
    const unkeyed = messages.map((message) => ({
      ...message,
      options: message.options.map(({ row: _, ...option }) => option),
    }));

    expect(await ScreenFingerprint.of(messages)).not.toBe(
      await ScreenFingerprint.of(unkeyed as typeof messages),
    );
  });
});

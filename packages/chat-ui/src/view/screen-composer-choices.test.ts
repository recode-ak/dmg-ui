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
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { AppChatViews } from './app-chat-views';
import { ChatViews } from './chat-views';
import { ScreenComposer } from './screen-composer';
import { ScreenPresenter } from './screen-presenter';
import type { ScreenPresenterSpec, ViewMessage } from './view.types';

// Выбор из списка в показе (D-UI-159): смысл строки — из вида (`line`,
// `chosen`, `many`), показ номерами — запись `choices` представления; блок
// списка сборщик дописывает сам, если представление не поставило его
// `kit.choices`.

const City = v.object({
  zone: v.pipe(v.string(), v.description('Зона')),
  city: v.pipe(v.string(), v.description('Город')),
  line: v.pipe(v.string(), v.description('Строка списка')),
  current: v.pipe(v.boolean(), v.description('Зона человека')),
});

const ZoneScreenDef = ScreenDef.define({
  name: 'zone',
  label: 'Часовой пояс',
  description: 'Выбор зоны из списка городов.',
  reads: [],
  data: v.object({ cities: v.array(City), towns: v.array(City) }),
  actions: {
    pick: {
      label: 'Выбрать',
      description: 'Одиночный выбор.',
      input: v.object({ zone: v.pipe(v.string(), v.description('Зона')) }),
      row: {
        list: 'cities',
        key: 'zone',
        label: 'city',
        line: 'line',
        chosen: 'current',
      },
    },
    tag: {
      label: 'Отметить',
      description: 'Множественный выбор.',
      input: v.object({ zone: v.pipe(v.string(), v.description('Зона')) }),
      row: {
        list: 'towns',
        key: 'zone',
        label: 'city',
        chosen: 'current',
        many: true,
      },
    },
    leave: { label: 'Закрыть', description: 'Обычное действие.' },
  },
});

type Zone = typeof ZoneScreenDef;

const ZoneUiModuleDef = UiModuleDef.define({
  name: 'zones',
  label: 'Зоны',
  description: 'Экран выбора.',
  screens: [ZoneScreenDef],
  stories: [],
});

const ZoneSetDef = UiSetDef.define({
  name: 'zoneUi',
  label: 'Набор выбора',
  description: 'Один экран для сборщика показа.',
  app: ExampleAppDef,
  modules: [ZoneUiModuleDef],
});

const ZONE = new UiIds(ZoneSetDef).screen(ZoneScreenDef);
const EDITING = MemoryMessenger.editing().capabilities;
const AVAILABLE = { kind: 'available' } as const;

const ORAL: RowChoice = {
  value: 'Asia/Oral',
  label: 'Уральск',
  line: 'Уральск (UTC+5): Asia/Oral',
  chosen: true,
};
const AQTAU: RowChoice = {
  value: 'Asia/Aqtau',
  label: 'Актау',
  line: 'Актау (UTC+5): Asia/Aqtau',
  chosen: false,
};

/** Действие строки вида с одним полем `zone`. */
const rowAction = (
  name: string,
  rows: readonly RowChoice[],
  many = false,
): ActionView => ({
  name,
  availability: AVAILABLE,
  fields: [
    {
      name: 'zone',
      label: 'Зона',
      kind: 'choice',
      optional: false,
      choices: rows.map(({ value, label }) => ({ value, label })),
    },
  ],
  rows,
  ...(many ? { many: true as const } : {}),
});

/** Вид экрана: действие `pick` с `rows`, `tag` — только когда задан `tags`. */
const viewOf = (
  rows: readonly RowChoice[],
  tags?: readonly RowChoice[],
): InstanceView => ({
  screen: ZONE,
  address: { screen: ZONE, params: {} },
  revision: 1,
  status: 'ready',
  data: { cities: [], towns: [] },
  context: testRenderContext,
  actions: [
    rowAction('pick', rows),
    ...(tags === undefined ? [] : [rowAction('tag', tags, true)]),
    { name: 'leave', availability: AVAILABLE, fields: [] },
  ],
  locals: [],
});

const composer = (spec: ScreenPresenterSpec<Zone>) =>
  new ScreenComposer(
    AppChatViews.ofSet(ZoneSetDef, [
      ChatViews.of(ZoneUiModuleDef, [ScreenPresenter.of(ZoneScreenDef, spec)]),
    ]),
    EDITING,
  );

/** Единственное сообщение показа. */
const shown = (spec: ScreenPresenterSpec<Zone>, view: InstanceView) => {
  const [message] = composer(spec).compose(view, false).messages;
  if (message === undefined) throw new Error('сообщения нет');
  return message;
};

const text = (message: ViewMessage) => PlainText.of(message.text);
const labels = (message: ViewMessage) =>
  message.options.map((option) => option.label);
const rowKeys = (message: ViewMessage) =>
  message.options
    .filter((option) => option.kind === 'row')
    .map((option) => option.row);

const PLAIN: ScreenPresenterSpec<Zone> = {
  render: (_, kit) => kit.message('Часовой пояс'),
};
const NUMBERS: ScreenPresenterSpec<Zone> = {
  ...PLAIN,
  choices: { pick: 'numbers' },
};

/** `n` городов; отмечен первый. */
const cities = (n: number): RowChoice[] =>
  Array.from({ length: n }, (_, i) => ({
    value: `z${i + 1}`,
    label: `Город ${i + 1}`,
    chosen: i === 0,
  }));

describe('ScreenComposer — выбор без записи choices', () => {
  test('кнопки с подписью; отмеченная — «✅ » перед подписью; текста списка нет', () => {
    const message = shown(PLAIN, viewOf([ORAL, AQTAU]));

    expect(labels(message)).toEqual(['✅ Уральск', 'Актау', 'Закрыть']);
    expect(text(message)).toBe('Часовой пояс');
  });

  test('строки без chosen — подписи как есть', () => {
    const message = shown(
      PLAIN,
      viewOf([
        { value: 'a', label: 'Первая' },
        { value: 'b', label: 'Вторая' },
      ]),
    );

    expect(labels(message)).toEqual(['Первая', 'Вторая', 'Закрыть']);
  });
});

describe('ScreenComposer — выбор номерами (choices: numbers)', () => {
  test('кнопки — номера, отмеченная одиночного — «•»; блок списка — абзацем в конце текста', () => {
    const message = shown(NUMBERS, viewOf([ORAL, AQTAU]));

    expect(labels(message)).toEqual(['1•', '2', 'Закрыть']);
    expect(text(message)).toBe(
      [
        'Часовой пояс',
        '',
        '1. (•) Уральск (UTC+5): Asia/Oral',
        '2. ( ) Актау (UTC+5): Asia/Aqtau',
      ].join('\n'),
    );
  });

  test('без line — строка списка из подписи; без chosen — без меток', () => {
    const message = shown(
      NUMBERS,
      viewOf([
        { value: 'a', label: 'Первая' },
        { value: 'b', label: 'Вторая' },
      ]),
    );

    expect(labels(message)).toEqual(['1', '2', 'Закрыть']);
    expect(text(message)).toBe('Часовой пояс\n\n1. Первая\n2. Вторая');
  });

  test('множественный — «✓» на кнопке, «[x]»/«[ ]» в списке', () => {
    const message = shown(
      { ...PLAIN, choices: { tag: 'numbers' } },
      viewOf(
        [],
        [
          { value: 'a', label: 'Уральск', chosen: true },
          { value: 'b', label: 'Актау', chosen: false },
        ],
      ),
    );

    expect(labels(message)).toEqual(['1✓', '2', 'Закрыть']);
    expect(text(message)).toBe('Часовой пояс\n\n1. [x] Уральск\n2. [ ] Актау');
  });

  test('номера рядами поровну: 10 — 5 + 5, 4 — один ряд', () => {
    const ten = rowKeys(shown(NUMBERS, viewOf(cities(10))));
    const four = rowKeys(shown(NUMBERS, viewOf(cities(4))));

    expect(new Set(ten.slice(0, 5)).size).toBe(1);
    expect(new Set(ten.slice(5)).size).toBe(1);
    expect(ten[0]).not.toBe(ten[5]);
    expect(new Set(four).size).toBe(1);
    expect(four[0]).toBeDefined();
  });

  test('kit.choices — блок на месте представления, сборщик не дописывает', () => {
    const message = shown(
      {
        choices: { pick: 'numbers' },
        render: (_, kit) =>
          kit.message(
            new TextBuilder()
              .bold('Выбери город')
              .paragraph()
              .text(kit.choices('pick'))
              .paragraph()
              .text('Или напиши свою зону.')
              .build(),
          ),
      },
      viewOf([ORAL, AQTAU]),
    );

    expect(text(message)).toBe(
      [
        'Выбери город',
        '',
        '1. (•) Уральск (UTC+5): Asia/Oral',
        '2. ( ) Актау (UTC+5): Asia/Aqtau',
        '',
        'Или напиши свою зону.',
      ].join('\n'),
    );
  });

  test('представление убрало строки действия — блок не дописывается', () => {
    const message = shown(
      {
        choices: { pick: 'numbers' },
        render: (_, kit) =>
          kit.message(
            'Часовой пояс',
            kit.options.filter((option) => option.kind !== 'row'),
          ),
      },
      viewOf([ORAL, AQTAU]),
    );

    expect(text(message)).toBe('Часовой пояс');
  });

  test('строк нет — ни блока, ни кнопок номеров', () => {
    const message = shown(NUMBERS, viewOf([]));

    expect(text(message)).toBe('Часовой пояс');
    expect(labels(message)).toEqual(['Закрыть']);
  });
});

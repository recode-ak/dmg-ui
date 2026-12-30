import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import type { Message } from '../message/message.types';
import {
  MAX_HANDLES,
  MAX_LABEL_LENGTH,
  MAX_NAME_LENGTH,
  MAX_REFS,
} from './conversation.const';
import type { ConversationSnapshot, RefEntry } from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';

// Схема снимка беседы: пределы на массивах и строках, ссылка — `[a-z0-9]`
// до 16 знаков, номера — целые не меньше 0. Снимок экземпляра ядра внутри
// схема не проверяет — это делает ядро при восстановлении. Живое место —
// положение, хэш ключа следа (64 знака hex) и последнее сообщение по схеме
// сообщения с пределами. Путь — до 16 снимков экземпляров, их проверяет
// ядро. Внешние данные: мусор — не по схеме, без броска.

const LIST = { screen: 'exampleUi/todo/taskList', params: { page: 0 } };

const REFS: readonly RefEntry[] = [
  {
    ref: 'abcde1',
    kind: 'action',
    screen: 2,
    revision: 4,
    action: 'add',
    label: 'Добавить',
  },
  {
    ref: 'abcde2',
    kind: 'local',
    screen: 2,
    revision: 4,
    local: 'toggle',
    label: 'Свернуть',
  },
  {
    ref: 'abcde3',
    kind: 'confirm',
    screen: 2,
    revision: 4,
    action: 'remove',
    yes: true,
    input: { id: 'task-1', tags: ['а'] },
    label: 'Да',
  },
  {
    ref: 'abcde4',
    kind: 'choice',
    draft: 3,
    field: 'priority',
    value: 1,
    label: 'Низкий',
  },
  {
    ref: 'abcde5',
    kind: 'wizard',
    draft: 3,
    at: 'priority',
    act: 'next',
    label: 'След.',
  },
  {
    ref: 'abcde6',
    kind: 'page',
    of: 'screen',
    owner: 2,
    page: 1,
    label: 'Ещё',
  },
  { ref: 'abcde7', kind: 'open', address: LIST, label: 'К списку' },
  { ref: 'abcde8', kind: 'home', label: 'В начало' },
];

/** Последнее сообщение живого места — со стилями, ссылкой фрагмента и вариантами. */
const PLACE: Message = {
  kind: 'text',
  text: [
    { text: 'Мои задачи', styles: ['bold'] },
    { text: '\nХлеб — ', styles: [] },
    { text: 'карточка', styles: [], link: 'https://example.org/task' },
  ],
  options: [
    { ref: 'abcde1', label: 'Добавить' },
    { ref: 'abcde8', label: 'В начало' },
  ],
};

/** Форма черновика, как её отдаёт `InputForm.toJSON`: схема беседы смотрит только, что это объект. */
const FORM = {
  form: 1,
  requestId: 'r-1',
  fields: [
    { name: 'title', label: 'Название', kind: 'string', optional: false },
    {
      name: 'priority',
      label: 'Приоритет',
      kind: 'choice',
      optional: true,
      choices: [
        { value: 1, label: 'Низкий' },
        { value: 3, label: 'Высокий' },
      ],
    },
  ],
  values: { title: 'Хлеб' },
  entered: ['title'],
  issues: [],
};

const SNAPSHOT: ConversationSnapshot = {
  version: 2,
  person: '00000000-0000-4000-8000-000000000001',
  serial: 3,
  refs: REFS,
  seen: ['u1', 'u2'],
  notified: ['b'.repeat(64), 'c'.repeat(64)],
  screen: {
    serial: 2,
    instance: { address: LIST, state: { open: true }, revision: 4 },
    shown: 'a'.repeat(64),
    handles: ['h1', 'h2'],
    page: 0,
    latest: true,
    history: '0123456789abcdef'.repeat(4),
    message: PLACE,
  },
  draft: {
    serial: 3,
    screen: 2,
    address: LIST,
    target: { kind: 'action', action: 'add', revision: 4 },
    form: FORM,
    cursor: { kind: 'field', name: 'priority' },
    page: 0,
  },
};

const BARE: ConversationSnapshot = {
  version: 2,
  person: '00000000-0000-4000-8000-000000000001',
  serial: 0,
  refs: [],
  seen: [],
};

const valid = (value: unknown) =>
  v.safeParse(ConversationSnapshotSchema, value).success;

/** Запись перехода по ссылке `ref`. */
const openRef = (ref: string) => ({
  ref,
  kind: 'open',
  address: LIST,
  label: 'К списку',
});

/** Запись «Назад» живого экрана. */
const BACK = { ref: 'abcde9', kind: 'back', screen: 2, label: 'Назад' };

/** Запись действия строки живого экрана: вход строки — только в снимке. */
const ROW: RefEntry = {
  ref: 'abcdea',
  kind: 'row',
  screen: 2,
  revision: 4,
  action: 'open',
  input: { itemId: 'task-1' },
  label: 'Хлеб',
};

/** Запись действия уведомления: вход — только в снимке. */
const NOTICE: RefEntry = {
  ref: 'abcdeb',
  kind: 'notice',
  notification: 'exampleUi/todo/taskAssigned',
  action: 'complete',
  input: { taskId: 'task-1' },
  label: 'Выполнить',
};

/** Путь из `count` снимков экземпляров разных экранов, старые первыми. */
const steps = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    address: { screen: `exampleUi/todo/step${i}`, params: { page: i } },
    state: { selected: [`задача-${i}`] },
    revision: i,
  }));

/** `count` записей с разными ссылками. */
const manyRefs = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    openRef(`abcde${(i + 1).toString(36)}`),
  );

const manySeen = (count: number) =>
  Array.from({ length: count }, (_, i) => `u${i}`);

/** `count` ключей отсева уведомлений: SHA-256 в hex — 64 знака. */
const manyNotified = (count: number) =>
  Array.from({ length: count }, (_, i) => i.toString(16).padStart(64, '0'));

/** Снимок с живым экраном, у которого `handles` — `count` сообщений. */
const withHandles = (count: number) => ({
  ...SNAPSHOT,
  screen: {
    ...SNAPSHOT.screen,
    handles: Array.from({ length: count }, (_, i) => `h${i}`),
  },
});

/** Снимок, у живого места которого последнее сообщение — `message`. */
const withMessage = (message: unknown) => ({
  ...SNAPSHOT,
  screen: { ...SNAPSHOT.screen, message },
});

/** Сообщение места из `count` фрагментов без стилей. */
const fragments = (count: number) => ({
  ...PLACE,
  text: Array.from({ length: count }, (_, i) => ({
    text: `ф${i}`,
    styles: [],
  })),
});

/** Сообщение места с одним фрагментом-ссылкой длиной `length`. */
const linked = (length: number) => ({
  ...PLACE,
  text: [{ text: 'карточка', styles: [], link: 'h'.repeat(length) }],
});

/** Сообщение места с `count` вариантами. */
const options = (count: number) => ({
  ...PLACE,
  options: Array.from({ length: count }, (_, i) => ({
    ref: `abc${i.toString(36)}`,
    label: `В${i}`,
  })),
});

/** Последнее сообщение места с акцентом варианта и моментом во фрагменте. */
const PLACE_RICH: Message = {
  kind: 'text',
  text: [
    { text: 'Срок: ', styles: [] },
    {
      text: '18 ноября',
      styles: ['bold'],
      moment: { at: 1_800_000_000, show: 'date' },
    },
  ],
  options: [
    { ref: 'abcde1', label: 'Выполнить', accent: 'positive' },
    { ref: 'abcde8', label: 'Удалить', accent: 'danger' },
    { ref: 'abcde2', label: 'Подробнее' },
  ],
};

describe('ConversationSnapshotSchema', () => {
  test('снимок со всеми частями проходит схему и круг JSON без изменений', () => {
    const round = JSON.parse(JSON.stringify(SNAPSHOT));

    expect(round).toStrictEqual(SNAPSHOT);
    expect(v.parse(ConversationSnapshotSchema, round)).toStrictEqual(SNAPSHOT);
  });

  test('снимок с путём и записью back проходит схему и круг JSON без изменений', () => {
    const value = { ...SNAPSHOT, refs: [...REFS, BACK], path: steps(16) };
    const round = JSON.parse(JSON.stringify(value));

    expect(round).toStrictEqual(value);
    expect<unknown>(v.parse(ConversationSnapshotSchema, round)).toStrictEqual(
      value,
    );
  });

  test('снимок с записью row проходит схему и круг JSON без изменений', () => {
    const value = { ...SNAPSHOT, refs: [...REFS, ROW] };
    const round = JSON.parse(JSON.stringify(value));

    expect(round).toStrictEqual(value);
    expect<unknown>(v.parse(ConversationSnapshotSchema, round)).toStrictEqual(
      value,
    );
  });

  test('снимок с записью notice проходит схему и круг JSON без изменений', () => {
    const value = { ...SNAPSHOT, refs: [...REFS, NOTICE] };
    const round = JSON.parse(JSON.stringify(value));

    expect(round).toStrictEqual(value);
    expect<unknown>(v.parse(ConversationSnapshotSchema, round)).toStrictEqual(
      value,
    );
  });

  test('ключ interrupted во входящем снимке схема не принимает: подложенный признак не доходит до беседы', () => {
    const value = { ...SNAPSHOT, interrupted: true };

    const parsed = v.parse(ConversationSnapshotSchema, value);

    expect(valid(value)).toBe(true);
    expect('interrupted' in parsed).toBe(false);
    expect<unknown>(parsed).toStrictEqual(SNAPSHOT);
  });

  test('снимок без экрана и черновика — по схеме', () => {
    expect(v.parse(ConversationSnapshotSchema, BARE)).toStrictEqual(BARE);
  });

  test('черновик локального действия — по схеме', () => {
    const local = {
      ...SNAPSHOT,
      draft: {
        ...SNAPSHOT.draft,
        target: { kind: 'local', local: 'filter', revision: 4 },
      },
    };

    expect(valid(local)).toBe(true);
  });

  test('черновик на итоге — по схеме, круг JSON без изменений', () => {
    const summary = {
      ...SNAPSHOT,
      draft: { ...SNAPSHOT.draft, cursor: { kind: 'summary' }, page: 2 },
    };
    const round = JSON.parse(JSON.stringify(summary));

    expect<unknown>(v.parse(ConversationSnapshotSchema, round)).toStrictEqual(
      summary,
    );
  });

  test.each([
    ['ссылок 256', { ...BARE, refs: manyRefs(256) }],
    ['seen 128', { ...BARE, seen: manySeen(128) }],
    ['id в seen длиной 256', { ...BARE, seen: ['x'.repeat(256)] }],
    ['notified 128', { ...BARE, notified: manyNotified(128) }],
    ['ключ в notified длиной 64', { ...BARE, notified: ['x'.repeat(64)] }],
    ['пустой notified', { ...BARE, notified: [] }],
    ['ссылка длиной 16', { ...BARE, refs: [openRef('a'.repeat(16))] }],
    ['фрагментов сообщения места 1024', withMessage(fragments(1024))],
    ['ссылка фрагмента длиной 2048', withMessage(linked(2048))],
    [
      'текст фрагмента длиной 65 536',
      withMessage({
        ...PLACE,
        text: [{ text: 'т'.repeat(65_536), styles: [] }],
      }),
    ],
    [`вариантов сообщения места ${MAX_REFS}`, withMessage(options(MAX_REFS))],
    ['путь из 16 элементов', { ...BARE, path: steps(16) }],
    ['пустой путь', { ...BARE, path: [] }],
    ['запись back', { ...BARE, refs: [BACK] }],
    [
      'место без положения, хэша и сообщения (снимок прежней формы)',
      {
        ...SNAPSHOT,
        screen: {
          serial: 2,
          instance: SNAPSHOT.screen?.instance,
          shown: 'a'.repeat(64),
          handles: ['h1'],
          page: 0,
        },
      },
    ],
  ])('на пределе — по схеме: %s', (_, value) => {
    expect(valid(value)).toBe(true);
  });

  test.each([
    ['строка', 'снимок'],
    ['null', null],
    ['массив', [SNAPSHOT]],
    [
      'version: 1 (его читает LegacySnapshot, схема — только версию 2)',
      { ...SNAPSHOT, version: 1 },
    ],
    ['version: 3', { ...SNAPSHOT, version: 3 }],
    ['ссылка R1 (заглавная)', { ...BARE, refs: [openRef('R1')] }],
    ['ссылка длиннее 16', { ...BARE, refs: [openRef('a'.repeat(17))] }],
    ['пустая ссылка', { ...BARE, refs: [openRef('')] }],
    [
      'запись back без номера экрана',
      { ...BARE, refs: [{ ref: 'abcde1', kind: 'back', label: 'Назад' }] },
    ],
    [
      'запись row без номера экрана',
      {
        ...BARE,
        refs: [
          {
            ref: 'abcde1',
            kind: 'row',
            revision: 4,
            action: 'open',
            input: { itemId: 'task-1' },
            label: 'Хлеб',
          },
        ],
      },
    ],
    [
      'запись notice без notification',
      {
        ...BARE,
        refs: [
          {
            ref: 'abcdeb',
            kind: 'notice',
            action: 'complete',
            input: {},
            label: 'Выполнить',
          },
        ],
      },
    ],
    [
      'запись notice без action',
      {
        ...BARE,
        refs: [
          {
            ref: 'abcdeb',
            kind: 'notice',
            notification: 'exampleUi/todo/taskAssigned',
            input: {},
            label: 'Выполнить',
          },
        ],
      },
    ],
    [
      'запись неизвестного вида',
      { ...BARE, refs: [{ ref: 'abcde1', kind: 'jump', label: 'Прыжок' }] },
    ],
    ['ссылок 257', { ...BARE, refs: manyRefs(257) }],
    ['путь из 17 элементов', { ...BARE, path: steps(17) }],
    ['путь не массив', { ...BARE, path: { 0: steps(1)[0] } }],
    [
      'запись back с номером экрана строкой',
      { ...BARE, refs: [{ ...BACK, screen: '2' }] },
    ],
    [
      'запись back с отрицательным номером экрана',
      { ...BARE, refs: [{ ...BACK, screen: -1 }] },
    ],
    [
      'запись back с подписью длиннее 1024',
      { ...BARE, refs: [{ ...BACK, label: 'л'.repeat(MAX_LABEL_LENGTH + 1) }] },
    ],
    ['seen 129', { ...BARE, seen: manySeen(129) }],
    ['id в seen длиннее 256', { ...BARE, seen: ['x'.repeat(257)] }],
    ['notified 129', { ...BARE, notified: manyNotified(129) }],
    ['ключ в notified длиннее 64', { ...BARE, notified: ['x'.repeat(65)] }],
    ['notified не массив строк', { ...BARE, notified: [1] }],
    ['отрицательный номер снимка', { ...SNAPSHOT, serial: -1 }],
    ['дробный номер снимка', { ...SNAPSHOT, serial: 1.5 }],
    [
      'отрицательный номер экрана',
      { ...SNAPSHOT, screen: { ...SNAPSHOT.screen, serial: -1 } },
    ],
    [
      'отрицательный номер черновика',
      { ...SNAPSHOT, draft: { ...SNAPSHOT.draft, serial: -1 } },
    ],
    [
      'отрицательный номер экрана в записи',
      { ...BARE, refs: [{ ...REFS[0], screen: -1 }] },
    ],
    ['handles 33', withHandles(33)],
    ['person длиннее 64', { ...BARE, person: 'p'.repeat(65) }],
    [
      'отпечаток длиннее 64',
      { ...SNAPSHOT, screen: { ...SNAPSHOT.screen, shown: 'a'.repeat(65) } },
    ],
    [
      'подпись длиннее 1024',
      { ...BARE, refs: [{ ...REFS[0], label: 'л'.repeat(1025) }] },
    ],
    [
      'имя действия длиннее 256',
      { ...BARE, refs: [{ ...REFS[0], action: 'a'.repeat(257) }] },
    ],
    [
      'поле шага длиннее 256',
      { ...BARE, refs: [{ ...REFS[3], field: 'f'.repeat(257) }] },
    ],
    [
      'имя поля курсора черновика длиннее 256',
      {
        ...SNAPSHOT,
        draft: {
          ...SNAPSHOT.draft,
          cursor: { kind: 'field', name: 'f'.repeat(MAX_NAME_LENGTH + 1) },
        },
      },
    ],
    [
      'положение не boolean',
      { ...SNAPSHOT, screen: { ...SNAPSHOT.screen, latest: 'да' } },
    ],
    [
      'хэш ключа следа не hex',
      { ...SNAPSHOT, screen: { ...SNAPSHOT.screen, history: 'z'.repeat(64) } },
    ],
    [
      'хэш ключа следа длиннее 64',
      { ...SNAPSHOT, screen: { ...SNAPSHOT.screen, history: 'a'.repeat(65) } },
    ],
    ['сообщение места не по схеме', withMessage({ kind: 'text', text: [] })],
    ['сообщение места другого вида', withMessage({ ...PLACE, kind: 'image' })],
    ['фрагментов сообщения места 1025', withMessage(fragments(1025))],
    [
      'текст фрагмента длиннее 65 536',
      withMessage({
        ...PLACE,
        text: [{ text: 'т'.repeat(65_537), styles: [] }],
      }),
    ],
    ['ссылка фрагмента длиннее 2048', withMessage(linked(2049))],
    [
      'стиль фрагмента не из списка',
      withMessage({ ...PLACE, text: [{ text: 'т', styles: ['underline'] }] }),
    ],
    [
      `вариантов сообщения места ${MAX_REFS + 1}`,
      withMessage(options(MAX_REFS + 1)),
    ],
    [
      'ссылка варианта сообщения места R1 (заглавная)',
      withMessage({ ...PLACE, options: [{ ref: 'R1', label: 'Да' }] }),
    ],
    [
      'подпись варианта сообщения места длиннее 1024',
      withMessage({
        ...PLACE,
        options: [{ ref: 'abcde1', label: 'л'.repeat(MAX_LABEL_LENGTH + 1) }],
      }),
    ],
  ])('мусор — не по схеме, без броска: %s', (_, value) => {
    expect(() => v.safeParse(ConversationSnapshotSchema, value)).not.toThrow();
    expect(valid(value)).toBe(false);
  });

  test('снимок крупного экрана на пределах проходит схему', () => {
    const label = 'л'.repeat(MAX_LABEL_LENGTH);
    const big = {
      ...SNAPSHOT,
      screen: {
        ...SNAPSHOT.screen,
        handles: Array.from({ length: MAX_HANDLES }, (_, i) => `h${i}`),
      },
      draft: {
        ...SNAPSHOT.draft,
        cursor: { kind: 'field', name: 'f'.repeat(MAX_NAME_LENGTH) },
      },
      refs: [{ ...REFS[0], label }],
    };

    expect(valid(big)).toBe(true);
  });

  test('элементы пути схемой не проверяются: мусор в них проходит схему — его отвергает ядро при «Назад»', () => {
    const value = {
      ...BARE,
      path: ['мусор', null, { revision: -1 }, [1, 2]],
    };

    expect<unknown>(v.parse(ConversationSnapshotSchema, value)).toStrictEqual(
      value,
    );
  });

  test('instance схемой не проверяется: мусор в нём проходит схему — его отвергает ядро', () => {
    for (const instance of ['мусор', null, { revision: -1 }, [1, 2]]) {
      const value = { ...SNAPSHOT, screen: { ...SNAPSHOT.screen, instance } };

      expect<unknown>(v.parse(ConversationSnapshotSchema, value)).toStrictEqual(
        value,
      );
    }
  });

  test('акцент вариантов и момент фрагмента проходят круг JSON и схему без потерь', () => {
    const value = withMessage(PLACE_RICH);
    const round = JSON.parse(JSON.stringify(value));

    const parsed = v.parse(ConversationSnapshotSchema, round);

    expect<unknown>(parsed).toStrictEqual(value);
    expect<unknown>(parsed.screen?.message).toStrictEqual(PLACE_RICH);
  });

  test('снимок места без акцента и момента (прежний) читается как есть, без полей', () => {
    const parsed = v.parse(ConversationSnapshotSchema, withMessage(PLACE));
    const message = parsed.screen?.message;

    expect(message).toStrictEqual(PLACE);
    expect('accent' in (message?.options[0] ?? {})).toBe(false);
    expect('moment' in (message?.text[0] ?? {})).toBe(false);
    expect('links' in (message ?? {})).toBe(false);
  });

  test('кнопки-ссылки места проходят снимок и круг JSON без потерь', () => {
    const links = [
      { label: 'Войти в группу', url: 'https://example.org/join' },
      { label: 'Справка', url: 'https://example.org/help' },
    ];
    const value = withMessage({ ...PLACE, links });
    const round = JSON.parse(JSON.stringify(value));

    const parsed = v.parse(ConversationSnapshotSchema, round);

    expect<unknown>(parsed).toStrictEqual(value);
    expect(parsed.screen?.message?.links).toStrictEqual(links);
  });

  test('пустой список ссылок читается как список: ключ в снимке сохраняется', () => {
    const parsed = v.parse(
      ConversationSnapshotSchema,
      withMessage({ ...PLACE, links: [] }),
    );

    expect(parsed.screen?.message?.links).toStrictEqual([]);
  });

  test.each([
    [
      'адрес ссылки длиннее 2048',
      { ...PLACE, links: [{ label: 'Да', url: 'h'.repeat(2049) }] },
    ],
    [
      `ссылок ${MAX_REFS + 1}`,
      {
        ...PLACE,
        links: Array.from({ length: MAX_REFS + 1 }, (_, i) => ({
          label: `С${i}`,
          url: 'https://example.org/1',
        })),
      },
    ],
    [
      'подпись ссылки длиннее 1024',
      {
        ...PLACE,
        links: [
          { label: 'л'.repeat(MAX_LABEL_LENGTH + 1), url: 'https://a.b' },
        ],
      },
    ],
    ['ссылка не объект', { ...PLACE, links: ['https://example.org/join'] }],
    [
      'ссылки не массив',
      { ...PLACE, links: { label: 'Да', url: 'https://a.b' } },
    ],
  ])('мусор в ссылках места — не по схеме: %s', (_, message) => {
    expect(() =>
      v.safeParse(ConversationSnapshotSchema, withMessage(message)),
    ).not.toThrow();
    expect(valid(withMessage(message))).toBe(false);
  });

  test.each([
    [
      'акцент вне перечня',
      { ...PLACE, options: [{ ref: 'abcde1', label: 'А', accent: 'red' }] },
    ],
    [
      'вид показа момента вне перечня',
      {
        ...PLACE,
        text: [{ text: 'х', styles: [], moment: { at: 1, show: 'week' } }],
      },
    ],
    [
      'at момента дробное',
      {
        ...PLACE,
        text: [{ text: 'х', styles: [], moment: { at: 1.5, show: 'date' } }],
      },
    ],
    [
      'at момента отрицательное',
      {
        ...PLACE,
        text: [{ text: 'х', styles: [], moment: { at: -1, show: 'date' } }],
      },
    ],
    [
      'момент без show',
      { ...PLACE, text: [{ text: 'х', styles: [], moment: { at: 1 } }] },
    ],
  ])('сообщение места с недопустимым полем не по схеме: %s', (_, message) => {
    expect(valid(withMessage(message))).toBe(false);
  });
});

describe('ConversationSnapshotSchema: черновик мастера — данные, форму проверяет ядро', () => {
  test('форма — любой объект: её содержимое схема беседы не проверяет (InputForm.fromJson)', () => {
    const odd = {
      ...SNAPSHOT,
      draft: { ...SNAPSHOT.draft, form: { form: 99 } },
    };

    expect(valid(odd)).toBe(true);
  });

  test('адрес и страница вариантов проходят круг JSON без потерь', () => {
    const value = {
      ...SNAPSHOT,
      draft: { ...SNAPSHOT.draft, address: LIST, page: 3 },
    };
    const parsed = v.parse(
      ConversationSnapshotSchema,
      JSON.parse(JSON.stringify(value)),
    );

    expect<unknown>(parsed.draft).toStrictEqual(value.draft);
  });

  test.each([
    ['форма — строка', { form: 'мусор' }],
    ['формы нет', { form: undefined }],
    ['форма — null', { form: null }],
    ['форма — число', { form: 1 }],
    ['курсора нет', { cursor: undefined }],
    ['вид курсора неизвестный', { cursor: { kind: 'done' } }],
    ['курсор-поле без имени', { cursor: { kind: 'field' } }],
    ['курсор — строка вместо объекта', { cursor: 'итог' }],
    ['адреса нет', { address: undefined }],
    ['адрес не по схеме', { address: { params: {} } }],
    [
      'цель неизвестного вида',
      { target: { kind: 'story', story: 'x', revision: 4 } },
    ],
    ['цель без ревизии', { target: { kind: 'action', action: 'add' } }],
    ['страница отрицательная', { page: -1 }],
    ['страница дробная', { page: 1.5 }],
    ['номер экрана отрицательный', { screen: -1 }],
    ['номер мастера дробный', { serial: 1.5 }],
  ])('черновик не по схеме, без броска: %s', (_, patch) => {
    const value = {
      ...SNAPSHOT,
      draft: { ...SNAPSHOT.draft, ...patch },
    };

    expect(() => v.safeParse(ConversationSnapshotSchema, value)).not.toThrow();
    expect(valid(value)).toBe(false);
  });

  test('запись шага мастера: пустое имя поля — итог — проходит схему', () => {
    const summary = {
      ...BARE,
      refs: [
        {
          ref: 'abcde1',
          kind: 'wizard',
          draft: 3,
          at: '',
          act: 'send',
          label: '✅ Отправить',
        },
      ],
    };

    expect(valid(summary)).toBe(true);
  });

  test.each([
    'prev',
    'next',
    'clear',
    'send',
    'cancel',
    'cancelYes',
    'resume',
    'restart',
    'cancelNo',
  ])('запись шага мастера: действие %s проходит схему', (act) => {
    const value = {
      ...BARE,
      refs: [
        {
          ref: 'abcde1',
          kind: 'wizard',
          draft: 3,
          at: 'title',
          act,
          label: 'л',
        },
      ],
    };

    expect(valid(value)).toBe(true);
  });

  test.each([
    ['действие неизвестное', { act: 'skip' }],
    ['без действия', { act: undefined }],
    ['без поля', { at: undefined }],
    ['номер мастера отрицательный', { draft: -1 }],
    ['подпись длиннее 1024', { label: 'л'.repeat(MAX_LABEL_LENGTH + 1) }],
    ['имя поля длиннее 256', { at: 'f'.repeat(MAX_NAME_LENGTH + 1) }],
  ])('запись шага мастера не по схеме: %s', (_, patch) => {
    const entry = {
      ref: 'abcde1',
      kind: 'wizard',
      draft: 3,
      at: 'title',
      act: 'next',
      label: 'След.',
      ...patch,
    };

    expect(valid({ ...BARE, refs: [entry] })).toBe(false);
  });

  test('запись skip удалена: прежний вид шага — не по схеме', () => {
    const skip = {
      ref: 'abcde1',
      kind: 'skip',
      draft: 3,
      field: 'note',
      label: 'Пропустить',
    };

    expect(valid({ ...BARE, refs: [skip] })).toBe(false);
  });
});

describe('снимок беседы — отметка начатого дела', () => {
  const screen = SNAPSHOT.screen as NonNullable<ConversationSnapshot['screen']>;
  const marked: ConversationSnapshot = {
    ...SNAPSHOT,
    refs: [{ ...NOTICE, begun: true } as RefEntry],
    screen: { ...screen, doubt: { unsure: true } },
  };

  test('снимок без отметки читается', () => {
    expect(v.parse(ConversationSnapshotSchema, SNAPSHOT)).toEqual(SNAPSHOT);
  });

  test('сомнение экрана и отметка записи уведомления проходят круг', () => {
    const read = v.parse(
      ConversationSnapshotSchema,
      JSON.parse(JSON.stringify(marked)),
    );

    expect(read).toEqual(marked);
  });

  test('повторённая отправка проходит круг; снимок без ключа читается', () => {
    const resent: ConversationSnapshot = {
      ...SNAPSHOT,
      screen: { ...screen, resent: { to: 3, unsure: true } },
    };

    const read = v.parse(
      ConversationSnapshotSchema,
      JSON.parse(JSON.stringify(resent)),
    );

    expect(read).toEqual(resent);
    expect(
      v.parse(ConversationSnapshotSchema, SNAPSHOT).screen,
    ).not.toHaveProperty('resent');
  });

  // На этом держится откат: прежняя версия читает снимок новой.
  test('незнакомый ключ экрана и записи ссылки отбрасывается без ошибки', () => {
    const read = v.parse(ConversationSnapshotSchema, {
      ...SNAPSHOT,
      refs: [{ ...NOTICE, later: true }],
      screen: { ...screen, later: true },
    });

    expect(read.refs).toEqual([NOTICE]);
    expect(read.screen).not.toHaveProperty('later');
  });
});

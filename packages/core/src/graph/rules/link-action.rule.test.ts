import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { ScreenSpec } from '../../manifest/screen-def';

// UI-43 (D-UI-168): путь действия-ссылки ведёт к строковому полю `data`
// экрана или уведомления, ссылка не основное действие экрана; тексты — в
// rules.md. Сочетания ссылки с `uc`/`to`/`input` ловит конструктор Def.

const RULE = 'UI-43';
const ACTION = 'miniUi/todo/a/join';
const NOTICE_ACTION = 'miniUi/todo/n/join';

const described = <S extends v.GenericSchema>(schema: S) =>
  v.pipe(schema, v.description('Поле'));

/** Действие-ссылка по пути `link`. */
const join = (link: string) => ({
  label: 'Войти',
  description: 'Приглашение в группу.',
  link,
});

/** Строки UI-43 экрана `a` с данными `data` и ссылкой `join` по пути `link`. */
const screenLines = (
  data: Record<string, v.GenericSchema>,
  link: string,
  over: Partial<ScreenSpec> = {},
) =>
  new UiScene({
    screens: [
      UiScene.screen('a', {
        data: v.object(data),
        actions: { join: join(link) },
        ...over,
      }),
    ],
  })
    .report()
    .rule(RULE);

/** Строки UI-43 уведомления `n` с данными `data` и ссылкой `join` по пути `link`. */
const noticeLines = (data: Record<string, v.GenericSchema>, link: string) =>
  new UiScene({
    screens: [],
    notifications: [
      UiScene.notification('n', {
        data: v.object(data),
        actions: { join: join(link) },
      }),
    ],
  })
    .report()
    .rule(RULE);

describe('UI-43: форма действия-ссылки экрана', () => {
  test.each([
    ['строка верхнего уровня', { invite: described(v.string()) }, 'invite'],
    [
      'вложенный путь через необязательного родителя',
      { group: v.optional(v.object({ invite: described(v.string()) })) },
      'group.invite',
    ],
    [
      'необязательное поле',
      { invite: v.optional(described(v.string())) },
      'invite',
    ],
    [
      'nullable строка',
      { invite: described(v.nullable(v.string())) },
      'invite',
    ],
    ['nullish строка', { invite: v.nullish(described(v.string())) }, 'invite'],
    [
      'вложенный путь через nullish-родителя',
      { group: v.nullish(v.object({ invite: described(v.string()) })) },
      'group.invite',
    ],
    [
      'вложенный путь через nullable-родителя',
      {
        group: described(
          v.nullable(v.object({ invite: described(v.string()) })),
        ),
      },
      'group.invite',
    ],
  ] as const)('без нарушений: %s', (_, data, link) => {
    expect(screenLines(data, link)).toEqual([]);
  });

  test('нарушение: пути нет в данных экрана', () => {
    expect(
      screenLines({ invite: described(v.string()) }, 'group.missing'),
    ).toEqual([
      `UI-43: действие ${ACTION}: пути group.missing нет в данных экрана`,
    ]);
  });

  test.each([
    ['число', described(v.number())],
    ['объект', v.object({ at: described(v.string()) })],
    ['массив', described(v.array(described(v.string())))],
    ['nullable число', described(v.nullable(v.number()))],
    ['строка или число', described(v.union([v.string(), v.number()]))],
  ] as const)('нарушение: путь ведёт к полю «%s» — не к строке', (_, field) => {
    expect(screenLines({ invite: field }, 'invite')).toEqual([
      `UI-43: действие ${ACTION}: путь invite ведёт не к строке`,
    ]);
  });

  test('нарушение: ссылка — основное действие экрана', () => {
    expect(
      screenLines({ invite: described(v.string()) }, 'invite', {
        primary: 'join',
      }),
    ).toEqual([
      `UI-43: действие ${ACTION}: действие-ссылка не может быть основным`,
    ]);
  });

  test('нарушение: ссылка — основное действие с битым путём — две строки', () => {
    expect(
      screenLines({ invite: described(v.string()) }, 'missing', {
        primary: 'join',
      }),
    ).toEqual([
      `UI-43: действие ${ACTION}: пути missing нет в данных экрана`,
      `UI-43: действие ${ACTION}: действие-ссылка не может быть основным`,
    ]);
  });

  test('нарушение: ключ прототипа — пути нет', () => {
    expect(screenLines({ invite: described(v.string()) }, '__proto__')).toEqual(
      [`UI-43: действие ${ACTION}: пути __proto__ нет в данных экрана`],
    );
  });

  const enrolled = v.object({
    kind: v.literal('enrolled'),
    invite: described(v.string()),
  });
  const waiting = v.object({ kind: v.literal('waiting') });

  test.each([
    [
      'поле в одной ветви v.variant (в другой поля нет — нет и ссылки)',
      { state: v.variant('kind', [enrolled, waiting]) },
      'state.invite',
    ],
    [
      'поле в ветви v.union объектов',
      { state: v.union([enrolled, waiting]) },
      'state.invite',
    ],
    [
      'ветвь v.variant внутри nullable-родителя',
      { state: v.nullable(v.variant('kind', [enrolled, waiting])) },
      'state.invite',
    ],
    [
      'вложенный объект в ветви варианта',
      {
        state: v.variant('kind', [
          v.object({
            kind: v.literal('in'),
            group: v.object({ invite: described(v.string()) }),
          }),
          waiting,
        ]),
      },
      'state.group.invite',
    ],
  ] as const)('без нарушений: %s', (_, data, link) => {
    expect(screenLines(data, link)).toEqual([]);
  });

  test('нарушение: поля нет ни в одной ветви варианта', () => {
    expect(
      screenLines(
        { state: v.variant('kind', [enrolled, waiting]) },
        'state.missing',
      ),
    ).toEqual([
      `UI-43: действие ${ACTION}: пути state.missing нет в данных экрана`,
    ]);
  });

  test('нарушение: в одной ветви поле строка, в другой — нет', () => {
    expect(
      screenLines(
        {
          state: v.variant('kind', [
            enrolled,
            v.object({
              kind: v.literal('other'),
              invite: described(v.number()),
            }),
          ]),
        },
        'state.invite',
      ),
    ).toEqual([
      `UI-43: действие ${ACTION}: путь state.invite ведёт не к строке`,
    ]);
  });

  test('экран без ссылок — без нарушений', () => {
    expect(
      new UiScene({
        screens: [
          UiScene.screen('a', {
            actions: { done: { label: 'Готово', description: 'Конец.' } },
          }),
        ],
      })
        .report()
        .rule(RULE),
    ).toEqual([]);
  });
});

describe('UI-43: форма действия-ссылки уведомления', () => {
  test('без нарушений: путь ведёт к необязательной строке данных уведомления', () => {
    expect(
      noticeLines({ invite: v.optional(described(v.string())) }, 'invite'),
    ).toEqual([]);
  });

  test('нарушение: пути нет в данных уведомления', () => {
    expect(noticeLines({ title: described(v.string()) }, 'invite')).toEqual([
      `UI-43: действие уведомления ${NOTICE_ACTION}: пути invite нет в данных уведомления`,
    ]);
  });

  test('без нарушений: путь через nullish-родителя данных уведомления', () => {
    expect(
      noticeLines(
        { group: v.nullish(v.object({ invite: described(v.string()) })) },
        'group.invite',
      ),
    ).toEqual([]);
  });

  test('без нарушений: путь через ветвь v.variant данных уведомления', () => {
    expect(
      noticeLines(
        {
          state: v.variant('kind', [
            v.object({ kind: v.literal('a'), invite: described(v.string()) }),
            v.object({ kind: v.literal('b') }),
          ]),
        },
        'state.invite',
      ),
    ).toEqual([]);
  });

  test('нарушение: путь ведёт не к строке', () => {
    expect(noticeLines({ invite: described(v.boolean()) }, 'invite')).toEqual([
      `UI-43: действие уведомления ${NOTICE_ACTION}: путь invite ведёт не к строке`,
    ]);
  });
});

import { describe, expect, test } from 'bun:test';
import {
  type ActionField,
  type InstanceView,
  type RowChoice,
  ScreenPreview,
} from 'dmg-ui';
import {
  ExampleUiSetDef,
  exampleCodes,
  LIST_ID,
  OWNER,
  UserCardScreenDef,
} from 'dmg-ui/example';
import { examplePagesViews } from '../../testing/text-views/example-pages.views';
import { PAGE_TEXTS, PageRenderer } from './page-renderer';

// Строка поля формы в тексте страницы: подпись, необязательность, вид ввода
// и после него — подсказка, «Пример: …» и «Пределы: …» (`FieldInput.limitsText`)
// через «; » после тире; пустые части опускаются. Вид — собранный вручную,
// без исполнителя: проверяется только рендер.

const CONTEXT = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
};

/** Вид списка с одним доступным действием `jumpTo` и заданными полями. */
const viewOf = (fields: readonly ActionField[]): InstanceView => ({
  screen: LIST_ID,
  address: { screen: LIST_ID, params: { page: 0 } },
  revision: 1,
  status: 'ready',
  data: { tasks: [] },
  state: { selected: [] },
  context: CONTEXT,
  actions: [{ name: 'jumpTo', availability: { kind: 'available' }, fields }],
  locals: [],
});

const renderer = new PageRenderer(examplePagesViews());

/** Строки поля в тексте вида — между заголовком формы и её кнопкой. */
const fieldLines = (fields: readonly ActionField[]): string[] =>
  renderer
    .screen(viewOf(fields))
    .split('\n')
    .filter((line) => line.startsWith('  ') && !line.startsWith('  ['));

const PART: ActionField = {
  name: 'part',
  label: 'Часть',
  kind: 'number',
  optional: false,
  hint: 'Номер части списка, с первой',
  example: 2,
  limits: { min: 1, max: 99, integer: true },
};

describe('PageRenderer — подсказка, пример и пределы поля', () => {
  test('все части: подпись, пустой ввод, затем подсказка, пример и пределы одной строкой', () => {
    expect(fieldLines([PART])).toEqual([
      '  Часть: ____ — Номер части списка, с первой; Пример: 2; Пределы: от 1 до 99, целое',
    ]);
  });

  test('только подсказка: без примера и пределов', () => {
    const { example: _e, limits: _l, ...rest } = PART;

    expect(fieldLines([rest])).toEqual([
      '  Часть: ____ — Номер части списка, с первой',
    ]);
  });

  test('только пример и только пределы — каждый сам по себе', () => {
    const { hint: _h, limits: _l, ...exampleOnly } = PART;
    const { hint: _h2, example: _e, ...limitsOnly } = PART;

    expect(fieldLines([exampleOnly])).toEqual(['  Часть: ____ — Пример: 2']);
    expect(fieldLines([limitsOnly])).toEqual([
      '  Часть: ____ — Пределы: от 1 до 99, целое',
    ]);
  });

  test('пример-строка показывается как есть', () => {
    const { hint: _h, limits: _l, ...rest } = PART;
    const text: ActionField = {
      ...rest,
      kind: 'string',
      example: 'Купить хлеб',
    };

    expect(fieldLines([text])).toEqual(['  Часть: ____ — Пример: Купить хлеб']);
  });

  test('ничего из трёх — строка прежняя, без тире', () => {
    expect(
      fieldLines([
        { name: 'part', label: 'Часть', kind: 'number', optional: false },
      ]),
    ).toEqual(['  Часть: ____']);
  });

  test('необязательное поле: пометка стоит до двоеточия, подсказка — после ввода', () => {
    expect(fieldLines([{ ...PART, optional: true }])).toEqual([
      '  Часть (необязательно): ____ — Номер части списка, с первой; Пример: 2; Пределы: от 1 до 99, целое',
    ]);
  });

  test('поле с вариантами: варианты через « | », подсказка после них', () => {
    const choice: ActionField = {
      name: 'level',
      label: 'Уровень',
      kind: 'choice',
      optional: false,
      hint: 'Насколько важно',
      choices: [
        { value: 'low', label: 'Низкий' },
        { value: 'high', label: 'Высокий' },
      ],
    };

    expect(fieldLines([choice])).toEqual([
      '  Уровень: Низкий | Высокий — Насколько важно',
    ]);
  });
});

describe('PAGE_TEXTS — подписи шагового режима и счётчиков формы', () => {
  test('кнопки шагов', () => {
    expect(PAGE_TEXTS.next).toBe('Дальше');
    expect(PAGE_TEXTS.prev).toBe('Назад');
  });

  test('chosen — «выбрано k из m»', () => {
    expect(PAGE_TEXTS.chosen(2, 5)).toBe('выбрано 2 из 5');
    expect(PAGE_TEXTS.chosen(0, 3)).toBe('выбрано 0 из 3');
  });

  test('counter — «n / max»', () => {
    expect(PAGE_TEXTS.counter(12, 500)).toBe('12 / 500');
    expect(PAGE_TEXTS.counter(0, 80)).toBe('0 / 80');
  });
});

describe('PageRenderer — действие-ссылка (D-UI-168)', () => {
  test('ссылка — строкой «подпись: адрес» на месте действия в порядке вида, не кнопкой', () => {
    const base = viewOf([]);
    const view: InstanceView = {
      ...base,
      actions: [
        {
          name: 'join',
          availability: { kind: 'available' },
          fields: [],
          link: 'https://example.org/join',
        },
        ...base.actions,
      ],
    };

    expect(renderer.screen(view)).toBe(
      renderer
        .screen(base)
        .replace(
          '  [К части]',
          'join: https://example.org/join\n\n  [К части]',
        ),
    );
  });

  test('карточка пользователя примера: подпись ссылки — из Def, адрес — из вида', async () => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(UserCardScreenDef, 'active', CONTEXT);

    expect(renderer.screen(view)).toBe(
      [
        '# Пользователь',
        'Учётная запись активна',
        `Страница пользователя: https://example.org/users/${OWNER}`,
        '  [К моим задачам]',
        '  [Закрыть]',
      ].join('\n\n'),
    );
  });
});

describe('PageRenderer — блок строк (действия строки)', () => {
  const ROW = { kind: 'available' } as const;
  const OFF = { kind: 'disabled', text: 'Задач нет' } as const;
  const TASK_FIELD: ActionField = {
    name: 'taskId',
    label: 'Идентификатор задачи',
    kind: 'choice',
    optional: false,
  };
  const BREAD = { value: 'b1', label: 'Хлеб' };
  const MILK = { value: 'm2', label: 'Молоко' };
  const DONE: readonly RowChoice[] = [
    { value: 'b1', label: '✅ Выполнить' },
    { value: 'm2', label: '✅ Выполнить' },
  ];

  /** Вид списка: `open` и `complete` над `tasks` вокруг `jumpTo`. */
  const listed = (
    open: InstanceView['actions'][number]['availability'] = ROW,
    complete: InstanceView['actions'][number]['availability'] = ROW,
    rows: {
      open?: readonly RowChoice[];
      complete?: readonly RowChoice[];
    } = {},
  ): InstanceView => {
    const base = viewOf([PART]);
    return {
      ...base,
      actions: [
        {
          name: 'open',
          availability: open,
          fields: [TASK_FIELD],
          rows: rows.open ?? [BREAD, MILK],
        },
        ...base.actions,
        {
          name: 'complete',
          availability: complete,
          fields: [TASK_FIELD],
          rows: rows.complete ?? DONE,
        },
      ],
    };
  };

  /** Текст вида без действий строки: заголовок, тело и форма `jumpTo`. */
  const plain = renderer.screen(viewOf([PART]));
  const JUMP = '  Часть: ____';

  test('пара на одном списке — блок на месте первого действия: строка с кнопками [подпись] [подпись]; форм выбора нет', () => {
    expect(renderer.screen(listed())).toBe(
      plain.replace(
        JUMP,
        `  [Хлеб] [✅ Выполнить]\n  [Молоко] [✅ Выполнить]\n\n${JUMP}`,
      ),
    );
  });

  test('одиночное действие строки — тот же блок с одной кнопкой у строки', () => {
    const view = listed();
    const single = {
      ...view,
      actions: view.actions.filter((action) => action.name !== 'complete'),
    };

    expect(renderer.screen(single)).toBe(
      plain.replace(JUMP, `  [Хлеб]\n  [Молоко]\n\n${JUMP}`),
    );
  });

  test('отключённое действие не показано: блок — по доступным, на месте первого доступного', () => {
    expect(renderer.screen(listed(OFF))).toBe(
      `${plain}\n\n  [✅ Выполнить]\n  [✅ Выполнить]`,
    );
    expect(renderer.screen(listed(ROW, OFF))).toBe(
      plain.replace(JUMP, `  [Хлеб]\n  [Молоко]\n\n${JUMP}`),
    );
  });

  test('все действия строки отключены или строк нет — блока нет', () => {
    expect(renderer.screen(listed(OFF, OFF))).toBe(plain);
    expect(renderer.screen(listed(ROW, ROW, { open: [], complete: [] }))).toBe(
      plain,
    );
  });

  test('отмеченная строка — «✅ » перед подписью', () => {
    const view = listed(ROW, ROW, {
      open: [
        { ...BREAD, chosen: true },
        { ...MILK, chosen: false },
      ],
    });

    expect(renderer.screen(view)).toContain(
      '  [✅ Хлеб] [✅ Выполнить]\n  [Молоко] [✅ Выполнить]',
    );
  });
});

import { describe, expect, test } from 'bun:test';
import { CreateTaskUcDef, TaskErrors } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { PlugSpec } from '../../manifest/plug-def';
import { PlugShow } from '../../manifest/plug-show';
import type { SocketSpec } from '../../manifest/socket-def';

const TEXTS = { label: 'Подпись', description: 'Описание.' };
const DONE = { done: TEXTS };

/** Строки UI-13 для сцены: экран `a` в сторис `s` с заданными частями. */
const run = (
  screen: Parameters<typeof UiScene.screen>[1] = {},
  story: Parameters<typeof UiScene.story>[2] = {},
) => {
  const a = UiScene.screen('a', screen);
  return new UiScene({
    screens: [a],
    stories: [UiScene.story('s', [a], story)],
  }).report();
};

describe('UI-13: тексты узлов и элементов заполнены', () => {
  test('нарушение: пустая подпись экрана', () => {
    const report = run({ label: '' });

    expect(report.code).toBe(1);
    expect(report.rule('UI-13')).toEqual([
      expect.stringContaining(
        'UI-13: miniUi/todo/a: пустой или не заполненный (TODO) label у',
      ),
    ]);
  });

  test('нарушение: описание сторис начинается с TODO', () => {
    const [line, ...rest] = run({}, { description: 'TODO: описать' }).rule(
      'UI-13',
    );

    expect(rest).toEqual([]);
    expect(line).toStartWith(
      'UI-13: miniUi/todo/s: пустой или не заполненный (TODO) description у',
    );
  });

  test('нарушение: пустая подпись действия — узел действия', () => {
    const action = { label: '', description: 'Вызов.', uc: CreateTaskUcDef };

    const [line] = run({ actions: { go: action } }).rule('UI-13');

    expect(line).toStartWith(
      'UI-13: miniUi/todo/a/go: пустой или не заполненный (TODO) label у',
    );
  });

  test('нарушение: пустое описание заметки экрана (D-UI-175)', () => {
    const [line] = run({
      notes: { saved: { ...TEXTS, description: 'TODO' } },
    }).rule('UI-13');

    expect(line).toStartWith('UI-13: miniUi/todo/a: ');
    expect(line).toContain('description');
    expect(line).toContain('заметки saved');
  });

  test('нарушение: пустая подпись заметки действия уведомления', () => {
    const n = UiScene.notification('n', {
      notes: { moved: { ...TEXTS, label: '' } },
    });

    expect(
      new UiScene({ screens: [], notifications: [n] }).report().rule('UI-13'),
    ).toEqual([
      'UI-13: miniUi/todo/n: пустой или не заполненный (TODO) label у заметки moved',
    ]);
  });

  test('нарушение: пустые или TODO слова repeat у действия экрана и уведомления (D-UI-292)', () => {
    const action = { ...TEXTS, uc: CreateTaskUcDef };
    const n = UiScene.notification('n', {
      actions: {
        go: { ...action, input: {}, reply: 'Да', repeat: { note: 'TODO' } },
      },
    });
    const a = UiScene.screen('a', {
      actions: {
        empty: { ...action, repeat: { note: ' ' } },
        silent: { ...action, repeat: true },
        said: { ...action, repeat: { note: 'Ещё раз.' } },
      },
    });

    expect(
      new UiScene({
        screens: [a],
        stories: [UiScene.story('s', [a])],
        notifications: [n],
      })
        .report()
        .rule('UI-13'),
    ).toEqual([
      'UI-13: miniUi/todo/a/empty: пустой или не заполненный (TODO) repeat.note',
      'UI-13: miniUi/todo/n/go: пустой или не заполненный (TODO) repeat.note',
    ]);
  });

  test('нарушение: пустая подпись выхода экрана', () => {
    const [line] = run({ exits: { done: { ...TEXTS, label: '' } } }).rule(
      'UI-13',
    );

    expect(line).toStartWith('UI-13: miniUi/todo/a: ');
    expect(line).toContain('label');
    expect(line).toContain('done');
  });

  test('выход без описания — нарушений нет; пустое заданное описание — нарушение (R-61)', () => {
    const exits = {
      quit: { label: 'Вышел' },
      done: { ...TEXTS, description: '' },
    };

    const lines = run({ exits }).rule('UI-13');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('description у выхода done');
  });

  test('нарушение: пустое описание локального действия', () => {
    const [line] = run({
      locals: { pick: { ...TEXTS, description: '' } },
    }).rule('UI-13');

    expect(line).toStartWith('UI-13: miniUi/todo/a: ');
    expect(line).toContain('description');
    expect(line).toContain('pick');
  });

  test('нарушение: подтверждение действия с пустой подписью', () => {
    const action = { ...TEXTS, confirm: { ...TEXTS, label: '' } };

    const [line] = run({ actions: { go: action } }).rule('UI-13');

    expect(line).toStartWith('UI-13: miniUi/todo/a/go: ');
    expect(line).toContain('label');
  });

  test('нарушение: пустое описание исхода сторис', () => {
    const a = UiScene.screen('a', { exits: DONE });
    const outcome = {
      ...TEXTS,
      description: '',
      exits: [UiScene.exit(a, 'done')],
    };
    const scene = new UiScene({
      screens: [a],
      stories: [UiScene.story('s', [a], { outcomes: { finished: outcome } })],
    });

    const [line] = scene.report().rule('UI-13');

    expect(line).toStartWith('UI-13: miniUi/todo/s: ');
    expect(line).toContain('description');
    expect(line).toContain('finished');
  });

  test('нарушение: пустая подпись входа приложения UI', () => {
    const a = UiScene.screen('a');
    const entry = { ...UiScene.entry(a), label: '' };
    const scene = new UiScene({
      screens: [a],
      stories: [UiScene.story('s', [a])],
      entries: { start: entry },
    });

    const [line] = scene.report().rule('UI-13');

    expect(line).toStartWith('UI-13: miniConsole: ');
    expect(line).toContain('label');
    expect(line).toContain('start');
  });

  test('нарушение: пустая подсказка экрана', () => {
    const [line, ...rest] = run({ hint: '' }).rule('UI-13');

    expect(rest).toEqual([]);
    expect(line).toStartWith('UI-13: miniUi/todo/a: ');
    expect(line).toContain('hint');
    expect(line).toContain('экрана');
  });

  test('нарушение: пустая подсказка сторис', () => {
    const [line, ...rest] = run({}, { hint: '' }).rule('UI-13');

    expect(rest).toEqual([]);
    expect(line).toStartWith('UI-13: miniUi/todo/s: ');
    expect(line).toContain('hint');
  });

  test('нарушение: подсказка действия из одних пробелов — узел действия', () => {
    const action = { ...TEXTS, hint: '  ', uc: CreateTaskUcDef };

    const [line, ...rest] = run({ actions: { go: action } }).rule('UI-13');

    expect(rest).toEqual([]);
    expect(line).toStartWith('UI-13: miniUi/todo/a/go: ');
    expect(line).toContain('hint');
  });

  test('нарушение: пустая подсказка локального действия', () => {
    const [line, ...rest] = run({
      locals: { pick: { ...TEXTS, hint: '' } },
    }).rule('UI-13');

    expect(rest).toEqual([]);
    expect(line).toStartWith('UI-13: miniUi/todo/a: ');
    expect(line).toContain('hint');
    expect(line).toContain('pick');
  });

  test('нарушение: подсказка начинается с TODO', () => {
    const [line] = run({ hint: 'TODO: написать' }).rule('UI-13');

    expect(line).toContain('hint');
  });

  test('без нарушения: подсказка заполнена или её нет', () => {
    const action = { ...TEXTS, hint: 'Совет', uc: CreateTaskUcDef };
    const report = run(
      {
        hint: 'Совет',
        actions: { go: action, stop: { ...TEXTS } },
        locals: { pick: { ...TEXTS, hint: 'Совет' } },
      },
      { hint: 'Совет' },
    );

    expect(report.rule('UI-13')).toEqual([]);
  });

  test('без нарушения: TODO не в начале текста', () => {
    const report = run({ description: 'Список дел (TODO-лист) пользователя.' });

    expect(report.rule('UI-13')).toEqual([]);
  });
});

describe('UI-13: своя подпись ссылки уведомления на экран (R-32 п. 1)', () => {
  const lines = (label: string) => {
    const a = UiScene.screen('a');
    return new UiScene({
      screens: [a],
      stories: [UiScene.story('s', [a])],
      notifications: [
        UiScene.notification('n', { links: () => [{ screen: a, label }] }),
      ],
    })
      .report()
      .rule('UI-13');
  };

  test('заполненная подпись — без нарушений', () => {
    expect(lines('▶️ Открыть')).toEqual([]);
  });

  test.each([
    ['пустая', ''],
    ['TODO', 'TODO подпись'],
  ])('нарушение: %s подпись — строка с экраном ссылки', (_, label) => {
    expect(lines(label)).toEqual([
      'UI-13: miniUi/todo/n: пустой или не заполненный (TODO) label у ссылки на экран miniUi/todo/a',
    ]);
  });
});

describe('UI-13: тексты места и вклада', () => {
  const TaskErrorCode = TaskErrors.ALREADY_DONE;

  /** Строки UI-13 сцены: место с договором `texts`, вклад с частями `plug`. */
  const lines = (
    texts: SocketSpec['texts'],
    plug: Partial<PlugSpec> = {},
  ): string[] => {
    const socket = UiScene.socket({ texts });
    return new UiScene({
      screens: [
        UiScene.screen('host', {
          data: v.object({ parts: v.array(PlugShow.schema(socket)) }),
          sockets: [{ socket, at: 'parts' }],
        }),
      ],
      sockets: [socket],
      plugs: [UiScene.plug(socket, plug)],
    })
      .report()
      .rule('UI-13');
  };

  test('заполненные тексты договора, шаблоны, «что будет», done и заметки — нарушений нет', () => {
    expect(
      lines(
        { title: { label: 'Заголовок', description: 'Строка.' } },
        {
          texts: { title: 'Задачи: {open}' },
          variants: {
            act: UiScene.press('выполнит {open}', {
              confirm: TEXTS,
              done: 'Выполнено',
              catches: [{ error: TaskErrorCode, note: 'Уже выполнены' }],
            }),
          },
        },
      ),
    ).toEqual([]);
  });

  test('вариант: пустые слова repeat (D-UI-292)', () => {
    expect(
      lines(
        {},
        {
          variants: {
            act: UiScene.press('выполнит', { repeat: { note: '' } }),
          },
        },
      ),
    ).toEqual([
      'UI-13: miniUi/todo/probe/act: пустой или не заполненный (TODO) repeat.note',
    ]);
  });

  test('текст договора места: пустая подпись, TODO в описании', () => {
    expect(
      lines({ title: { label: '', description: 'TODO: описать' } }),
    ).toEqual([
      'UI-13: miniUi/todo/part: пустой или не заполненный (TODO) label у текста договора title',
      'UI-13: miniUi/todo/part: пустой или не заполненный (TODO) description у текста договора title',
    ]);
  });

  test('шаблон текста вклада с TODO — одиночный и строка списка; пустой шаблон — не нарушение', () => {
    expect(
      lines(
        {
          title: { label: 'Заголовок', description: 'Строка.' },
          lines: { label: 'Строки', description: 'Список.', many: true },
          extra: { label: 'Ещё', description: 'Строка.' },
        },
        {
          texts: { title: 'TODO', lines: ['Есть', 'TODO: строка'], extra: '' },
        },
      ),
    ).toEqual([
      'UI-13: miniUi/todo/probe: не заполненный (TODO) шаблон текста title',
      'UI-13: miniUi/todo/probe: не заполненный (TODO) шаблон текста lines',
    ]);
  });

  test('ветка шаблона (R-63): TODO в text, случае или else — нарушение текста', () => {
    expect(
      lines(
        {
          title: { label: 'Заголовок', description: 'Строка.' },
          lines: { label: 'Строки', description: 'Список.', many: true },
          extra: { label: 'Ещё', description: 'Строка.' },
        },
        {
          data: v.object({ at: v.optional(v.string()), kind: v.string() }),
          texts: {
            title: { when: 'at', text: 'Есть {at}', else: 'TODO' },
            lines: ['Есть', { by: 'kind', cases: { a: 'TODO: случай' } }],
            extra: { when: 'at', text: 'Готово' },
          },
        },
      ),
    ).toEqual([
      'UI-13: miniUi/todo/probe: не заполненный (TODO) шаблон текста title',
      'UI-13: miniUi/todo/probe: не заполненный (TODO) шаблон текста lines',
    ]);
  });

  test('вариант: «что будет» с TODO, пустой done, TODO в заметке перехвата и в подтверждении', () => {
    expect(
      lines(
        {},
        {
          variants: {
            act: UiScene.press('TODO: что будет', {
              confirm: { label: 'TODO', description: 'Описание.' },
              done: ' ',
              catches: [{ error: TaskErrorCode, note: 'TODO' }],
            }),
          },
        },
      ),
    ).toEqual([
      'UI-13: miniUi/todo/probe/act: пустой или не заполненный (TODO) label у подтверждения',
      'UI-13: miniUi/todo/probe/act: не заполненный (TODO) «что будет»',
      'UI-13: miniUi/todo/probe/act: пустой или не заполненный (TODO) done',
      `UI-13: miniUi/todo/probe/act: пустой или не заполненный (TODO) заметка перехвата ${TaskErrorCode.code}`,
    ]);
  });

  test('пустое «что будет» — не UI-13: его называет UI-46', () => {
    expect(lines({}, { variants: { act: UiScene.press('') } })).toEqual([]);
  });
});

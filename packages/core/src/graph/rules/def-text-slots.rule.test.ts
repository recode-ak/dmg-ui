import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import { CompleteTaskUcDef, TaskErrors } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { NotificationSpec } from '../../manifest/notification-def';
import type { PlugSpec } from '../../manifest/plug-def';
import type { ExitSpec, NoteSpec } from '../../manifest/screen-def.types';

// UI-44: подстановка `{путь}` в Def-тексте (D-UI-175) ведёт к строке или
// числу данных: у выхода — его `data`, у `reply` действия уведомления —
// `data` уведомления, у текстов вклада и «что будет», `done` и заметок
// отказа его вариантов — `data` вклада. Выход без `data` с подстановкой и
// поле с `F.sensitive` — нарушение.

const text = (label: string) => v.pipe(v.string(), v.description(label));
const count = () => v.pipe(v.number(), v.description('Сколько'));

/** Строки UI-44 у экрана `a` с выходом `done`. */
const exitLines = (exit: ExitSpec) =>
  new UiScene({ screens: [UiScene.screen('a', { exits: { done: exit } })] })
    .report()
    .rule('UI-44');

/** Строки UI-44 у уведомления `n` с действием `accept` и ответом `reply`. */
const replyLines = (reply: string, data: NotificationSpec['data']) =>
  new UiScene({
    screens: [],
    notifications: [
      UiScene.notification('n', {
        data,
        actions: {
          accept: {
            label: 'Принять',
            description: 'Принимает задачу.',
            uc: CompleteTaskUcDef,
            input: { taskId: 'taskId' },
            reply,
          },
        },
      }),
    ],
  })
    .report()
    .rule('UI-44');

/** Строки UI-44 у экрана `a` с заметкой `saved`. */
const noteLines = (note: NoteSpec) =>
  new UiScene({ screens: [UiScene.screen('a', { notes: { saved: note } })] })
    .report()
    .rule('UI-44');

const EXIT = 'UI-44: miniUi/todo/a: выход done';
const NOTE = 'UI-44: miniUi/todo/a: заметка saved';
const ACTION = 'UI-44: действие уведомления miniUi/todo/n/accept';

describe('UI-44: подстановки выхода — из его data', () => {
  test('строка, число, вложенное, необязательное и nullable — нарушений нет', () => {
    const data = v.object({
      who: text('Кто'),
      count: count(),
      group: v.pipe(
        v.object({ title: text('Класс') }),
        v.description('Группа'),
      ),
      note: v.optional(text('Заметка')),
      code: v.nullable(text('Код')),
    });

    expect(
      exitLines({
        label: 'Сдано: {who}, {count}',
        description: '{group.title} {note} {code}.',
        data,
      }),
    ).toEqual([]);
  });

  test('без подстановок и без data — нарушений нет', () => {
    expect(
      exitLines({ label: 'Готово', description: 'Без {скобок}.' }),
    ).toEqual([]);
  });

  test('ветви варианта: поле во всех найденных ветвях — строка', () => {
    const data = v.variant('kind', [
      v.object({ kind: v.literal('a'), who: text('Кто') }),
      v.object({ kind: v.literal('b') }),
    ]);

    expect(
      exitLines({ label: 'Сдано: {who}', description: 'Описание.', data }),
    ).toEqual([]);
  });

  test('выход без описания — подстановки подписи проверяются (R-61)', () => {
    expect(exitLines({ label: 'Сдал {who}' })).toEqual([
      `${EXIT}: подстановка {who} — у выхода нет data`,
    ]);
    expect(
      exitLines({ label: 'Сдал {who}', data: v.object({ who: text('Кто') }) }),
    ).toEqual([]);
  });

  test('нарушение: выход без data с подстановкой', () => {
    expect(
      exitLines({ label: 'Сдано: {who}', description: 'Описание {count}.' }),
    ).toEqual([
      `${EXIT}: подстановка {who} — у выхода нет data`,
      `${EXIT}: подстановка {count} — у выхода нет data`,
    ]);
  });

  test('нарушение: пути нет в data выхода', () => {
    const data = v.object({ who: text('Кто') });

    expect(
      exitLines({ label: 'Сдано: {whom}', description: 'Описание.', data }),
    ).toEqual([`${EXIT}: пути {whom} нет в data выхода`]);
  });

  test('нарушение: путь ведёт к объекту или логическому', () => {
    const data = v.object({
      group: v.pipe(
        v.object({ title: text('Класс') }),
        v.description('Группа'),
      ),
      done: v.pipe(v.boolean(), v.description('Готово')),
    });

    expect(
      exitLines({ label: '{group}', description: '{done}.', data }),
    ).toEqual([
      `${EXIT}: подстановка {group} ведёт не к строке или числу`,
      `${EXIT}: подстановка {done} ведёт не к строке или числу`,
    ]);
  });

  test('нарушение: поле с F.sensitive — и вложенное в чувствительный объект', () => {
    const data = v.object({
      phone: v.pipe(F.sensitive(v.string()), v.description('Телефон')),
      person: v.pipe(
        F.sensitive(v.object({ name: text('Имя') })),
        v.description('Человек'),
      ),
    });

    expect(
      exitLines({ label: '{phone}', description: '{person.name}.', data }),
    ).toEqual([
      `${EXIT}: подстановка {phone} — поле с F.sensitive`,
      `${EXIT}: подстановка {person.name} — поле с F.sensitive`,
    ]);
  });
});

describe('UI-44: подстановки заметки экрана — из её data', () => {
  test('путь к строке и числу — нарушений нет; описание не проверяется', () => {
    expect(
      noteLines({
        label: 'Задача «{title}», всего {count}.',
        description: 'Текст {не проверяется}.',
        data: v.object({ title: text('Название'), count: count() }),
      }),
    ).toEqual([]);
  });

  test('нет поля, нет data, F.sensitive — нарушения', () => {
    expect(
      noteLines({
        label: '{who}',
        description: 'Кто.',
        data: v.object({ title: text('Название') }),
      }),
    ).toEqual([`${NOTE}: пути {who} нет в data заметки`]);
    expect(noteLines({ label: '{who}', description: 'Кто.' })).toEqual([
      `${NOTE}: подстановка {who} — у заметки нет data`,
    ]);
    expect(
      noteLines({
        label: '{pin}',
        description: 'Код.',
        data: v.object({ pin: F.sensitive(text('Код')) }),
      }),
    ).toEqual([`${NOTE}: подстановка {pin} — поле с F.sensitive`]);
  });
});

describe('UI-44: подстановки заметки действия уведомления — из её data', () => {
  /** Строки UI-44 у уведомления `n` с заметкой `moved`. */
  const lines = (note: NoteSpec) =>
    new UiScene({
      screens: [],
      notifications: [UiScene.notification('n', { notes: { moved: note } })],
    })
      .report()
      .rule('UI-44');
  const HEAD = 'UI-44: miniUi/todo/n: заметка moved';

  test('путь к строке и числу — нарушений нет; описание не проверяется', () => {
    expect(
      lines({
        label: 'Дальше «{next}», в очереди {count}.',
        description: 'Текст {не проверяется}.',
        data: v.object({ next: text('Следующая'), count: count() }),
      }),
    ).toEqual([]);
  });

  test('нет поля, нет data, F.sensitive — нарушения', () => {
    expect(
      lines({
        label: '{who}',
        description: 'Кто.',
        data: v.object({ next: text('Следующая') }),
      }),
    ).toEqual([`${HEAD}: пути {who} нет в data заметки`]);
    expect(lines({ label: '{who}', description: 'Кто.' })).toEqual([
      `${HEAD}: подстановка {who} — у заметки нет data`,
    ]);
    expect(
      lines({
        label: '{pin}',
        description: 'Код.',
        data: v.object({ pin: F.sensitive(text('Код')) }),
      }),
    ).toEqual([`${HEAD}: подстановка {pin} — поле с F.sensitive`]);
  });
});

describe('UI-44: что считается строкой или числом', () => {
  test('integer, picklist, literal — нарушений нет', () => {
    const data = v.object({
      n: v.pipe(v.number(), v.integer(), v.description('Номер')),
      kind: v.pipe(v.picklist(['a', 'b']), v.description('Вид')),
      fixed: v.pipe(v.literal('x'), v.description('Метка')),
    });

    expect(
      exitLines({ label: '{n} {kind}', description: '{fixed}.', data }),
    ).toEqual([]);
  });

  test('нарушение: вариант, где поле в одной ветви строка, в другой объект', () => {
    const data = v.variant('kind', [
      v.object({ kind: v.literal('a'), who: text('Кто') }),
      v.object({
        kind: v.literal('b'),
        who: v.pipe(v.object({ name: text('Имя') }), v.description('Кто')),
      }),
    ]);

    expect(
      exitLines({ label: '{who}', description: 'Описание.', data }),
    ).toEqual([`${EXIT}: подстановка {who} ведёт не к строке или числу`]);
  });

  test('нарушение: поле — объединение строки и объекта', () => {
    const data = v.object({
      who: v.pipe(
        v.union([v.string(), v.object({ name: text('Имя') })]),
        v.description('Кто'),
      ),
    });

    expect(
      exitLines({ label: '{who}', description: 'Описание.', data }),
    ).toEqual([`${EXIT}: подстановка {who} ведёт не к строке или числу`]);
  });
});

describe('UI-44: подстановки reply — из data уведомления', () => {
  test('строка и число — нарушений нет', () => {
    const data = v.object({ title: text('Задача'), count: count() });

    expect(replyLines('Задача «{title}» ({count}) выполнена.', data)).toEqual(
      [],
    );
  });

  test('нарушение: пути нет в data уведомления', () => {
    const data = v.object({ title: text('Задача') });

    expect(replyLines('Принято: {who}.', data)).toEqual([
      `${ACTION}: пути {who} нет в data уведомления`,
    ]);
  });

  test('нарушение: путь ведёт не к строке или числу', () => {
    const data = v.object({
      done: v.pipe(v.boolean(), v.description('Готово')),
    });

    expect(replyLines('Готово: {done}.', data)).toEqual([
      `${ACTION}: подстановка {done} ведёт не к строке или числу`,
    ]);
  });

  test('нарушение: поле с F.sensitive', () => {
    const data = v.object({
      phone: v.pipe(F.sensitive(v.string()), v.description('Телефон')),
    });

    expect(replyLines('Позвоню: {phone}.', data)).toEqual([
      `${ACTION}: подстановка {phone} — поле с F.sensitive`,
    ]);
  });

  test('действие-ссылка — подстановок нет, не проверяется', () => {
    const report = new UiScene({
      screens: [],
      notifications: [
        UiScene.notification('n', {
          data: v.object({ invite: text('Адрес') }),
          actions: {
            join: {
              label: 'Войти {x}',
              description: 'Ссылка.',
              link: 'invite',
            },
          },
        }),
      ],
    }).report();

    expect(report.rule('UI-44')).toEqual([]);
  });
});

/** Строки UI-44 у вклада `probe` с текстами и вариантами `over`. */
const plugLines = (over: Partial<PlugSpec>) => {
  const socket = UiScene.socket({
    texts: {
      title: { label: 'Заголовок', description: 'Строка.' },
      lines: { label: 'Строки', description: 'Сведения.', many: true },
    },
  });
  return new UiScene({
    screens: [],
    sockets: [socket],
    plugs: [UiScene.plug(socket, over)],
  })
    .report()
    .rule('UI-44');
};

const PLUG = 'UI-44: miniUi/todo/probe';
const VARIANT = 'UI-44: вариант miniUi/todo/probe/go';

describe('UI-44: подстановки вклада — из data вклада', () => {
  const data = v.object({
    open: count(),
    who: text('Кто'),
    pin: F.sensitive(text('Код')),
    group: v.pipe(v.object({ title: text('Класс') }), v.description('Группа')),
  });

  test('тексты, «что будет», done и заметки отказа к строке и числу — нарушений нет', () => {
    expect(
      plugLines({
        data,
        texts: { title: 'Дела: {open}', lines: ['{who}', 'всего {open}'] },
        variants: {
          go: UiScene.press('выполнит {open}', {
            done: 'Готово: {who}',
            catches: [{ error: TaskErrors.ALREADY_DONE, note: 'Уже {open}' }],
          }),
        },
      }),
    ).toEqual([]);
  });

  test('ветка (R-63): подстановки then, случаев и else — из data вклада', () => {
    expect(
      plugLines({
        data,
        texts: {
          title: { when: 'who', text: '{who}: {open}', else: '{whom}' },
          lines: [{ by: 'who', cases: { a: '{pin}' }, else: 'всего {open}' }],
        },
      }),
    ).toEqual([
      `${PLUG}: текст title: пути {whom} нет в data вклада`,
      `${PLUG}: текст lines: подстановка {pin} — поле с F.sensitive`,
    ]);
  });

  test('ветка (R-63): шаблоны проверяются порознь — скобки соседних шаблонов не складываются в подстановку', () => {
    expect(
      plugLines({
        data,
        texts: { title: { when: 'who', text: '{', else: 'whom}' } },
      }),
    ).toEqual([]);
  });

  test('нарушение: пути нет, не скаляр, F.sensitive — в тексте и строке списка', () => {
    expect(
      plugLines({
        data,
        texts: { title: '{whom}', lines: ['{group}', '{pin}'] },
      }),
    ).toEqual([
      `${PLUG}: текст title: пути {whom} нет в data вклада`,
      `${PLUG}: текст lines: подстановка {group} ведёт не к строке или числу`,
      `${PLUG}: текст lines: подстановка {pin} — поле с F.sensitive`,
    ]);
  });

  test('нарушение: в «что будет», done и заметке отказа варианта', () => {
    expect(
      plugLines({
        data,
        variants: {
          go: UiScene.press('выполнит {whom}', {
            done: 'Готово: {pin}',
            catches: [{ error: TaskErrors.ALREADY_DONE, note: '{group}' }],
          }),
        },
      }),
    ).toEqual([
      `${VARIANT}: «что будет»: пути {whom} нет в data вклада`,
      `${VARIANT}: done: подстановка {pin} — поле с F.sensitive`,
      `${VARIANT}: заметка TASK_ALREADY_DONE: подстановка {group} ведёт не к строке или числу`,
    ]);
  });

  test('подпись и описание варианта подстановок не несут — не проверяются', () => {
    expect(
      plugLines({
        data,
        variants: {
          go: UiScene.press('выполнит', {
            label: '{whom}',
            description: '{x}',
          }),
        },
      }),
    ).toEqual([]);
  });
});

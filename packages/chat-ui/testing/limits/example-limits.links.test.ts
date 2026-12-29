import { describe, expect, test } from 'bun:test';
import {
  AppChatViews,
  type MessengerCapabilities,
  NotificationPresenter,
  TextBuilder,
} from 'dmg-ui/chat-ui';
import {
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  OWNER,
  TaskAssignedNotificationDef,
  TodoUiModuleDef,
  UserCardScreenDef,
} from 'dmg-ui/example';
import { ChatExamples, ExampleLimits, MemoryMessenger } from '../index';

// CH-01 для кнопок-ссылок экрана (D-UI-142, D-UI-168): ссылка — действие-ссылка
// Def, её адрес — из данных примера. Подпись ссылки (из Def) меряется по
// `options.label`, адрес — по `links.url` в байтах UTF-8; нарушение — строка
// «сообщение N, ссылка K: длиннее лимита (длина из предела единица)» без
// подписи и адреса (ERR-07). Число ссылок — не нарушение (число вариантов
// раскладывает беседа); у мессенджера без `links` адрес не меряется: ссылка —
// текст сообщения. Образец — карточка пользователя учебного набора, пример
// `active`: подпись «Страница пользователя» (21 графема), адрес — 62 байта.

const EDITING = MemoryMessenger.editing().capabilities;
const USER = 'exampleUi/users/userCard';
const LABEL = UserCardScreenDef.actions.page.label;
const PAGE_URL = `https://example.org/users/${OWNER}`;

const EXAMPLES = await ChatExamples.collect({
  set: ExampleUiSetDef,
  codes: exampleCodes(),
});

const limits = new ExampleLimits(EXAMPLES);
const views = exampleDialogViews();

const tight = (
  over: Partial<MessengerCapabilities>,
): MessengerCapabilities => ({ ...EDITING, name: 'memory-tight', ...over });

/** Все строки CH-01 карточки пользователя. */
const cardLines = (capabilities: MessengerCapabilities) =>
  limits
    .check(views, capabilities)
    .filter((line) => line.includes(`: экран ${USER}, пример `));

/** Строки CH-01 о ссылках карточки пользователя. */
const linkLines = (capabilities: MessengerCapabilities) =>
  cardLines(capabilities).filter((line) => line.includes(', ссылка '));

describe('CH-01: кнопка-ссылка экрана', () => {
  test('ссылка примера в лимитах — строк о ней нет', () => {
    expect(linkLines(EDITING)).toEqual([]);
  });

  test('подпись ссылки длиннее options.label — строка с номерами сообщения и ссылки, длиной и пределом', () => {
    const lines = linkLines(
      tight({
        options: { ...EDITING.options, label: { max: 10, unit: 'grapheme' } },
      }),
    );

    expect(LABEL).toBe('Страница пользователя');
    expect(lines).toEqual([
      `CH-01: набор exampleUi: экран ${USER}, пример active: сообщение 1, ссылка 1: длиннее лимита (21 из 10 grapheme)`,
    ]);
  });

  test('адрес длиннее links.url — строка с длиной в байтах и пределом', () => {
    expect(linkLines(tight({ links: { url: 30 } }))).toEqual([
      `CH-01: набор exampleUi: экран ${USER}, пример active: сообщение 1, ссылка 1: длиннее лимита (62 из 30 utf8)`,
    ]);
  });

  test('адрес ровно на пределе — строк нет', () => {
    expect(linkLines(tight({ links: { url: PAGE_URL.length } }))).toEqual([]);
  });

  test('ссылок больше options.max — не нарушение: строки «больше лимита» нет, подпись ссылки меряется', () => {
    // Подпись ссылки (21) сверх предела, подпись варианта (14) — в нём:
    // единственная строка карточки — о ссылке, хотя кнопок больше max.
    expect(
      cardLines(
        tight({
          options: {
            ...EDITING.options,
            max: 1,
            label: { max: 15, unit: 'grapheme' },
          },
        }),
      ),
    ).toEqual([
      `CH-01: набор exampleUi: экран ${USER}, пример active: сообщение 1, ссылка 1: длиннее лимита (21 из 15 grapheme)`,
    ]);
  });

  test('мессенджер без links: адрес не меряется, ссылка — часть текста (её подпись в длине текста)', () => {
    const { links: _, ...bare } = EDITING;
    const one = { max: 1, unit: 'utf16' } as const;
    const textLine = (length: number) =>
      `CH-01: набор exampleUi: экран ${USER}, пример active: сообщение 1 длиннее лимита textWithOptions (${length} из 1 utf16)`;
    const [buttons] = cardLines(tight({ text: one, textWithOptions: one }));
    const base = Number(buttons?.match(/\((\d+) из 1 utf16\)$/)?.[1]);

    expect(buttons).toBe(textLine(base));
    expect(
      cardLines({
        ...bare,
        name: 'memory-bare',
        text: one,
        textWithOptions: one,
      }),
    ).toEqual([textLine(base + '\n\n'.length + LABEL.length)]);
  });

  test('текст нарушения не содержит подписи и адреса ссылки (ERR-07)', () => {
    const lines = linkLines(
      tight({
        options: { ...EDITING.options, label: { max: 5, unit: 'grapheme' } },
        links: { url: 10 },
      }),
    );

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(LABEL);
      expect(line).not.toContain('example.org');
      expect(line).not.toContain(OWNER);
    }
  });
});

describe('CH-01: ссылка уведомления текстом после оформленного вида', () => {
  const taskViews = (
    render: Parameters<
      typeof NotificationPresenter.for<typeof TaskAssignedNotificationDef>
    >[1],
  ) =>
    AppChatViews.ofSet(
      ExampleUiSetDef,
      views
        .registries()
        .map((registry) =>
          registry.module === TodoUiModuleDef
            ? registry.over([
                NotificationPresenter.for(TaskAssignedNotificationDef, render),
              ])
            : registry,
        ),
    );
  const plain = taskViews(({ title }) => `Задача: ${title}`);
  const formatted = taskViews(({ title }) =>
    new TextBuilder().text('Задача: ').bold(title).build(),
  );
  const { links: _, ...bare } = EDITING;
  const withTail =
    `Задача: Хлеб\n\n${TaskAssignedNotificationDef.actions.details.label}`
      .length;
  const taskLines = (shown: AppChatViews, max: number) =>
    limits
      .check(shown, {
        ...bare,
        name: 'memory-bare',
        textWithOptions: { max, unit: 'utf16' },
      })
      .filter((line) =>
        line.includes(': уведомление exampleUi/todo/taskAssigned, '),
      );

  test.each([
    ['на пределе', withTail, 0],
    ['на знак длиннее предела', withTail - 1, 1],
  ])(
    '%s — замечания те же, что у строки с теми же словами',
    (_, max, count) => {
      expect(taskLines(plain, max)).toHaveLength(count);
      expect(taskLines(formatted, max)).toEqual(taskLines(plain, max));
    },
  );
});

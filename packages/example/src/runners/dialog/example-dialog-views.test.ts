import { describe, expect, test } from 'bun:test';
import { type RenderContext, ScreenPreview } from 'dmg-ui';
import { DialogRenderer, ScreenComposer } from 'dmg-ui/chat-ui';
import {
  ChatExamples,
  ExampleLimits,
  MemoryMessenger,
} from 'dmg-ui/chat-ui/testing';
import { ExamplePreview } from 'dmg-ui/testing';
import {
  AccountSectionPlugDef,
  AssignedTasksScreenDef,
  ExampleUiSetDef,
  exampleSubject,
  MainMenuScreenDef,
  ProfileSummaryScreenDef,
  TaskAssignedNotificationDef,
  TaskCardScreenDef,
  TaskCompletedNotificationDef,
  TaskListScreenDef,
  TasksSectionPlugDef,
  UserCardScreenDef,
} from '../../platform/ui';
import { exampleCodes } from '../example-codes';
import { ExampleDialogUiAppDef } from './example-dialog.ui-app';
import { exampleDialogViews } from './example-dialog-views';
import { ExampleTrimmedUiAppDef } from './example-trimmed.ui-app';
import { ExampleWindowedUiAppDef } from './example-windowed.ui-app';

// Помощник рендера примеров: вид примера из Def через представление
// канала — здесь `DialogRenderer` диалогового канала: ему нужны только
// представления, без канала, сервера и приложения. Снимки — в
// `__snapshots__/` рядом.

const renderer = () => new DialogRenderer(exampleDialogViews());

const previewOf = (delegate = false, readOnly = false) =>
  new ExamplePreview({
    set: ExampleUiSetDef,
    codes: exampleCodes(),
    renderer: renderer(),
    context: {
      locale: 'ru-RU',
      timeZone: 'Asia/Oral',
      delegate,
      readOnly,
      subject: exampleSubject,
    },
  });

describe('ExamplePreview через DialogRenderer — снимки примеров', () => {
  test('taskList empty', async () => {
    expect(
      await previewOf().screen(TaskListScreenDef, 'empty'),
    ).toMatchSnapshot();
  });

  test('taskList full', async () => {
    expect(
      await previewOf().screen(TaskListScreenDef, 'full'),
    ).toMatchSnapshot();
  });

  test('taskCard done — «Выполнить» недоступно по данным', async () => {
    const text = await previewOf().screen(TaskCardScreenDef, 'done');

    expect(text).toMatchSnapshot();
  });

  test('assignedTasks two', async () => {
    expect(
      await previewOf().screen(AssignedTasksScreenDef, 'two'),
    ).toMatchSnapshot();
  });

  test('mainMenu start', async () => {
    expect(
      await previewOf().screen(MainMenuScreenDef, 'start'),
    ).toMatchSnapshot();
  });

  test('profileSummary withSection — раздел условного вклада: строки показа, кнопок варианта нет', async () => {
    const text = await previewOf().screen(
      ProfileSummaryScreenDef,
      'withSection',
    );

    // Вариант условного вклада — не действие набора: в тексте строкой, кнопки
    // нет; своих переходов у профиля нет.
    expect(text).toContain('Раздел модуля\nПервая строка сведений');
    expect(text).toContain('Вариант раздела — что сделает вариант');
    expect(text).not.toContain('[Вариант раздела]');
    expect(text).not.toContain('Карточка пользователя');
    expect(text).toMatchSnapshot();
  });

  test.each([
    ['tasksSection', 'one', TasksSectionPlugDef],
    ['tasksSection', 'atLimit', TasksSectionPlugDef],
    ['accountSection', 'own', AccountSectionPlugDef],
  ] as const)(
    'profileSummary active × %s, пример %s — настоящий вклад: строки и кнопки вариантов',
    async (_name, example, plug) => {
      const text = await previewOf().screen(ProfileSummaryScreenDef, 'active', {
        plug,
        example,
      });

      expect(text).toContain(plug.templates.title);
      expect(text).toMatchSnapshot();
    },
  );

  test('profileSummary × tasksSection one — строки и кнопки вариантов вклада', async () => {
    const text = await previewOf().screen(ProfileSummaryScreenDef, 'active', {
      plug: TasksSectionPlugDef,
      example: 'one',
    });

    expect(text).toContain('📋 Мои задачи\nОткрытых задач: 1');
    expect(text).toContain('[✅ Выполнить все]');
    expect(text).toContain('[➕ Добавить задачу]');
  });

  test('уведомление taskAssigned sample', async () => {
    expect(
      await previewOf().notification(TaskAssignedNotificationDef, 'sample'),
    ).toMatchSnapshot();
  });

  test('уведомление taskCompleted sample', async () => {
    expect(
      await previewOf().notification(TaskCompletedNotificationDef, 'sample'),
    ).toMatchSnapshot();
  });

  test('заместитель с readOnly — шапка, действия с uc помечены отключёнными', async () => {
    const own = await previewOf().screen(TaskListScreenDef, 'full');
    const delegate = await previewOf(true, true).screen(
      TaskListScreenDef,
      'full',
    );

    expect(delegate).toMatchSnapshot();
    expect(own).toContain('[Выполнить выбранные]');
    expect(delegate).toContain('[🚫 Выполнить выбранные]');
    expect(delegate).not.toContain('[Выполнить выбранные]');
    expect(delegate).not.toEqual(own);
  });
});

/**
 * Контекст примеров: место примеров по умолчанию и субъект примеров — без
 * субъекта действия по правам скрыты, и CH-01 видит урезанный вид (D-UI-99).
 */
const EXAMPLES_CONTEXT: RenderContext = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
  subject: exampleSubject,
};

describe('CH-01 учебного примера', () => {
  test('CH-01: учебный пример в лимитах мессенджеров трёх приложений — нарушений нет', async () => {
    const limits = new ExampleLimits(
      await ChatExamples.collect({
        set: ExampleUiSetDef,
        codes: exampleCodes(),
        context: EXAMPLES_CONTEXT,
      }),
    );
    const editing = MemoryMessenger.editing().capabilities;

    expect([
      ...limits.check(exampleDialogViews(ExampleDialogUiAppDef), editing),
      ...limits.check(exampleDialogViews(ExampleTrimmedUiAppDef), editing),
      ...limits.check(
        exampleDialogViews(ExampleWindowedUiAppDef),
        MemoryMessenger.windowed(() => 0).capabilities,
      ),
    ]).toEqual([]);
  });
});

// Кнопка-ссылка учебного набора (D-UI-142, D-UI-168): у карточки пользователя
// действие-ссылка «Страница пользователя» — адрес из поля `pageUrl` данных
// экрана. Мессенджер с `capabilities.links` получает её в `links`, без —
// текстом (текстовый запас).

/** `userId` примера `active` — владелец задач учебного набора. */
const OWNER_ID = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
const USER_LINK = {
  label: 'Страница пользователя',
  url: `https://example.org/users/${OWNER_ID}`,
};

const userCardView = () =>
  new ScreenPreview({ set: ExampleUiSetDef, codes: exampleCodes() }).screen(
    UserCardScreenDef,
    'active',
    EXAMPLES_CONTEXT,
  );

describe('карточка пользователя — кнопка-ссылка', () => {
  test('мессенджер с кнопками-ссылками: ссылка в links, текст и варианты как раньше', async () => {
    const composer = new ScreenComposer(
      exampleDialogViews(),
      MemoryMessenger.editing().capabilities,
    );

    const [message] = composer.compose(await userCardView(), false).messages;

    expect(message?.links).toEqual([USER_LINK]);
    expect(message?.options.map((option) => option.label)).toEqual([
      'К моим задачам',
      'Закрыть',
    ]);
    expect(message?.text.map((fragment) => fragment.text).join('')).toBe(
      'Пользователь\nУчётная запись активна',
    );
  });

  test('мессенджер без кнопок-ссылок: поля links нет, ссылка — последний фрагмент текста', async () => {
    const composer = new ScreenComposer(
      exampleDialogViews(),
      MemoryMessenger.windowed(() => 0).capabilities,
    );

    const [message] = composer.compose(await userCardView(), false).messages;

    expect(message).not.toHaveProperty('links');
    expect(message?.text.at(-1)).toEqual({
      text: USER_LINK.label,
      styles: [],
      link: USER_LINK.url,
    });
  });

  test('превью: подпись и адрес ссылки видны, варианты на месте', async () => {
    const text = renderer().screen(await userCardView());

    expect(text).toContain(USER_LINK.label);
    expect(text).toContain(USER_LINK.url);
    expect(text).toContain('[К моим задачам]\n[Закрыть]');
  });

  test('другие экраны примера ссылок не получили: меню без ключа links', async () => {
    const view = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(MainMenuScreenDef, 'start', EXAMPLES_CONTEXT);
    const composer = new ScreenComposer(
      exampleDialogViews(),
      MemoryMessenger.editing().capabilities,
    );

    for (const message of composer.compose(view, false).messages) {
      expect(message).not.toHaveProperty('links');
    }
  });
});

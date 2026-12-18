import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import {
  CompleteTaskUcDef,
  ExampleAppDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type InstanceView,
  NotificationDef,
  ScreenCode,
  ScreenDef,
  UiIds,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing/messengers/memory-messenger';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { NotificationPresenter } from '../view/notification-presenter';
import { ScreenPresenter } from '../view/screen-presenter';
import { DialogRenderer } from './dialog-renderer';

// Текстовый снимок раскладывает варианты рядами (D-UI-183): ряд — строка,
// пара действий строки — одной строкой, вариант без ряда — своей строкой.

const described = (text: string) => v.pipe(v.string(), v.description(text));

const Row = v.object({
  id: described('Ключ'),
  title: described('Подпись'),
  undo: described('Подпись отмены'),
});

const ShelfScreenDef = ScreenDef.define({
  name: 'shelf',
  label: 'Полка',
  description: 'Пара действий строки.',
  reads: [],
  data: v.object({ items: v.array(Row) }),
  actions: {
    keep: {
      label: 'Оставить',
      description: 'Первое действие строки.',
      input: v.object({ id: described('Строка') }),
      row: { list: 'items', key: 'id', label: 'title' },
    },
    undo: {
      label: 'Убрать',
      description: 'Второе действие строки.',
      input: v.object({ id: described('Строка') }),
      row: { list: 'items', key: 'id', label: 'undo' },
    },
    refresh: { label: 'Обновить', description: 'Без строки.' },
  },
});

const ShelfModuleDef = UiModuleDef.define({
  name: 'shelf',
  label: 'Полка',
  description: 'Экран полки.',
  screens: [ShelfScreenDef],
  stories: [],
});

const ShelfSetDef = UiSetDef.define({
  name: 'shelfUi',
  label: 'Набор полки',
  description: 'Один экран для текстового снимка.',
  app: ExampleAppDef,
  modules: [ShelfModuleDef],
});

const ITEMS = [
  { id: 'b', title: 'Хлеб ✓', undo: 'Хлеб ✗' },
  { id: 'm', title: 'Молоко ✓', undo: 'Молоко ✗' },
];

type Shelf = typeof ShelfScreenDef;

class ShelfCode extends ScreenCode<Shelf> {
  override readonly actions: Partial<ActionSteps<Shelf>> = {
    keep: { done: () => ShelfScreenDef.at({}) },
    undo: { done: () => ShelfScreenDef.at({}) },
    refresh: { done: () => ShelfScreenDef.at({}) },
  };

  override async load() {
    return ok({ items: ITEMS });
  }
}

/** Вид полки из рантайма: поля входа действий строки — как у живого экрана. */
const view = async (): Promise<InstanceView> => {
  const codes = AppCodeLoaders.ofSet(ShelfSetDef, [
    CodeLoaders.of(ShelfModuleDef, [
      CodeLoader.screen(ShelfScreenDef, async () => new ShelfCode()),
    ]),
  ]);
  const instance = await new RuntimeKit(codes).runtime.open(
    ShelfScreenDef.at({}),
    RuntimeKit.options(),
  );
  return instance.view();
};

const views = () =>
  AppChatViews.ofSet(ShelfSetDef, [
    ChatViews.of(ShelfModuleDef, [
      ScreenPresenter.for(ShelfScreenDef, () => 'Полка'),
    ]),
  ]);

const renderer = () => new DialogRenderer(views());

describe('DialogRenderer — ряды вариантов (D-UI-183)', () => {
  test('пара действий строки — одной строкой, вариант без ряда — своей', async () => {
    expect(renderer().screen(await view())).toBe(
      'Полка\n\n[Хлеб ✓] [Хлеб ✗]\n[Молоко ✓] [Молоко ✗]\n[Обновить]',
    );
  });
});

describe('DialogRenderer — ширина ряда и «Назад» (R-41)', () => {
  test('options.row возможностей режет ряд, как мессенджер', async () => {
    const narrow = {
      ...MemoryMessenger.editing().capabilities,
      options: { ...MemoryMessenger.editing().capabilities.options, row: 1 },
    };

    expect(new DialogRenderer(views(), narrow).screen(await view())).toBe(
      'Полка\n\n[Хлеб ✓]\n[Хлеб ✗]\n[Молоко ✓]\n[Молоко ✗]\n[Обновить]',
    );
  });

  test('back — экран с «Назад», как у беседы с непустым путём', async () => {
    const text = new DialogRenderer(views(), undefined, { back: true }).screen(
      await view(),
    );

    expect(text).toStartWith('Полка\n\n[Хлеб ✓] [Хлеб ✗]');
    expect(text).toContain('[Назад]');
    expect(renderer().screen(await view())).not.toContain('[Назад]');
  });

  test('options.row режет и ряд действий уведомления', () => {
    const PairNotificationDef = NotificationDef.define({
      name: 'pair',
      label: 'Пара действий',
      description: 'Два действия в одном ряду уведомления.',
      event: TaskEvents.assigned,
      recipients: { from: 'payload', fields: ['assigneeId'] },
      reads: [],
      data: v.object({ taskId: described('Задача') }),
      actions: {
        done: {
          label: 'Готово',
          description: 'Первое действие ряда.',
          uc: CompleteTaskUcDef,
          input: { taskId: 'taskId' },
          reply: 'Сделано.',
        },
        again: {
          label: 'Ещё раз',
          description: 'Второе действие ряда.',
          uc: CompleteTaskUcDef,
          input: { taskId: 'taskId' },
          reply: 'Сделано.',
        },
      },
    });
    const PairModuleDef = UiModuleDef.define({
      name: 'pair',
      label: 'Пара',
      description: 'Уведомление с парой действий.',
      screens: [],
      notifications: [PairNotificationDef],
      stories: [],
    });
    const PairSetDef = UiSetDef.define({
      name: 'pairUi',
      label: 'Набор пары',
      description: 'Одно уведомление для текстового снимка.',
      app: ExampleAppDef,
      modules: [PairModuleDef],
    });
    const pairViews = AppChatViews.ofSet(PairSetDef, [
      ChatViews.of(PairModuleDef, [
        NotificationPresenter.for(PairNotificationDef, () => 'Пара'),
      ]),
    ]);
    const capabilities = MemoryMessenger.editing().capabilities;
    const preview = {
      notification: new UiIds(PairSetDef).notification(PairNotificationDef),
      data: { taskId: 't-1' },
      actions: ['done', 'again'],
      links: [],
      outlinks: [],
    };
    const narrow = {
      ...capabilities,
      options: { ...capabilities.options, row: 1 },
    };

    expect(new DialogRenderer(pairViews).notification(preview)).toBe(
      'Пара\n\n[Готово] [Ещё раз]',
    );
    expect(new DialogRenderer(pairViews, narrow).notification(preview)).toBe(
      'Пара\n\n[Готово]\n[Ещё раз]',
    );
  });
});

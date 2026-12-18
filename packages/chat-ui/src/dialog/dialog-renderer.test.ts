import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type InstanceView,
  ScreenCode,
  ScreenDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing/messengers/memory-messenger';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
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
});

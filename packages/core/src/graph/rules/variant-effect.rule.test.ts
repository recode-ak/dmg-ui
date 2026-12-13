import { describe, expect, test } from 'bun:test';
import { UiScene } from '../../../testing/ui-arch';

// UI-46: у варианта вклада «что будет» (`effect`) не пусто: пустая строка
// или одни пробелы — нарушение; подстановка `{путь}` — текст есть (что в
// ней окажется, правило не видит).

/** Строки UI-46 у вклада с вариантом `go` и «что будет» `effect`. */
const lines = (effect: string) => {
  const socket = UiScene.socket();
  return new UiScene({
    screens: [],
    sockets: [socket],
    plugs: [UiScene.plug(socket, { variants: { go: UiScene.press(effect) } })],
  })
    .report()
    .rule('UI-46');
};

const LINE = 'UI-46: вариант miniUi/todo/probe/go: «что будет» пусто';

describe('UI-46: «что будет» варианта не пусто', () => {
  test('текст — нарушений нет', () => {
    expect(lines('выполнит задачи')).toEqual([]);
  });

  test('одна подстановка — нарушений нет', () => {
    expect(lines('{open}')).toEqual([]);
  });

  test('пустая строка — нарушение', () => {
    expect(lines('')).toEqual([LINE]);
  });

  test('одни пробелы и перевод строки — нарушение', () => {
    expect(lines('  \n\t')).toEqual([LINE]);
  });

  test('действия экрана правило не смотрит', () => {
    expect(
      new UiScene({
        screens: [
          UiScene.screen('a', {
            actions: { go: { label: 'Идти', description: 'Переход.' } },
          }),
        ],
      })
        .report()
        .rule('UI-46'),
    ).toEqual([]);
  });
});

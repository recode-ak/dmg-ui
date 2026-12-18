import { describe, expect, test } from 'bun:test';
import { UiScene } from '../../../testing/ui-arch';

// UI-51 (R-41): у уведомления с переходами (`links`) пример задаёт `payload`
// события — без него превью не зовёт код `links`, и снимок молча без переходов
// (D-UI-183).

const target = UiScene.screen('target');
const sample = (payload?: unknown) => ({
  label: 'Пример',
  description: 'Пример.',
  data: {},
  ...(payload === undefined ? {} : { payload }),
});

const run = (over: Parameters<typeof UiScene.notification>[1]) =>
  new UiScene({
    screens: [target],
    notifications: [UiScene.notification('n', over)],
  })
    .report()
    .rule('UI-51');

describe('UI-51: пример уведомления с переходами задаёт payload', () => {
  test('нарушение: links есть, пример без payload — строка с уведомлением и примером', () => {
    expect(
      run({ links: () => [target], examples: { bare: sample() } }),
    ).toEqual([
      'UI-51: miniUi/todo/n: пример bare без payload — переходы links() в превью не видны',
    ]);
  });

  test('без нарушения: пример с payload; без links; без примеров', () => {
    const payload = {
      taskId: '5e3d1c2b-7a6f-4e8d-b9c0-a1f2e3d4c5b6',
      assigneeId: '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d',
    };

    expect(
      run({ links: () => [target], examples: { full: sample(payload) } }),
    ).toEqual([]);
    expect(run({ examples: { bare: sample() } })).toEqual([]);
    expect(run({ links: () => [target] })).toEqual([]);
  });
});

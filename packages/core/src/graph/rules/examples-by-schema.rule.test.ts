import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';

const field = (text: string) => v.pipe(v.number(), v.description(text));
const shape = {
  params: v.strictObject({ index: field('Смещение') }),
  data: v.object({ ok: v.boolean() }),
  state: v.strictObject({ n: field('Счётчик') }),
};
const GOOD = [{ index: 0 }, { ok: true }, { n: 1 }] as const;

const run = (params: unknown, data: unknown, state: unknown) => {
  const example = UiScene.example(params, data, state);
  const screen = UiScene.screen('a', { ...shape, examples: { bad: example } });
  return new UiScene({ screens: [screen] }).report();
};

describe('UI-20: примеры проходят схемы экрана и уведомления', () => {
  test('нарушение: params примера не по схеме', () => {
    const report = run({ index: 'x' }, GOOD[1], GOOD[2]);

    expect(report.code).toBe(1);
    expect(report.rule('UI-20')).toEqual([
      expect.stringMatching(
        /^UI-20: miniUi\/todo\/a: пример bad не по схеме params: ./,
      ),
    ]);
  });

  test('нарушение: data примера не по схеме', () => {
    const [line] = run(GOOD[0], { ok: 'x' }, GOOD[2]).rule('UI-20');

    expect(line).toStartWith(
      'UI-20: miniUi/todo/a: пример bad не по схеме data: ',
    );
  });

  test('нарушение: state примера не по схеме', () => {
    const [line] = run(GOOD[0], GOOD[1], { n: 'x' }).rule('UI-20');

    expect(line).toStartWith(
      'UI-20: miniUi/todo/a: пример bad не по схеме state: ',
    );
  });

  test('нарушение: data примера уведомления не по схеме', () => {
    const n = UiScene.notification('n', {
      data: v.object({ title: v.string() }),
      examples: {
        sample: { label: 'Пример', description: 'Пример.', data: { title: 1 } },
      },
    });

    const [line] = new UiScene({ screens: [], notifications: [n] })
      .report()
      .rule('UI-20');

    expect(line).toStartWith(
      'UI-20: miniUi/todo/n: пример sample не по схеме data: ',
    );
  });

  test('нарушение: payload примера уведомления не по схеме события; без payload — не сверяется', () => {
    const n = UiScene.notification('n', {
      examples: {
        bad: {
          label: 'Пример',
          description: 'Пример.',
          data: {},
          payload: { taskId: 1 },
        },
        bare: { label: 'Без payload', description: 'Пример.', data: {} },
      },
    });

    const lines = new UiScene({ screens: [], notifications: [n] })
      .report()
      .rule('UI-20');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith(
      'UI-20: miniUi/todo/n: пример bad не по схеме payload: ',
    );
  });

  test('нарушение: пример вклада не по схеме data, given или take; take у места без take', () => {
    const withTake = UiScene.socket({
      name: 'counted',
      take: v.object({ count: v.number() }),
    });
    const bare = UiScene.socket();
    const example = (over: object) => ({
      label: 'Пример',
      description: 'Пример.',
      given: { owner: 'u-1' },
      data: { open: 1 },
      ...over,
    });
    const counted = UiScene.plug(withTake, {
      examples: {
        good: example({ take: { count: 1 } }),
        badData: example({ data: { open: 'x' }, take: { count: 1 } }),
        badGiven: example({ given: { owner: 1 }, take: { count: 1 } }),
        badTake: example({ take: { count: 'x' } }),
      },
    });
    const plain = UiScene.plug(bare, {
      name: 'plain',
      key: 'plain',
      examples: { extra: example({ take: { count: 1 } }) },
    });

    const lines = new UiScene({
      screens: [],
      sockets: [withTake, bare],
      plugs: [counted, plain],
    })
      .report()
      .rule('UI-20');

    expect(
      lines.map((line) => line.split(':').slice(0, 3).join(':')).sort(),
    ).toEqual(
      [
        'UI-20: miniUi/todo/plain: пример extra не по схеме take',
        'UI-20: miniUi/todo/probe: пример badData не по схеме data',
        'UI-20: miniUi/todo/probe: пример badGiven не по схеме given',
        'UI-20: miniUi/todo/probe: пример badTake не по схеме take',
      ].sort(),
    );
  });

  test('без нарушения: params, data и state примера по схемам', () => {
    expect(run(GOOD[0], GOOD[1], GOOD[2]).rule('UI-20')).toEqual([]);
  });
});

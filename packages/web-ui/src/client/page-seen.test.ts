import { describe, expect, test } from 'bun:test';
import type { InstanceView } from 'dmg-ui';
import { seenSame } from './page-seen';

const action = (name: string, title: string, version = 1) => ({
  name,
  availability: { kind: 'available' as const },
  fields: [{ name: 'title', kind: 'text' as const, initial: title }],
  editing: { version },
});

const view = (over: Partial<InstanceView> = {}) =>
  ({
    screen: 'list',
    address: { screen: 'list', params: {} },
    revision: 1,
    context: {},
    status: 'ready',
    data: { tasks: ['Хлеб'] },
    state: { selected: [] },
    actions: [action('create', 'Новая'), action('plan', 'План')],
    locals: [],
    ...over,
  }) as unknown as InstanceView;

describe('seenSame — те ли данные, что видел человек', () => {
  test('ревизия и доступность не сверяются', () => {
    const fresh = view({
      revision: 2,
      actions: [
        {
          ...action('create', 'Новая'),
          availability: { kind: 'disabled', reason: 'нет' },
        },
        action('plan', 'План'),
      ] as unknown as InstanceView['actions'],
    });

    expect(seenSame(view(), fresh, 'create')).toBe(true);
  });

  test.each([
    ['data', { data: { tasks: ['Батон'] } }],
    ['state', { state: { selected: ['a'] } }],
  ])('сменилось %s — не те', (_, over) => {
    expect(seenSame(view(), view(over), undefined)).toBe(false);
  });

  const changed = (
    ...actions: ReturnType<typeof action>[]
  ): Partial<InstanceView> => ({
    actions: actions as unknown as InstanceView['actions'],
  });

  test.each([
    ['поле', changed(action('create', 'Другая'), action('plan', 'План'))],
    ['режим правки', changed(action('create', 'Новая', 2))],
    ['действие пропало', changed(action('plan', 'План'))],
  ])('у своей формы сменилось: %s — не те', (_, over) => {
    expect(seenSame(view(), view(over), 'create')).toBe(false);
  });

  test('поля чужого действия и жест полей не сверяют', () => {
    const fresh = view(
      changed(action('create', 'Другая'), action('plan', 'План')),
    );

    expect(seenSame(view(), fresh, 'plan')).toBe(true);
    expect(seenSame(view(), fresh, undefined)).toBe(true);
  });
});

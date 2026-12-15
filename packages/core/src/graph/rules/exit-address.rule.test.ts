import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import { Address } from '../../address/address';
import type { ExitAddress } from '../../address/exit-address';
import type { ExitSpec } from '../../manifest/screen-def.types';

// Цель исхода по данным выхода: параметры экрана цели собираются из `data`
// выхода. Граф сверяет, что у выхода есть `data`, путь каждого параметра
// ведёт к полю данных выхода, а ключи — поля `params` цели.

const card = UiScene.screen('card', {
  params: v.strictObject({ id: v.string(), tab: v.optional(v.string()) }),
});
const view = UiScene.story('view', [card]);

const sceneOf = (
  exit: ExitSpec,
  after: (screen: typeof card) => ExitAddress,
) => {
  const form = UiScene.screen('form', { exits: { done: exit } });
  const make = UiScene.story('make', [form], {
    outcomes: {
      made: {
        label: 'Дело создано',
        description: 'Исход по выходу формы.',
        exits: [form.exits.done!],
        after: after(card),
      },
    },
  });
  return new UiScene({ screens: [form, card], stories: [make, view] });
};

const made = (data?: v.GenericSchema): ExitSpec => ({
  label: 'Готово',
  description: 'Дело создано.',
  ...(data === undefined ? {} : { data }),
});

const nested = made(
  v.object({
    task: v.variant('kind', [
      v.object({ kind: v.literal('own'), id: v.string() }),
      v.object({ kind: v.literal('shared'), id: v.string() }),
    ]),
    tab: v.optional(v.string()),
  }),
);

describe('UI-49: цель исхода по данным выхода', () => {
  test('без нарушения: пути ведут к полям данных выхода, ключи — параметры цели', () => {
    const scene = sceneOf(nested, (c) =>
      c.atExit({ id: 'task.id', tab: 'tab' }),
    );

    expect(scene.report().rule('UI-49')).toEqual([]);
  });

  test('нарушение: пути нет в данных выхода', () => {
    const scene = sceneOf(nested, (c) => c.atExit({ id: 'task.uuid' }));

    expect(scene.report().rule('UI-49')).toEqual([
      'UI-49: сторис miniUi/todo/make: исход made: пути task.uuid параметра id нет в data выхода miniUi/todo/form.done',
    ]);
  });

  test('нарушение: у выхода нет data', () => {
    const scene = sceneOf(made(), (c) => c.atExit({ id: 'id' }));

    expect(scene.report().rule('UI-49')).toEqual([
      'UI-49: сторис miniUi/todo/make: исход made: у выхода miniUi/todo/form.done нет data — параметры miniUi/todo/card не из чего собрать',
    ]);
  });

  test('нарушение: ключ — не параметр экрана цели', () => {
    const scene = sceneOf(nested, (c) =>
      c.atExit({ id: 'task.id', owner: 'task.id' } as { id: string }),
    );

    expect(scene.report().rule('UI-49')).toEqual([
      'UI-49: сторис miniUi/todo/make: исход made: owner — не параметр экрана miniUi/todo/card',
    ]);
  });

  test('без нарушения: цель-адрес и back правило не касаются', () => {
    const form = UiScene.exiting('form');
    const story = UiScene.story('make', [form], {
      outcomes: { made: UiScene.outcome(form, new Address(card, {})) },
    });
    const scene = new UiScene({
      screens: [form, card],
      stories: [story, view],
    });

    expect(scene.report().rule('UI-49')).toEqual([]);
  });
});

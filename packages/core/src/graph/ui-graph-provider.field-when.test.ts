import { describe, expect, test } from 'bun:test';
import { AppGraph } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { fieldWhen } from '../schema/field-when';
import { UiGraphProvider } from './ui-graph-provider';

// Условие поля в графе (D-UI-135): `when` лежит в JSON Schema входа рядом с
// `hint` — новых видов узлов и рёбер нет, правило UI-40 читает его оттуда.

const TEXTS = { label: 'Подпись', description: 'Описание.' };
const IN = { field: 'kind', in: ['org'] } as const;

const input = v.object({
  kind: v.pipe(v.picklist(['person', 'org']), v.description('Вид')),
  org: v.optional(
    v.pipe(v.string(), v.description('Организация'), fieldWhen(IN)),
  ),
});

const scene = new UiScene({
  screens: [
    UiScene.screen('a', {
      actions: { go: { ...TEXTS, input } },
      locals: { pick: { ...TEXTS, input } },
    }),
  ],
});
const graph = new AppGraph({
  def: ExampleAppDef,
  providers: [
    new UiGraphProvider({ set: scene.set, apps: [scene.app], channels: [] }),
  ],
}).build();

type InputProps = {
  properties: Record<string, Record<string, unknown>>;
};

describe('UiGraphProvider: условия полей в графе', () => {
  test('props.input.properties.<поле>.when действия — условие из схемы', () => {
    const props = graph.node('miniUi/todo/a/go')?.props as unknown as {
      input: InputProps;
    };

    expect(props.input.properties.org?.when).toEqual(IN);
  });

  test('у поля без условия ключа when нет', () => {
    const props = graph.node('miniUi/todo/a/go')?.props as unknown as {
      input: InputProps;
    };

    expect(props.input.properties.kind).not.toHaveProperty('when');
  });

  test('в записи локального действия — тот же when', () => {
    const props = graph.node('miniUi/todo/a')?.props as unknown as {
      locals: { name: string; input: InputProps }[];
    };

    const pick = props.locals.find((local) => local.name === 'pick');
    expect(pick?.input.properties.org?.when).toEqual(IN);
  });
});

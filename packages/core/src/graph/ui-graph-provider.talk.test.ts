import { describe, expect, test } from 'bun:test';
import { AppGraph } from 'dmg-core/graph';
import { ExampleAppDef } from 'dmg-core/testing/example';
import { UiScene } from '../../testing/ui-arch';
import { UiGraphProvider } from './ui-graph-provider';

// Экран-разговор (`talk`) и вход с текстом (`text`) в нормализованной форме и
// в графе: ключи есть при объявлении и отсутствуют без него.

const ASK = UiScene.screen('ask', {
  talk: { end: 'stop' },
  actions: { stop: { label: 'Закончить', description: 'Заканчивает.' } },
});
const PLAIN = UiScene.screen('plain');

const scene = new UiScene({
  screens: [ASK, PLAIN],
  entries: {
    ask: { ...UiScene.entry(ASK), text: true },
    plain: UiScene.entry(PLAIN),
  },
});

const graph = new AppGraph({
  def: ExampleAppDef,
  providers: [
    new UiGraphProvider({ set: scene.set, apps: [scene.app], channels: [] }),
  ],
}).build();

const appNode = graph.nodes().find((node) => node.kind === 'uiApp');

describe('talk и text в normalize', () => {
  test('объявленные — в форме экрана и входа', () => {
    expect(ASK.normalize()).toMatchObject({ talk: { end: 'stop' } });
    expect(scene.app.normalize().entries[0]).toMatchObject({ text: true });
  });

  test('не объявленные — ключа нет', () => {
    expect(PLAIN.normalize()).not.toHaveProperty('talk');
    expect(scene.app.normalize().entries[1]).not.toHaveProperty('text');
  });
});

describe('talk и text в графе', () => {
  test('объявленные — в свойствах узлов экрана и приложения', () => {
    expect(graph.node('miniUi/todo/ask')?.props).toMatchObject({
      talk: { end: 'stop' },
    });
    expect(appNode?.props).toMatchObject({
      entries: [{ name: 'ask', text: true }, { name: 'plain' }],
    });
  });

  test('не объявленные — ключа нет', () => {
    const app = appNode?.props as {
      readonly entries: readonly object[];
    };

    expect(graph.node('miniUi/todo/plain')?.props).not.toHaveProperty('talk');
    expect(app.entries[1]).not.toHaveProperty('text');
  });
});

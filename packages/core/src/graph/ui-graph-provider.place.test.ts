import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import { AppGraph } from 'dmg-core/graph';
import {
  ExampleAppDef,
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { UiGraphProvider } from './ui-graph-provider';

// Уведомление в место в графе (D-UI-143): новых видов узлов и рёбер нет —
// узел `notification` со свойствами `recipients.from: 'place'` (вход и имена
// полей выхода — свойства, UC мест — конец ребра `recipients`, как у
// `from: 'query'`), чтение данных — рёбра `reads`, как у всех уведомлений.

const NODE = 'miniUi/todo/placeNote';

const placeNote = UiScene.notification('placeNote', {
  recipients: {
    from: 'place',
    uc: GetTaskUcDef,
    input: { taskId: 'taskId' },
    place: { community: 'community', topic: 'topic' },
  },
  reads: [GetTaskAssigneeUcDef],
  data: v.object({ title: v.string() }),
});

const scene = new UiScene({ screens: [], notifications: [placeNote] });
const built = () =>
  new AppGraph({
    def: ExampleAppDef,
    providers: [
      new UiGraphProvider({ set: scene.set, apps: [scene.app], channels: [] }),
    ],
  }).build();
const targets = (kind: string) =>
  built()
    .outgoing(NODE, kind)
    .map((edge) => edge.to);

describe('UiGraphProvider: уведомление в место', () => {
  test('свойства узла: вид получателей, вход и имена полей места; UC мест в свойства не входит', () => {
    expect(built().node(NODE)?.kind).toBe('notification');
    expect(built().node(NODE)?.props).toEqual({
      recipients: {
        from: 'place',
        input: { taskId: 'taskId' },
        place: { community: 'community', topic: 'topic' },
      },
      data: toJsonSchema(placeNote.data),
      examples: [],
    });
  });

  test('ребро recipients ведёт к query UC мест, reads — к UC чтения данных, не наоборот', () => {
    expect(targets('recipients')).toEqual(['example/todo/getTask']);
    expect(targets('reads')).toEqual(['example/todo/getTaskAssignee']);
  });

  test('рёбра notifiedBy к событию и includes от приложения — как у других уведомлений; links нет', () => {
    expect(targets('notifiedBy')).toEqual(['example/todo/task/assigned']);
    expect(targets('links')).toEqual([]);
    expect(
      built()
        .outgoing(scene.app.name, 'includes')
        .map((edge) => edge.to),
    ).toContain(NODE);
  });
});

import { describe, expect, test } from 'bun:test';
import type { GraphEdgeImpact } from 'dmg-core/graph';
import { UI_EDGE_KINDS, UI_KINDS, UI_NODE_KINDS } from './ui-kinds';

// Разметка видов ядра UI для запросов к графу (D-123): `impact` у связи,
// `partOfParent` у узла. Перечень полный: новый вид без решения — падение.

const EDGES: Record<string, GraphEdgeImpact | undefined> = {
  invokes: 'calls',
  reads: 'calls',
  recipients: 'calls',
  catches: 'depends',
  includes: 'depends',
  requires: 'depends',
  hosts: 'depends',
  plugs: 'depends',
  notifiedBy: 'launchedBy',
  refreshedBy: 'launchedBy',
  leadsTo: undefined,
  leads: undefined,
  links: undefined,
  redirects: undefined,
  entry: undefined,
  omits: undefined,
};

const PARTS: Record<string, boolean> = {
  action: true,
  notificationAction: true,
  screen: true,
  story: true,
  notification: true,
  socket: true,
  plug: true,
  variant: true,
  uiModule: false,
  uiApp: false,
  uiSet: false,
};

const edgeMarks = () =>
  Object.fromEntries(UI_KINDS.edges.map((spec) => [spec.kind, spec.impact]));
const nodeMarks = () =>
  Object.fromEntries(
    UI_KINDS.nodes.map((spec) => [spec.kind, spec.partOfParent === true]),
  );

describe('UI_KINDS: пометки для запросов', () => {
  test('связи: impact по таблице, полный перечень видов', () => {
    expect(edgeMarks()).toEqual(EDGES);
    expect(Object.keys(EDGES).toSorted()).toEqual(
      Object.values(UI_EDGE_KINDS).toSorted(),
    );
  });

  test('узлы: partOfParent по таблице, полный перечень видов', () => {
    expect(nodeMarks()).toEqual(PARTS);
    expect(Object.keys(PARTS).toSorted()).toEqual(
      Object.values(UI_NODE_KINDS).toSorted(),
    );
  });
});

import { describe, expect, test } from 'bun:test';
import { PAGE_KINDS } from './page-kinds';

// Пометки видов для запросов к графу (D-123): маршрут — вход, `opens` —
// навигация; ни обхода, ни подъёма к хозяину.

describe('PAGE_KINDS: пометки для запросов', () => {
  test('связь opens без пометки: не обходится', () => {
    expect(PAGE_KINDS.edges.map((spec) => spec.kind)).toEqual(['opens']);
    expect(PAGE_KINDS.edges[0]?.impact).toBeUndefined();
  });

  test('узел pageRoute не поднимается к хозяину', () => {
    expect(PAGE_KINDS.nodes.map((spec) => spec.kind)).toEqual(['pageRoute']);
    expect(PAGE_KINDS.nodes[0]?.partOfParent).toBeUndefined();
  });
});

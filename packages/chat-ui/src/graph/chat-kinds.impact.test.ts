import { describe, expect, test } from 'bun:test';
import { CHAT_EDGE_KINDS, CHAT_KINDS, CHAT_NODE_KINDS } from './chat-kinds';

// Пометки видов для запросов к графу (D-123): связи мессенджера — навигация,
// без `impact`; `partOfParent` — только у сигнала и реакции сообщества.

const PARTS: Record<string, boolean> = {
  chatSignal: true,
  chatReaction: true,
  chatMessenger: false,
  chatEntry: false,
  chatEntryPoint: false,
};

describe('CHAT_KINDS: пометки для запросов', () => {
  test('связи: все без пометки, полный перечень видов', () => {
    expect(
      Object.fromEntries(CHAT_KINDS.edges.map((s) => [s.kind, s.impact])),
    ).toEqual({ chatEnters: undefined, chatOpens: undefined });
    expect(CHAT_KINDS.edges.map((s) => s.kind).toSorted()).toEqual(
      Object.values(CHAT_EDGE_KINDS).toSorted(),
    );
  });

  test('узлы: partOfParent по таблице, полный перечень видов', () => {
    expect(
      Object.fromEntries(
        CHAT_KINDS.nodes.map((s) => [s.kind, s.partOfParent === true]),
      ),
    ).toEqual(PARTS);
    expect(Object.keys(PARTS).toSorted()).toEqual(
      Object.values(CHAT_NODE_KINDS).toSorted(),
    );
  });
});

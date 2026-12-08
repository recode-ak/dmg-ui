import { describe, expect, test } from 'bun:test';
import { TelegramGraphProvider } from './telegram-graph-provider';

// Telegram своих видов не имеет (D-UI-64): читает виды общей части мессенджеров,
// чьи пометки проверяет `chat-kinds.impact.test.ts`. Появился свой вид —
// тест падает: его нужно разметить и внести в перечень.

describe('TelegramGraphProvider: пометки для запросов', () => {
  test('своих видов узлов и связей нет — размечать нечего', () => {
    expect(new TelegramGraphProvider().kinds()).toEqual({
      nodes: [],
      edges: [],
    });
  });
});

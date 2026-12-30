import { describe, expect, test } from 'bun:test';
import { MemoryMessenger } from '../../testing';
import { TextBuilder } from '../message/text-builder';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { LayerLines } from './layer-lines';
import type { ComposedMessage, ViewOption } from './view.types';

// Строки слоя над показом: помещаются — первым абзацем, нет — отдельным
// сообщением.

const EDITING = MemoryMessenger.editing().capabilities;
const SAVE: ViewOption = { kind: 'action', name: 'save', label: 'Сохранить' };

describe('LayerLines.over', () => {
  // Пределы разные: видно, по какому меряют.
  const CAPABILITIES: MessengerCapabilities = {
    ...EDITING,
    text: { max: 40, unit: 'utf16' },
    textWithOptions: { max: 30, unit: 'utf16' },
  };
  const HEAD = 'Шапка';
  /** Столько знаков текста помещается под `HEAD` в предел `max`. */
  const room = (max: number) => max - HEAD.length - 2;
  const message = (
    length: number,
    options: readonly ViewOption[] = [SAVE],
  ): ComposedMessage => ({
    kind: 'text',
    text: TextBuilder.of('я'.repeat(length)),
    options,
  });
  const apart = {
    kind: 'text' as const,
    text: TextBuilder.of(HEAD),
    options: [],
  };
  const over = (head: string | undefined, ...messages: ComposedMessage[]) =>
    new LayerLines(CAPABILITIES).over(head, messages);

  test('ровно предел — первым абзацем; на знак длиннее — отдельным сообщением, сообщение представления то же', () => {
    const exact = message(room(30));
    const longer = message(room(30) + 1);

    expect(over(HEAD, exact)).toEqual([
      { ...exact, text: LayerLines.lead(HEAD, exact.text) },
    ]);
    const parted = over(HEAD, longer);
    expect(parted).toEqual([apart, longer]);
    expect(parted[1]).toBe(longer);
  });

  test('предел единственного сообщения с кнопками и со ссылкой — textWithOptions; без них и первого из нескольких — text', () => {
    const link = { label: 'Сайт', url: 'https://example.org' };
    const linked = { ...message(room(30) + 1, []), links: [link] };

    expect(over(HEAD, linked)).toHaveLength(2);
    expect(over(HEAD, message(room(40), []))).toHaveLength(1);
    expect(over(HEAD, message(room(40) + 1, []))).toHaveLength(2);
    expect(over(HEAD, message(room(40), []), message(1))).toHaveLength(2);
    expect(over(HEAD, message(room(40) + 1, []), message(1))).toHaveLength(3);
  });

  test('разметка на границе цела, кнопки у последнего сообщения', () => {
    const marked: ComposedMessage = {
      kind: 'text',
      text: new TextBuilder().bold('я'.repeat(30)).build(),
      options: [SAVE],
    };

    expect(over(HEAD, marked)).toEqual([apart, marked]);
  });

  test('слов нет, сообщений нет — тот же список; текст пуст — слова в нём', () => {
    const messages = [message(30)];

    expect(new LayerLines(CAPABILITIES).over(undefined, messages)).toBe(
      messages,
    );
    expect(new LayerLines(CAPABILITIES).over('', messages)).toBe(messages);
    expect(over(HEAD)).toEqual([]);
    expect(over('ш'.repeat(50), message(0))).toEqual([
      { ...message(0), text: TextBuilder.of('ш'.repeat(50)) },
    ]);
  });
});

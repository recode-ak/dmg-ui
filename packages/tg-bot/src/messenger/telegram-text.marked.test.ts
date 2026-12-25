import { expect, test } from 'bun:test';
import { TextBuilder } from 'dmg-ui/chat-ui';
import { TelegramText } from './telegram-text';

// Сквозной пример: строка со всеми стилями → `text` и `entities` Bot API.

test('строка с markdown уходит в Telegram с оформлением', () => {
  const source =
    '# Курс\n**жирный** *курсив* ~~нет~~ `код` [сайт](https://a.kz)\n> цитата\n```ts\nа = 1\n```';
  const out = TelegramText.of(new TextBuilder().marked(source).build());

  expect(out.text).toBe('Курс\nжирный курсив нет код сайт\nцитата\nа = 1');
  expect(
    out.entities.map((entity) => [
      entity.type,
      out.text.slice(entity.offset, entity.offset + entity.length),
      ...('url' in entity && entity.url ? [entity.url] : []),
    ]),
  ).toEqual([
    ['bold', 'Курс'],
    ['bold', 'жирный'],
    ['italic', 'курсив'],
    ['strikethrough', 'нет'],
    ['code', 'код'],
    ['text_link', 'сайт', 'https://a.kz'],
    ['blockquote', 'цитата'],
    ['pre', 'а = 1'],
  ]);
});

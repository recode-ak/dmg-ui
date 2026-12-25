import { describe, expect, test } from 'bun:test';
import { MarkedText } from 'dmg-ui/text';
import { TelegramMarked } from './telegram-marked';
import { TelegramSignals } from './telegram-signals';

// Оформление Telegram → строка с лёгким markdown: `marked` рядом с `text`.
// Набранные человеком знаки — тоже разметка; сообщение целиком блоком кода —
// сама строка. Смещения сущностей — в UTF-16.

type Entity = {
  readonly type: string;
  readonly offset: number;
  readonly length: number;
  readonly url?: unknown;
  readonly language?: unknown;
};

/** Сущность типа `type` на первом вхождении `part` в `text`. */
const on = (
  text: string,
  type: string,
  part: string,
  more: Partial<Entity> = {},
): Entity => ({
  type,
  offset: text.indexOf(part),
  length: part.length,
  ...more,
});

const of = (text: string, ...entities: Entity[]) =>
  TelegramMarked.of(text, entities);

describe('TelegramMarked — сущности', () => {
  test.each([
    ['bold', '**б**'],
    ['italic', '*б*'],
    ['strikethrough', '~~б~~'],
    ['code', '`б`'],
  ])('%s', (type, piece) => {
    expect(of('а б в', on('а б в', type, 'б'))).toBe(`а ${piece} в`);
  });

  test('text_link — ссылка с подписью; скобки адреса процентами', () => {
    const text = 'жми тут';
    expect(
      of(text, on(text, 'text_link', 'тут', { url: 'https://a.kz/(1)' })),
    ).toBe('жми [тут](https://a.kz/%281%29)');
  });

  test.each(['blockquote', 'expandable_blockquote'])('%s — цитата', (type) => {
    const text = 'до\nраз\nдва\nпосле';
    expect(of(text, on(text, type, 'раз\nдва'))).toBe(
      'до\n> раз\n> два\nпосле',
    );
  });

  test('pre среди слов — блок кода на своих строках', () => {
    const text = 'до\nx *y*\nпосле';
    expect(of(text, on(text, 'pre', 'x *y*', { language: 'ts' }))).toBe(
      'до\n```\nx *y*\n```\nпосле',
    );
  });

  test('смещения — UTF-16: эмодзи до сущности', () => {
    const text = '😀 жирный';
    expect(of(text, on(text, 'bold', 'жирный'))).toBe('😀 **жирный**');
  });

  test('вложенные: курсив внутри жирного', () => {
    const text = 'а б в';
    expect(of(text, on(text, 'bold', 'а б в'), on(text, 'italic', 'б'))).toBe(
      '**а *б* в**',
    );
  });

  test('код внутри жирного и ссылки — по правилам записи', () => {
    const text = 'а код в';
    expect(of(text, on(text, 'bold', text), on(text, 'code', 'код'))).toBe(
      '**а** `код` **в**',
    );
    const linked = of(
      text,
      on(text, 'text_link', 'код', { url: 'https://a.kz' }),
      on(text, 'code', 'код'),
    );
    expect(linked).toBe('а [код](https://a.kz) в');
  });

  test('блок под жирным и цитатой — один блок без оформления', () => {
    const text = 'а б';
    expect(of(text, on(text, 'pre', text), on(text, 'bold', 'б'))).toBe(text);
    const inner = 'до раз два';
    expect(
      of(inner, on(inner, 'pre', 'раз два'), on(inner, 'bold', 'два')),
    ).toBe('до \n```\nраз два\n```');
  });

  test('соседние pre — два блока', () => {
    expect(
      of(
        'аб',
        { type: 'pre', offset: 0, length: 1 },
        {
          type: 'pre',
          offset: 1,
          length: 1,
        },
      ),
    ).toBe('```\nа\n```\n```\nб\n```');
  });
});

describe('TelegramMarked — весь текст блоком', () => {
  const source = '**а** [б](https://a.kz)\n```\nв\n```';
  const whole = { type: 'pre', offset: 0, length: source.length };

  test('без language: содержимое дословно', () => {
    expect(of(source, whole)).toBe(source);
  });

  test.each(['Kaspi', 'Каспи'])(
    'language %j — слово за кавычками, первая строка текста',
    (language) => {
      expect(of('Магазин', { ...whole, length: 7, language })).toBe(
        `${language}\nМагазин`,
      );
    },
  );

  test('блок с language среди слов — язык отбрасывается', () => {
    const text = 'x\nб';
    expect(of(text, on(text, 'pre', 'x', { language: 'Каспи' }))).toBe(
      '```\nx\n```\nб',
    );
  });

  test('пробелы по краям вне блока не мешают', () => {
    const text = '\n  *а*  \n';
    expect(of(text, on(text, 'pre', '*а*'))).toBe('*а*');
  });

  test('блок и слова рядом — оформление переводится', () => {
    const text = '*а*\nб';
    expect(of(text, on(text, 'pre', '*а*'))).toBe('```\n*а*\n```\nб');
  });
});

describe('TelegramMarked — набранные знаки и жирное мессенджера', () => {
  test('жирное из **…** и знаки рядом', () => {
    // Telegram превратил `**сайты и ботов**` в жирный, прочее оставил знаками.
    const text =
      'Делаем сайты и ботов для *малого бизнеса*: [наш сайт](https://example.kz)';
    const marked = of(text, on(text, 'bold', 'сайты и ботов'));
    expect(marked).toBe(
      'Делаем **сайты и ботов** для *малого бизнеса*: [наш сайт](https://example.kz)',
    );
    expect(MarkedText.words(marked ?? '')).toBe(
      'Делаем сайты и ботов для малого бизнеса: наш сайт',
    );
  });
});

describe('TelegramMarked — переводить нечего', () => {
  test('без сущностей — нет', () => {
    expect(TelegramMarked.of('а *б*', undefined)).toBeUndefined();
    expect(of('а *б*')).toBeUndefined();
  });

  test.each(['underline', 'spoiler', 'url', 'mention', 'custom_emoji'])(
    'только %s — нет',
    (type) => {
      expect(of('а б', on('а б', type, 'б'))).toBeUndefined();
    },
  );

  test.each(['bold', 'text_link'])(
    '%s нулевой длины — переводить нечего',
    (type) => {
      expect(
        of('а б', { type, offset: 2, length: 0, url: 'https://a.kz' }),
      ).toBeUndefined();
    },
  );

  test('слова перед блоком кода в конце не теряются', () => {
    const text = 'слова\nкод';

    expect(of(text, on(text, 'pre', 'код'))).toBe('слова\n```\nкод\n```');
  });

  test('прочая сущность рядом с переводимой — слова', () => {
    expect(of('а б', on('а б', 'underline', 'а'), on('а б', 'bold', 'б'))).toBe(
      'а **б**',
    );
  });

  test('text_link без адреса или со странным — слова', () => {
    expect(of('а б', on('а б', 'text_link', 'б'))).toBeUndefined();
    expect(
      of('а б', on('а б', 'text_link', 'б', { url: 'tg://user?id=1' })),
    ).toBe('а б');
  });

  test('выход за текст и отрицательная длина не бросают', () => {
    expect(of('аб', { type: 'bold', offset: 1, length: 100 })).toBe('а**б**');
    expect(of('аб', { type: 'bold', offset: -5, length: 6 })).toBe('**а**б');
    expect(of('аб', { type: 'bold', offset: 10, length: 2 })).toBeUndefined();
    expect(of('аб', { type: 'bold', offset: 1, length: -1 })).toBeUndefined();
    expect(of('аб', { type: 'pre', offset: 0, length: 100 })).toBe('аб');
  });
});

describe('TelegramSignals — marked сигнала text', () => {
  const signals = new TelegramSignals({
    entryPoints: [{ entry: 'start', via: 'command', key: 'start' }],
    bot: 7350007777,
  });
  const ME = 7350001234;
  const update = (text: string, entities?: readonly Entity[]) => ({
    update_id: 101,
    message: {
      message_id: 5,
      date: 1_700_000_000,
      chat: { id: ME, type: 'private' },
      from: { id: ME, is_bot: false, first_name: 'Нурлан' },
      text,
      ...(entities === undefined ? {} : { entities }),
    },
  });
  const head = { id: '101', peer: String(ME), sender: String(ME), handle: '5' };

  test('оформленный текст — text прежний и marked', () => {
    expect(
      signals.of(update('а б', [{ type: 'bold', offset: 2, length: 1 }])),
    ).toStrictEqual({
      kind: 'signal',
      signal: { ...head, kind: 'text', text: 'а б', marked: 'а **б**' },
    });
  });

  test('апдейт живого клиента: слово за кавычками не теряется', () => {
    expect(
      signals.of(
        update('Магазин', [
          { offset: 0, length: 7, type: 'pre', language: 'Каспи' },
        ]),
      ),
    ).toStrictEqual({
      kind: 'signal',
      signal: {
        ...head,
        kind: 'text',
        text: 'Магазин',
        marked: 'Каспи\nМагазин',
      },
    });
  });

  test('language странного типа апдейт не отвергает и не читается', () => {
    expect(
      signals.of(
        update('а', [{ type: 'pre', offset: 0, length: 1, language: 7 }]),
      ),
    ).toStrictEqual({
      kind: 'signal',
      signal: { ...head, kind: 'text', text: 'а', marked: 'а' },
    });
  });

  test('команда с жирным внутри остаётся командой', () => {
    const text = '/start а';

    expect(
      signals.of(
        update(text, [
          { type: 'bot_command', offset: 0, length: 6 },
          on(text, 'bold', 'а'),
        ]),
      ),
    ).toMatchObject({ kind: 'signal', signal: { kind: 'enter' } });
  });

  test('обычный текст — ключа marked нет', () => {
    expect(signals.of(update('а **б**'))).toStrictEqual({
      kind: 'signal',
      signal: { ...head, kind: 'text', text: 'а **б**' },
    });
  });

  test('странный url сущности апдейт не отвергает', () => {
    expect(
      signals.of(
        update('а б', [{ type: 'text_link', offset: 2, length: 1, url: 7 }]),
      ),
    ).toStrictEqual({
      kind: 'signal',
      signal: { ...head, kind: 'text', text: 'а б' },
    });
  });
});

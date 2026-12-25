import { describe, expect, test } from 'bun:test';
import { MarkedText } from './marked-text';
import type { MarkedFragment, TextStyle } from './marked-text.types';

// Строка с лёгким markdown: разбор, запись и экранирование. Случаи со ссылками
// и круг на случайных текстах — в `marked-text.link.test.ts`.

const parse = (source: string) => MarkedText.parse(source);
const f = (text: string, ...styles: TextStyle[]): MarkedFragment => ({
  text,
  styles,
});
/** Без разметки: вся строка — слова как написано. */
const asWritten = (source: string) => {
  expect(parse(source)).toEqual([f(source)]);
  expect(MarkedText.words(source)).toBe(source);
};

describe('MarkedText.parse — знаки в строке', () => {
  test.each([
    ['**жирный**', 'bold'],
    ['*курсив*', 'italic'],
    ['~~зачёркнутый~~', 'strike'],
    ['`код`', 'code'],
  ] as const)('%s', (source, style) => {
    const text = source.replace(/[*~`]/g, '');
    expect(parse(`до ${source} после`)).toEqual([
      f('до '),
      f(text, style),
      f(' после'),
    ]);
  });

  test('***оба*** — жирный и курсив', () => {
    expect(parse('***оба***')).toEqual([f('оба', 'bold', 'italic')]);
  });

  test('вложенность: стили складываются в порядке TEXT_STYLES', () => {
    expect(parse('~~а *б **в** б* а~~')).toEqual([
      f('а ', 'strike'),
      f('б ', 'italic', 'strike'),
      f('в', 'bold', 'italic', 'strike'),
      f(' б', 'italic', 'strike'),
      f(' а', 'strike'),
    ]);
  });

  test('соседи с одним форматом склеены', () => {
    expect(parse('**а****б**').length).toBe(1);
    expect(parse('**а** **б**')).toEqual([
      f('а', 'bold'),
      f(' '),
      f('б', 'bold'),
    ]);
  });

  test('знаки внутри кода — слова; внешние стили на код не действуют', () => {
    expect(parse('**а `*б*\\` в**')).toEqual([
      f('а ', 'bold'),
      f('*б*\\', 'code'),
      f(' в', 'bold'),
    ]);
  });

  test('через перевод строки знаки не тянутся', () => {
    asWritten('**а\nб**');
    asWritten('`а\nб`');
    asWritten('~~а\nб~~');
  });

  test.each([
    '2 * 3',
    '2 * 3 * 4',
    'а ** б ** в',
    '**без пары',
    'без пары*',
    '~один~',
    '~~~три~~~',
    '~а~~',
    '~~а~',
    '~5 км',
    '~5 и ~6',
    'от ~5 до ~7',
    '~/dev и ~/src',
    '****',
    '``',
    'одна ` кавычка',
    'my_file',
    '__init__',
    '_не курсив_',
    '- пункт\n- пункт\n1. раз',
    '| а | б |\n|---|---|',
    '[скобки] без адреса',
    '#без пробела',
    '####### семь',
    '# ',
    'а > б',
    'C:\\path\\n',
  ])('как написано: %j', asWritten);

  test('обратная косая перед знаком разметки — знак буквально', () => {
    expect(parse('\\*а\\* \\~\\~б\\~\\~ \\`в\\` \\[г\\] \\\\')).toEqual([
      f('*а* ~~б~~ `в` [г] \\'),
    ]);
    expect(parse('\\> не цитата')).toEqual([f('> не цитата')]);
    expect(parse('\\# не заголовок')).toEqual([f('# не заголовок')]);
  });

  test('пустая строка — нет фрагментов', () => {
    expect(parse('')).toEqual([]);
    expect(MarkedText.words('')).toBe('');
  });
});

describe('MarkedText.parse — целые строки', () => {
  test('соседние строки цитаты — одна цитата', () => {
    expect(parse('> раз\n> два\nтри')).toEqual([
      f('раз\nдва', 'quote'),
      f('\nтри'),
    ]);
  });

  test('пустая строка внутри цитаты — «>»', () => {
    expect(parse('> раз\n>\n> два')).toEqual([f('раз\n\nдва', 'quote')]);
  });

  test('цитаты через пустую строку — две', () => {
    expect(parse('> раз\n\n> два')).toEqual([
      f('раз', 'quote'),
      f('\n\n'),
      f('два', 'quote'),
    ]);
  });

  test('в цитате строчные знаки действуют, код берёт цитату', () => {
    expect(parse('> **а** `б`')).toEqual([
      f('а', 'bold', 'quote'),
      f(' ', 'quote'),
      f('б', 'code', 'quote'),
    ]);
  });

  test('заголовок любого уровня — жирным, без решёток; код в нём не жирный', () => {
    expect(parse('# Один')).toEqual([f('Один', 'bold')]);
    expect(parse('###### Шесть *курсив*\nтекст')).toEqual([
      f('Шесть ', 'bold'),
      f('курсив', 'bold', 'italic'),
      f('\nтекст'),
    ]);
    expect(parse('## а `б`')).toEqual([f('а ', 'bold'), f('б', 'code')]);
  });

  test('блок кода: язык отбрасывается, знаки внутри — слова', () => {
    expect(parse('до\n```ts\nconst a = **1**;\n\n> б\n```\nпосле')).toEqual([
      f('до\n'),
      f('const a = **1**;\n\n> б', 'codeBlock'),
      f('\nпосле'),
    ]);
  });

  test('закрывающие кавычки в конце строки кода', () => {
    expect(parse('```\nа```')).toEqual([f('а', 'codeBlock')]);
  });

  test('два блока подряд', () => {
    expect(parse('```\nа\n```\n```\nб\n```')).toEqual([
      f('а', 'codeBlock'),
      f('\n'),
      f('б', 'codeBlock'),
    ]);
  });

  test('незакрытый блок кода — как написано', () => {
    asWritten('```ts\nа\nб');
    asWritten('```');
  });
});

describe('MarkedText.write', () => {
  const circle = (fragments: MarkedFragment[], source: string) => {
    expect(MarkedText.write(fragments)).toBe(source);
    expect(parse(source)).toEqual(fragments);
  };

  test.each([
    ['bold', '**а**'],
    ['italic', '*а*'],
    ['strike', '~~а~~'],
    ['code', '`а`'],
    ['quote', '> а'],
    ['codeBlock', '```\nа\n```'],
  ] as const)('%s', (style, source) => {
    circle([f('а', style)], source);
  });

  test('пробелы по краям выделения выносятся за знаки', () => {
    expect(MarkedText.write([f(' а ', 'bold'), f('б')])).toBe(' **а** б');
    expect(MarkedText.write([f('  ', 'italic')])).toBe('  ');
  });

  test('цитата с пустой строкой', () => {
    circle([f('а\n\nб', 'quote')], '> а\n>\n> б');
  });

  test('блок кода между строками', () => {
    circle(
      [f('а\n'), f('б\nв', 'codeBlock'), f('\nг')],
      'а\n```\nб\nв\n```\nг',
    );
  });

  test('блок кода не на целой строке встаёт на свои строки', () => {
    expect(MarkedText.write([f('а'), f('б', 'codeBlock'), f('в')])).toBe(
      'а\n```\nб\n```\nв',
    );
  });

  test('блок кода с тройными кавычками внутри остаётся словами', () => {
    const source = MarkedText.write([f('а\n```\nб', 'codeBlock')]);
    expect(MarkedText.words(source)).toBe('а\n```\nб');
  });

  test.each(['> не цитата', '# не заголовок', '2 * 3', '* пункт', 'а\\б'])(
    'знаки без стиля остаются словами: %j',
    (text) => {
      expect(parse(MarkedText.write([f(text)]))).toEqual([f(text)]);
    },
  );

  test('одиночная тильда — не разметка и не экранируется', () => {
    const text = '~5 и ~6, ~/dev и ~x~';
    expect(MarkedText.write([f(text)])).toBe(text);
  });

  test('пустой список — пустая строка', () => {
    expect(MarkedText.write([])).toBe('');
  });
});

/** Линейный конгруэнтный генератор заменён на mulberry32: период 2^32. */
const random = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below) | 0;
  };
};

const PIECES = [
  'а',
  'b',
  ' ',
  ' ',
  '\n',
  '*',
  '**',
  '~',
  '~~',
  '`',
  '```',
  '[',
  ']',
  '(',
  ')',
  '](',
  '\\',
  '>',
  '#',
  '# ',
  '> ',
  '_',
  '-',
  '.',
  '1',
  '|',
];

describe('MarkedText.escape', () => {
  test('words(escape(s)) равно s на случайных строках со знаками разметки', () => {
    const next = random(7);
    const seen = new Set<string>();
    const broken: string[] = [];
    for (let round = 0; round < 5000; round++) {
      let text = '';
      for (let n = 1 + next(20); n > 0; n--) {
        text += PIECES[next(PIECES.length)];
      }
      seen.add(text);
      if (MarkedText.words(MarkedText.escape(text)) !== text) broken.push(text);
    }
    expect(broken.slice(0, 5)).toEqual([]);
    expect(seen.size).toBeGreaterThan(4500);
  });
});

describe('MarkedText — нагрузка', () => {
  const SIZE = 64_000;
  test.each([
    '```x\n',
    '```',
    '*',
    '* ',
    '**а',
    '[',
    '[а](',
    '`',
    '~~',
    '~~а ',
    '\\',
    '> ',
    '> а\n',
    '#',
    '# ',
  ])('64 000 знаков из %j — быстрее 200 мс', (unit) => {
    const source = unit.repeat(Math.ceil(SIZE / unit.length));
    const started = performance.now();
    const fragments = MarkedText.parse(source);
    const escaped = MarkedText.escape(source);
    expect(performance.now() - started).toBeLessThan(200);
    expect(fragments.length).toBeGreaterThan(0);
    expect(MarkedText.words(escaped)).toBe(source);
  });

  test('решётка и 64 000 пробелов без слова — быстрее 200 мс', () => {
    const source = `#${' '.repeat(SIZE)}`;
    const started = performance.now();
    expect(MarkedText.words(source)).toBe(source);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

import { describe, expect, test } from 'bun:test';
import { MarkedText } from './marked-text';
import type { MarkedFragment, TextStyle } from './marked-text.types';

// Запись набранного человеком: знаки внутри текста — разметка и не
// экранируются; экранируется только то, что сломало бы знаки самой записи.

const f = (text: string, ...styles: TextStyle[]): MarkedFragment => ({
  text,
  styles,
});
const link = (
  text: string,
  url = 'https://a.kz',
  ...styles: TextStyle[]
): MarkedFragment => ({ text, styles, link: url });
const typed = (...fragments: MarkedFragment[]) => MarkedText.typed(fragments);

describe('MarkedText.typed — набранные знаки', () => {
  test('знаки в тексте целы', () => {
    const text = '*курсив* ~~а~~ `б` [в](https://a.kz) \\* > # 2 * 3';
    expect(typed(f(text))).toBe(text);
  });

  test('знаки в начале строки — разметка', () => {
    expect(typed(f('> цитата\n# заголовок'))).toBe('> цитата\n# заголовок');
  });

  test('жирное мессенджера и набранные знаки рядом', () => {
    expect(typed(f('сайты', 'bold'), f(' для *малого бизнеса*'))).toBe(
      '**сайты** для *малого бизнеса*',
    );
  });

  test('** внутри жирного остаются как набраны', () => {
    expect(typed(f('а**б', 'bold'))).toBe('**а**б**');
  });

  test('пробелы по краям выносятся за знаки', () => {
    expect(typed(f(' а ', 'bold'), f('б'))).toBe(' **а** б');
  });

  test('блок кода — на своих строках, знаки внутри целы', () => {
    expect(typed(f('до'), f('a *b*', 'codeBlock'), f('\nпосле'))).toBe(
      'до\n```\na *b*\n```\nпосле',
    );
  });

  test('два блока подряд и через строку', () => {
    expect(typed(f('а', 'codeBlock'), f('б', 'codeBlock'))).toBe(
      '```\nа\n```\n```\nб\n```',
    );
    expect(typed(f('а', 'codeBlock'), f('\n\n'), f('б', 'codeBlock'))).toBe(
      '```\nа\n```\n\n```\nб\n```',
    );
  });

  test('цитата — по строкам', () => {
    expect(typed(f('а\nб', 'quote'))).toBe('> а\n> б');
  });
});

describe('MarkedText.typed — то, что сломало бы поставленные знаки', () => {
  test('\\ перед закрывающим знаком', () => {
    expect(typed(f('C:\\', 'bold'))).toBe('**C:\\\\**');
    expect(MarkedText.words(typed(f('C:\\', 'bold')))).toBe('C:\\');
  });

  test('\\ перед открывающим знаком', () => {
    const source = typed(f('C:\\'), f('а', 'bold'));
    expect(source).toBe('C:\\\\**а**');
    expect(MarkedText.words(source)).toBe('C:\\а');
  });

  test('чётное число косых перед знаком не трогается', () => {
    expect(typed(f('а\\\\', 'bold'))).toBe('**а\\\\**');
  });

  test('\\ перед ссылкой, кодом и концом ссылки', () => {
    for (const fragments of [
      [f('а\\'), link('б')],
      [f('а\\'), f('б', 'code')],
      [link('а\\'), f(' б')],
    ]) {
      expect(MarkedText.words(MarkedText.typed(fragments))).toBe(
        fragments.map((fragment) => fragment.text).join(''),
      );
      expect(MarkedText.parse(MarkedText.typed(fragments)).length).toBe(
        MarkedText.parse(MarkedText.write(fragments)).length,
      );
    }
  });

  test.each(['а]б', 'а[б', 'а](б', 'а\\', 'а\\б', '[u7]'])(
    'подпись ссылки %j остаётся ссылкой',
    (label) => {
      expect(MarkedText.parse(typed(link(label)))).toEqual([link(label)]);
    },
  );

  test('знаки выделения в подписи ссылки — разметка', () => {
    expect(typed(link('*а*'))).toBe('[*а*](https://a.kz)');
  });

  test('` в строчном коде — как у write', () => {
    const fragments = [f('a`b*', 'code')];
    expect(typed(...fragments)).toBe(MarkedText.write(fragments));
    expect(MarkedText.words(typed(...fragments))).toBe('a`b*');
  });

  test('код под ссылкой — слова, знаки в нём не разметка', () => {
    const fragments = [link('*а*', 'https://a.kz', 'code')];
    expect(typed(...fragments)).toBe(MarkedText.write(fragments));
    expect(MarkedText.words(typed(...fragments))).toBe('*а*');
  });

  test('блок кода с тройными кавычками — словами, как у write', () => {
    const fragments = [f('a ``` *b*', 'codeBlock')];
    expect(typed(...fragments)).toBe(MarkedText.write(fragments));
    expect(MarkedText.words(typed(...fragments))).toBe('a ``` *b*');
  });

  test('знак вплотную к поставленному: слова остаются', () => {
    expect(MarkedText.words(typed(f('5*'), f('а', 'bold')))).toBe('5*а');
  });
});

/** mulberry32: период 2^32. */
const random = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below) | 0;
  };
};

/** Куски без знаков разметки. */
const PIECES = [
  'а',
  'b',
  '1',
  ' ',
  ' ',
  '\n',
  '.',
  '_',
  '-',
  '(',
  ')',
  '|',
  ':',
  '😀',
];

const STYLES: readonly TextStyle[][] = [
  [],
  ['bold'],
  ['italic'],
  ['strike'],
  ['bold', 'italic'],
  ['code'],
  ['quote'],
  ['codeBlock'],
];

describe('MarkedText.typed — круг', () => {
  test('words(typed(f)) равно words от текста без оформления', () => {
    const next = random(17);
    const seen = new Set<string>();
    const broken: string[] = [];
    for (let round = 0; round < 5000; round++) {
      const fragments: MarkedFragment[] = [];
      for (let n = 1 + next(5); n > 0; n--) {
        let text = '';
        for (let m = 1 + next(6); m > 0; m--) {
          text += PIECES[next(PIECES.length)];
        }
        const styles = STYLES[next(STYLES.length)] ?? [];
        fragments.push(
          next(5) === 0 && !styles.includes('codeBlock')
            ? link(text, 'https://a.kz', ...styles)
            : { text, styles },
        );
      }
      seen.add(JSON.stringify(fragments));
      const source = MarkedText.typed(fragments);
      const expected = MarkedText.words(MarkedText.write(fragments));
      if (MarkedText.words(source) !== expected) {
        broken.push(JSON.stringify(fragments));
      }
    }
    expect(broken.slice(0, 5)).toEqual([]);
    expect(seen.size).toBeGreaterThan(4500);
  });
});

describe('MarkedText.typed — нагрузка', () => {
  test('длинный ряд косых и много знаков — быстрее секунды', () => {
    const fragments: MarkedFragment[] = [f('\\'.repeat(64_001))];
    for (let i = 0; i < 4000; i++) fragments.push(f('а\\\\\\', 'bold'), f(' '));
    const started = performance.now();
    MarkedText.typed(fragments);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

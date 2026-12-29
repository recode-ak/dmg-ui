import { describe, expect, test } from 'bun:test';
import { MarkedText } from './marked-text';
import { TEXT_STYLES } from './marked-text.const';
import type { MarkedFragment, TextStyle } from './marked-text.types';

// Ссылки строки с оформлением и круг «фрагменты → строка → фрагменты» на
// случайных текстах. Отдельный файл: адреса в нём называет и сканер слов.

const parse = (source: string) => MarkedText.parse(source);
const f = (
  text: string,
  styles: TextStyle[] = [],
  link?: string,
): MarkedFragment => (link ? { text, styles, link } : { text, styles });
const A = 'https://a.kz';

describe('MarkedText.parse — ссылка', () => {
  test('подпись и адрес', () => {
    expect(parse(`см. [сайт](${A}/x?y=1#z) тут`)).toEqual([
      f('см. '),
      f('сайт', [], `${A}/x?y=1#z`),
      f(' тут'),
    ]);
  });

  test('стили внутри подписи и вокруг ссылки действуют', () => {
    expect(parse(`**[а *б*](${A})**`)).toEqual([
      f('а ', ['bold'], A),
      f('б', ['bold', 'italic'], A),
    ]);
  });

  test('край подписи для знаков — пробел: пара не тянется за ссылку', () => {
    const b = 'https://b.kz';
    expect(parse(`[цена*](${A}) и [срок*](${b})`)).toEqual([
      f('цена*', [], A),
      f(' и '),
      f('срок*', [], b),
    ]);
  });

  test.each(['Иван [u7]', 'а]б', '*а*', 'а`', '~x', 'а\\'])(
    'вставка подписью ссылки остаётся словами: %j',
    (value) => {
      expect(parse(`[${MarkedText.escape(value)}](${A})`)).toEqual([
        f(value, [], A),
      ]);
    },
  );

  test('код под ссылкой — слова', () => {
    expect(parse(`[а \`б\`](${A})`)).toEqual([f('а б', [], A)]);
  });

  test.each([
    'https://medium.com/@user/a',
    'http://localhost:8080',
    'https://a.kz/x_(y)',
    'http://[::1]/',
  ])('адрес %s — ссылка', (address) => {
    expect(parse(`[а](${address})`)).toEqual([f('а', [], address)]);
  });

  test.each([
    'javascript:alert(1)',
    'https://a..b',
    'https://пример.кз',
    'https://user@a.kz',
    'ftp://a.kz',
    'a.kz',
  ])('небезопасный адрес %s — всё текстом', (address) => {
    const source = `[а](${address})`;
    expect(parse(source)).toEqual([f(source)]);
  });

  test('в заголовке и цитате', () => {
    expect(parse(`# [а](${A})\n> [б](${A})`)).toEqual([
      f('а', ['bold'], A),
      f('\n'),
      f('б', ['quote'], A),
    ]);
  });

  test('обратная косая перед скобкой — не ссылка', () => {
    expect(parse(`\\[а](${A})`)).toEqual([f(`[а](${A})`)]);
  });
});

describe('MarkedText.write — ссылка', () => {
  test('скобки в адресе — процентами', () => {
    const source = MarkedText.write([f('а', [], `${A}/x_(y)`)]);
    expect(source).toBe(`[а](${A}/x_%28y%29)`);
    expect(parse(source)).toEqual([f('а', [], `${A}/x_%28y%29`)]);
  });

  test('небезопасный адрес — только подпись', () => {
    expect(MarkedText.write([f('а', [], 'javascript:x')])).toBe('а');
  });

  test('квадратные скобки в подписи', () => {
    const fragments = [f('[а] ](б', [], A)];
    expect(parse(MarkedText.write(fragments))).toEqual(fragments);
  });

  test('звёздочка между пробелами рядом со ссылкой не теряется', () => {
    const fragments = [f('2 * '), f(' сайт ', [], A), f(' * 3')];
    expect(parse(MarkedText.write(fragments))).toEqual(fragments);
  });

  test('решётка перед ссылкой с пустой на вид подписью — не заголовок', () => {
    const fragments = [f('# '), f(' ', [], A)];
    expect(parse(MarkedText.write(fragments))).toEqual(fragments);
  });

  test('код под ссылкой пишется словами', () => {
    expect(MarkedText.write([f('а', ['code'], A)])).toBe(`[а](${A})`);
  });

  test('набранная руками разметка ссылки остаётся словами', () => {
    const source = `[а](${A}) и ${A}`;
    expect(parse(MarkedText.escape(source))).toEqual([f(source)]);
  });
});

/** mulberry32: период 2^32 — прогоны не повторяются по кругу. */
const random = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below) | 0;
  };
};

type Next = ReturnType<typeof random>;

const PIECES = [
  'а',
  'b',
  'в',
  ' ',
  ' ',
  '*',
  '**',
  '~',
  '~~',
  '`',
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
  A,
];
const LINKS = [A, `${A}/x_(y)`, 'https://b.kz/@u?a=*b*', 'javascript:x'];
const INLINE: TextStyle[] = ['bold', 'italic', 'strike'];

const words = (next: Next, pieces: readonly string[] = PIECES) => {
  let text = '';
  for (let n = 1 + next(4); n > 0; n--) text += pieces[next(pieces.length)];
  return text;
};

/** Фрагменты одной строки: код — только с цитатой. */
const line = (next: Next, quote: boolean): MarkedFragment[] => {
  const out: MarkedFragment[] = [];
  for (let n = next(5); n > 0; n--) {
    const styles: TextStyle[] =
      next(7) === 0 ? ['code'] : INLINE.filter(() => next(4) === 0);
    if (quote) styles.push('quote');
    const link = next(6) === 0 ? LINKS[next(LINKS.length)] : undefined;
    out.push(f(words(next), styles, link));
  }
  return out;
};

/** Случайный текст: блоки — целыми строками. */
const sample = (next: Next): MarkedFragment[] => {
  const out: MarkedFragment[] = [];
  let quoted = false;
  for (let i = 0, count = 1 + next(4); i < count; i++) {
    const kind = next(6);
    const quote = kind === 0 || kind === 1;
    if (i > 0) out.push(f('\n', quote && quoted && next(2) ? ['quote'] : []));
    quoted = quote;
    if (kind === 2) {
      const code = [words(next), words(next, [...PIECES, '\n', '```'])];
      out.push(f(code.slice(0, 1 + next(2)).join('\n'), ['codeBlock']));
    } else out.push(...line(next, quote));
  }
  return out;
};

type Char = { c: string; styles: readonly TextStyle[]; link?: string };

/**
 * Оформление по знакам — то, что обязано пережить круг. Не различаются:
 * оформление пробелов, код с `` ` `` и код под ссылкой.
 */
const shape = (fragments: readonly MarkedFragment[]): Char[] =>
  fragments.flatMap((fragment) => {
    const safe = fragment.link?.startsWith('http') ? fragment.link : undefined;
    const link = safe?.replaceAll('(', '%28').replaceAll(')', '%29');
    const fenced =
      fragment.styles.includes('codeBlock') && fragment.text.includes('```');
    return fragment.text.split('').map((c): Char => {
      if (/\s/.test(c) || fenced) return { c, styles: [] };
      const noCode =
        fragment.styles.includes('code') && (link !== undefined || c === '`');
      const styles = TEXT_STYLES.filter(
        (s) => fragment.styles.includes(s) && !(noCode && s === 'code'),
      );
      if (fragment.styles.includes('codeBlock') || link === undefined) {
        return { c, styles };
      }
      return { c, styles, link };
    });
  });

const text = (fragments: readonly MarkedFragment[]) =>
  fragments.map((fragment) => fragment.text).join('');

describe('MarkedText — круг на случайных текстах', () => {
  // `MARKED_ROUNDS=1000000 bun test <этот файл>` — длинный прогон руками.
  const rounds = Number(process.env.MARKED_ROUNDS ?? 5000);

  test(
    'видимый текст цел всегда, оформление — кроме названных случаев',
    () => {
      const next = random(1);
      const seen = new Set<number | bigint>();
      const lost: MarkedFragment[][] = [];
      const changed: MarkedFragment[][] = [];
      const started = process.threadCpuUsage();
      for (let round = 0; round < rounds; round++) {
        const fragments = sample(next);
        seen.add(Bun.hash(JSON.stringify(fragments)));
        const source = MarkedText.write(fragments);
        const back = MarkedText.parse(source);
        if (MarkedText.words(source) !== text(fragments)) lost.push(fragments);
        else if (!Bun.deepEquals(shape(back), shape(fragments))) {
          changed.push(fragments);
        }
      }
      const { user, system } = process.threadCpuUsage(started);
      console.log(
        `круг: ${rounds} прогонов, разных ${seen.size}, текст потерян ${lost.length}, оформление разошлось ${changed.length}`,
      );
      expect(lost.slice(0, 3)).toEqual([]);
      expect(changed.slice(0, 3)).toEqual([]);
      expect(seen.size).toBeGreaterThanOrEqual(rounds * 0.9);
      // Замедление разбора ловит процессорное время своего потока, а не предел
      // теста: тот — сторож от зависания. Длинный прогон руками не сверяется.
      if (rounds <= 5000) expect((user + system) / 1000).toBeLessThan(5000);
    },
    rounds > 5000 ? 600_000 : 60_000,
  );
});

const linked = (text: string, ...styles: TextStyle[]): MarkedFragment => ({
  text,
  styles,
  link: A,
});
const plain = (text: string, ...styles: TextStyle[]): MarkedFragment => ({
  text,
  styles,
});

describe('MarkedText.typed — ссылка', () => {
  test.each([
    ['косая перед ссылкой', [plain('а\\'), linked('б')]],
    ['косая перед кодом', [plain('а\\'), plain('б', 'code')]],
    ['косая в конце подписи', [linked('а\\'), plain(' б')]],
  ])('%s — слова и куски те же, что у write', (_, fragments) => {
    const source = MarkedText.typed(fragments);

    expect(MarkedText.words(source)).toBe(
      fragments.map((fragment) => fragment.text).join(''),
    );
    expect(parse(source)).toEqual(parse(MarkedText.write(fragments)));
  });

  test('набранный «знак буквально» в подписи — как вне ссылки', () => {
    const source = MarkedText.typed([linked('5\\*6')]);

    expect(parse(source)).toEqual([linked('5*6')]);
    expect(MarkedText.words(MarkedText.typed([plain('5\\*6')]))).toBe('5*6');
  });

  test('уже экранированная скобка в подписи косых не показывает', () => {
    const source = MarkedText.typed([linked('\\[u7\\]')]);

    expect(parse(source)).toEqual([linked('[u7]')]);
  });

  test.each([
    ['жирной ссылкой', [plain('а\\'), linked('б', 'bold')]],
    ['кодом с ` в начале', [plain('а\\'), plain('`x', 'code')]],
  ])('косая перед %s: знак записи не снят', (_, fragments) => {
    const source = MarkedText.typed(fragments);

    expect(parse(source)).toEqual(parse(MarkedText.write(fragments)));
  });

  test.each(['а]б', 'а[б', 'а](б', 'а\\', 'а\\б', '[u7]'])(
    'подпись ссылки %j остаётся ссылкой',
    (label) => {
      expect(parse(MarkedText.typed([linked(label)]))).toEqual([linked(label)]);
    },
  );

  test('знаки выделения в подписи ссылки — разметка', () => {
    expect(MarkedText.typed([linked('*а*')])).toBe(`[*а*](${A})`);
  });

  test('код под ссылкой — слова, знаки в нём не разметка', () => {
    const fragments = [linked('*а*', 'code')];

    expect(MarkedText.typed(fragments)).toBe(MarkedText.write(fragments));
    expect(MarkedText.words(MarkedText.typed(fragments))).toBe('*а*');
  });
});

/** Куски без знаков разметки. */
const PLAIN_PIECES = [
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
  '~',
  '😀',
];

const PLAIN_STYLES: readonly TextStyle[][] = [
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
    let state = 17;
    /** mulberry32: период 2^32. */
    const next = (below: number) => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below) | 0;
    };
    const seen = new Set<string>();
    const broken: string[] = [];
    for (let round = 0; round < 5000; round++) {
      const fragments: MarkedFragment[] = [];
      for (let n = 1 + next(5); n > 0; n--) {
        let text = '';
        for (let m = 1 + next(6); m > 0; m--) {
          text += PLAIN_PIECES[next(PLAIN_PIECES.length)];
        }
        const styles = PLAIN_STYLES[next(PLAIN_STYLES.length)] ?? [];
        fragments.push(
          next(5) === 0 && !styles.includes('codeBlock')
            ? linked(text, ...styles)
            : { text, styles },
        );
      }
      // Две тильды подряд — уже набранный знак, а не слова.
      if (
        fragments
          .map((one) => one.text)
          .join('')
          .includes('~~')
      )
        continue;
      seen.add(JSON.stringify(fragments));
      const expected = MarkedText.words(MarkedText.write(fragments));
      if (MarkedText.words(MarkedText.typed(fragments)) !== expected) {
        broken.push(JSON.stringify(fragments));
      }
    }
    expect(broken.slice(0, 5)).toEqual([]);
    expect(seen.size).toBeGreaterThan(4500);
  });
});

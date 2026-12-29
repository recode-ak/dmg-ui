import { describe, expect, test } from 'bun:test';
import { MarkedText } from './marked-text';
import type { MarkedFragment, TextStyle } from './marked-text.types';

// Запись набранного человеком: знаки внутри текста — разметка и не
// экранируются; экранируется только то, что сломало бы знаки самой записи.
// Случаи со ссылками и круг — в `marked-text.link.test.ts`.

const f = (text: string, ...styles: TextStyle[]): MarkedFragment => ({
  text,
  styles,
});
const typed = (...fragments: MarkedFragment[]) => MarkedText.typed(fragments);

describe('MarkedText.typed — набранные знаки', () => {
  test('знаки в тексте целы', () => {
    const text = '*курсив* ~~а~~ `б` [в](г) \\* > # 2 * 3';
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

  test('` в строчном коде — как у write', () => {
    const fragments = [f('a`b*', 'code')];
    expect(typed(...fragments)).toBe(MarkedText.write(fragments));
    expect(MarkedText.words(typed(...fragments))).toBe('a`b*');
  });

  test.each([
    [
      [f('Было '), f('~500 тг', 'strike'), f(', стало 400')],
      'Было ~~\\~500 тг~~, стало 400',
    ],
    [[f('а~'), f('б', 'strike')], 'а\\~~~б~~'],
    [[f('а', 'strike'), f('~б')], '~~а~~\\~б'],
  ])(
    'одиночная ~ рядом с зачёркнутым не склеивается с его знаками',
    (fragments, source) => {
      expect(typed(...fragments)).toBe(source);
      expect(MarkedText.parse(source)).toEqual(
        MarkedText.parse(MarkedText.write(fragments)),
      );
    },
  );

  test('уже экранированная ~ под зачёркнутым второй раз не экранируется', () => {
    expect(typed(f('\\~500 тг', 'strike'))).toBe('~~\\~500 тг~~');
  });

  test('чётный ряд косых перед ~ её не экранирует — запись добавляет свою', () => {
    expect(typed(f('\\\\~5', 'strike'))).toBe('~~\\\\\\~5~~');
  });

  test('правка без блока не копит косые: запись → клиент снял ~~ → typed', () => {
    const first = MarkedText.write([f('~500 тг', 'strike')]);
    let source = first;
    for (let round = 0; round < 3; round++) {
      // Клиент превращает набранные ~~…~~ в свою сущность зачёркнутого.
      source = typed(f(source.slice(2, -2), 'strike'));
    }
    expect(source).toBe(first);
  });

  test('~ без зачёркнутого и набранные ~~ — как есть', () => {
    expect(typed(f('~5 км, ~~а~~'))).toBe('~5 км, ~~а~~');
    expect(typed(f('~~а~~ и '), f('б', 'strike'))).toBe('~~а~~ и ~~б~~');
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

describe('MarkedText.typed — нагрузка', () => {
  test('длинный ряд косых и много знаков — меньше секунды работы', () => {
    const fragments: MarkedFragment[] = [f('\\'.repeat(64_001))];
    for (let i = 0; i < 4000; i++) fragments.push(f('а\\\\\\', 'bold'), f(' '));
    // Процессорное время своего потока: соседи по машине его почти не растят.
    const started = process.threadCpuUsage();
    MarkedText.typed(fragments);
    const { user, system } = process.threadCpuUsage(started);
    expect((user + system) / 1000).toBeLessThan(1000);
  });
});

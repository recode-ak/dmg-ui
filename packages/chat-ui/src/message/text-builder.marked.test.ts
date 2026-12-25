import { describe, expect, test } from 'bun:test';
import { MarkedText } from 'dmg-ui/text';
import { PlainText } from './plain-text';
import { TextBuilder } from './text-builder';

// Строка с лёгким markdown в построителе: фрагменты разбора, блоки — на целых
// строках рядом с тем, что построено вокруг.

const SOURCE =
  '# Заголовок\n**жирный** *курсив* ~~нет~~ `код`\n> цитата\n```\nа = 1\n```\n[сайт](https://a.kz)';

describe('TextBuilder.marked', () => {
  test('фрагменты разбора; видимый текст равен MarkedText.words', () => {
    const built = new TextBuilder().marked(SOURCE).build();

    expect(built).toEqual([...MarkedText.parse(SOURCE)]);
    expect(built.length).toBeGreaterThan(5);
    expect(PlainText.of(built)).toBe(MarkedText.words(SOURCE));
  });

  test('цитата после текста и текст после неё встают на свои строки', () => {
    expect(
      new TextBuilder().text('до').marked('> а').text('после').build(),
    ).toEqual([
      { text: 'до\n', styles: [] },
      { text: 'а', styles: ['quote'] },
      { text: '\nпосле', styles: [] },
    ]);
  });

  test('блок кода после текста и текст после него', () => {
    expect(
      new TextBuilder().text('до').marked('```\nа\n```').text('после').build(),
    ).toEqual([
      { text: 'до\n', styles: [] },
      { text: 'а', styles: ['codeBlock'] },
      { text: '\nпосле', styles: [] },
    ]);
  });

  test('блок с пустой строкой в конце не добавляет лишнего перевода', () => {
    expect(
      PlainText.of(new TextBuilder().marked('```\nа\n\n```').text('б').build()),
    ).toBe('а\nб');
  });

  test('строка без блоков продолжает соседнюю', () => {
    expect(
      new TextBuilder().text('а ').marked('**б**').text(' в').build(),
    ).toEqual([
      { text: 'а ', styles: [] },
      { text: 'б', styles: ['bold'] },
      { text: ' в', styles: [] },
    ]);
  });

  test('переводы строк самой строки не удваиваются', () => {
    expect(
      PlainText.of(
        new TextBuilder().text('до\n').marked('> а').text('\nпосле').build(),
      ),
    ).toBe('до\nа\nпосле');
  });

  test('внутри bold стиль ложится на фрагменты, блоки остаются на строках', () => {
    expect(
      new TextBuilder()
        .text('до')
        .bold((inner) => inner.marked('> *а* `б`'))
        .text('после')
        .build(),
    ).toEqual([
      { text: 'до\n', styles: [] },
      { text: 'а', styles: ['bold', 'italic', 'quote'] },
      { text: ' ', styles: ['bold', 'quote'] },
      { text: 'б', styles: ['code', 'quote'] },
      { text: '\nпосле', styles: [] },
    ]);
  });

  test('пустая строка ничего не добавляет', () => {
    expect(new TextBuilder().marked('').build()).toEqual([]);
    expect(new TextBuilder().quote('а').marked('').text('б').build()).toEqual([
      { text: 'а', styles: ['quote'] },
      { text: '\nб', styles: [] },
    ]);
  });
});

import { describe, expect, test } from 'bun:test';
import { LivePersons } from './live-persons';

// Разбор ответа `/persona` панелью (D-UI-214): новый список с номерами и
// ролями и прежний `ключ — имя`; имя — без роли, по нему идут пометка адресата
// и «в чате «…»».

const TEXTS = {
  list: 'Персоны: /persona <номер или ключ>',
  listBefore: 'Персоны: /persona <ключ>',
};

const NAMES: [string, string][] = [
  ['anna', 'Анна (Аня)'],
  ['ivan', 'Иван ('],
  ['petr', 'Пётр — "старший" «П»'],
  ['10', 'Десятый'],
];

const parse = (lines: string[]) => LivePersons.parse(lines.join('\n'), TEXTS);

describe('LivePersons — разбор списка персон', () => {
  test('прежний заголовок: ключ до первого « — », остальное — имя, со скобками', () => {
    const found = parse([
      TEXTS.listBefore,
      ...NAMES.map(([key, name]) => `${key} — ${name}`),
    ]);

    expect([...(found ?? [])]).toEqual(NAMES);
  });

  test('новый заголовок: номер и роль сняты, имя то же', () => {
    const found = parse([
      TEXTS.list,
      '',
      '1. anna — Анна (Аня) (ментор (поток 1))',
      '2. ivan — Иван ( (гость)',
      '3. petr — Пётр — "старший" «П»',
      '4. 10 — Десятый (студент)',
    ]);

    expect([...(found ?? [])]).toEqual(NAMES);
  });

  test('новый заголовок: имя на «)» без роли — «(без роли)», снята только она', () => {
    const found = parse([
      TEXTS.list,
      '',
      '1. anna — Анна (Аня) (без роли)',
      '2. smile — Смайл :) (без роли)',
      '3. ivan — Иван (',
    ]);

    expect([...(found ?? [])]).toEqual([
      ['anna', 'Анна (Аня)'],
      ['smile', 'Смайл :)'],
      ['ivan', 'Иван ('],
    ]);
  });

  test('пустые строки и строки без « — » пропущены', () => {
    const found = parse([TEXTS.list, '', '… и ещё 9', '1. anna — Анна', '']);

    expect([...(found ?? [])]).toEqual([['anna', 'Анна']]);
  });

  test.each([
    'Привет!\nanna — Анна',
    'Персоны «vera» нет.\nПерсоны: /persona <ключ>\nanna — Анна',
    `${TEXTS.list} \n1. anna — Анна`,
    '',
  ])('%p — не список', (text) => {
    expect(LivePersons.parse(text, TEXTS)).toBeUndefined();
  });
});

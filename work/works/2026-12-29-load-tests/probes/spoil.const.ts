// Порчи разбора и записи для spoil.preload.ts: имя → файл `packages/core/src/text`, образец, замена.
// Все — квадратичные по длине строки; прочие тесты разбора под ними зелёные; образец обязан найтись ровно один раз.
export type Spoil = readonly [file: string, from: string, to: string];

export const SPOILS: Readonly<Record<string, readonly Spoil[]>> = {
  // Закрывающие кавычки блока ищутся заново от каждой строки, без прохода с конца.
  fence: [
    [
      'marked-parser.ts',
      '    ends[i] = closer;\n    if (lines[i]?.trimEnd().endsWith(FENCE)) closer = i;',
      '    closer = undefined;\n    for (let k = i + 1; k < lines.length; k++) {\n      if (lines[k]?.trimEnd().endsWith(FENCE)) { closer = k; break; }\n    }\n    ends[i] = closer;',
    ],
  ],
  // Ряд кавычек без пары: длина пересчитывается от каждого его знака.
  ticks: [
    [
      'marked-inline.ts',
      'words(line.slice(i, end));\n        i = end;',
      'words(line.slice(i, end));\n        for (; i < end; i++) {\n          let k = i;\n          while (line[k] === sign) k++;\n          if (k !== end) return;\n        }',
    ],
  ],
  // Закрывающий ряд кавычек — выражением с обратной ссылкой от каждого места.
  backref: [
    [
      'marked-inline.ts',
      'const close = closer(length, end);',
      'const again = /(`+)[^]*?[^`]\\1(?!`)/y;\n      again.lastIndex = i;\n      again.exec(line);\n      const close = closer(length, end);',
    ],
  ],
  // Ряд звёздочек или тильд: длина пересчитывается от каждого его знака.
  run: [
    [
      'marked-inline.ts',
      'if (styles.length === 0) words(raw);',
      'for (let from = i; from < end; from++) {\n        let k = from;\n        while (line[k] === sign) k++;\n        if (k !== end) return;\n      }\n      if (styles.length === 0) words(raw);',
    ],
  ],
  // Номер знака среди знаков считается заново для каждого.
  pair: [
    [
      'marked-inline.ts',
      'if (!isMark(token) || !token.styles.includes(style)) continue;',
      'if (!isMark(token) || !token.styles.includes(style)) continue;\n      if (tokens.filter(isMark).indexOf(token) < 0) continue;',
    ],
  ],
  // Подпись ссылки пускает «[»: от каждой скобки разбор идёт до конца строки.
  label: [
    ['marked-inline.ts', '((?:\\\\.|[^[\\]\\\\])+)', '((?:\\\\.|[^\\]\\\\])+)'],
  ],
  // Адрес ссылки пускает «(»: от каждой подписи — до конца строки.
  address: [
    [
      'marked-inline.ts',
      '((?:[^()\\s]|\\([^()\\s]*\\))+)',
      '((?:[^)\\s]|\\([^()\\s]*\\))+)',
    ],
  ],
  // Экранирован ли знак — счётом косых назад от каждого места.
  slashes: [
    [
      'marked-inline.ts',
      "    if (sign === '\\\\' && next",
      "    let back = i;\n    while (line[back - 1] === '\\\\') back--;\n    if (back < 0) return;\n    if (sign === '\\\\' && next",
    ],
  ],
  // Экранируются все знаки начала строки, а не первый: взгляд назад до её начала.
  escape: [
    [
      'marked-text.ts',
      "replace(/^[>#]/gm, '\\\\$&')",
      "replace(/(?<=^[>#\\s]*)[>#]/gm, '\\\\$&')",
    ],
  ],
  // Пробелы после решёток — двумя повторами подряд.
  spaces: [['marked-line.const.ts', '\\s+(?=\\S)/', '\\s+\\s*(?=\\S)/']],
  // Запись: чётность косых — счётом назад от каждого знака.
  odd: [
    [
      'marked-writer.ts',
      "odd = char.c === '\\\\' && !odd;",
      "odd = false;\n      for (let k = i; chars[k]?.c === '\\\\'; k--) odd = !odd;",
    ],
  ],
};

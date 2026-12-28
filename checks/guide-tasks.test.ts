import { describe, expect, it } from 'bun:test';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { GuideTaskChecker } from './guide-tasks';
import { SourceFile } from './source-tree';
import { TextTree } from './text-tree';

const ROOT = resolve(import.meta.dir, '..');
const GUIDE = 'docs/guides/frontend-tasks.md';
const tmp = useTempDir('guide-tasks-');

/** Образец теста и кода: общие файлы временного репо. */
const FILES = {
  'acceptance/a.test.ts': "describe('сценарий 1 — выбор', () => {});\n",
  'src/screen.ts': [
    'export const Screen = {',
    '  label: "Список",',
    '  actions: {',
    '    open: { label: "Открыть" },',
    '    close: { label: "Закрыть" },',
    '  },',
    '};',
    '',
  ].join('\n'),
};

/** Временный репо с файлами и проверка гайда `text` (путь `docs/guides/frontend-tasks.md`). */
const checkGuide = (text: string, files: Record<string, string> = FILES) => {
  const dir = tmp();
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(dir.file(path)), { recursive: true });
    writeFileSync(dir.file(path), content);
  }
  return new GuideTaskChecker(dir.path).check(SourceFile.of(GUIDE, text));
};

const texts = (text: string, files?: Record<string, string>) =>
  checkGuide(text, files).map((v) => `${v.line}: ${v.text}`);

const LIVE = '[a.test.ts](../../acceptance/a.test.ts) — «сценарий 1»';
const scenario = (proof: string) => `### 1. Выбор\n\nЧто хотим.\n\n${proof}\n`;

describe('GuideTaskChecker — строки «Проверено:» сценариев', () => {
  it('живая ссылка и найденный фрагмент — без нарушений', () => {
    expect(checkGuide(scenario(`Проверено: ${LIVE}`))).toEqual([]);
  });

  it('несколько пар в одной строке: проверяется каждая', () => {
    const proof =
      'Проверено: [a.test.ts](../../acceptance/a.test.ts) — «сценарий 1», «выбор»; ' +
      '[screen.ts](../../src/screen.ts) — «Закрыть»';
    expect(checkGuide(scenario(proof))).toEqual([]);
  });

  it('мёртвая ссылка — нарушение с номером строки', () => {
    const proof =
      'Проверено: [x](../../acceptance/none.test.ts) — «сценарий 1»';
    expect(texts(scenario(proof))).toEqual([
      '5: ../../acceptance/none.test.ts: файл не найден',
    ]);
  });

  it('фрагмента нет в файле — нарушение', () => {
    const proof =
      'Проверено: [a.test.ts](../../acceptance/a.test.ts) — «сценарий 9»';
    expect(texts(scenario(proof))).toEqual([
      '5: ../../acceptance/a.test.ts: фрагмент «сценарий 9» не найден',
    ]);
  });

  it('вторая пара строки не находит фрагмент — нарушение только на ней', () => {
    const proof =
      'Проверено: [a.test.ts](../../acceptance/a.test.ts) — «сценарий 1»; ' +
      '[screen.ts](../../src/screen.ts) — «Удалить»';
    expect(texts(scenario(proof))).toEqual([
      '5: ../../src/screen.ts: фрагмент «Удалить» не найден',
    ]);
  });

  it('ссылка без фрагмента — нарушение', () => {
    const proof = 'Проверено: [a.test.ts](../../acceptance/a.test.ts)';
    expect(texts(scenario(proof))).toEqual([
      '5: ../../acceptance/a.test.ts: нет фрагмента в кавычках',
    ]);
  });

  it('строка «Проверено:» без ссылки и пути — нарушение', () => {
    expect(texts(scenario('Проверено: потом'))).toEqual([
      '5: «Проверено:» без ссылки или пути к тесту',
    ]);
  });

  it('фрагмент из одних пробелов — нарушение', () => {
    const proof = 'Проверено: [a.test.ts](../../acceptance/a.test.ts) — «  »';
    expect(texts(scenario(proof))).toEqual([
      '5: ../../acceptance/a.test.ts: пустой фрагмент',
    ]);
  });

  it('ссылка за пределы репо — нарушение, файл не читается', () => {
    const proof = 'Проверено: [x](../../../outside.test.ts) — «сценарий 1»';
    expect(texts(scenario(proof))).toEqual([
      '5: ../../../outside.test.ts: путь вне репо',
    ]);
  });

  it('фрагмент ищется подстрокой по всему файлу: «сценарий 1» находится и в «сценарий 10»', () => {
    const files = {
      'acceptance/a.test.ts': "describe('сценарий 10', () => {});",
    };
    const proof =
      'Проверено: [a.test.ts](../../acceptance/a.test.ts) — «сценарий 1»';
    expect(checkGuide(scenario(proof), files)).toEqual([]);
  });

  it('сценарий без строки «Проверено:» — нарушение на его заголовке', () => {
    const text = `${scenario(`Проверено: ${LIVE}`)}\n### 2. Второй\n\nТекст.\n`;
    expect(texts(text)).toEqual(['7: сценарий без строки «Проверено:»']);
  });

  it('строка «Проверено:» чужого сценария не засчитывается', () => {
    const text = `### 1. Первый\n\nТекст.\n\n### 2. Второй\n\nПроверено: ${LIVE}\n`;
    expect(texts(text)).toEqual(['1: сценарий без строки «Проверено:»']);
  });

  it('гайд без единой строки «Проверено:» — нарушение', () => {
    expect(texts('# Гайд\n\nПросто текст.\n')).toEqual([
      '1: в гайде нет ни одной строки «Проверено:»',
    ]);
  });

  it('заголовки без номера сценарием не считаются', () => {
    const text = `## Раздел\n\n### Без номера\n\n${scenario(`Проверено: ${LIVE}`)}`;
    expect(checkGuide(text)).toEqual([]);
  });
});

describe('GuideTaskChecker — путь кодом от корня репо', () => {
  const CODE = '`acceptance/a.test.ts` — «сценарий 1»';
  const proof = (rest: string) => scenario(`Проверено: ${rest}`);

  it('живой путь и найденный фрагмент — без нарушений', () => {
    expect(checkGuide(proof(CODE))).toEqual([]);
  });

  it('путь и ссылка в одной строке: каждый фрагмент ищется в своём файле', () => {
    const rest = `${CODE}; [screen.ts](../../src/screen.ts) — «Удалить»; \`src/screen.ts\` — «Закрыть», «выбор»`;
    expect(texts(proof(rest))).toEqual([
      '5: ../../src/screen.ts: фрагмент «Удалить» не найден',
      '5: src/screen.ts: фрагмент «выбор» не найден',
    ]);
  });

  it('файла по пути нет — нарушение', () => {
    expect(texts(proof('`acceptance/none.test.ts` — «сценарий 1»'))).toEqual([
      '5: acceptance/none.test.ts: файл не найден',
    ]);
  });

  it('путь без фрагмента и с пустым фрагментом — нарушения', () => {
    expect(texts(proof('`acceptance/a.test.ts`'))).toEqual([
      '5: acceptance/a.test.ts: нет фрагмента в кавычках',
    ]);
    expect(texts(proof('`acceptance/a.test.ts` — «  »'))).toEqual([
      '5: acceptance/a.test.ts: пустой фрагмент',
    ]);
  });

  it('путь выше корня и абсолютный — вне репо', () => {
    expect(texts(proof('`../outside.test.ts` — «x»'))).toEqual([
      '5: ../outside.test.ts: путь вне репо',
    ]);
    expect(texts(proof('`/etc/outside.ts` — «x»'))).toEqual([
      '5: /etc/outside.ts: путь вне репо',
    ]);
  });

  it('путь считается от корня репо, а не от каталога гайда', () => {
    expect(texts(proof('`../../acceptance/a.test.ts` — «сценарий 1»'))).toEqual(
      ['5: ../../acceptance/a.test.ts: путь вне репо'],
    );
  });

  it('код внутри фрагмента — часть фрагмента, а не путь', () => {
    const files = {
      'acceptance/a.test.ts': '// `liveWalk` и `src/none.ts`\n',
    };
    const rest = '`acceptance/a.test.ts` — «`liveWalk`», «`src/none.ts`»';
    expect(checkGuide(proof(rest), files)).toEqual([]);
  });

  it.each([
    'liveWalk',
    'liveWalk(case)',
    'client.close',
    '/menu',
    'bun test a/b.ts',
  ])('код «%s» в строке — не путь', (code) => {
    expect(texts(proof(`\`${code}\` — «сценарий 1»`))).toEqual([
      '5: «Проверено:» без ссылки или пути к тесту',
    ]);
    expect(checkGuide(proof(`${CODE} (\`${code}\`)`))).toEqual([]);
  });

  it.each([
    'none.test.ts',
    'acceptance/a.test.ts:12',
    'acceptance/a.test.ts:3-7',
    'acceptance/a.test.ts ',
    'acceptance/support/',
    'scripts/none',
    'docs/NONE.MD',
    'browser/*.test.ts',
    'packages/<имя>/index.ts',
  ])('код «%s» похож на файл, но не той формы — нарушение', (code) => {
    const bad = `5: ${code}: не та форма файла — путь от корня репо с расширением, без «:строка», каталога и шаблона`;
    expect(texts(proof(`\`${code}\` — «сценарий 1»`))).toEqual([bad]);
    expect(texts(proof(`${CODE}; \`${code}\` — «сценарий 1»`))).toEqual([bad]);
    expect(texts(proof(`${CODE} (\`${code}\`)`))).toEqual([bad]);
  });

  it('фрагмент раньше первого файла — нарушение', () => {
    expect(texts(proof(`«выбор»; ${CODE}`))).toEqual([
      '5: фрагмент «выбор» стоит раньше файла',
    ]);
    expect(texts(proof(`«выбор» — ${LIVE}`))).toEqual([
      '5: фрагмент «выбор» стоит раньше файла',
    ]);
  });

  // Сдвинутые пары кода прятали путь, а его фрагмент искался в предыдущем файле.
  it.each([
    `${CODE}; \` \`acceptance/none.test.ts\` — «выбор»`,
    `${CODE}; \`\`acceptance/none.test.ts\`\` — «выбор»`,
  ])('апострофы кода не парные или двойные — нарушение: %s', (rest) => {
    expect(texts(proof(rest))).toEqual([
      '5: апострофы кода не парные или двойные',
    ]);
  });

  it.each([
    `«см. \`acceptance/none.test.ts\` — «нет такого»; ${CODE}`,
    `${CODE}, «выбор`,
    `${CODE}» и ещё`,
  ])('незакрытая или лишняя кавычка — нарушение: %s', (rest) => {
    expect(texts(proof(rest))).toEqual(['5: кавычки «» не парные']);
  });

  it('кавычки внутри фрагмента — не нарушение', () => {
    const files = { 'acceptance/a.test.ts': '// ««Назад» с карточки»' };
    const rest = '`acceptance/a.test.ts` — ««Назад» с карточки»';
    expect(checkGuide(proof(rest), files)).toEqual([]);
  });

  it('ячейка таблицы с путём проверяется так же', () => {
    const head = '| Задача | Состояние | Проверено |\n|---|---|---|\n';
    const text = `${proof(CODE)}\n${head}| выбор | есть | Проверено: \`acceptance/a.test.ts\` — «сценарий 7» |\n`;
    expect(texts(text)).toEqual([
      '9: acceptance/a.test.ts: фрагмент «сценарий 7» не найден',
    ]);
  });
});

describe('GuideTaskChecker — таблица «Состояние / Проверено»', () => {
  const head = '| Задача | Состояние | Проверено |\n|---|---|---|\n';
  const live = `Проверено: ${LIVE}`;
  const table = (...rows: string[]) =>
    `${scenario(live)}\n${head}${rows.join('\n')}\n`;

  it('«есть» с живой ячейкой и «отложено» с прочерком — без нарушений', () => {
    const text = table(
      `| выбор | есть | ${live} |`,
      '| мастер | отложено | — |',
    );
    expect(checkGuide(text)).toEqual([]);
  });

  it('«есть» с прочерком — нарушение: нет строки «Проверено:»', () => {
    expect(texts(table('| выбор | есть | — |'))).toEqual([
      '9: строка таблицы без «Проверено:» при состоянии «есть»',
    ]);
  });

  it('«есть; нюанс» тоже требует проверки', () => {
    expect(texts(table('| мастер | есть; черновик отложен | — |'))).toEqual([
      '9: строка таблицы без «Проверено:» при состоянии «есть»',
    ]);
  });

  it('мёртвая ссылка в ячейке — нарушение с номером строки таблицы', () => {
    const dead = 'Проверено: [x](../../acceptance/none.test.ts) — «сценарий 1»';
    expect(texts(table(`| выбор | есть | ${dead} |`))).toEqual([
      '9: ../../acceptance/none.test.ts: файл не найден',
    ]);
  });

  it('фрагмент в ячейке ищется так же, как в строке сценария', () => {
    const miss =
      'Проверено: [a.test.ts](../../acceptance/a.test.ts) — «сценарий 7»';
    expect(texts(table(`| выбор | есть | ${miss} |`))).toEqual([
      '9: ../../acceptance/a.test.ts: фрагмент «сценарий 7» не найден',
    ]);
  });

  it('таблица без столбца «Проверено» не проверяется', () => {
    const text = `${scenario(live)}\n| Задача | Состояние |\n|---|---|\n| выбор | есть |\n`;
    expect(checkGuide(text)).toEqual([]);
  });
});

describe('GuideTaskChecker — блоки кода «// из:»', () => {
  const proved = `Проверено: ${LIVE}`;
  const block = (...lines: string[]) =>
    `${scenario(proved)}\n\`\`\`ts\n${lines.join('\n')}\n\`\`\`\n`;

  it('строки образца по порядку, с пропусками и отступами — без нарушений', () => {
    const text = block(
      '// из: src/screen.ts',
      'export const Screen = {',
      'actions: {',
      '  close: { label: "Закрыть" },',
      '};',
    );
    expect(checkGuide(text)).toEqual([]);
  });

  it('пустые строки внутри блока не считаются', () => {
    const text = block(
      '// из: src/screen.ts',
      'export const Screen = {',
      '',
      '};',
    );
    expect(checkGuide(text)).toEqual([]);
  });

  it('строки не в том порядке — нарушение на первой не найденной', () => {
    const text = block(
      '// из: src/screen.ts',
      'close: { label: "Закрыть" },',
      'open: { label: "Открыть" },',
    );
    expect(texts(text)).toEqual([
      '10: src/screen.ts: строка не найдена по порядку: open: { label: "Открыть" },',
    ]);
  });

  it('сочинённая строка — нарушение', () => {
    const text = block(
      '// из: src/screen.ts',
      'label: "Список",',
      'hint: "х",',
    );
    expect(texts(text)).toEqual([
      '10: src/screen.ts: строка не найдена по порядку: hint: "х",',
    ]);
  });

  it('файла образца нет — нарушение', () => {
    const text = block('// из: src/none.ts', 'const x = 1;');
    expect(texts(text)).toEqual(['8: src/none.ts: файл не найден']);
  });

  it('блок без первой строки «// из:» — нарушение', () => {
    const text = block('export const Screen = {', '};');
    expect(texts(text)).toEqual([
      '8: блок кода без первой строки «// из: путь»',
    ]);
  });

  it('путь образца за пределами репо — нарушение', () => {
    const text = block('// из: ../outside.ts', 'const x = 1;');
    expect(texts(text)).toEqual(['8: ../outside.ts: путь вне репо']);
  });

  it('блок, не закрытый до конца файла, — нарушение на строке открытия', () => {
    const text = `${scenario(proved)}\n\`\`\`ts\n// из: src/screen.ts\nexport const Screen = {\n`;
    expect(texts(text)).toEqual(['7: блок кода не закрыт']);
  });

  it('только «// из:» без строк образца — нарушение', () => {
    const text = block('// из: src/screen.ts');
    expect(texts(text)).toEqual([
      '8: src/screen.ts: в блоке нет строк образца',
    ]);
  });
});

describe('гайд репо', () => {
  /** Оглавление гайда «Задачи фронта»: сценариев и таблицы в нём нет. */
  const HUB = 'docs/guides/frontend-tasks.md';
  /** Листы сценариев и состояния — каждый под проверкой. */
  const LEAVES = [
    'docs/guides/frontend-tasks-menu.md',
    'docs/guides/frontend-tasks-navigation.md',
    'docs/guides/frontend-tasks-fields.md',
    'docs/guides/frontend-tasks-form.md',
    'docs/guides/frontend-tasks-status.md',
  ];

  it('список листов — все frontend-tasks*.md в docs/guides', () => {
    const found = readdirSync(resolve(ROOT, 'docs/guides'))
      .filter((name) => /^frontend-tasks(-.+)?\.md$/.test(name))
      .map((name) => `docs/guides/${name}`);
    expect(found.sort()).toEqual([HUB, ...LEAVES].sort());
  });

  it('все «Проверено:» живы, блоки «// из:» совпадают с образцом', () => {
    const found = LEAVES.flatMap((path) => {
      const leaf = TextTree.file(ROOT, path);
      if (!leaf) throw new Error(`${path}: нет файла`);
      return new GuideTaskChecker(ROOT).check(leaf);
    });
    expect(found.map((v) => `${v.file}:${v.line} ${v.text}`)).toEqual([]);
  });
});

describe('рецепт бота продукта', () => {
  it('блоки «// из:» — строки образца по порядку, «Проверено:» живы', () => {
    const path = 'docs/guides/bot-recipe.md';
    const leaf = TextTree.file(ROOT, path);
    if (!leaf) throw new Error(`${path}: нет файла`);
    const found = new GuideTaskChecker(ROOT).check(leaf);
    expect(found.map((v) => `${v.file}:${v.line} ${v.text}`)).toEqual([]);
  });
});

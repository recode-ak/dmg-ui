import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { DMG_UI } from './dmg-ui.const';
import { LAUNCH_SHEETS } from './launch.const';

// Сквозной проход листов запуска слоя UI через `dmg-core launch` у
// проекта-потребителя: ядро находит экспорт `launch` входа `dmg-ui/dmg-core`.
// Команда запуска входом `dmg-core/cli` не отдана — зовётся процессом, как её
// зовёт продукт. Тексты строк отчёта — контракт ядра (`launch-check.md`).

const REPO = resolve(import.meta.dir, '../../..');
const CORE = join(REPO, 'node_modules/dmg-core');
const SHEET = 'docs/product/path-principles.md';
const CONTOUR = 'docs/product/index.md';

const tmp = useTempDir('dmg-ui-launch-');

const put = async (root: string, path: string, text: string) => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
};

const read = (root: string, path: string) =>
  readFileSync(join(root, path), 'utf8');

/** `dmg-core <argv>` в каталоге проекта: код выхода и строки stdout */
const core = async (root: string, argv: readonly string[]) => {
  const run = Bun.spawn(['bun', join(CORE, 'src/cli/main.ts'), ...argv], {
    cwd: root,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, err, code] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ]);
  return { code, lines: out.split('\n'), err };
};

/** Новый проект `init --profile single` со слоем UI в `providers` */
const project = async (): Promise<string> => {
  const root = tmp().path;
  await mkdir(join(root, 'node_modules'), { recursive: true });
  await symlink(REPO, join(root, 'node_modules', DMG_UI));
  await symlink(CORE, join(root, 'node_modules/dmg-core'));
  const init = await core(root, [
    'init',
    '--profile',
    'single',
    '--name',
    'sklad',
  ]);
  expect(init.err).toBe('');
  const config = JSON.parse(read(root, '.dmg/config.json'));
  await put(
    root,
    '.dmg/config.json',
    JSON.stringify({ ...config, providers: [DMG_UI] }),
  );
  return root;
};

describe('dmg-core launch — лист каналов через вход dmg-ui/dmg-core', () => {
  const [sheet] = LAUNCH_SHEETS;
  /** Номер строки пометки «Заполнить» в заготовке — как его называет отчёт */
  const marker =
    (sheet?.content ?? '')
      .split('\n')
      .findIndex((text) => text.startsWith('> **Заполнить:**')) + 1;
  /** Отчёт готовности есть: первая строка — итог */
  const report = (lines: readonly string[]) =>
    expect(lines[0]).toStartWith('launch --check: не готов — не хватает ');
  /** Строка оглавления контура о листе — как её печатает ядро */
  const line = (sheet?.links?.[0]?.line ?? '').replace(
    '{{sheet:path-principles}}',
    './path-principles.md',
  );

  it('план называет лист слоя, пункт channels и строку «Впиши» в оглавление контура', async () => {
    const root = await project();

    const plan = await core(root, ['launch']);

    expect(plan.code).toBe(0);
    expect(plan.lines).toContain(`  path-principles — ${SHEET}`);
    expect(plan.lines).toContain(`  ${CONTOUR}: ${line}`);
    expect(plan.lines.find((text) => text.startsWith('Пункты: '))).toEndWith(
      ', channels',
    );
  });

  it('--write channels ставит заготовку с именем проекта; проверка называет шаг «Каналы» и чем грозит', async () => {
    const root = await project();

    const written = await core(root, ['launch', '--write', 'channels']);

    expect(written.code).toBe(0);
    expect(read(root, SHEET)).toStartWith(
      '# Принципы пути — дополнение sklad\n',
    );
    expect(read(root, SHEET)).toContain(
      '**Основа:** [принципы пути](../../node_modules/dmg-ui/docs/product/path-principles.md)',
    );
    const check = await core(root, ['launch', '--check']);
    expect(check.code).toBe(1);
    report(check.lines);
    expect(check.lines).toContain(
      `  шаг «Каналы» — ${SHEET} — вне дерева документов: впиши в ${CONTOUR} строку: ${line}; ${sheet?.risk}`,
    );
  });

  it('строка вписана — проверка просит заполнить; пометка снята — шаг «Каналы» из «не хватает» уходит', async () => {
    const root = await project();
    await core(root, ['launch', '--write', 'channels']);
    await put(root, CONTOUR, `${read(root, CONTOUR)}${line}\n`);

    const marked = await core(root, ['launch', '--check']);

    expect(marked.lines).toContain(
      `  шаг «Каналы» — ${SHEET} — заполни по пометкам «Заполнить» (строки: ${marker}); ${sheet?.risk}`,
    );

    await put(
      root,
      SHEET,
      read(root, SHEET).replace(
        /^> \*\*Заполнить:\*\*.*$/m,
        '- Канал один — страница: заявки на склад, для кладовщиков и мастеров цеха.',
      ),
    );
    const filled = await core(root, ['launch', '--check']);
    report(filled.lines);
    expect(filled.lines.filter((text) => text.includes('«Каналы»'))).toEqual(
      [],
    );
    const docs = await core(root, ['docs', '--check']);
    const said = [...docs.lines, ...docs.err.split('\n')];
    expect(said.some((text) => text.startsWith('docs --check: '))).toBe(true);
    expect(said.filter((text) => text.includes(SHEET))).toEqual([]);
  });

  it('пометка «Позже» на листе каналов не принимается — шаг обязателен', async () => {
    const root = await project();
    await core(root, ['launch', '--write', 'channels']);
    await put(root, CONTOUR, `${read(root, CONTOUR)}${line}\n`);
    await put(
      root,
      SHEET,
      read(root, SHEET).replace(
        /^> \*\*Заполнить:\*\*.*$/m,
        '> **Позже:** каналы не выбраны — после первой работы',
      ),
    );

    const check = await core(root, ['launch', '--check']);

    expect(
      check.lines.filter(
        (text) => text.includes('«Каналы»') && text.includes('не принимается'),
      ),
    ).toHaveLength(1);
  });
});

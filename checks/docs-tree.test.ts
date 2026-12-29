import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const DMG = resolve(ROOT, 'node_modules/.bin/dmg-core');

/** Запуск `dmg-core` в корне репо. */
const run = (...args: string[]) =>
  Bun.spawnSync([DMG, ...args], { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' });

/** Реестры пакета: серия → файл с записями. Новая серия — строкой в список. */
const REGISTRIES: Record<string, string> = {
  'D-UI': 'docs/decisions.md',
  UI: 'docs/reference/rules.md',
  PG: 'docs/reference/rules.md',
  CH: 'docs/reference/rules.md',
  TG: 'docs/reference/rules.md',
  NM: 'docs/reference/rules.md',
  'GR-UI': 'docs/concepts/frontend-layers.md',
  'DEBT-UI': 'docs/roadmap/debt.md',
  'DISC-UI': 'docs/roadmap/discussion.md',
};

/**
 * Листы команды пакета вне поставки: ссылка на них из поставляемого листа —
 * DOC-04 (D-185 ядра), поэтому дерево от `llms.txt` до них не доходит.
 */
const REPO_ONLY = ['AGENTS.md', 'RELEASING.md'];

/** Первый живой ID серии в её файле: заголовок записи `### ID` или строка таблицы `| ID`. */
const liveId = (series: string, path: string): string | undefined => {
  const record = new RegExp(`^(?:#{3}\\s+|\\|\\s*\`?)(${series}-\\d+)\\b`, 'm');
  return record.exec(readFileSync(join(ROOT, path), 'utf8'))?.[1];
};

/** Каталоги вне дерева документов. */
const SKIPPED = new Set(['node_modules', '.git', 'work']);

/** Все `.md` репо, кроме `node_modules`, `.git` и `work/` (работы — не документация пакета), — пути от корня. */
const markdownFiles = (dir = ROOT): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED.has(relative(ROOT, join(dir, entry.name)))) return [];
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(full);
    return entry.name.endsWith('.md') ? [relative(ROOT, full)] : [];
  });

describe('дерево документов репо', () => {
  // Выпавшая строка «Серия» молча выключает проверку ссылок на ID (DOC-07):
  // по живой записи каждой серии `docs show` должен её находить. Все ID — одним
  // запуском: ненайденный печатается в stderr строкой со своим ID.
  it('реестры объявляют свои серии: по ID записи docs show находит запись', () => {
    const lost: string[] = [];
    const ids: string[] = [];
    for (const [series, path] of Object.entries(REGISTRIES)) {
      const id = liveId(series, path);
      if (id) ids.push(id);
      else lost.push(`${series}: в ${path} нет ни одной записи`);
    }
    const shown = run('docs', 'show', '--titles', ...ids);
    lost.push(
      ...shown.stderr
        .toString()
        .split('\n')
        .filter((line) => line.trim() !== ''),
    );
    expect({ lost, exitCode: shown.exitCode }).toEqual({
      lost: [],
      exitCode: 0,
    });
  });

  // Документ вне дерева от llms.txt остался бы без проверки ссылок, подписей и бюджета.
  it('каждый .md репо, кроме листов вне поставки, входит в дерево docs --check (вместе с llms.txt)', () => {
    // Предусловие: число документов печатается только без нарушений.
    const checked = run('docs', '--check');
    expect(checked.stderr.toString()).toBe('');
    const total = /документов — (\d+)/.exec(checked.stdout.toString())?.[1];
    const files = [...markdownFiles(), 'llms.txt']
      .filter((path) => !REPO_ONLY.includes(path))
      .sort();
    expect({ total: Number(total), files }).toEqual({
      total: files.length,
      files,
    });
  });

  it('ID листов вне поставки — записи реестров: docs show находит каждый', () => {
    const ids = REPO_ONLY.flatMap(
      (leaf) =>
        readFileSync(join(ROOT, leaf), 'utf8').match(
          /\b(?:D|ARC|DOC|ERR|UI|PG|CH|TG|NM|D-UI|GR-UI|DEBT-UI|DISC-UI)-\d+\b/g,
        ) ?? [],
    );
    expect(ids.length).toBeGreaterThan(0);
    const shown = run('docs', 'show', '--titles', ...new Set(ids));
    expect({
      lost: shown.stderr.toString(),
      exitCode: shown.exitCode,
    }).toEqual({ lost: '', exitCode: 0 });
  });

  it('ссылки листов вне поставки ведут на файлы репо', () => {
    const broken = REPO_ONLY.flatMap((leaf) => {
      const text = readFileSync(join(ROOT, leaf), 'utf8');
      return [...text.matchAll(/\]\(([^)#\s:]+)(?:#[^)]*)?\)/g)]
        .map((link) => link[1] ?? '')
        .filter((href) => !existsSync(join(ROOT, href)))
        .map((href) => `${leaf}: ${href}`);
    });
    expect(broken).toEqual([]);
  });
});

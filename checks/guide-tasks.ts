import { posix } from 'node:path';
import type { SourceFile } from './source-tree';
import { TextTree } from './text-tree';
import type { Violation } from './violation.types';

/** Блок кода гайда: номер первой строки содержимого и строки без ограждения. */
type Block = { line: number; lines: string[] };

/** Файл строки «Проверено:»: как написан, путь от корня репо и фрагменты после него. */
type Target = { shown: string; path: string; fragments: string[] };

/**
 * Проверка гайда «Задачи фронта»: каждое утверждение опирается на живой тест или код.
 * Строка `Проверено: <файл> — «фрагмент»` — файл есть, фрагмент найден подстрокой
 * по всему тексту файла (в том числе в комментариях; «сценарий 1» найдётся и в «сценарий 10»).
 * Файл — ссылка (путь от листа; для того, что едет в поставку) или путь кодом от корня репо
 * (для того, что не едет): код без пробелов и шаблонов (`<имя>`, `*`, `{a,b}`) с `/` и расширением;
 * прочий код строки и код внутри фрагмента путём не считаются;
 * у сценария (`### N.`) такая строка обязательна, у строки таблицы со столбцами «Состояние»
 * и «Проверено» — при состоянии «есть». Блок кода начинается `// из: путь`, его строки —
 * подпоследовательность строк файла образца.
 */
export class GuideTaskChecker {
  protected static readonly PROOF = /^\s*(?:[-*]\s+)?Проверено:/;
  /** Фрагмент, ссылка или путь кодом — по порядку: что внутри фрагмента, путём не считается. */
  protected static readonly TOKEN =
    /«([^»]*)»|\[[^\]]*\]\(([^)\s]+)\)|`([^`\s<>*{}]*\/[^`\s<>*{}]*\.[a-z0-9]+)`/g;
  protected static readonly FROM = /^\/\/ из:\s*(\S+)\s*$/;
  protected static readonly SCENARIO = /^###\s+\d+\./;
  protected static readonly HEADING = /^#{1,3}\s/;

  constructor(protected readonly root: string) {}

  check(guide: SourceFile): Violation[] {
    const found: Violation[] = [];
    const add = (line: number, text: string) =>
      found.push(this.at(guide, line, text));
    const blocks: Block[] = [];
    let proofs = 0;
    let scenario: { line: number; proved: boolean } | undefined;
    let columns: { proof: number; state: number } | undefined;
    let fenced: Block | undefined;
    let tableStart = true;
    const closeScenario = () => {
      if (scenario && !scenario.proved) {
        add(scenario.line, 'сценарий без строки «Проверено:»');
      }
    };

    for (const [index, text] of guide.lines().entries()) {
      const line = index + 1;
      if (text.trimStart().startsWith('```')) {
        if (fenced) blocks.push(fenced);
        fenced = fenced ? undefined : { line: line + 1, lines: [] };
        continue;
      }
      if (fenced) {
        fenced.lines.push(text);
        continue;
      }
      if (GuideTaskChecker.HEADING.test(text)) {
        closeScenario();
        scenario = GuideTaskChecker.SCENARIO.test(text)
          ? { line, proved: false }
          : undefined;
      }
      if (GuideTaskChecker.PROOF.test(text)) {
        proofs++;
        if (scenario) scenario.proved = true;
        found.push(...this.proof(guide, text, line));
      }
      const cells = this.cells(text);
      if (!cells) {
        columns = undefined;
        tableStart = true;
        continue;
      }
      if (tableStart) {
        const proof = cells.indexOf('Проверено');
        const state = cells.indexOf('Состояние');
        columns = proof < 0 ? undefined : { proof, state };
        tableStart = false;
      } else if (columns && !/^[\s:-]*$/.test(cells.join(''))) {
        const cell = cells[columns.proof] ?? '';
        if (GuideTaskChecker.PROOF.test(cell)) {
          proofs++;
          found.push(...this.proof(guide, cell, line));
        } else if ((cells[columns.state] ?? '').startsWith('есть')) {
          add(line, 'строка таблицы без «Проверено:» при состоянии «есть»');
        }
      }
    }
    closeScenario();
    if (fenced) add(fenced.line - 1, 'блок кода не закрыт');
    if (proofs === 0) add(1, 'в гайде нет ни одной строки «Проверено:»');
    for (const block of blocks) found.push(...this.block(guide, block));
    return found.sort((a, b) => a.line - b.line);
  }

  /** Ячейки строки таблицы или `undefined`, если строка — не таблица. */
  protected cells(text: string): string[] | undefined {
    if (!text.trimStart().startsWith('|')) return undefined;
    return text
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((cell) => cell.trim());
  }

  /** Пары «файл + фрагмент» строки `Проверено:`: файл есть, фрагмент — подстрока файла. */
  protected proof(guide: SourceFile, text: string, line: number): Violation[] {
    const targets = this.targets(guide, text);
    if (targets.length === 0) {
      return [this.at(guide, line, '«Проверено:» без ссылки или пути к тесту')];
    }
    return targets.flatMap(({ shown, path, fragments }) => {
      const fail = (what: string) => this.at(guide, line, `${shown}: ${what}`);
      if (this.outside(path)) return [fail('путь вне репо')];
      const file = TextTree.file(this.root, path);
      if (!file) return [fail('файл не найден')];
      if (fragments.length === 0) return [fail('нет фрагмента в кавычках')];
      return fragments.flatMap((fragment) => {
        if (fragment.trim() === '') return [fail('пустой фрагмент')];
        return file.text.includes(fragment)
          ? []
          : [fail(`фрагмент «${fragment}» не найден`)];
      });
    });
  }

  /** Файлы строки `Проверено:`, каждый — со своими фрагментами до следующего файла. */
  protected targets(guide: SourceFile, text: string): Target[] {
    const found: Target[] = [];
    for (const token of text.matchAll(GuideTaskChecker.TOKEN)) {
      const [, fragment, href, code] = token;
      if (fragment !== undefined) {
        found.at(-1)?.fragments.push(fragment);
        continue;
      }
      const shown = href ?? code ?? '';
      const from = href === undefined ? '.' : posix.dirname(guide.path);
      // Абсолютный путь `join` сделал бы путём от корня репо.
      const path = shown.startsWith('/')
        ? shown
        : posix.normalize(posix.join(from, shown));
      found.push({ shown, path, fragments: [] });
    }
    return found;
  }

  /** Блок кода: первая строка `// из: путь`, остальные — по порядку из файла образца. */
  protected block(guide: SourceFile, block: Block): Violation[] {
    const rows = block.lines
      .map((text, i) => ({ text: text.trim(), line: block.line + i }))
      .filter((row) => row.text !== '');
    const from = GuideTaskChecker.FROM.exec(rows[0]?.text ?? '');
    const path = from?.[1];
    if (!path) {
      return [
        this.at(guide, block.line, 'блок кода без первой строки «// из: путь»'),
      ];
    }
    if (this.outside(posix.normalize(path))) {
      return [this.at(guide, block.line, `${path}: путь вне репо`)];
    }
    const sample = TextTree.file(this.root, path);
    if (!sample) return [this.at(guide, block.line, `${path}: файл не найден`)];
    const code = rows.slice(1);
    if (code.length === 0) {
      return [this.at(guide, block.line, `${path}: в блоке нет строк образца`)];
    }
    const source = sample.lines().map((text) => text.trim());
    let cursor = 0;
    for (const row of code) {
      const at = source.indexOf(row.text, cursor);
      if (at < 0) {
        const text = `${path}: строка не найдена по порядку: ${row.text}`;
        return [this.at(guide, row.line, text)];
      }
      cursor = at + 1;
    }
    return [];
  }

  /** Путь за пределами репо: выше корня или абсолютный. */
  protected outside(path: string): boolean {
    return path.startsWith('../') || path.startsWith('/');
  }

  protected at(guide: SourceFile, line: number, text: string): Violation {
    return { file: guide.path, line, text };
  }
}

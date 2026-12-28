import {
  UI_MODULE_ROOT_KINDS,
  UI_MODULE_ROOT_ONLY_KINDS,
} from './ui-file-names.const';
import type {
  UiFileKind,
  UiFilePath,
  UiNamesViolation,
  UiPlaceCheck,
  UiZoneHit,
} from './ui-file-names.types';

/** Файл описания UI-модуля: `<m>.ui-module.ts`. */
const MANIFEST = /^[^./]+\.ui-module\.ts$/;

/**
 * Место файла в модуле одной папкой (`NM-01`, проверка `место`): в корне — одно
 * `<m>.ui-module.ts`, реестры `.views` и сокеты; в папках первого уровня имя папки не
 * сверяется, код и представление — парой по имени в той же папке; глубже — только тесты
 * и фикстуры; набора и видов оболочки в модуле нет. `<m>` — имя файла описания.
 */
export class UiModuleFolderPlace implements UiPlaceCheck {
  /** Описания в корне модуля по алфавиту: первое — описание, остальные лишние. */
  private readonly manifests: readonly string[];
  private readonly known: ReadonlySet<string>;

  constructor(
    private readonly dir: string,
    paths: readonly string[],
  ) {
    this.known = new Set(paths);
    this.manifests = paths
      .filter((path) => {
        const rest = this.inside(path);
        return rest !== undefined && MANIFEST.test(rest);
      })
      .sort();
  }

  /**
   * В модуле есть файлы, а описания нет — одна строка на каталог. Описание не на месте
   * называет строка самого файла.
   */
  missing(): UiNamesViolation[] {
    const inside = [...this.known].filter(
      (path) => this.inside(path) !== undefined,
    );
    const described = inside.some((path) =>
      MANIFEST.test(path.slice(path.lastIndexOf('/') + 1)),
    );
    if (!inside.length || described) return [];
    return [
      {
        file: this.dir,
        line: 1,
        text: `NM-01 место: в корне модуля нет описания — ожидается ${this.dir}/<m>.ui-module.ts`,
      },
    ];
  }

  problem(
    file: UiFilePath,
    kind: UiFileKind | undefined,
    hit: UiZoneHit,
  ): string | undefined {
    if (kind && (kind.suffix === 'set' || kind.zone === 'shell')) {
      const what = kind.suffix === 'set' ? 'набор UI продукта' : 'вид оболочки';
      return `место: «.${kind.suffix}» — ${what}, в модуле не лежит — ожидается вне ${this.dir}`;
    }
    const [first = ''] = hit.rest;
    if (hit.rest.length > 2) {
      const rootOnly = kind && UI_MODULE_ROOT_ONLY_KINDS.includes(kind.suffix);
      const home = rootOnly ? this.dir : `${this.dir}/${first}`;
      return `место: папка глубже одного уровня — ожидается ${home}/${file.base}`;
    }
    if (!kind) return undefined;
    return hit.rest.length === 1
      ? this.inRoot(file, kind)
      : this.inFolder(file, kind, first);
  }

  private inRoot(file: UiFilePath, kind: UiFileKind): string | undefined {
    if (kind.suffix === 'ui-module') return this.extra(file);
    if (UI_MODULE_ROOT_KINDS.includes(kind.suffix)) return undefined;
    const pair = kind.pairs
      ?.map((suffix) => `${file.name}.${suffix}.ts`)
      .join(' или ');
    return `место: «.${kind.suffix}» лежит в корне модуля — ожидается ${this.dir}/<папка>/${file.base}${pair ? ` рядом с ${pair}` : ''}`;
  }

  private inFolder(
    file: UiFilePath,
    kind: UiFileKind,
    folder: string,
  ): string | undefined {
    if (UI_MODULE_ROOT_ONLY_KINDS.includes(kind.suffix)) {
      return `место: «.${kind.suffix}» лежит в папке «${folder}» — ожидается в корне модуля: ${this.dir}/${file.base}`;
    }
    if (!kind.pairs) return undefined;
    const head = `${this.dir}/${folder}/${file.name}.`;
    if (kind.pairs.some((suffix) => this.known.has(`${head}${suffix}.ts`))) {
      return undefined;
    }
    const expected = kind.pairs
      .map((suffix, i) => `${i ? '.' : head}${suffix}.ts`)
      .join(' или ');
    return `место: «.${kind.suffix}» без пары в той же папке — ожидается ${expected}`;
  }

  private extra(file: UiFilePath): string | undefined {
    const [described] = this.manifests;
    return file.path === described
      ? undefined
      : `место: второй «.ui-module» в корне модуля — описание одно: ${described}`;
  }

  /** Путь внутри каталога модуля; `undefined` — файл вне его. */
  private inside(path: string): string | undefined {
    return path.startsWith(`${this.dir}/`)
      ? path.slice(this.dir.length + 1)
      : undefined;
  }
}

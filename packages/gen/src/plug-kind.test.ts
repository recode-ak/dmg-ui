import { describe, expect, it } from 'bun:test';
import { relative } from 'node:path';
import {
  GenError,
  GenLayout,
  type GenPlan,
  type LayerPlace,
  ProjectConfig,
} from 'dmg-core/gen';
import { PlugKind } from './plug-kind';

// План вида `plug`: вклад — описание с импортом места другого модуля и код
// `.pcode`, записи в `plugs` модуля и в реестре кода; представлений нет.
// Место — путь его файла в описании. Общий построитель узла с `screen` —
// повторов его случаев здесь нет.

const ROOT = '/acme-project';

const LAYERS: Record<string, LayerPlace> = {
  ui: { dir: 'platform/ui/src', package: '@acme/ui' },
  'fe-logic': { dir: 'frontend/{m}/logic/src', package: '@acme/fe-{m}' },
  'fe-chat': { dir: 'frontend/{m}/chat/src', package: '@acme/fe-{m}-chat' },
  'fe-telegram': {
    dir: 'frontend/{m}/telegram/src',
    package: '@acme/fe-{m}-telegram',
  },
  'fe-web': { dir: 'frontend/{m}/web/src', package: '@acme/fe-{m}-web' },
};

const ARGS = ['streams', 'shared', 'enroll-case', 'tasks/shared/task-kind'];

const planOf = (args: string[] = ARGS): GenPlan =>
  new PlugKind().plan(args, {
    layout: GenLayout.from(ProjectConfig.parse({ layers: LAYERS }), ROOT),
  });

const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (GenError.is(error)) return error.message;
    throw error;
  }
  return 'отказа нет';
};

const textOf = (plan: GenPlan, path: string): string => {
  const file = plan.files.find((f) => relative(ROOT, f.path) === path);
  if (file === undefined) throw new Error(`в плане нет файла ${path}`);
  return file.content;
};

const DEF = 'platform/ui/src/streams/shared/enroll-case.plug.ts';
const CODE = 'frontend/streams/logic/src/shared/enroll-case.pcode.ts';

const LOADER = [
  '    CodeLoader.plug(EnrollCasePlugDef, async () => new EnrollCasePlugCode()),',
].join('\n');

describe('PlugKind — план «streams shared enroll-case tasks/shared/task-kind»', () => {
  it('файлы: описание и код вклада — представлений нет', () => {
    expect(
      planOf()
        .files.map((file) => relative(ROOT, file.path))
        .sort(),
    ).toEqual([CODE, DEF]);
  });

  it('правки: plugs модуля, реэкспорт из набора описания, CodeLoader.plug в реестре кода', () => {
    expect(
      planOf().edits.map(({ path, marker, line }) => ({
        path: relative(ROOT, path),
        marker,
        line,
      })),
    ).toEqual([
      {
        path: 'platform/ui/src/streams/streams.ui-module.ts',
        marker: '// gen:imports',
        line: "import { EnrollCasePlugDef } from './shared/enroll-case.plug';",
      },
      {
        path: 'platform/ui/src/streams/streams.ui-module.ts',
        marker: '// gen:plugs',
        line: '    EnrollCasePlugDef,',
      },
      {
        path: 'platform/ui/src/index.ts',
        marker: '// gen:exports',
        line: "export { EnrollCasePlugDef } from './streams/shared/enroll-case.plug';",
      },
      {
        path: 'frontend/streams/logic/src/streams-codes.ts',
        marker: '// gen:imports',
        line: "import { CodeLoader } from 'dmg-ui';",
      },
      {
        path: 'frontend/streams/logic/src/streams-codes.ts',
        marker: '// gen:imports',
        line: "import { EnrollCasePlugDef } from '@acme/ui';",
      },
      {
        path: 'frontend/streams/logic/src/streams-codes.ts',
        marker: '// gen:imports',
        line: "import { EnrollCasePlugCode } from './shared/enroll-case.pcode';",
      },
      {
        path: 'frontend/streams/logic/src/streams-codes.ts',
        marker: '// gen:codes',
        line: LOADER,
      },
    ]);
  });

  it('описание: PlugDef.define с местом из файла другого модуля, ключ — имя вклада, TODO в подписях', () => {
    const text = textOf(planOf(), DEF);

    expect(text).toContain("import { PlugDef } from 'dmg-ui';");
    expect(text).toContain("import * as v from 'valibot';");
    expect(text).toContain(
      "import { TaskKindSocketDef } from '../../tasks/shared/task-kind.socket';",
    );
    expect(text).toContain('export const EnrollCasePlugDef = PlugDef.define({');
    expect(text).toContain("name: 'enrollCase',");
    expect(text.match(/label: 'TODO/g)).toHaveLength(1);
    expect(text.match(/description: 'TODO/g)).toHaveLength(1);
    expect(text).toContain('socket: TaskKindSocketDef,');
    expect(text).toMatch(/^\s*\/\/ TODO.*key/m);
    expect(text).toContain("key: 'enrollCase',");
    expect(text).toContain('reads: [],');
    expect(text).toContain('data: v.object({}),');
    expect(text).toContain('texts: {},');
    expect(text).toContain('variants: {},');
  });

  it('место в папке сторис своего модуля — путь импорта от папки вклада', () => {
    const plan = planOf([
      'tasks',
      'review',
      'own-case',
      'tasks/shared/task-kind',
    ]);

    expect(
      textOf(plan, 'platform/ui/src/tasks/review/own-case.plug.ts'),
    ).toContain(
      "import { TaskKindSocketDef } from '../shared/task-kind.socket';",
    );
  });

  it('код: класс от PlugCode с заглушкой load, бросающей ошибку; описание — тип из @acme/ui', () => {
    const text = textOf(planOf(), CODE);

    expect(text).toContain("import { PlugCode } from 'dmg-ui';");
    expect(text).toContain(
      "import type { EnrollCasePlugDef } from '@acme/ui';",
    );
    expect(text).toContain(
      'export class EnrollCasePlugCode extends PlugCode<typeof EnrollCasePlugDef> {',
    );
    expect(text).toContain('override async load(): Promise<never> {');
    expect(text).toContain("throw new Error('TODO");
  });

  it('заметка — заполнить ключ, тексты и варианты по договору места; заметок о каналах нет', () => {
    expect(planOf().notes).toEqual([
      'Заполни key, texts и variants по договору TaskKindSocketDef в platform/ui/src/streams/shared/enroll-case.plug.ts — без обязательных текстов и вариантов места вклад не соберётся.',
    ]);
  });
});

describe('PlugKind — отказы', () => {
  const USAGE =
    'Для «plug» нужны модуль, папка, вклад и место — plug <модуль> <папка> <вклад> <модуль места>/<папка места>/<место>';
  const cases: { name: string; args: string[]; message: string }[] = [
    { name: 'нет аргументов', args: [], message: USAGE },
    {
      name: 'без места',
      args: ['streams', 'shared', 'enroll-case'],
      message: USAGE,
    },
    {
      name: 'место — не путь из трёх частей',
      args: ['streams', 'shared', 'enroll-case', 'task-kind'],
      message:
        'plug: место «task-kind» — путь <модуль места>/<папка места>/<место> в kebab-case',
    },
    {
      name: 'часть места не в kebab-case',
      args: ['streams', 'shared', 'enroll-case', 'tasks/shared/taskKind'],
      message:
        'plug: место «tasks/shared/taskKind» — путь <модуль места>/<папка места>/<место> в kebab-case',
    },
    {
      name: 'вклад не в kebab-case',
      args: ['streams', 'shared', 'enrollCase', 'tasks/shared/task-kind'],
      message: 'plug: вклад «enrollCase» — имя в kebab-case (a-z, 0-9, дефисы)',
    },
    {
      name: 'лишние аргументы',
      args: [...ARGS, 'extra'],
      message:
        'plug: лишние аргументы — plug <модуль> <папка> <вклад> <модуль места>/<папка места>/<место>',
    },
  ];

  for (const { name, args, message } of cases) {
    it(`отказ GenError: ${name}`, () => {
      expect(refusal(() => planOf(args))).toBe(message);
    });
  }
});

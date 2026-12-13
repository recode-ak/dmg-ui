import { describe, expect, it } from 'bun:test';
import { relative } from 'node:path';
import {
  GenError,
  GenLayout,
  type GenPlan,
  type LayerPlace,
  ProjectConfig,
} from 'dmg-core/gen';
import { SocketKind } from './socket-kind';

// План вида `socket`: место — только описание и запись в `sockets` модуля,
// кода и представлений нет. Общий построитель узла с `screen` — повторов
// его случаев здесь нет.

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

const planOf = (args: string[]): GenPlan =>
  new SocketKind().plan(args, {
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

const DEF = 'platform/ui/src/tasks/shared/task-kind.socket.ts';

describe('SocketKind — план «tasks shared task-kind»', () => {
  it('файлы: только описание места — кода и представлений нет', () => {
    const plan = planOf(['tasks', 'shared', 'task-kind']);

    expect(plan.files.map((file) => relative(ROOT, file.path))).toEqual([DEF]);
  });

  it('правки: импорт и элемент sockets модуля, реэкспорт из набора описания; реестров нет', () => {
    const plan = planOf(['tasks', 'shared', 'task-kind']);

    expect(
      plan.edits.map(({ path, marker, line }) => ({
        path: relative(ROOT, path),
        marker,
        line,
      })),
    ).toEqual([
      {
        path: 'platform/ui/src/tasks/tasks.ui-module.ts',
        marker: '// gen:imports',
        line: "import { TaskKindSocketDef } from './shared/task-kind.socket';",
      },
      {
        path: 'platform/ui/src/tasks/tasks.ui-module.ts',
        marker: '// gen:sockets',
        line: '    TaskKindSocketDef,',
      },
      {
        path: 'platform/ui/src/index.ts',
        marker: '// gen:exports',
        line: "export { TaskKindSocketDef } from './tasks/shared/task-kind.socket';",
      },
    ]);
  });

  it('описание: SocketDef.define с пустым договором и TODO в подписях', () => {
    const [file] = planOf(['tasks', 'shared', 'task-kind']).files;
    const text = file?.content ?? '';

    expect(text).toContain("import { SocketDef } from 'dmg-ui';");
    expect(text).toContain("import * as v from 'valibot';");
    expect(text).toContain(
      'export const TaskKindSocketDef = SocketDef.define({',
    );
    expect(text).toContain("name: 'taskKind',");
    expect(text.match(/label: 'TODO/g)).toHaveLength(1);
    expect(text.match(/description: 'TODO/g)).toHaveLength(1);
    expect(text).toContain('given: v.object({}),');
    expect(text).toContain('texts: {},');
    expect(text).toContain("variants: 'any',");
  });

  it('заметка — поставить место на экран или уведомление; заметок о каналах нет', () => {
    expect(planOf(['tasks', 'shared', 'task-kind']).notes).toEqual([
      "Поставь TaskKindSocketDef на экран или уведомление модуля: sockets: [{ socket: TaskKindSocketDef, at: '<путь>' }], показ в data — PlugShow.schema(TaskKindSocketDef).",
    ]);
  });
});

describe('SocketKind — отказы', () => {
  it('без имени места — usage вида', () => {
    expect(refusal(() => planOf(['tasks', 'shared']))).toBe(
      'Для «socket» нужны модуль, папка и место — socket <модуль> <папка> <место>',
    );
  });

  it('место не в kebab-case', () => {
    expect(refusal(() => planOf(['tasks', 'shared', 'taskKind']))).toBe(
      'socket: место «taskKind» — имя в kebab-case (a-z, 0-9, дефисы)',
    );
  });
});

import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { StateDocs } from 'dmg-core/graph';
import { ExampleDialogArch } from 'dmg-ui/example';
import {
  CHANNEL,
  EXAMPLE_CHANNELS,
  UiCodeFixture,
} from '../../testing/ui-code.fixture';
import { ExampleUiState } from '../../testing/ui-docs.fixture';
import { UiDocs } from './ui-docs';
import { UI_EDGE_KINDS, UI_KINDS, UI_NODE_KINDS } from './ui-kinds';

/** Файлы UI учебного набора: 14 сторис, экранов и уведомлений и три модуля. */
const EXPECTED_UI_PATHS = [
  'exampleUi/profile/index.md',
  'exampleUi/profile/checkProfile.md',
  'exampleUi/profile/profileSummary.md',
  'exampleUi/todo/index.md',
  'exampleUi/todo/assignedTasks.md',
  'exampleUi/todo/finishTasks.md',
  'exampleUi/todo/followAssigned.md',
  'exampleUi/todo/mainMenu.md',
  'exampleUi/todo/planTasks.md',
  'exampleUi/todo/startWork.md',
  'exampleUi/todo/taskAssigned.md',
  'exampleUi/todo/taskCard.md',
  'exampleUi/todo/taskCompleted.md',
  'exampleUi/todo/taskList.md',
  'exampleUi/users/index.md',
  'exampleUi/users/userCard.md',
  'exampleUi/users/viewUser.md',
].sort();

const EXAMPLE_ROOT = join(import.meta.dir, '../../../example');

/** Файлы `packages/example` от его корня: индекс кода строит тест, не фикстура. */
const exampleFiles = (): string[] =>
  readdirSync(EXAMPLE_ROOT, { recursive: true, encoding: 'utf8' })
    .map((p) => p.replaceAll('\\', '/'))
    .filter((p) => p.endsWith('.ts'));

const stateOf = (
  files: readonly string[] = exampleFiles(),
  omitLayers: readonly string[] = [],
): ExampleUiState =>
  new ExampleUiState({
    channels: EXAMPLE_CHANNELS,
    codePaths: new UiCodeFixture(omitLayers).paths(files),
  });

const text = (files: Map<string, string>, path: string): string => {
  const found = files.get(path);
  if (found === undefined) throw new Error(`Нет файла ${path}`);
  return found;
};

const codeLine = (doc: string): string => {
  const found = doc.split('\n').find((line) => line.startsWith('Код:'));
  if (found === undefined) throw new Error('Нет строки «Код:»');
  return found;
};

const codeOf = (...paths: readonly string[]): string =>
  `Код: ${paths.map((p) => `\`${p}\``).join(', ')}`;

const rowWith = (doc: string, needle: string): string => {
  const found = doc
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes(needle));
  if (found === undefined) throw new Error(`Нет строки таблицы с «${needle}»`);
  return found;
};

describe('Раскладка видов ядра UI на учебном наборе', () => {
  const files = new ExampleUiState().files();

  test('набор путей UI: сторис, экраны, уведомления и три модуля', () => {
    const ui = [...files.keys()].filter((p) => p.startsWith('exampleUi/'));

    expect(ui.sort()).toEqual(EXPECTED_UI_PATHS);
  });

  test('таблицы файла модуля идут в порядке: сторис, экраны, уведомления', () => {
    const module = text(files, 'exampleUi/todo/index.md');

    const stories = module.search(/^## Сторис$/m);
    const screens = module.search(/^## Экран$/m);
    const notifications = module.search(/^## Уведомление$/m);

    expect(stories).toBeGreaterThan(0);
    expect(stories).toBeLessThan(screens);
    expect(screens).toBeLessThan(notifications);
    expect(module).not.toContain('## Действие экрана');
  });

  test('объявления видов: порядок задаёт порядок таблиц, действия — строки без кода', () => {
    const kinds = new UiDocs(EXAMPLE_CHANNELS).kinds();

    expect(kinds.map((k) => k.kind)).toEqual([
      UI_NODE_KINDS.story,
      UI_NODE_KINDS.screen,
      UI_NODE_KINDS.notification,
      UI_NODE_KINDS.action,
      UI_NODE_KINDS.notificationAction,
      UI_NODE_KINDS.module,
    ]);
    for (const kind of kinds.filter((k) => k.layout === 'row')) {
      expect(kind.code).toBeUndefined();
    }
    expect(kinds.filter((k) => k.code !== undefined)).toHaveLength(4);
  });
});

describe('Экран общим рендером, без раздела', () => {
  const files = new ExampleUiState().files();
  const list = text(files, 'exampleUi/todo/taskList.md');

  test('описание и строка примеров в файле экрана', () => {
    expect(list).toContain(
      'Список задач вызывающего с выбором для выполнения.',
    );
    expect(list).toContain('- `examples`: empty, full');
  });

  test('действие — строка таблицы с полным id кодом, отдельного файла нет', () => {
    expect(list).toContain('`exampleUi/todo/taskList/create`');
    expect(files.has('exampleUi/todo/taskList/create.md')).toBe(false);
  });

  test('строка действия: ссылки на UC и на целевой экран', () => {
    expect(rowWith(list, '`exampleUi/todo/taskList/create`')).toContain(
      '(../../example/todo/createTask.md)',
    );
    const open = rowWith(list, '`exampleUi/todo/taskList/open`');

    expect(open).toContain('Ведёт на экран');
    expect(open).toContain('(taskCard.md)');
  });

  test('ребро catches с полем и «Включает» от сторис — в файле экрана', () => {
    expect(list).toContain(
      '- → Перехватывает ошибку: [Слишком много открытых задач](../../example/todo/errors.md#task/TASK_TOO_MANY_OPEN) (field: title)',
    );
    expect(list).toContain('- ← Включает: [Выполнение задач](finishTasks.md)');
  });

  test('раздела экрана нет: нет «Вход» и «Переходы»', () => {
    expect(list).not.toMatch(/^## (Вход|Переходы)$/m);
  });
});

describe('«Код:» файлов UI на учебном наборе (3 канала, один на базе другого)', () => {
  const files = stateOf().files();

  test('экран: Def, код модуля и представления каналов — сразу после описания, до «Связей»', () => {
    const doc = text(files, 'exampleUi/todo/taskList.md');

    expect(codeLine(doc)).toBe(
      codeOf(
        'src/platform/ui/todo/shared/task-list.screen.ts',
        'src/frontend/todo/logic/shared/task-list.scode.ts',
        `src/frontend/todo/${CHANNEL.base}/shared/task-list.view.ts`,
        `src/frontend/todo/${CHANNEL.over}/shared/task-list.view.ts`,
        `src/frontend/todo/${CHANNEL.site}/shared/task-list.view.ts`,
      ),
    );
    expect(doc.indexOf('Список задач вызывающего')).toBeLessThan(
      doc.indexOf('Код:'),
    );
    expect(doc.indexOf('Код:')).toBeLessThan(doc.indexOf('## Связи'));
  });

  test('экран без перекрытия канала на базе: четыре пути и не промах', () => {
    const doc = text(files, 'exampleUi/todo/mainMenu.md');

    expect(codeLine(doc)).toBe(
      codeOf(
        'src/platform/ui/todo/start-work/main-menu.screen.ts',
        'src/frontend/todo/logic/start-work/main-menu.scode.ts',
        `src/frontend/todo/${CHANNEL.base}/start-work/main-menu.view.ts`,
        `src/frontend/todo/${CHANNEL.site}/start-work/main-menu.view.ts`,
      ),
    );
    expect(
      stateOf()
        .state()
        .codeCoverage()
        .misses.map((m) => m.id),
    ).not.toContain('exampleUi/todo/mainMenu');
  });

  test('уведомление: notification, ncode и представления', () => {
    expect(codeLine(text(files, 'exampleUi/todo/taskAssigned.md'))).toBe(
      codeOf(
        'src/platform/ui/todo/shared/task-assigned.notification.ts',
        'src/frontend/todo/logic/shared/task-assigned.ncode.ts',
        `src/frontend/todo/${CHANNEL.base}/shared/task-assigned.view.ts`,
        `src/frontend/todo/${CHANNEL.site}/shared/task-assigned.view.ts`,
      ),
    );
  });

  test('сторис — один путь, UI-модуль — файл ui-module', () => {
    expect(codeLine(text(files, 'exampleUi/todo/finishTasks.md'))).toBe(
      codeOf('src/platform/ui/todo/finish-tasks/finish-tasks.story.ts'),
    );
    expect(codeLine(text(files, 'exampleUi/todo/index.md'))).toBe(
      codeOf('src/platform/ui/todo/todo.ui-module.ts'),
    );
  });

  test('действия экрана и уведомления: ни «Кода:», ни колонки «Код»', () => {
    const doc = text(files, 'exampleUi/todo/taskList.md');

    expect(doc.split('\n').filter((l) => l.startsWith('Код:'))).toHaveLength(1);
    expect(doc).toContain('| Узел | Описание | Свойства | Связи |');
    expect(rowWith(doc, '`exampleUi/todo/taskList/open`')).not.toContain('.ts');
  });

  test('без индекса кода (new StateDocs(app)) «Кода:» нигде нет', () => {
    for (const [path, doc] of new ExampleUiState().files()) {
      if (path.startsWith('exampleUi/')) expect(doc).not.toContain('Код:');
    }
  });

  test('каждый путь «Кода:» всех файлов UI существует в packages/example', () => {
    const paths = [...files]
      .filter(([path]) => path.startsWith('exampleUi/'))
      .flatMap(([, doc]) => doc.match(/^Код: .*$/gm) ?? [])
      .flatMap((line) => [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]));

    expect(paths.length).toBeGreaterThanOrEqual(17);
    for (const path of paths) {
      expect(existsSync(join(EXAMPLE_ROOT, path ?? ''))).toBe(true);
    }
  });
});

describe('Промахи путей к коду UI', () => {
  const view = `src/frontend/todo/${CHANNEL.base}/shared/task-list.view.ts`;
  const reasonsOf = (state: ExampleUiState, id: string): readonly string[] =>
    state
      .state()
      .codeCoverage()
      .misses.find((m) => m.id === id)?.reasons ?? [];

  test('нет обязательного представления канала: путь опущен, причина названа', () => {
    const state = stateOf(exampleFiles().filter((f) => f !== view));

    const doc = text(state.files(), 'exampleUi/todo/taskList.md');

    expect(codeLine(doc)).not.toContain(
      `${CHANNEL.base}/shared/task-list.view.ts`,
    );
    expect(codeLine(doc)).toContain(`${CHANNEL.over}/shared/task-list.view.ts`);
    expect(reasonsOf(state, 'exampleUi/todo/taskList')).toEqual([
      `нет \`*.view.ts\` для «taskList» под src/frontend/todo/${CHANNEL.base}`,
    ]);
  });

  test('нет представления у канала на базе — не промах', () => {
    const state = stateOf(
      exampleFiles().filter(
        (f) => !f.startsWith(`src/frontend/todo/${CHANNEL.over}/`),
      ),
    );

    expect(reasonsOf(state, 'exampleUi/todo/taskList')).toEqual([]);
    expect(reasonsOf(state, 'exampleUi/todo/taskCard')).toEqual([]);
  });

  test('слой канала не задан в раскладке: путь не пишется, остальные на месте', () => {
    const state = stateOf(exampleFiles(), [`fe-${CHANNEL.site}`]);

    const doc = text(state.files(), 'exampleUi/todo/taskList.md');

    expect(codeLine(doc)).not.toContain(`/${CHANNEL.site}/`);
    expect(codeLine(doc)).toContain(`/${CHANNEL.base}/`);
    expect(codeLine(doc)).toContain('task-list.screen.ts');
    expect(reasonsOf(state, 'exampleUi/todo/taskList')).toContain(
      `слой «fe-${CHANNEL.site}» не задан в layers`,
    );
  });

  test('два файла одной базы и вида: слот не пишется, причина — «несколько» с обоими путями', () => {
    const twin = 'src/platform/ui/todo/follow-assigned/task-list.screen.ts';
    const state = stateOf([...exampleFiles(), twin]);

    const doc = text(state.files(), 'exampleUi/todo/taskList.md');

    expect(codeLine(doc)).not.toContain('.screen.ts');
    expect(reasonsOf(state, 'exampleUi/todo/taskList')).toEqual([
      `несколько \`*.screen.ts\` для «taskList»: src/platform/ui/todo/follow-assigned/task-list.screen.ts, src/platform/ui/todo/shared/task-list.screen.ts`,
    ]);
  });

  test('одноимённая сторис другого модуля не мешает: поиск идёт внутри своего модуля', () => {
    const state = stateOf([
      ...exampleFiles(),
      'src/platform/ui/other/view-user/view-user.story.ts',
    ]);

    const doc = text(state.files(), 'exampleUi/users/viewUser.md');

    expect(codeLine(doc)).toBe(
      codeOf('src/platform/ui/users/view-user/view-user.story.ts'),
    );
    expect(reasonsOf(state, 'exampleUi/users/viewUser')).toEqual([]);
  });
});

describe('Дерево состояния: детерминизм и чистота', () => {
  test('обратный порядок поставщиков — те же файлы побайтно', () => {
    const reversed = {
      ...ExampleDialogArch,
      providers: (ExampleDialogArch.providers ?? []).toReversed(),
    };

    expect(new StateDocs(reversed).files()).toEqual(
      new StateDocs(ExampleDialogArch).files(),
    );
  });

  test('обратный порядок вклада узлов и рёбер UI — те же файлы с «Кодом:»', () => {
    const files = exampleFiles();
    const direct = stateOf(files).files();
    const reversed = new ExampleUiState({
      reversed: true,
      channels: EXAMPLE_CHANNELS,
      codePaths: new UiCodeFixture().paths(files),
    }).files();

    expect([...reversed]).toEqual([...direct]);
  });

  test('порядок входного списка файлов кода на вывод не влияет', () => {
    const files = exampleFiles();

    expect([...stateOf(files.toReversed()).files()]).toEqual([
      ...stateOf(files).files(),
    ]);
  });
});

describe('Легенда каталога ошибок и подпись связи catches', () => {
  test('каталог ошибок ядра называет связь так же, как подпись в UI_KINDS', () => {
    const label = UI_KINDS.edges.find(
      (e) => e.kind === UI_EDGE_KINDS.catches,
    )?.label;
    const errors = text(new ExampleUiState().files(), 'example/todo/errors.md');

    expect(label).toBeDefined();
    expect(errors).toContain(`«${label}»`);
  });
});

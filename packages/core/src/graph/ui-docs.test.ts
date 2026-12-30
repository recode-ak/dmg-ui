import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { StateDocs } from 'dmg-core/graph';
import {
  ExampleDialogArch,
  TaskAssignedNotificationDef,
  UserCardScreenDef,
} from 'dmg-ui/example';
import {
  CHANNEL,
  EXAMPLE_CHANNELS,
  UiCodeFixture,
} from '../../testing/ui-code.fixture';
import { ExampleUiState } from '../../testing/ui-docs.fixture';
import { UI_EDGE_KINDS, UI_KINDS } from './ui-kinds';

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
  channels = EXAMPLE_CHANNELS,
): ExampleUiState =>
  new ExampleUiState({
    channels,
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
  });

  test('действия экранов — строки файлов экранов; в файле модуля — только варианты его вкладов, своей таблицей после вклада', () => {
    const module = text(files, 'exampleUi/todo/index.md');
    const table = module.slice(module.search(/^## Вариант вклада$/m));
    const rows = table
      .slice(
        0,
        table.indexOf('\n## ', 1) === -1
          ? undefined
          : table.indexOf('\n## ', 1),
      )
      .split('\n')
      .filter((line) => line.startsWith('| <a id='));

    expect(module).not.toContain('## Действие экрана');
    expect(module.search(/^## Вклад$/m)).toBeLessThan(
      module.search(/^## Вариант вклада$/m),
    );
    expect(rows).toHaveLength(2);
    expect(
      rows.every((row) => row.includes('`exampleUi/todo/tasksSection/')),
    ).toBe(true);
    expect(
      rowWith(table, '`exampleUi/todo/tasksSection/completeAll`'),
    ).toContain('Вызывает UC: [Выполнить задачи]');
    expect(rowWith(table, '`exampleUi/todo/tasksSection/add`')).toContain(
      'Вызывает UC: [Создать задачу]',
    );
    expect(rowWith(module, '`exampleUi/todo/tasksSection`')).toContain(
      'Вкладывает в место: [Раздел профиля](../profile/index.md#profileSection)',
    );
  });

  test('место — строка файла модуля сервиса: кто ставит и кто вкладывает', () => {
    const row = rowWith(
      text(files, 'exampleUi/profile/index.md'),
      '`exampleUi/profile/profileSection`',
    );

    expect(row).toContain(
      'Ставит место: [Мой профиль](profileSummary.md) (at: sections)',
    );
    expect(row).toContain(
      'Вкладывает в место: [Мои задачи](../todo/index.md#tasksSection)',
    );
  });
});

describe('Действие-ссылка в состоянии из графа (D-UI-168)', () => {
  const files = new ExampleUiState().files();

  /** Имя и путь единственной ссылки Def; имена не пишутся словами канала. */
  const linkOf = (actions: Readonly<Record<string, object>>) => {
    const found = Object.entries(actions).flatMap(([name, action]) =>
      'link' in action && typeof action.link === 'string'
        ? [{ name, link: action.link }]
        : [],
    );
    expect(found).toHaveLength(1);
    return found[0] ?? { name: '', link: '' };
  };

  test.each([
    [
      'действие карточки пользователя',
      'exampleUi/users/userCard',
      UserCardScreenDef.actions,
    ],
    [
      'действие уведомления о назначении',
      'exampleUi/todo/taskAssigned',
      TaskAssignedNotificationDef.actions,
    ],
  ] as const)('%s — строка со свойством link: <путь>', (_, owner, actions) => {
    const { name, link } = linkOf(actions);

    expect(
      rowWith(text(files, `${owner}.md`), `\`${owner}/${name}\``),
    ).toContain(`| link: ${link} |`);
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

  test('данные экрана — раздел data с меткой поля (D-UI-182)', () => {
    const card = text(files, 'exampleUi/todo/taskCard.md');
    const section = card.slice(card.indexOf('### `data`'));

    expect(card).toContain('### `data`');
    expect(section).toContain('| Метка |');
    expect(rowWith(section, '`title`')).toContain('чувствительное');
  });

  test('подтверждение действия — в строке таблицы (D-UI-182)', () => {
    expect(
      rowWith(list, '`exampleUi/todo/taskList/completeSelected`'),
    ).toContain(
      'confirm: Выполнить выбранные задачи?; confirmDescription: Выполненную задачу нельзя вернуть в работу.',
    );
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
      '- → Перехватывает ошибку: [Задача уже выполнена](../../example/todo/errors.md#task/TASK_ALREADY_DONE), [Слишком много открытых задач](../../example/todo/errors.md#task/TASK_TOO_MANY_OPEN) (field: title)',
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

  test('действия экрана и уведомления: ни «Кода:», ни колонки «Код»', () => {
    const doc = text(files, 'exampleUi/todo/taskList.md');

    expect(doc.split('\n').filter((l) => l.startsWith('Код:'))).toHaveLength(1);
    expect(doc).toContain('| Узел | Описание | Свойства | Связи |');
    expect(rowWith(doc, '`exampleUi/todo/taskList/open`')).not.toContain('.ts');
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

  describe("канал с общим набором видов (views: 'optional')", () => {
    const kit = EXAMPLE_CHANNELS.map((c) =>
      c.name === CHANNEL.site ? { ...c, views: 'optional' as const } : c,
    );
    const own = `src/frontend/todo/${CHANNEL.site}/`;
    const bare = () => exampleFiles().filter((f) => !f.startsWith(own));

    test.each([
      ['exampleUi/todo/taskList', 'taskList'],
      ['exampleUi/todo/taskAssigned', 'taskAssigned'],
    ])('%s: файла нет — промаха нет, файл есть — путь найден', (id, name) => {
      const without = stateOf(bare(), [], kit);
      const found = stateOf(exampleFiles(), [], kit);
      const doc = `exampleUi/todo/${name}.md`;

      expect(reasonsOf(without, id)).toEqual([]);
      expect(codeLine(text(without.files(), doc))).not.toContain(own);
      expect(codeLine(text(found.files(), doc))).toContain(own);
    });

    test.each([
      ['exampleUi/todo/taskList', 'taskList'],
      ['exampleUi/todo/taskAssigned', 'taskAssigned'],
    ])('%s: канал без признака — промах', (id, name) => {
      expect(reasonsOf(stateOf(bare()), id)).toEqual([
        `нет \`*.view.ts\` для «${name}» под src/frontend/todo/${CHANNEL.site}`,
      ]);
    });

    test.each(['exampleUi/todo/taskList', 'exampleUi/todo/taskAssigned'])(
      '%s: слоя канала нет в layers — промах остаётся',
      (id) => {
        const state = stateOf(bare(), [`fe-${CHANNEL.site}`], kit);

        expect(reasonsOf(state, id)).toEqual([
          `слой «fe-${CHANNEL.site}» не задан в layers`,
        ]);
      },
    );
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

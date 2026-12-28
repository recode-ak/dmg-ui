import { describe, expect, it } from 'bun:test';
import { UiFileNames } from './ui-file-names';
import type { UiNamesLayout, UiNamesSource } from './ui-file-names.types';

// NM-01, раскладка «модуль одной папкой» (D-UI-235): описание, код и канал модуля
// одним деревом. Модуль `tasks` в каталоге `src/tasks-ui`: корень, папка экрана
// `list/` и папка уведомлений `notices/`.

const MOD = 'src/tasks-ui';
const LAYOUT: UiNamesLayout = { module: MOD };

const file = (path: string, text: string): UiNamesSource => ({ path, text });
const at = (path: string, text: string) => file(`${MOD}/${path}`, text);

const define = (base: string, name: string) =>
  `export const ${name} = ${base}.define({\n  id: '${name}',\n});\n`;
const code = (base: string, name: string) =>
  `export class ${name} extends ${base}<Row> {}\n`;
const plain = 'export const rows = [];\n';
const test = "import 'bun:test';\n";

const manifest = at(
  'tasks.ui-module.ts',
  define('UiModuleDef', 'TasksUiModuleDef'),
);

const BASE: UiNamesSource[] = [
  manifest,
  at('tasks-chat.views.ts', 'export const tasksChatViews = {};\n'),
  at('task-kind.socket.ts', define('SocketDef', 'TaskKindSocketDef')),
  at('own-tasks.ts', plain),
  at('own-tasks.test.ts', test),
  at('list/own-list.story.ts', define('StoryDef', 'OwnListStoryDef')),
  at('list/task-list.screen.ts', define('ScreenDef', 'TaskListScreenDef')),
  at('list/task-list.scode.ts', code('ScreenCode', 'TaskListScreenCode')),
  at('list/task-list.view.ts', 'export class TaskListView {}\n'),
  at('list/list-rows.ts', plain),
  at('list/row-part.socket.ts', define('SocketDef', 'RowPartSocketDef')),
  at('list/row-bonus.plug.ts', define('PlugDef', 'RowBonusPlugDef')),
  at('list/row-bonus.pcode.ts', code('PlugCode', 'RowBonusPlugCode')),
  at(
    'notices/assigned.notification.ts',
    define('NotificationDef', 'AssignedNotificationDef'),
  ),
  at(
    'notices/assigned.ncode.ts',
    code('NotificationCode', 'AssignedNotificationCode'),
  ),
  at('notices/assigned.view.ts', 'export class AssignedView {}\n'),
];

/** `BASE` плюс файлы; файл с тем же путём заменяет файл базы. */
const plus = (...extra: UiNamesSource[]): UiNamesSource[] => {
  const byPath = new Map(BASE.map((f) => [f.path, f]));
  for (const f of extra) byPath.set(f.path, f);
  return [...byPath.values()];
};

const without = (...paths: string[]) =>
  BASE.filter((f) => !paths.includes(f.path.slice(MOD.length + 1)));

const run = (files: readonly UiNamesSource[], layout: UiNamesLayout = LAYOUT) =>
  new UiFileNames(layout).check(files);

/** Строки нарушений целиком: `<файл> <текст>`. */
const lines = (files: readonly UiNamesSource[]) =>
  run(files).map((v) => `${v.file} ${v.text}`);

describe('UiFileNames (NM-01) — модуль одной папкой', () => {
  it('корень, папка экрана со сторис другого имени и папка уведомлений — нарушений нет', () => {
    expect(run(BASE)).toEqual([]);
  });

  it('хвостовой «/» каталога модуля не меняет результат', () => {
    expect(run(BASE, { module: `${MOD}/` })).toEqual([]);
  });

  it('фикстуры и тесты глубже первого уровня — не нарушение', () => {
    const files = plus(
      at('list/fixtures/task.fixture.ts', plain),
      at('list/fixtures/task.test-kit.ts', plain),
      at('testing/e2e/flow.browser.test.ts', test),
    );

    expect(run(files)).toEqual([]);
  });
});

describe('UiFileNames (NM-01) — модуль одной папкой: корень', () => {
  it('нет «.ui-module» — одна строка на каталог', () => {
    expect(lines(without('tasks.ui-module.ts'))).toEqual([
      `${MOD} NM-01 место: в корне модуля нет описания — ожидается ${MOD}/<m>.ui-module.ts`,
    ]);
  });

  it('описание вне каталога модуля описанием модуля не считается', () => {
    const outside = file(
      'lib/other-module/other.ui-module.ts',
      define('UiModuleDef', 'OtherUiModuleDef'),
    );

    expect(lines([...without('tasks.ui-module.ts'), outside])).toEqual([
      `${MOD} NM-01 место: в корне модуля нет описания — ожидается ${MOD}/<m>.ui-module.ts`,
    ]);
  });

  it('«.ui-module» только в папке — одна строка, с путём в корне', () => {
    const files = [
      ...without('tasks.ui-module.ts'),
      at('list/tasks.ui-module.ts', manifest.text),
    ];

    expect(lines(files)).toEqual([
      `${MOD}/list/tasks.ui-module.ts NM-01 место: «.ui-module» лежит в папке «list» — ожидается в корне модуля: ${MOD}/tasks.ui-module.ts`,
    ]);
  });

  it('второй «.ui-module» — строка на лишний файл', () => {
    const extra = at(
      'zeta.ui-module.ts',
      define('UiModuleDef', 'ZetaUiModuleDef'),
    );

    expect(lines(plus(extra))).toEqual([
      `${MOD}/zeta.ui-module.ts NM-01 место: второй «.ui-module» в корне модуля — описание одно: ${MOD}/tasks.ui-module.ts`,
    ]);
  });

  it.each([
    ['done.story.ts', define('StoryDef', 'DoneStoryDef')],
    ['done.screen.ts', define('ScreenDef', 'DoneScreenDef')],
    ['done.notification.ts', define('NotificationDef', 'DoneNotificationDef')],
    ['done.plug.ts', define('PlugDef', 'DonePlugDef')],
  ])('«%s» в корне — ожидается в папке', (base, text) => {
    const suffix = base.split('.')[1];

    expect(lines(plus(at(base, text)))).toEqual([
      `${MOD}/${base} NM-01 место: «.${suffix}» лежит в корне модуля — ожидается ${MOD}/<папка>/${base}`,
    ]);
  });

  it.each([
    ['done.scode.ts', code('ScreenCode', 'DoneScreenCode'), 'screen.ts'],
    [
      'done.ncode.ts',
      code('NotificationCode', 'DoneNotificationCode'),
      'notification.ts',
    ],
    ['done.pcode.ts', code('PlugCode', 'DonePlugCode'), 'plug.ts'],
    [
      'done.view.ts',
      'export class DoneView {}\n',
      'screen.ts или done.notification.ts',
    ],
  ])('«%s» в корне — ожидается в папке рядом с парой', (base, text, pair) => {
    const suffix = base.split('.')[1];

    expect(lines(plus(at(base, text)))).toEqual([
      `${MOD}/${base} NM-01 место: «.${suffix}» лежит в корне модуля — ожидается ${MOD}/<папка>/${base} рядом с done.${pair}`,
    ]);
  });
});

describe('UiFileNames (NM-01) — модуль одной папкой: папка первого уровня', () => {
  it('«.ui-module» в папке при описании в корне — нарушение места', () => {
    const extra = at(
      'list/list.ui-module.ts',
      define('UiModuleDef', 'ListUiModuleDef'),
    );

    expect(lines(plus(extra))).toEqual([
      `${MOD}/list/list.ui-module.ts NM-01 место: «.ui-module» лежит в папке «list» — ожидается в корне модуля: ${MOD}/list.ui-module.ts`,
    ]);
  });

  it('«.views» в папке — реестр ожидается в корне', () => {
    const extra = at('list/list.views.ts', 'export const listViews = {};\n');

    expect(lines(plus(extra))).toEqual([
      `${MOD}/list/list.views.ts NM-01 место: «.views» лежит в папке «list» — ожидается в корне модуля: ${MOD}/list.views.ts`,
    ]);
  });

  it.each([
    ['done.scode.ts', code('ScreenCode', 'DoneScreenCode'), 'screen.ts'],
    [
      'done.ncode.ts',
      code('NotificationCode', 'DoneNotificationCode'),
      'notification.ts',
    ],
    ['done.pcode.ts', code('PlugCode', 'DonePlugCode'), 'plug.ts'],
    ['done.view.ts', 'export class DoneView {}\n', 'screen.ts'],
  ])('«%s» без пары в папке — названа ожидаемая пара', (base, text, pair) => {
    const found = lines(plus(at(`list/${base}`, text)));

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(
      `без пары в той же папке — ожидается ${MOD}/list/done.${pair}`,
    );
  });

  it('пара «.view» — экран или уведомление', () => {
    const extra = at('list/done.view.ts', 'export class DoneView {}\n');

    expect(lines(plus(extra))[0]).toEndWith(
      `${MOD}/list/done.screen.ts или .notification.ts`,
    );
  });

  it('код в другой папке, чем его экран, — без пары', () => {
    const files = [
      ...without('list/task-list.scode.ts'),
      at(
        'notices/task-list.scode.ts',
        code('ScreenCode', 'TaskListScreenCode'),
      ),
    ];

    expect(lines(files)).toEqual([
      `${MOD}/notices/task-list.scode.ts NM-01 место: «.scode» без пары в той же папке — ожидается ${MOD}/notices/task-list.screen.ts`,
    ]);
  });
});

describe('UiFileNames (NM-01) — модуль одной папкой: глубже и везде', () => {
  it('файл глубже первого уровня — нарушение', () => {
    expect(lines(plus(at('list/parts/rows.ts', plain)))).toEqual([
      `${MOD}/list/parts/rows.ts NM-01 место: папка глубже одного уровня — ожидается ${MOD}/list/rows.ts`,
    ]);
  });

  it.each([
    ['extra.ui-module.ts', define('UiModuleDef', 'ExtraUiModuleDef')],
    ['extra.views.ts', 'export const extraViews = {};\n'],
  ])('«%s» глубже первого уровня — ожидается сразу в корне', (base, text) => {
    expect(lines(plus(at(`list/parts/${base}`, text)))).toEqual([
      `${MOD}/list/parts/${base} NM-01 место: папка глубже одного уровня — ожидается ${MOD}/${base}`,
    ]);
  });

  it.each([
    ['set', 'набор UI продукта', define('UiSetDef', 'ShopSetDef')],
    ['ui-app', 'вид оболочки', define('UiAppDef', 'ShopUiAppDef')],
    ['graph', 'вид оболочки', 'export const ShopGraph = {};\n'],
    ['arch', 'вид оболочки', 'export const ShopArch = {};\n'],
    ['routes', 'вид оболочки', 'export const shopRoutes = {};\n'],
    ['placements', 'вид оболочки', 'export const shopPlacements = {};\n'],
    ['wire', 'вид оболочки', 'export const shopWire = {};\n'],
  ])(
    '«.%s» не лежит в пакете модуля — ни в корне, ни в папке',
    (suffix, what, text) => {
      for (const path of [`shop.${suffix}.ts`, `list/shop.${suffix}.ts`]) {
        expect(lines(plus(at(path, text)))).toEqual([
          `${MOD}/${path} NM-01 место: «.${suffix}» — ${what}, в модуле не лежит — ожидается вне ${MOD}`,
        ]);
      }
    },
  );
});

describe('UiFileNames (NM-01) — модуль одной папкой: общие проверки', () => {
  const kinds = (extra: UiNamesSource) =>
    run(plus(extra)).map((v) => v.text.slice(0, v.text.indexOf(':')));

  it('суффикс не того вида', () => {
    const extra = at(
      'list/done.story.ts',
      define('ScreenDef', 'DoneScreenDef'),
    );

    expect(kinds(extra)).toEqual(['NM-01 суффикс']);
  });

  it('имя объявления не от имени файла', () => {
    const extra = at(
      'list/done.screen.ts',
      define('ScreenDef', 'ReadyScreenDef'),
    );

    expect(kinds(extra)).toEqual(['NM-01 имя']);
  });

  it('два вида в файле', () => {
    const extra = at(
      'list/done.screen.ts',
      define('ScreenDef', 'DoneScreenDef') + define('StoryDef', 'DoneStoryDef'),
    );

    expect(kinds(extra)).toEqual(['NM-01 вид файла']);
  });

  it('тест без файла рядом', () => {
    expect(kinds(at('list/gone.test.ts', test))).toEqual(['NM-01 тест']);
  });

  it('пустой каталог модуля — одна строка зоны', () => {
    expect(run([])).toEqual([
      {
        file: MOD,
        line: 1,
        text: `NM-01 зона: в «${MOD}» нет файлов — путь устарел?`,
      },
    ]);
  });

  it('«tests»: тест без файла рядом в дополнительном каталоге', () => {
    const files = plus(
      file('acceptance/run.ts', plain),
      file('acceptance/support/gone.test.ts', test),
    );

    expect(
      run(files, { module: MOD, tests: ['acceptance'] }).map((v) => v.file),
    ).toEqual(['acceptance/support/gone.test.ts']);
  });
});

describe('UiFileNames (NM-01) — модуль одной папкой: конфигурация', () => {
  it('«{m}» в module — исключение конструктора', () => {
    expect(() => new UiFileNames({ module: 'src/{m}-ui' })).toThrow(
      '«src/{m}-ui» — {m} в module не нужен: каталог один',
    );
  });

  it('обе формы вместе — отказ типов', () => {
    const tree = { ui: 'src/ui', logic: 'src/{m}', channels: [] };
    // @ts-expect-error — `module` не сочетается с полями прежней раскладки
    const both: UiNamesLayout = { ...tree, module: MOD };

    expect(both).toHaveProperty('module');
  });
});

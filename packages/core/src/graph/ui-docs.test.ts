import { describe, expect, test } from 'bun:test';
import { StateDocs } from 'dmg-core/graph';
import { ExampleDialogArch } from 'dmg-ui/example';
import { ExampleUiState } from '../../testing/ui-docs.fixture';

/** Файлы учебного набора: домен, три UI-модуля и по файлу на сторис, экран, уведомление. */
const EXPECTED_PATHS = [
  'index.md',
  'events.md',
  'errors.md',
  'example/todo/index.md',
  'example/todo/task.md',
  'example/todo/assignTask.md',
  'example/todo/completeTask.md',
  'example/todo/completeTasks.md',
  'example/todo/createTask.md',
  'example/todo/getTask.md',
  'example/todo/getTaskAssignee.md',
  'example/todo/listAssignedTasks.md',
  'example/todo/listTasks.md',
  'example/users/index.md',
  'example/users/user.md',
  'example/users/getUser.md',
  'example/users/removeUser.md',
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

const text = (files: Map<string, string>, path: string): string => {
  const found = files.get(path);
  if (found === undefined) throw new Error(`Нет файла ${path}`);
  return found;
};

describe('Раскладка видов ядра UI на учебном наборе', () => {
  const files = new ExampleUiState().files();

  test('набор путей: файлы домена, модули, сторис, экраны и уведомления', () => {
    expect([...files.keys()].sort()).toEqual(EXPECTED_PATHS);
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

  test('действия — строки таблицы в файле экрана с якорем по id', () => {
    expect(list).toContain('<a id="exampleUi/todo/taskList/create"></a>');
    expect(list).toContain('<a id="exampleUi/todo/taskList/open"></a>');
  });

  test('строка действия: «Вызывает UC» со ссылкой на файл UC', () => {
    const row = list
      .split('\n')
      .find((line) => line.includes('exampleUi/todo/taskList/create"'));

    expect(row).toContain('Вызывает UC');
    expect(row).toContain('(../../example/todo/createTask.md)');
  });

  test('строка действия: «Ведёт на экран» со ссылкой на файл целевого экрана', () => {
    const row = list
      .split('\n')
      .find((line) => line.includes('exampleUi/todo/taskList/open"'));

    expect(row).toContain('Ведёт на экран');
    expect(row).toContain('(taskCard.md)');
  });

  test('перехваченная ошибка с полем и «Включает» от сторис — в файле экрана', () => {
    expect(list).toContain('(field: title)');
    expect(list).toContain('#### Включает');
    expect(list).toContain('(finishTasks.md)');
  });

  test('раздела экрана нет: нет «Вход» и «Переходы»', () => {
    expect(list).not.toMatch(/^## (Вход|Переходы)$/m);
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
});

import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import {
  exampleCodes,
  TASK_B,
  TaskCardScreenDef,
  TaskListScreenCode,
  type TaskListScreenDef,
} from 'dmg-ui/example';
import * as v from 'valibot';
import {
  RuntimeKit,
  requestTrace,
  testRenderContext,
} from '../../testing/ui-runtime.fixture';
import { ScreenDef } from '../manifest/screen-def';
import { ScreenCode } from '../screen/screen-code';
import type { ActionSteps } from '../screen/screen-code.types';
import { ScreenUnit } from './screen-unit';

// Действие строки (D-UI-129) — вид и исполнение: `taskList.open` примера и
// локальный экран с путём через необязательного родителя.

type List = typeof TaskListScreenDef;

const trace = requestTrace('r-row');
const NOT_LISTED = testUuid(9);

/** Код списка, который записывает вход шага `open`. */
class OpenSpy extends TaskListScreenCode {
  readonly inputs: unknown[] = [];
  override readonly actions: Partial<ActionSteps<List>> = {
    ...new TaskListScreenCode().actions,
    open: {
      done: ({ input }) => {
        this.inputs.push(input);
        return TaskCardScreenDef.at(input);
      },
    },
  };
}

describe('действие строки — вид экземпляра на примере taskList.open', () => {
  test('у действия без row ключа rows в виде нет', async () => {
    const view = (await new RuntimeKit().openList()).view();

    for (const name of ['create', 'next', 'close']) {
      const action = view.actions.find((item) => item.name === name);
      expect(action).toBeDefined();
      expect(action).not.toHaveProperty('rows');
    }
  });
});

describe('действие строки — исполнение', () => {
  test('вход — ключ показанной строки: done получает { taskId }, переход на экран ребёнка', async () => {
    const spy = new OpenSpy();
    const list = await new RuntimeKit(exampleCodes({ list: spy })).openList();

    const outcome = await list.act({
      action: 'open',
      input: { taskId: TASK_B },
      revision: 1,
      trace,
    });

    expect(spy.inputs).toEqual([{ taskId: TASK_B }]);
    expect(outcome).toMatchObject({
      kind: 'moved',
      address: { params: { taskId: TASK_B } },
    });
  });

  test('ключа нет среди строк данных — rejected «Строки нет в списке», done не вызван', async () => {
    const spy = new OpenSpy();
    const list = await new RuntimeKit(exampleCodes({ list: spy })).openList();

    const outcome = await list.act({
      action: 'open',
      input: { taskId: NOT_LISTED },
      revision: 1,
      trace,
    });

    expect(outcome).toEqual({
      kind: 'rejected',
      issues: [{ field: 'taskId', text: 'Строки нет в списке' }],
    });
    expect(spy.inputs).toEqual([]);
  });
});

/** Данные доски: список строк под необязательным родителем — путь `course.moduleRows`. */
const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Строки списка по вложенному пути.',
  reads: [],
  data: v.object({
    course: v.optional(
      v.object({
        moduleRows: v.array(
          v.object({
            id: v.pipe(v.string(), v.description('Ключ строки')),
            title: v.pipe(v.string(), v.description('Подпись строки')),
          }),
        ),
      }),
    ),
  }),
  actions: {
    pick: {
      label: 'Выбрать модуль',
      description: 'Действие строки по вложенному пути.',
      input: v.object({
        moduleId: v.pipe(v.string(), v.description('Модуль')),
      }),
      row: { list: 'course.moduleRows', key: 'id', label: 'title' },
    },
  },
});

type Board = typeof BoardScreenDef;
type BoardData = v.InferOutput<Board['data']>;

class BoardCode extends ScreenCode<Board> {
  override readonly actions: Partial<ActionSteps<Board>> = {
    pick: { done: () => BoardScreenDef.at({}) },
  };

  override async load(): Promise<Result<BoardData, DomainError>> {
    return ok({});
  }
}

/** Вид действия `pick` для данных доски. */
const pickOf = (data: BoardData) => {
  const unit = new ScreenUnit(BoardScreenDef, new BoardCode());
  const { actions } = unit.present(
    { params: {}, data, state: undefined },
    testRenderContext,
  );
  const pick = actions.find((action) => action.name === 'pick');
  if (pick === undefined) throw new Error('действия pick в виде нет');
  return pick;
};

describe('действие строки — путь списка', () => {
  test('список по вложенному пути через необязательного родителя — строки по порядку', () => {
    const pick = pickOf({
      course: {
        moduleRows: [
          { id: 'm2', title: 'Синтаксис' },
          { id: 'm1', title: 'Функции' },
        ],
      },
    });

    expect(pick.rows).toEqual([
      { value: 'm2', label: 'Синтаксис' },
      { value: 'm1', label: 'Функции' },
    ]);
  });

  test('родителя пути в данных нет — rows: [], а не отказ и не бросок', () => {
    expect(pickOf({}).rows).toEqual([]);
  });
});

// Выбор из списка (D-UI-159): смысл строки у `RowSpec` — отмеченная строка,
// полное описание и множественный выбор; канал берёт его из вида.
const CityScreenDef = ScreenDef.define({
  name: 'city',
  label: 'Город',
  description: 'Выбор города с отметкой текущего.',
  reads: [],
  data: v.object({
    cities: v.array(
      v.object({
        zone: v.pipe(v.string(), v.description('Зона')),
        city: v.pipe(v.string(), v.description('Город')),
        line: v.pipe(v.string(), v.description('Строка списка')),
        current: v.pipe(v.boolean(), v.description('Зона человека')),
      }),
    ),
    tags: v.optional(
      v.array(
        v.object({
          zone: v.pipe(v.string(), v.description('Зона')),
          city: v.pipe(v.string(), v.description('Город')),
        }),
      ),
    ),
  }),
  actions: {
    pick: {
      label: 'Выбрать город',
      description: 'Одиночный выбор с отметкой.',
      input: v.object({ zone: v.pipe(v.string(), v.description('Зона')) }),
      row: {
        list: 'cities',
        key: 'zone',
        label: 'city',
        line: 'line',
        chosen: 'current',
      },
    },
    tag: {
      label: 'Отметить',
      description: 'Множественный выбор.',
      input: v.object({ zone: v.pipe(v.string(), v.description('Зона')) }),
      row: { list: 'tags', key: 'zone', label: 'city', many: true },
    },
  },
});

type City = typeof CityScreenDef;
type CityData = v.InferOutput<City['data']>;

class CityCode extends ScreenCode<City> {
  override readonly actions: Partial<ActionSteps<City>> = {
    pick: { done: () => CityScreenDef.at({}) },
    tag: { done: () => CityScreenDef.at({}) },
  };

  override async load(): Promise<Result<CityData, DomainError>> {
    return ok({ cities: [] });
  }
}

/** Вид действия `name` экрана городов для данных. */
const cityAction = (name: string, data: CityData) => {
  const unit = new ScreenUnit(CityScreenDef, new CityCode());
  const { actions } = unit.present(
    { params: {}, data, state: undefined },
    testRenderContext,
  );
  const found = actions.find((action) => action.name === name);
  if (found === undefined) throw new Error(`действия ${name} в виде нет`);
  return found;
};

describe('действие строки — выбор из списка (D-UI-159)', () => {
  test('line и chosen — из полей элемента; у одиночного выбора many нет', () => {
    const pick = cityAction('pick', {
      cities: [
        {
          zone: 'Asia/Oral',
          city: 'Уральск',
          line: 'Уральск (UTC+5)',
          current: true,
        },
        {
          zone: 'Asia/Aqtau',
          city: 'Актау',
          line: 'Актау (UTC+5)',
          current: false,
        },
      ],
    });

    expect(pick.rows).toEqual([
      {
        value: 'Asia/Oral',
        label: 'Уральск',
        line: 'Уральск (UTC+5)',
        chosen: true,
      },
      {
        value: 'Asia/Aqtau',
        label: 'Актау',
        line: 'Актау (UTC+5)',
        chosen: false,
      },
    ]);
    expect(pick).not.toHaveProperty('many');
  });

  test('many: true — признак в виде действия; без line и chosen — строки прежние', () => {
    const tag = cityAction('tag', {
      cities: [],
      tags: [{ zone: 'a', city: 'Первая' }],
    });

    expect(tag.many).toBe(true);
    expect(tag.rows).toEqual([{ value: 'a', label: 'Первая' }]);
  });
});

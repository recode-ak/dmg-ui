import { F } from 'dmg-core';
import {
  CompleteTasksUcDef,
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ListTasksUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import { type AnyScreenDef, fieldShow, ScreenDef } from 'dmg-ui';
import * as v from 'valibot';
import { TaskCardScreenDef } from '../finish-tasks/task-card.screen';
import {
  exampleTask,
  listRow,
  TASK_A,
  TASK_B,
  taskListRow,
  taskRow,
} from './example-tasks';
import {
  DUE_ON_SCHEMA,
  EFFORT_SCHEMA,
  LABELS_SCHEMA,
  PRIORITY_SCHEMA,
  REASON_SCHEMA,
  REMIND_ME_SCHEMA,
  TITLE_SCHEMA,
} from './task-form';

// Взаимные thunk `to` аннотированы: без типа возврата TS выводит `any` для
// обоих экранов (TS7022, цикл вывода).

/**
 * Список задач вызывающего по страницам: у задачи — пара действий строки
 * «открыть» и «выполнить» над одним списком (`open`, `complete`), выбор задач (состояние и локальное действие), выполнение
 * выбранных с подтверждением и заметкой (успех и `caught` — D-UI-175),
 * создание — основное действие, выходы сторис, перечитывание по своим
 * событиям.
 */
export const TaskListScreenDef = ScreenDef.define({
  name: 'taskList',
  label: 'Мои задачи',
  description: 'Список задач вызывающего с выбором для выполнения.',
  hint: 'Отметь задачи и выполни их разом или открой одну',
  params: v.strictObject({
    page: v.pipe(
      v.number(),
      v.integer(),
      v.minValue(0),
      v.description('Номер страницы списка, с нуля'),
    ),
  }),
  reads: [ListTasksUcDef],
  data: v.object({
    tasks: v.pipe(v.array(taskListRow), v.description('Задачи страницы')),
    owned: v.pipe(
      v.array(taskRow),
      v.description(
        'Все неархивные задачи вызывающего — контекст предела открытых',
      ),
    ),
    hasMore: v.pipe(v.boolean(), v.description('Есть следующая страница')),
    hasPrev: v.pipe(v.boolean(), v.description('Есть предыдущая страница')),
  }),
  state: v.strictObject({
    selected: v.pipe(
      v.array(F.uuid('выбранной задачи')),
      v.description('Выбранные задачи'),
    ),
  }),
  actions: {
    open: {
      label: 'Открыть задачу',
      description: 'Карточка задачи из строки списка.',
      input: v.object({ taskId: F.uuid('задачи') }),
      row: { list: 'tasks', key: 'uuid', label: 'title' },
      to: (): readonly AnyScreenDef[] => [TaskCardScreenDef],
    },
    complete: {
      label: '✅ Выполнить',
      description: 'Отмечает задачу строки выполненной, не открывая её.',
      input: v.object({ taskId: F.uuid('задачи') }),
      row: { list: 'tasks', key: 'uuid', label: 'completeLabel' },
      uc: CompleteTaskUcDef,
    },
    create: {
      label: 'Создать задачу',
      description: 'Новая задача в списке.',
      visible: true,
      input: v.object({ title: TITLE_SCHEMA }),
      uc: CreateTaskUcDef,
    },
    plan: {
      label: 'Запланировать',
      description: 'Новая задача с приоритетом, метками и сроком.',
      visible: true,
      input: v.object({
        title: TITLE_SCHEMA,
        priority: PRIORITY_SCHEMA,
        reason: REASON_SCHEMA,
        labels: LABELS_SCHEMA,
        dueOn: DUE_ON_SCHEMA,
        effort: EFFORT_SCHEMA,
        remindMe: REMIND_ME_SCHEMA,
      }),
      uc: CreateTaskUcDef,
    },
    completeSelected: {
      label: 'Выполнить выбранные',
      description: 'Отмечает выбранные открытые задачи выполненными.',
      uc: CompleteTasksUcDef,
      confirm: {
        label: 'Выполнить выбранные задачи?',
        description: 'Выполненную задачу нельзя вернуть в работу.',
      },
    },
    jumpTo: {
      label: 'К части',
      description: 'Переход к части списка по её номеру.',
      hint: 'Укажи номер части списка, чтобы не листать по одной',
      input: v.object({
        part: F.meaning(
          v.pipe(
            v.number('Введи номер части'),
            v.integer(),
            v.minValue(1, 'Части начинаются с первой'),
            v.maxValue(99, 'Не больше 99'),
            v.description('Номер части списка, с первой'),
            fieldShow({ example: true }),
          ),
          { label: 'Часть', hint: 'Номер части списка, с первой', example: 2 },
        ),
      }),
    },
    next: {
      label: 'Дальше',
      description: 'Следующая часть списка.',
    },
    // D-UI-108: подпись не «Назад» — так называется автокнопка пути.
    prev: {
      label: 'Предыдущая страница',
      description: 'Предыдущая часть списка.',
    },
    close: {
      label: 'Закрыть',
      description: 'Закончить работу со списком.',
    },
  },
  locals: {
    toggle: {
      label: 'Отметить задачу',
      description: 'Добавляет задачу в выбор или убирает из него.',
      input: v.object({ taskId: F.uuid('задачи') }),
    },
  },
  primary: 'create',
  exits: {
    created: {
      label: 'Задача создана',
      description: 'Создание задачи завершило сторис.',
      data: v.object({ taskId: F.uuid('задачи') }),
    },
    closed: {
      label: 'Список закрыт',
      description: 'Пользователь закрыл список.',
    },
  },
  notes: {
    completed: {
      label: 'Выполнено задач: {count}.',
      description: 'Выбранные задачи выполнены, список остаётся на месте.',
      data: v.object({
        count: v.pipe(
          v.number(),
          v.integer(),
          v.minValue(1),
          v.description('Сколько задач выполнено'),
        ),
      }),
    },
    alreadyDone: {
      label: 'Часть выбранных задач уже выполнена — список обновлён.',
      description:
        'Выбранную задачу выполнили раньше: список перечитан, выбор можно повторить.',
    },
  },
  refresh: [
    { event: TaskEvents.created, subject: 'ownerId' },
    { event: TaskEvents.completed, subject: 'ownerId' },
  ],
  catches: [
    { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
    TaskErrors.ALREADY_DONE,
  ],
  examples: {
    empty: {
      label: 'Пустой список',
      description: 'Задач ещё нет.',
      params: { page: 0 },
      data: { tasks: [], owned: [], hasMore: false, hasPrev: false },
      state: { selected: [] },
    },
    full: {
      label: 'Список с выбором',
      description: 'Две задачи, одна выбрана, есть следующая страница.',
      params: { page: 0 },
      data: {
        tasks: [
          listRow(exampleTask(TASK_A, 'Хлеб', 'open')),
          listRow(exampleTask(TASK_B, 'Молоко', 'done')),
        ],
        owned: [
          exampleTask(TASK_A, 'Хлеб', 'open'),
          exampleTask(TASK_B, 'Молоко', 'done'),
        ],
        hasMore: true,
        hasPrev: false,
      },
      state: { selected: [TASK_A] },
    },
  },
});

import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import { TASK_A, TaskListScreenDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { ScreenDef } from './screen-def';

const { created, closed } = TaskListScreenDef.exits;

describe('ScreenExit', () => {
  test('with() по схеме — значение выхода с именем и данными', () => {
    expect(created.with({ taskId: TASK_A })).toEqual({
      exit: 'created',
      data: { taskId: TASK_A },
    });
  });

  test('данные не по схеме — бросок с именем выхода', () => {
    expect(() => created.with({ taskId: 'не-uuid' })).toThrow('created');
  });

  test('выход без схемы данных — значение без данных', () => {
    expect(closed.with()).toEqual({ exit: 'closed' });
  });

  test('выход ссылается на свой экран', () => {
    expect(created.screen).toBe(TaskListScreenDef);
  });
});

describe('ScreenExit — заметка выхода', () => {
  const MenuScreenDef = ScreenDef.define({
    name: 'menuExit',
    label: 'Экран с выходами',
    description: 'Выход с заметкой и выход-навигация.',
    reads: [],
    data: v.object({}),
    exits: {
      done: { label: 'Готово', description: 'Работа окончена.' },
      menu: { label: 'В меню', description: 'Открываю меню.', note: false },
      quit: { label: 'Вышел' },
    },
  });
  const { done, menu, quit } = MenuScreenDef.exits;

  test('по умолчанию заметка есть; note: false — канал её не показывает', () => {
    expect({ done: done.note, menu: menu.note }).toEqual({
      done: true,
      menu: false,
    });
  });

  test('в нормализованной форме ключ note — только у выхода без заметки', () => {
    expect(done.normalize()).not.toHaveProperty('note');
    expect(menu.normalize()).toMatchObject({ name: 'menu', note: false });
  });

  test('выход без описания — второй строки нет: ни в выходе, ни в нормализованной форме (R-61)', () => {
    expect(quit.description).toBeUndefined();
    expect(quit.normalize()).not.toHaveProperty('description');
    expect(done.normalize()).toMatchObject({ description: 'Работа окончена.' });
  });
});

describe('ScreenExit — текст броска без значения закрытого поля (ERR-07)', () => {
  const SecretScreenDef = ScreenDef.define({
    name: 'secretExit',
    label: 'Экран с секретом в выходе',
    description: 'Выход несёт код и имя.',
    reads: [],
    data: v.object({}),
    exits: {
      done: {
        label: 'Готово',
        description: 'Код принят.',
        data: v.object({
          code: v.pipe(F.secret(v.string()), v.regex(/^[A-Z]{4}$/)),
          name: v.string(),
        }),
      },
    },
  });
  const { done } = SecretScreenDef.exits;

  test('значение F.secret в бросок не попадает, текст — нейтральный с полем', () => {
    expect(() => done.with({ code: 'tajna-42', name: 'Иван' })).toThrow(
      'Выход secretExit.done: данные не по схеме — code: Значение не подходит (regex)',
    );
    expect(() => done.with({ code: 'tajna-42', name: 'Иван' })).not.toThrow(
      'tajna-42',
    );
  });

  test('метка F.secret в хвосте pipe — значение в бросок не попадает (DEBT-10 dmg-core)', () => {
    const TailScreenDef = ScreenDef.define({
      name: 'tailExit',
      label: 'Экран с меткой в хвосте',
      description: 'Выход несёт код с меткой после проверки.',
      reads: [],
      data: v.object({}),
      exits: {
        done: {
          label: 'Готово',
          description: 'Код принят.',
          data: v.object({
            code: v.pipe(
              v.string(),
              v.trim(),
              F.secret(v.pipe(v.string(), v.regex(/^[A-Z]{4}$/))),
            ),
          }),
        },
      },
    });

    expect(() =>
      TailScreenDef.exits.done.with({ code: 'tajna-42' }),
    ).not.toThrow('tajna-42');
  });

  test('открытое поле — текст valibot и поле', () => {
    expect(() => done.with({ code: 'ABCD', name: 7 })).toThrow(
      /данные не по схеме — name: Invalid type/,
    );
  });
});

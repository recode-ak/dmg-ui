import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { Address } from './address';
import { ExitAddress } from './exit-address';

// Цель исхода по данным выхода: экран статичен, параметры адреса собираются
// из `data` выхода по путям `from`. Нет поля или параметры не по схеме —
// адреса нет (канал уходит назад), без броска.

const card = UiScene.screen('card', {
  params: v.strictObject({ taskId: v.string(), tab: v.optional(v.string()) }),
});

describe('ScreenDef.atExit', () => {
  test('цель — сам экран, пути — как объявлены', () => {
    const target = card.atExit({ taskId: 'task.id' });

    expect(target).toBeInstanceOf(ExitAddress);
    expect(target.screen).toBe(card);
    expect(target.from).toEqual({ taskId: 'task.id' });
  });
});

describe('ExitAddress.address', () => {
  test('параметры из данных выхода по путям — адрес экрана', () => {
    const address = card
      .atExit({ taskId: 'task.id', tab: 'tab' })
      .address({ task: { id: 't-15' }, tab: 'history' });

    expect(address).toBeInstanceOf(Address);
    expect(address?.screen).toBe(card);
    expect(address?.params as unknown).toEqual({
      taskId: 't-15',
      tab: 'history',
    });
  });

  test('нет поля необязательного параметра — адрес без него', () => {
    const address = card
      .atExit({ taskId: 'taskId', tab: 'tab' })
      .address({ taskId: 't-15' });

    expect(address?.params as unknown).toEqual({ taskId: 't-15' });
  });

  test('нет поля обязательного параметра — адреса нет', () => {
    expect(card.atExit({ taskId: 'task.id' }).address({})).toBeUndefined();
  });

  test('нет данных выхода — адреса нет', () => {
    expect(
      card.atExit({ taskId: 'taskId' }).address(undefined),
    ).toBeUndefined();
  });

  test('значение не по схеме параметров — адреса нет', () => {
    expect(
      card.atExit({ taskId: 'taskId' }).address({ taskId: 15 }),
    ).toBeUndefined();
  });

  test('родитель шага не объект — адреса нет, без броска', () => {
    expect(
      card.atExit({ taskId: 'task.id' }).address({ task: 'нет' }),
    ).toBeUndefined();
  });
});

import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { ScreenDef } from './screen-def';

// Действие вместо возврата по пути: признак `back: true` у действия.
// Нормализация несёт ключ только у помеченного; форму (одно на экран, без
// строки, ввода и не основное) держит правило графа UI-48, сочетание со
// ссылкой — бросок конструктора (`screen-def.link.test.ts`).

const CardScreenDef = ScreenDef.define({
  name: 'card',
  label: 'Карточка',
  description: 'Карточка с возвратом к списку.',
  reads: [],
  data: v.object({}),
  actions: {
    toList: {
      label: 'К списку',
      description: 'Возвращает к списку.',
      back: true,
    },
    stay: { label: 'Остаться', description: 'Остаётся на экране.' },
  },
});

describe('ScreenDef — действие вместо возврата по пути в манифесте', () => {
  test('ScreenAction.back — true у помеченного; у прочих undefined', () => {
    expect(CardScreenDef.actions.toList.back).toBe(true);
    expect(CardScreenDef.actions.stay.back).toBeUndefined();
  });

  test('нормализация помеченного несёт back: true; без признака ключа нет', () => {
    const [toList, stay] = CardScreenDef.normalize().actions;

    expect(toList).toEqual({
      name: 'toList',
      label: 'К списку',
      description: 'Возвращает к списку.',
      visible: false,
      input: undefined,
      uc: undefined,
      to: [],
      confirm: undefined,
      back: true,
    });
    expect(stay).not.toHaveProperty('back');
  });
});

import { describe, expect, test } from 'bun:test';
import { CompleteTaskUcDef, CreateTaskUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { ActionSpec, ScreenSpec } from '../../manifest/screen-def';

// UI-48: действие вместо возврата по пути — одно на экран, одно нажатие без
// ввода (без строки, входа и полей) и не основное; тексты — в rules.md.
// Сочетание со ссылкой ловит конструктор Def.

const RULE = 'UI-48';
const SCREEN = 'miniUi/todo/a';
const ACTION = `${SCREEN}/toList`;

const described = <S extends v.GenericSchema>(schema: S) =>
  v.pipe(schema, v.description('Поле'));

/** Действие вместо возврата по пути с добавкой `extra`. */
const backAction = (extra: Partial<ActionSpec> = {}): ActionSpec => ({
  label: 'К списку',
  description: 'Возвращает к списку.',
  back: true,
  ...extra,
});

/** Строки UI-48 экрана `a`. */
const lines = (over: Partial<ScreenSpec>) =>
  new UiScene({ screens: [UiScene.screen('a', over)] }).report().rule(RULE);

describe('UI-48: действие вместо возврата по пути — одно на экран', () => {
  test('без нарушений: одно действие с back', () => {
    expect(
      lines({
        actions: {
          toList: backAction(),
          stay: { label: 'Остаться', description: 'Остаётся.' },
        },
      }),
    ).toEqual([]);
  });

  test('нарушение: два действия с back — с именами', () => {
    expect(
      lines({ actions: { toList: backAction(), close: backAction() } }),
    ).toEqual([
      `${RULE}: экран ${SCREEN}: действий вместо «Назад» больше одного: close, toList`,
    ]);
  });
});

describe('UI-48: действие вместо возврата по пути — одно нажатие без ввода', () => {
  test('нарушение: с row — действие строки', () => {
    const data = v.object({
      tasks: v.array(
        v.object({
          uuid: described(v.string()),
          title: described(v.string()),
        }),
      ),
    });
    const extra = {
      input: v.object({ taskId: described(v.string()) }),
      row: { list: 'tasks', key: 'uuid', label: 'title' },
    };

    expect(lines({ data, actions: { toList: backAction(extra) } })).toEqual([
      `${RULE}: действие ${ACTION}: действие вместо «Назад» не может быть действием строки`,
    ]);
  });

  test('нарушение: с row и основное — одна строка, о строке', () => {
    const data = v.object({
      tasks: v.array(
        v.object({
          uuid: described(v.string()),
          title: described(v.string()),
        }),
      ),
    });
    const extra = {
      input: v.object({ taskId: described(v.string()) }),
      row: { list: 'tasks', key: 'uuid', label: 'title' },
    };

    expect(
      lines({
        data,
        primary: 'toList',
        actions: { toList: backAction(extra) },
      }),
    ).toEqual([
      `${RULE}: действие ${ACTION}: действие вместо «Назад» не может быть действием строки`,
    ]);
  });

  test.each<[string, Partial<ActionSpec>]>([
    ['input', { input: v.object({ title: described(v.string()) }) }],
    ['fields', { uc: CreateTaskUcDef, fields: 'all' }],
  ])('нарушение: с %s — ввод', (_key, extra) => {
    expect(lines({ actions: { toList: backAction(extra) } })).toEqual([
      `${RULE}: действие ${ACTION}: действие вместо «Назад» не может быть с вводом`,
    ]);
  });

  test('нарушение: основное действие', () => {
    expect(
      lines({ primary: 'toList', actions: { toList: backAction() } }),
    ).toEqual([
      `${RULE}: действие ${ACTION}: действие вместо «Назад» не может быть основным`,
    ]);
  });

  test.each<[string, Partial<ActionSpec>]>([
    ['confirm', { confirm: { label: 'Точно?', description: 'Проверка.' } }],
    ['uc', { uc: CompleteTaskUcDef }],
    ['to', { to: () => [] }],
  ])('без нарушений: с %s', (_key, extra) => {
    expect(lines({ actions: { toList: backAction(extra) } })).toEqual([]);
  });
});

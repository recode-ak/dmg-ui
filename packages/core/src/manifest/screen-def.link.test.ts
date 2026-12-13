import { describe, expect, test } from 'bun:test';
import { CompleteTaskUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { ScreenCode } from '../screen/screen-code';
import type { ActionSteps, AvailabilityFns } from '../screen/screen-code.types';
import { type ActionSpec, ScreenDef } from './screen-def';

// Действие-ссылка (D-UI-168): `link` — путь к строковому полю `data`.
// Нормализация несёт путь только у ссылки; сочетание с исполнением,
// переходом, входом, подтверждением или строками — бросок конструктора;
// шаг кода ссылке тип не задаёт.

const GroupScreenDef = ScreenDef.define({
  name: 'group',
  label: 'Группа',
  description: 'Карточка группы со ссылкой-приглашением.',
  reads: [],
  data: v.object({
    group: v.object({ invite: v.pipe(v.string(), v.description('Адрес')) }),
  }),
  actions: {
    join: {
      label: 'Войти в группу',
      description: 'Ссылка на приглашение группы.',
      hint: 'Откроется в браузере',
      link: 'group.invite',
    },
    stay: { label: 'Остаться', description: 'Остаётся на экране.' },
  },
});

type Group = typeof GroupScreenDef;

describe('ScreenDef — действие-ссылка в манифесте', () => {
  test('ScreenAction.link — путь из спеки; у прочих действий undefined', () => {
    expect(GroupScreenDef.actions.join.link).toBe('group.invite');
    expect(GroupScreenDef.actions.stay.link).toBeUndefined();
  });

  test('нормализация ссылки несёт link; без link ключа нет', () => {
    const [join, stay] = GroupScreenDef.normalize().actions;

    expect(join).toEqual({
      name: 'join',
      label: 'Войти в группу',
      description: 'Ссылка на приглашение группы.',
      visible: false,
      hint: 'Откроется в браузере',
      input: undefined,
      uc: undefined,
      to: [],
      confirm: undefined,
      link: 'group.invite',
    });
    expect(stay).not.toHaveProperty('link');
  });
});

describe('ScreenDef — ссылка с исполнением или битым путём — бросок конструктора', () => {
  const screenWith = (extra: Partial<ActionSpec>) =>
    ScreenDef.define({
      name: 'group',
      label: 'Группа',
      description: 'Ссылка с лишним ключом.',
      reads: [],
      data: v.object({ to: v.pipe(v.string(), v.description('Адрес')) }),
      actions: {
        join: {
          label: 'Войти',
          description: 'Ссылка.',
          link: 'to',
          ...extra,
        },
      },
    });

  test.each<[string, Partial<ActionSpec>]>([
    ['uc', { uc: CompleteTaskUcDef }],
    ['to', { to: () => [] }],
    ['input', { input: v.object({}) }],
    ['fields', { fields: 'all' }],
    ['confirm', { confirm: { label: 'Точно?', description: 'Проверка.' } }],
    ['row', { row: { list: 'items', key: 'id', label: 'title' } }],
    ['back', { back: true }],
  ])('link и %s — бросок с именами экрана и действия', (key, extra) => {
    const run = () => screenWith(extra);

    expect(run).toThrow(`Экран group, действие join: link и ${key}`);
  });

  test.each(['', 'a..b', '.a', 'a.'])(
    'путь link «%s» пустой или с пустым шагом — бросок с именами экрана и действия',
    (link) => {
      expect(() => screenWith({ link })).toThrow(
        `Экран group, действие join: путь link «${link}» пустой или с пустым шагом`,
      );
    },
  );

  test('link с visible и hint — без броска', () => {
    expect(() =>
      screenWith({ visible: true, hint: 'Подсказка' }),
    ).not.toThrow();
  });
});

describe('ScreenDef — шаг кода у ссылки не задаётся типом', () => {
  test('код экрана со ссылкой без шага ссылки компилируется', () => {
    class GroupCode extends ScreenCode<Group> {
      override readonly actions: Partial<ActionSteps<Group>> = {
        stay: { done: () => GroupScreenDef.at({}) },
      };
    }

    expect(new GroupCode().actions.stay).toBeDefined();
  });

  test('шаг у ссылки — ошибка типа; доступность у ссылки — можно', () => {
    const steps: Partial<ActionSteps<Group>> = {
      // @ts-expect-error — у действия-ссылки шага нет (D-UI-168)
      join: { done: () => GroupScreenDef.at({}) },
    };
    const availability: Partial<AvailabilityFns<Group>> = {
      join: () => ({ kind: 'hidden' }),
    };

    expect(Object.keys(steps)).toEqual(['join']);
    expect(Object.keys(availability)).toEqual(['join']);
  });
});

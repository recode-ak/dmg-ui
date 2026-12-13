import { describe, expect, test } from 'bun:test';
import { CompleteTasksUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { PlugDef } from './plug-def';
import { PlugShow } from './plug-show';
import { SocketDef } from './socket-def';

const SectionSocketDef = SocketDef.define({
  name: 'section',
  label: 'Раздел',
  description: 'Раздел сводки от другого модуля.',
  given: v.object({ userId: v.string() }),
  texts: {
    title: { label: 'Заголовок', description: 'Строка.', required: true },
    note: { label: 'Пометка', description: 'Необязательная строка.' },
    lines: { label: 'Строки', description: 'Сведения.', many: true },
  },
  variants: 'any',
});

const TakingSocketDef = SocketDef.define({
  name: 'case',
  label: 'Дело',
  description: 'Дело владельца.',
  given: v.object({ refs: v.string() }),
  take: v.object({ who: v.string() }),
  texts: {},
  variants: 'any',
});

const TasksPlugDef = PlugDef.define({
  name: 'tasksSection',
  label: 'Мои задачи',
  description: 'Открытые задачи владельца.',
  socket: SectionSocketDef,
  key: 'tasks',
  reads: [],
  data: v.object({ open: v.number(), late: v.optional(v.string()) }),
  texts: {
    title: 'Мои задачи',
    note: '{late}',
    lines: ['Открытых задач: {open}', 'Просрочена: {late}', '{late}'],
  },
  variants: {
    completeAll: {
      label: 'Выполнить все',
      description: 'Выполняет открытые задачи.',
      effect: 'Выполнит задач: {open}',
      uc: CompleteTasksUcDef,
    },
  },
});

describe('PlugShow', () => {
  test('тексты с подстановками: пустая строка списка выброшена, пустой одиночный — без ключа', () => {
    const show = PlugShow.of(TasksPlugDef, {
      given: { userId: 'u-1' },
      data: { open: 2 },
    });

    expect(show).toEqual({
      plug: 'tasksSection',
      key: 'tasks',
      texts: {
        title: 'Мои задачи',
        lines: ['Открытых задач: 2', 'Просрочена: '],
      },
      variants: [
        {
          action: 'tasksSection.completeAll',
          label: 'Выполнить все',
          effect: 'Выполнит задач: 2',
        },
      ],
      given: { userId: 'u-1' },
      data: { open: 2 },
    });
  });

  test('тексты — в порядке договора места, а не шаблонов вклада', () => {
    const plug = PlugDef.define({
      name: 'reversed',
      label: 'Наоборот',
      description: 'Шаблоны в обратном порядке.',
      socket: SectionSocketDef,
      key: 'reversed',
      reads: [],
      data: v.object({}),
      texts: { lines: ['Строка'], note: 'Пометка', title: 'Заголовок' },
      variants: {},
    });

    const show = PlugShow.of(plug, { given: { userId: 'u' }, data: {} });

    expect(Object.keys(show.texts)).toEqual(['title', 'note', 'lines']);
  });

  test('take места — в показе; без take у места ключа нет', () => {
    const plug = PlugDef.define({
      name: 'stream',
      label: 'Поток',
      description: 'Заявка в поток.',
      socket: TakingSocketDef,
      key: 'stream',
      reads: [],
      data: v.object({}),
      texts: {},
      variants: {},
    });

    expect(
      PlugShow.of(plug, { given: { refs: 'r' }, data: {}, take: { who: 'А' } }),
    ).toMatchObject({ take: { who: 'А' } });
    expect(
      PlugShow.of(TasksPlugDef, { given: { userId: 'u' }, data: { open: 0 } }),
    ).not.toHaveProperty('take');
  });

  test('схема показа по месту: тексты договора, given и take места', () => {
    const schema = PlugShow.schema(TakingSocketDef);
    const show = PlugShow.of(
      PlugDef.define({
        name: 'stream',
        label: 'Поток',
        description: 'Заявка в поток.',
        socket: TakingSocketDef,
        key: 'stream',
        reads: [],
        data: v.object({}),
        texts: {},
        variants: {},
      }),
      { given: { refs: 'r' }, data: {}, take: { who: 'А' } },
    );

    expect(v.safeParse(schema, show).success).toBe(true);
    expect(v.safeParse(schema, { ...show, take: {} }).success).toBe(false);
    expect(
      v.safeParse(PlugShow.schema(SectionSocketDef), {
        ...show,
        given: { userId: 'u' },
        texts: { lines: 'не список' },
      }).success,
    ).toBe(false);
  });
});

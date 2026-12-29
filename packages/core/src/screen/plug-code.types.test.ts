import { describe, expect, test } from 'bun:test';
import { err, ok } from 'dmg-core';
import { ListTasksUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import {
  DetailScreenDef,
  type MovesPlugDef,
  OtherSocketDef,
  SectionSocketDef,
  SummaryScreenDef,
  type TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import { PlugDef } from '../manifest/plug-def';
import type { PlugShowOf } from '../manifest/plug-show.types';
import { PlugCode } from './plug-code';
import type {
  PlugAnswer,
  PlugAvailabilityFns,
  PlugCommands,
  PlugGoes,
  PlugLoadContext,
  PlugLoaded,
} from './plug-code.types';
import type { PlugsPort } from './screen-code.types';

// Типы вклада (TST-10): ошибки — `@ts-expect-error`, их проверяет `tsc`
// гейта; тела тестов держат значения живыми.

type Tasks = typeof TasksPlugDef;

/** Вклад в место без `take`. */
const PlainPlugDef = PlugDef.define({
  name: 'plain',
  label: 'Простой',
  description: 'Вклад в место без take.',
  socket: OtherSocketDef,
  key: 'plain',
  reads: [ListTasksUcDef],
  data: v.object({ open: v.number() }),
  texts: {},
  variants: {},
});

/** Вклад с переходом без аннотации `to`: адрес типизирован экраном цели. */
const GoPlugDef = PlugDef.define({
  name: 'goes',
  label: 'Переход',
  description: 'Вклад с типизированным переходом.',
  socket: OtherSocketDef,
  key: 'goes',
  reads: [],
  data: v.object({ id: v.string() }),
  texts: {},
  variants: {
    open: {
      label: 'Открыть',
      description: 'Переход.',
      effect: 'откроет',
      to: () => [DetailScreenDef],
    },
  },
});

describe('Типы вклада', () => {
  test('PlugLoaded: take обязателен при take места, без take места — не нужен', () => {
    const withTake: PlugLoaded<Tasks> = {
      data: { open: 1, ids: ['a'] },
      take: { count: 1 },
    };
    // @ts-expect-error — место берёт take, итог без него (TST-10)
    const noTake: PlugLoaded<Tasks> = { data: { open: 1, ids: ['a'] } };
    const badTake: PlugLoaded<Tasks> = {
      data: { open: 1, ids: ['a'] },
      // @ts-expect-error — take не по схеме места (TST-10)
      take: { count: 'одна' },
    };
    const plain: PlugLoaded<typeof PlainPlugDef> = { data: { open: 0 } };

    expect([withTake, noTake, badTake, plain]).toHaveLength(4);
  });

  test('PlugCode.load: отказ чтения возвращается как есть; прежняя аннотация годится (D-UI-247)', () => {
    class Passing extends PlugCode<Tasks> {
      override async load({
        read,
      }: PlugLoadContext<Tasks>): Promise<PlugAnswer<Tasks>> {
        const listed = await read(ListTasksUcDef, {});
        if (!listed.ok) return listed;
        return undefined;
      }
    }
    class Former extends PlugCode<Tasks> {
      override async load(): Promise<PlugLoaded<Tasks> | undefined> {
        return undefined;
      }
    }
    // @ts-expect-error — отказ — DomainError, не строка (TST-10)
    const text: PlugAnswer<Tasks> = err('нет ответа');
    // @ts-expect-error — показ отдаётся без обёртки ok (TST-10)
    const wrapped: PlugAnswer<Tasks> = ok({ data: { open: 0, ids: [] } });

    expect([Passing, Former, text, wrapped]).toHaveLength(4);
  });

  test('PlugsPort.show: given — по схеме места', async () => {
    const port: PlugsPort = { keys: () => [], show: async () => undefined };

    const shown = await port.show(SectionSocketDef, 'tasks', { owner: 'u' });
    // @ts-expect-error — owner места — строка (TST-10)
    await port.show(SectionSocketDef, 'tasks', { owner: 42 });
    // @ts-expect-error — given места без owner (TST-10)
    await port.show(SectionSocketDef, 'tasks', {});

    expect(shown).toBeUndefined();
  });

  test('PlugShowOf: текст many — список строк, одиночный — строка; take места', () => {
    type Show = PlugShowOf<typeof SectionSocketDef>;
    const texts: Show['texts'] = { title: 'Заголовок', lines: ['Строка'] };
    // @ts-expect-error — lines у места many: список, не строка (TST-10)
    const oneLine: Show['texts'] = { lines: 'Строка' };
    // @ts-expect-error — title одиночный: строка, не список (TST-10)
    const manyTitle: Show['texts'] = { title: ['Заголовок'] };
    const take: Show['take'] = { count: 1 };

    expect([texts, oneLine, manyTitle, take]).toHaveLength(4);
  });

  test('PlugCommands: вход UC варианта; варианта вне Def нет', () => {
    const commands: Partial<PlugCommands<Tasks>> = {
      completeAll: ({ data }) => ({ taskIds: data.ids }),
    };
    const badInput: Partial<PlugCommands<Tasks>> = {
      // @ts-expect-error — вход completeTasks — taskIds, не ids (TST-10)
      completeAll: ({ data }) => ({ ids: data.ids }),
    };
    const extra: Partial<PlugCommands<Tasks>> = {
      // @ts-expect-error — варианта missing у вклада нет (TST-10)
      missing: () => ({}),
    };

    expect([commands, badInput, extra]).toHaveLength(3);
  });

  test('PlugGoes: только переходы; адрес — экрана из to', () => {
    const goes: Partial<PlugGoes<typeof GoPlugDef>> = {
      open: ({ data }) => DetailScreenDef.at({ id: data.id }),
    };
    const foreign: Partial<PlugGoes<typeof GoPlugDef>> = {
      // @ts-expect-error — сводки нет в to варианта (TST-10)
      open: () => SummaryScreenDef.at({}),
    };
    const press: Partial<PlugGoes<typeof MovesPlugDef>> = {
      // @ts-expect-error — rename — решение, не переход (TST-10)
      rename: () => DetailScreenDef.at({ id: 'x' }),
    };

    expect([goes, foreign, press]).toHaveLength(3);
  });

  test('PlugCommands — только решения; доступность — у любого варианта', () => {
    const commands: Partial<PlugCommands<typeof MovesPlugDef>> = {
      // @ts-expect-error — open — переход, command у него нет (TST-10)
      open: () => undefined,
    };
    const availability: Partial<PlugAvailabilityFns<typeof MovesPlugDef>> = {
      open: () => ({ kind: 'available' }),
      site: () => ({ kind: 'hidden' }),
    };

    expect([commands, availability]).toHaveLength(2);
  });
});

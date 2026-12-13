import { describe, expect, test } from 'bun:test';
import { ListTasksUcDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import {
  OtherSocketDef,
  SectionSocketDef,
  type TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import { PlugDef } from '../manifest/plug-def';
import type { PlugShowOf } from '../manifest/plug-show.types';
import type { PlugCommands, PlugLoaded } from './plug-code.types';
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
});

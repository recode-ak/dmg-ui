import { describe, expect, test } from 'bun:test';
import { err } from 'dmg-core';
import { TaskErrors } from 'dmg-core/testing/example';
import { TASK_A } from 'dmg-ui/example';
import {
  MovesPlugCode,
  MovesPlugDef,
  MovesUiSetDef,
  SECTION_OWNER,
} from '../../testing/ui-plug.fixture';
import { requestTrace } from '../../testing/ui-runtime.fixture';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import { CodeDefect } from '../screen/code-defect';
import type { PlugCode } from '../screen/plug-code';
import { PlugRefused } from '../screen/plug-refused';
import { PlugUnit } from './plug-unit';
import { UcCalls } from './uc-calls';

// Сверка кода вклада с Def при создании юнита: карты кода — только по
// вариантам Def и их виду, у каждого перехода — адрес.

/**
 * Код вклада «переходы» без типа вклада, как его отдаёт реестр кода;
 * `maps` — подмена карт (ошибки, которых не пускают типы).
 */
const codeWith = (
  maps: Record<string, unknown> = {},
): PlugCode<AnyPlugDef, never> =>
  Object.assign(new MovesPlugCode(), maps) as unknown as PlugCode<
    AnyPlugDef,
    never
  >;

describe('PlugUnit — сверка кода с Def', () => {
  test('код по Def — юнит создан', () => {
    expect(() => new PlugUnit(MovesPlugDef, codeWith())).not.toThrow();
  });

  test.each([
    // карты кода → текст броска
    [{ go: {} }, 'Вклад moves: код вклада не задал go варианту-переходу open'],
    [
      { go: { open: () => undefined, rename: () => undefined } },
      'Вклад moves: код вклада задал go варианту rename вида press',
    ],
    [
      { commands: { open: () => ({}) } },
      'Вклад moves: код вклада задал command варианту open вида go',
    ],
    [
      { availability: { missing: () => ({ kind: 'available' }) } },
      'Вклад moves: код вклада задал availability варианту missing, которого нет в Def',
    ],
    [
      { choices: { missing: () => ({}) } },
      'Вклад moves: код вклада задал choices варианту missing, которого нет в Def',
    ],
    [
      { defaults: { missing: () => ({}) } },
      'Вклад moves: код вклада задал defaults варианту missing, которого нет в Def',
    ],
  ] as const)('%o → бросок', (maps, text) => {
    const make = () => new PlugUnit(MovesPlugDef, codeWith(maps));

    expect(make).toThrow(CodeDefect);
    expect(make).toThrow(text);
  });
});

describe('PlugUnit — отказ чтения вклада (D-UI-247)', () => {
  test('err от load → бросок PlugRefused с этой ошибкой; в message имя и код, payload нет', async () => {
    const error = TaskErrors.NOT_FOUND.make({ taskId: TASK_A });
    const unit = new PlugUnit(
      MovesPlugDef,
      codeWith({ load: async () => err(error) }),
    );

    const fault = await unit
      .notice(
        { owner: SECTION_OWNER },
        {
          calls: new UcCalls(MovesUiSetDef),
          ucs: {
            call: async () => {
              throw new Error('вклад без чтений');
            },
          },
          trace: requestTrace('r-refused'),
        },
      )
      .catch((caught: unknown) => caught);

    if (!(fault instanceof PlugRefused)) throw new Error('ждали PlugRefused');
    expect(fault.error).toBe(error);
    expect(fault.plug).toBe('moves');
    expect(fault.name).toBe('PlugRefused');
    expect(fault.message).toBe(`Вклад moves: отказ чтения ${error.code}`);
    expect(fault.message).not.toContain(TASK_A);
  });
});
